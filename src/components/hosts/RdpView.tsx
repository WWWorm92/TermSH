import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

type Props = { address: string; port: number; onClose: () => void };
type Event = { id: string; event: string; width?: number; height?: number; pixels?: string; message?: string; fingerprint?: string };

export function RdpView({address, port, onClose}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const session = useRef<string | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const trustKey = "termsh.rdp.pin:" + JSON.stringify([address.toLowerCase(), port]);
  const [fingerprint, setFingerprint] = useState(() => localStorage.getItem(trustKey) || "");
  const [candidate, setCandidate] = useState("");
  const [remember, setRemember] = useState(true);
  const pendingCert = useRef(false);
  const [status, setStatus] = useState("Disconnected");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let disposed = false;
    const subscription = listen<Event>("rdp-event", ({payload:e}) => {
      if (disposed || e.id !== session.current) return;
      if (e.event === "connected") { setStatus("Connected · view only"); setPassword(""); }
      if (e.event === "certificate" && e.fingerprint && /^[a-f0-9]{64}$/.test(e.fingerprint)) {
        pendingCert.current = true;
        setCandidate(e.fingerprint);
        setStatus("Certificate confirmation required");
      }
      if (e.event === "error" && !pendingCert.current) setStatus(e.message || "Connection failed");
      if (e.event === "closed") { session.current = null; setBusy(false); setStatus(s => s.startsWith("Connected") ? "Disconnected" : s); }
      if (e.event === "frame" && e.width && e.height && e.pixels && canvas.current) {
        const c = canvas.current;
        if (e.width * e.height > 16777216) return;
        const raw = atob(e.pixels);
        if (raw.length !== e.width * e.height * 4) return;
        const pixels = Uint8ClampedArray.from(raw, x => x.charCodeAt(0));
        if (c.width !== e.width) c.width = e.width;
        if (c.height !== e.height) c.height = e.height;
        c.getContext("2d")?.putImageData(new ImageData(pixels,e.width,e.height),0,0);
      }
    });
    void subscription.then(() => { if (!disposed) setReady(true); }).catch(e => setStatus(String(e)));
    return () => { disposed = true; void subscription.then(fn => fn()).catch(()=>{}); if (session.current) void invoke("rdp_close",{id:session.current}).catch(()=>{}); };
  }, []);
  async function connect(pin = fingerprint) {
    pendingCert.current = false; setCandidate("");
    const id = crypto.randomUUID(); session.current = id; setBusy(true); setStatus("Connecting…");
    const secret = password;
    try { await invoke("rdp_open",{id,address,port,username,password:secret,fingerprint:pin.trim() || null}); }
    catch(e) { session.current = null; setBusy(false); setStatus(String(e)); }
  }
  return <div className="flex h-full flex-col gap-2 p-2">
    <div className="flex flex-wrap items-center gap-2">
      <span>RDP · {address}:{port} · {status}</span>
      <button onClick={onClose}>Close</button>
    </div>
    {!busy && candidate && <div className="flex flex-col gap-2 rounded border p-3"><strong>{fingerprint ? "Warning: server certificate changed" : "Untrusted RDP certificate"}</strong><span>Verify this SHA256 fingerprint with your server administrator before trusting it.</span><code className="break-all">{candidate}</code><label><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/> Remember certificate for this host and port</label><div className="flex gap-3"><button onClick={()=>{setCandidate("");setPassword("");pendingCert.current=false;setStatus("Certificate rejected");}}>Cancel</button><button onClick={()=>{const pin=candidate;if(remember)localStorage.setItem(trustKey,pin);else localStorage.removeItem(trustKey);setFingerprint(pin);void connect(pin);}}>Trust and connect</button></div></div>}
    {!busy && !candidate && <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();void connect();}}>
      <input aria-label="Username" placeholder="Username" value={username} onChange={e=>setUsername(e.target.value)} required/>
      <input aria-label="Password" placeholder="Password" type="password" value={password} onChange={e=>setPassword(e.target.value)}/>
      <button disabled={!ready}>Connect</button>
    </form>}
    <div className="min-h-0 flex-1 overflow-auto"><canvas ref={canvas} className="max-h-full max-w-full object-contain"/></div>
  </div>;
}
