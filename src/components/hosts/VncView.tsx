import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api";
import { useHostStore } from "../../stores/useHostStore";
import { openVncTransport } from "../../lib/vncTransport";
import { RfbClient } from "../../lib/rfbClient";
import { keyEvent, pointerEvent } from "../../lib/rfbMessages";

type Props = { address: string; port: number; hostId?: string; onClose: () => void };
const special: Record<string, number> = { Backspace:0xff08, Tab:0xff09, Enter:0xff0d, Escape:0xff1b, Delete:0xffff, Home:0xff50, End:0xff57, ArrowLeft:0xff51, ArrowUp:0xff52, ArrowRight:0xff53, ArrowDown:0xff54, PageUp:0xff55, PageDown:0xff56, Insert:0xff63, Shift:0xffe1, Control:0xffe3, Alt:0xffe9, Meta:0xffeb };
function keysym(key: string) {
  if (special[key]) return special[key];
  if (/^F([1-9]|1[0-2])$/.test(key)) return 0xffbd + Number(key.slice(1));
  if (Array.from(key).length !== 1) return 0;
  const n = key.codePointAt(0)!;
  return n <= 255 ? n : 0x01000000 | n;
}
export function VncView({ address, port, hostId, onClose }: Props) {
  const { t } = useTranslation();
  const saved = useHostStore(s => s.hosts.find(h => h.id === hostId && h.address === address)?.remote_desktop?.vnc);
  const profile = saved?.port === port ? saved : undefined;
  const canvas = useRef<HTMLCanvasElement>(null);
  const transport = useRef<Awaited<ReturnType<typeof openVncTransport>> | null>(null);
  const [password, setPassword] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState("Enter VNC password");
  const secret = useRef("");
  const pressed = useRef(new Map<string, number>());
  const send = (bytes: Uint8Array) => { void transport.current?.write(bytes).catch(e => setStatus(String(e))); };
  useEffect(() => {
    if (!attempt) return;
    let disposed = false;
    let socket: Awaited<ReturnType<typeof openVncTransport>> | undefined;
    const pending: Uint8Array[] = [];
    const fail = (message: string) => {
      if (disposed) return;
      setStatus(message); disposed = true; secret.current = "";
      void socket?.close().catch(() => {});
    };
    const client = new RfbClient({
      send: bytes => { if (disposed) return; if (socket) void socket.write(bytes).catch(e => fail(String(e))); else pending.push(bytes); },
      resize: (w,h) => { if (!disposed && canvas.current) { canvas.current.width=w; canvas.current.height=h; } },
      rectangle: (x,y,w,h,pixels) => { if (!disposed) canvas.current?.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(pixels),w,h),x,y); },
      authenticate: async challenge => Uint8Array.from(await invoke<number[]>("vnc_auth_response",{password:secret.current,challenge:Array.from(challenge)})),
      error: fail,
      ready: () => { if (!disposed) { secret.current=""; setStatus("Connected"); canvas.current?.focus(); } },
    });
    setStatus("Connecting…");
    void openVncTransport(address,port,data => { if (!disposed) client.feed(data); },() => fail("Disconnected")).then(s => {
      if (disposed) { void s.close().catch(() => {}); return; }
      socket=s; transport.current=s;
      for (const bytes of pending.splice(0)) void s.write(bytes).catch(e => fail(String(e)));
    }).catch(e => fail(String(e)));
    return () => { disposed=true; transport.current=null; pressed.current.clear(); void socket?.close().catch(() => {}); };
  },[address,port,attempt]);
  return <div className="flex h-full min-h-0 flex-col gap-2 p-2 bg-[var(--canvas)]">
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span>{address}:{port} · {status}</span>
      <form className="flex gap-2" onSubmit={async e=>{e.preventDefault(); if (status === "Connecting…" || status === "Connected") return; setStatus("Connecting…"); try { secret.current=password || (hostId && profile?.credential_id ? await api.getRemotePassword(hostId,"vnc",address,port) ?? "" : ""); setPassword(""); setAttempt(n=>n+1); } catch(error) { secret.current=""; setStatus(String(error)); }}}>
        <input type="password" autoComplete="off" value={password} onChange={e=>setPassword(e.target.value)} placeholder={profile?.credential_id ? t("hosts.remote.useSavedPassword") : "VNC password"} className="rounded border border-[var(--border)] bg-[var(--surface-container)] p-1"/>
        <button type="submit" disabled={status === "Connecting…" || status === "Connected"}>Connect</button>
      </form>
      <button onClick={onClose}>Close</button>
    </div>
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto">
      <canvas ref={canvas} tabIndex={0} className="max-w-full max-h-full object-contain outline-none" style={{touchAction:"none"}}
        onContextMenu={e=>e.preventDefault()}
        onPointerDown={e=>{e.currentTarget.focus();e.currentTarget.setPointerCapture(e.pointerId); const r=e.currentTarget.getBoundingClientRect();send(pointerEvent((e.clientX-r.left)*e.currentTarget.width/r.width,(e.clientY-r.top)*e.currentTarget.height/r.height,e.pointerType==="touch"?1:(e.buttons&1)|((e.buttons&4)>>1)|((e.buttons&2)<<1)));}}
        onPointerMove={e=>{const r=e.currentTarget.getBoundingClientRect();send(pointerEvent((e.clientX-r.left)*e.currentTarget.width/r.width,(e.clientY-r.top)*e.currentTarget.height/r.height,e.pointerType==="touch"?(e.buttons?1:0):(e.buttons&1)|((e.buttons&4)>>1)|((e.buttons&2)<<1)));}}
        onPointerUp={e=>{const r=e.currentTarget.getBoundingClientRect();send(pointerEvent((e.clientX-r.left)*e.currentTarget.width/r.width,(e.clientY-r.top)*e.currentTarget.height/r.height,0));}}
        onPointerCancel={()=>send(pointerEvent(0,0,0))}
        onWheel={e=>{const r=e.currentTarget.getBoundingClientRect();const x=(e.clientX-r.left)*e.currentTarget.width/r.width,y=(e.clientY-r.top)*e.currentTarget.height/r.height;send(pointerEvent(x,y,e.deltaY<0?8:16));send(pointerEvent(x,y,0));}}
        onKeyDown={e=>{const k=keysym(e.key);if(k){e.preventDefault();pressed.current.set(e.code,k);send(keyEvent(k,true));}}}
        onKeyUp={e=>{const k=pressed.current.get(e.code);if(k){e.preventDefault();pressed.current.delete(e.code);send(keyEvent(k,false));}}}
        onBlur={()=>{for(const k of pressed.current.values())send(keyEvent(k,false));pressed.current.clear();}}
      />
    </div>
  </div>;
}
