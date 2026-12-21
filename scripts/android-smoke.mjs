import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const pkg = "com.wworm92.termsh";
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function adb(...args) { return execFileSync("adb", args, { encoding: "utf8", timeout: 30000 }).trim(); }

async function connectWebview() {
  let lastError;
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const pid = adb("shell", "pidof", pkg).split(/\s+/)[0];
      if (!pid) throw Error("App process not running");
      adb("forward", "tcp:9222", "localabstract:webview_devtools_remote_" + pid);
      const pages = await (await fetch("http://127.0.0.1:9222/json/list", { signal: AbortSignal.timeout(3000) })).json();
      const page = pages.find(p => p.type === "page" && p.webSocketDebuggerUrl);
      if (!page) throw Error("No WebView page");
      const ws = new WebSocket(page.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("WebView connection timed out")), 3000);
        ws.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
        ws.addEventListener("error", () => { clearTimeout(timer); reject(Error("WebView connection failed")); }, { once: true });
      });
      return ws;
    } catch (error) { lastError = error; await sleep(1000); }
  }
  throw lastError;
}
let nextId = 0;
async function evaluate(ws, expression) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const cleanup = () => { clearTimeout(timer); ws.removeEventListener("message", handler); };
    const handler = event => {
      const msg = JSON.parse(event.data);
      if (msg.id !== id) return;
      cleanup();
      if (msg.error || msg.result?.exceptionDetails) reject(Error("WebView evaluation failed: " + JSON.stringify(msg.result?.exceptionDetails?.exception?.description ?? msg.error ?? "unknown")));
      else resolve(msg.result?.result?.value);
    };
    const timer = setTimeout(() => { cleanup(); reject(Error("WebView command timeout")); }, 90000);
    ws.addEventListener("message", handler);
    ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
  });
}
function invoke(ws, command, args = {}) {
  return evaluate(ws, `window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)})`);
}
async function waitForVault(ws) {
  for (let n = 0; n < 60; n++) {
    try {
      const status = await invoke(ws, "vault_status");
      if (status.is_initialized && status.is_unlocked) return;
    } catch { /* WebView booting */ }
    await sleep(1000);
  }
  throw Error("Vault did not initialize and unlock automatically");
}
function launch() { adb("shell", "am", "start", "-W", "-n", pkg + "/.MainActivity"); }
launch();
let ws = await connectWebview();
await waitForVault(ws);
console.log("PASS: app launched and Android vault unlocked automatically");
const host = await invoke(ws, "host_save", { input: {
  label: "CI SSH", address: "10.0.2.2", port: 2222, username: "termshsmoke",
  auth_method: "password", secret: process.env.TERMSH_SMOKE_PASSWORD, tags: []
}, hostId: null });
assert.ok(host.id);
const sshSession = "smoke-ssh";
await invoke(ws, "ssh_connect", { hostId: host.id, sessionId: sshSession, cols: 80, rows: 24 });
await invoke(ws, "ssh_write", { sessionId: sshSession, data: Array.from(new TextEncoder().encode("echo TERMSH_SMOKE\\n")) });
await invoke(ws, "ssh_disconnect", { sessionId: sshSession });
console.log("PASS: SSH authentication, shell and write");
const sftpSession = "smoke-sftp";
const home = await invoke(ws, "sftp_connect", { hostId: host.id, sessionId: sftpSession });
const entries = await invoke(ws, "sftp_list", { sessionId: sftpSession, path: home });
assert.ok(entries.some(item => item.name === "termsh-smoke.txt"));
const content = await invoke(ws, "sftp_read_file", { sessionId: sftpSession, path: home + "/termsh-smoke.txt" });
assert.equal(content.trim(), "TermSH smoke");
await invoke(ws, "sftp_disconnect", { sessionId: sftpSession });
console.log("PASS: SFTP directory and file read");
ws.close();
adb("shell", "am", "force-stop", pkg);
launch();
ws = await connectWebview();
await waitForVault(ws);
const hosts = await invoke(ws, "host_list");
assert.ok(hosts.some(item => item.id === host.id));
await invoke(ws, "ssh_connect", { hostId: host.id, sessionId: "smoke-restart", cols: 80, rows: 24 });
await invoke(ws, "ssh_disconnect", { sessionId: "smoke-restart" });
console.log("PASS: saved host and encrypted credential survive restart");
ws.close();
