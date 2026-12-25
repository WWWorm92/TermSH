import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

type Props = { address: string; port: number; onClose: () => void };
type Event = { id: string; event: string; width?: number; height?: number; pixels?: string; message?: string };

export function RdpView({address, port, onClose}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const session = useRef<string | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [fingerprint, setFingerprint] = useState("");
  const [status, setStatus] = useState("Disconnected");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let disposed = false;
    const subscription = listen<Event>("rdp-event", ({payload:e}) => {
      if (disposed || e.id !== session.current) return;
      if (e.event === "connected") setStatus("Connected · view only");
      if (e.event === "error") setStatus(e.message || "Connection failed");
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
  async function connect() {
    const id = crypto.randomUUID(); session.current = id; setBusy(true); setStatus("Connecting…");
    const secret = password; setPassword("");
    try { await invoke("rdp_open",{id,address,port,username,password:secret,fingerprint:fingerprint.trim() || null}); }
    catch(e) { session.current = null; setBusy(false); setStatus(String(e)); }
  }
  return <div className="flex h-full flex-col gap-2 p-2">
    <div className="flex flex-wrap items-center gap-2">
      <span>RDP · {address}:{port} · {status}</span>
      <button onClick={onClose}>Close</button>
    </div>
    {!busy && <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();void connect();}}>
      <input aria-label="Username" placeholder="Username" value={username} onChange={e=>setUsername(e.target.value)} required/>
      <input aria-label="Password" placeholder="Password" type="password" value={password} onChange={e=>setPassword(e.target.value)}/>
      <input aria-label="Trusted certificate SHA256" placeholder="Trusted certificate SHA256 (optional)" value={fingerprint} onChange={e=>setFingerprint(e.target.value)} title="Verify the fingerprint independently on the server before entering it."/>
      <button disabled={!ready}>Connect</button>
    </form>}
    <div className="min-h-0 flex-1 overflow-auto"><canvas ref={canvas} className="max-h-full max-w-full object-contain"/></div>
  </div>;
}
