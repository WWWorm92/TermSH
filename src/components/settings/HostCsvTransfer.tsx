import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { open, save } from "@tauri-apps/plugin-dialog";
import { api } from "../../lib/api";
import { useHostStore } from "../../stores/useHostStore";

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && ch === ",") { row.push(field); field = ""; }
    else if (!quoted && (ch === "\n" || ch === "\r")) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); if (row.some(Boolean)) rows.push(row);
      row = []; field = "";
    } else field += ch;
  }
  if (quoted) throw new Error("Unclosed CSV quote");
  row.push(field); if (row.some(Boolean)) rows.push(row);
  return rows;
}
const encode = (s: string | number) => '"' + String(s).replace(/"/g, '""') + '"';

export function HostCsvTransfer() {
  const { i18n } = useTranslation();
  const ru = i18n.language.startsWith("ru");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [passwords, setPasswords] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const isAndroid = /Android/i.test(navigator.userAgent);
  async function transfer(importing: boolean, androidFile?: File) {
    setBusy(true); setMessage("");
    let added = 0;
    try {
      if (importing) {
        let contents: string;
        if (androidFile) {
          if (androidFile.size > 10 * 1024 * 1024) throw new Error(ru ? "CSV больше 10 МБ" : "CSV exceeds 10 MB");
          contents = await androidFile.text();
        } else {
          const path = await open({ multiple: false, filters: [{ name: "CSV", extensions: ["csv"] }] });
          if (typeof path !== "string") return;
          contents = await api.readLocalFile(path);
        }
        const [header, ...rows] = parseCsv(contents);
        if (!header) throw new Error("Empty CSV");
        const keys = header.map(s => s.trim().toLowerCase().replace(/[ _-]/g, ""));
        const get = (row: string[], ...names: string[]) => {
          const index = keys.findIndex(k => names.includes(k));
          return index < 0 ? "" : row[index] ?? "";
        };
        if (!keys.some(k => ["address","hostname","host","ip"].includes(k))) throw new Error("Missing address column");
        const existing = await api.listHosts();
        const folders = await api.listFolders();
        const seen = new Set(existing.map(h => JSON.stringify([h.address,h.port,h.username])));
        const prepared = rows.map((row, i) => {
          const address = get(row,"address","hostname","host","ip").trim();
          const port = Number(get(row,"port","sshport") || "22");
          if (!address || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid address/port at row " + (i+2));
          return {address, port, username:get(row,"username","user","login"), label:get(row,"label","name") || address, secret:get(row,"password","secret"), group:get(row,"group","folder"), method:get(row,"authmethod")};
        });
        let skipped = 0;
        for (const h of prepared) {
          const key = JSON.stringify([h.address,h.port,h.username]);
          if (seen.has(key)) { skipped++; continue; }
          let folderId: string | undefined;
          for (const name of h.group.split("/").map(s=>s.trim()).filter(Boolean)) {
            const found = folders.find(f=>f.name===name && (f.parent_id ?? undefined)===folderId);
            const folder = found ?? await api.saveFolder(name, folderId);
            if (!found) folders.push(folder);
            folderId = folder.id;
          }
          await api.saveHost({address:h.address,port:h.port,username:h.username,label:h.label,folder_id:folderId,auth_method:h.method==="agent"?"agent":"password",secret:h.secret || undefined,tags:[]});
          seen.add(key); added++;
        }
        setMessage(ru ? `Импортировано: ${added}; пропущено дубликатов: ${skipped}` : `Imported: ${added}; duplicates skipped: ${skipped}`);
      } else {
        const path = await save({defaultPath:"termsh-hosts.csv",filters:[{name:"CSV",extensions:["csv"]}]});
        if (!path) return;
        const hosts = await api.listHosts(), folders = await api.listFolders();
        const lines = ["label,address,port,username,password,group,auth_method"];
        for (const h of hosts) {
          const names: string[] = [], visited = new Set<string>();
          let id = h.folder_id;
          while (id && !visited.has(id)) {
            visited.add(id); const f = folders.find(x=>x.id===id); if (!f) break;
            names.unshift(f.name); id=f.parent_id;
          }
          const password = passwords && h.auth_method==="password" && h.credential_id ? await api.getHostPassword(h.id) : "";
          lines.push([h.label,h.address,h.port,h.username,password,names.join("/"),h.auth_method].map(encode).join(","));
        }
        await api.writeLocalFile(path,lines.join("\r\n"));
        setMessage(ru ? `Экспортировано: ${hosts.length}` : `Exported: ${hosts.length}`);
      }
    } catch (e) { setMessage(String(e) + (added ? " (Imported: "+added+")" : "")); }
    finally { if (importing) await useHostStore.getState().refresh(); setBusy(false); }
  }
  return <section className="rounded-xl border border-[var(--border)] bg-[var(--surface-low)] p-5 space-y-3">
    <h3 className="text-sm font-semibold">{ru?"Импорт и экспорт хостов":"Import and export hosts"}</h3>
    <p className="text-xs text-[var(--text-muted)]">{ru?"CSV: адреса, логины, порты и группы. SSH-ключи не переносятся.":"CSV: addresses, usernames, ports and groups. SSH keys are not transferred."}</p>
    <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={passwords} onChange={e=>setPasswords(e.target.checked)} />{ru?"Экспортировать пароли (открытый текст!)":"Export passwords (plaintext!)"}</label>
    {isAndroid && <input ref={fileInput} type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) void transfer(true, file);
    }} />}
    <div className="flex gap-2">{[true,false].map(v=><button key={String(v)} disabled={busy} onClick={()=>{ if (v && isAndroid) fileInput.current?.click(); else void transfer(v); }} className="rounded-lg border border-[var(--border)] bg-[var(--surface-high)] px-4 py-2 text-xs disabled:opacity-50">{v?(ru?"Импорт CSV":"Import CSV"):(ru?"Экспорт CSV":"Export CSV")}</button>)}</div>
    {message && <p role="status" className="text-xs break-words">{message}</p>}
  </section>;
}
