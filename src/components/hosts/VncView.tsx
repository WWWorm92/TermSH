import { MousePointer2 } from "lucide-react";
import { useRemoteTouch } from "../../hooks/useRemoteTouch";
import { RemoteTouchControls, touchRemote } from "./RemoteTouchControls";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { canvasPoint } from "../../lib/rdpInput";
import { api } from "../../lib/api";
import { useHostStore } from "../../stores/useHostStore";
import { openVncTransport } from "../../lib/vncTransport";
import { RfbClient } from "../../lib/rfbClient";
import { keyEvent, pointerEvent } from "../../lib/rfbMessages";

type Props = { address: string; port: number; hostId?: string; active?: boolean; fullscreen?: boolean; onToggleFullscreen?: () => void; onClose: () => void };
const special: Record<string, number> = { Backspace:0xff08, Tab:0xff09, Enter:0xff0d, Escape:0xff1b, Delete:0xffff, Home:0xff50, End:0xff57, ArrowLeft:0xff51, ArrowUp:0xff52, ArrowRight:0xff53, ArrowDown:0xff54, PageUp:0xff55, PageDown:0xff56, Insert:0xff63, Shift:0xffe1, Control:0xffe3, Alt:0xffe9, Meta:0xffeb };
function keysym(key: string) {
  if (special[key]) return special[key];
  if (/^F([1-9]|1[0-2])$/.test(key)) return 0xffbd + Number(key.slice(1));
  if (Array.from(key).length !== 1) return 0;
  const n = key.codePointAt(0)!;
  return n <= 255 ? n : 0x01000000 | n;
}
export function VncView({ address, port, hostId, active = true, fullscreen, onToggleFullscreen, onClose }: Props) {
  const { t } = useTranslation();
  const saved = useHostStore(s => s.hosts.find(h => h.id === hostId && h.address === address)?.remote_desktop?.vnc);
  const profile = saved?.port === port ? saved : undefined;
  const canvas = useRef<HTMLCanvasElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [keyboardOpen,setKeyboardOpen] = useState(false);
  const [drag,setDrag]=useState(false);
  const clientRef = useRef<RfbClient | null>(null);
  const transport = useRef<Awaited<ReturnType<typeof openVncTransport>> | null>(null);
  const [password, setPassword] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState("Enter VNC password");
  const [showForm, setShowForm] = useState(!profile?.credential_id);
  const [connected, setConnected] = useState(false);
  const [manualForm,setManualForm]=useState(false);
  const autoAttempted = useRef(false);
  const mounted = useRef(false);
  const busy = useRef(false);
  const secret = useRef("");
  const activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => { mounted.current=true; return () => {mounted.current=false;}; }, []);
  async function connect() {
    if (busy.current) return;
    busy.current=true; setShowForm(false); setStatus("Connecting…");
    try {
      const value = password || (hostId && profile?.credential_id ? await api.getRemotePassword(hostId,"vnc",address,port) ?? "" : "");
      if (!mounted.current) return;
      if (!value && profile?.credential_id) throw new Error(t("hosts.remote.savedPasswordMissing"));
      secret.current=value; setPassword(""); setAttempt(n=>n+1);
    } catch(error) {
      if (mounted.current) {secret.current=""; busy.current=false; setShowForm(true); setStatus(String(error));}
    }
  }
  useEffect(() => { if (active && profile?.credential_id && !autoAttempted.current) {autoAttempted.current=true;void connect();} }, [active, profile?.credential_id]);
  const pressed = useRef(new Map<string, number>());
  const lastPointer = useRef({x:0,y:0,mask:0});
  const pendingMove = useRef<Uint8Array | null>(null);
  const moveRaf = useRef(0);
  const moveInFlight = useRef(false);
  const send = (bytes: Uint8Array) => {
    const socket = transport.current;
    if (socket) void socket.write(bytes).catch(e => { if (mounted.current && transport.current===socket) {setStatus(String(e));void socket.close().catch(()=>{});transport.current=null;busy.current=false;setConnected(false);setShowForm(true);} });
  };
  function flushMove() {
    if (moveRaf.current) cancelAnimationFrame(moveRaf.current);
    moveRaf.current=0;
    const bytes=pendingMove.current;
    pendingMove.current=null;
    if(bytes) send(bytes);
  }
  function scheduleMove() {
    if(moveRaf.current || moveInFlight.current || !pendingMove.current) return;
    moveRaf.current=requestAnimationFrame(()=>{
      moveRaf.current=0;
      const socket=transport.current, bytes=pendingMove.current;
      pendingMove.current=null;
      if(!socket||!bytes)return;
      moveInFlight.current=true;
      void socket.write(bytes).catch(e=>{if(mounted.current&&transport.current===socket){setStatus(String(e));void socket.close().catch(()=>{});transport.current=null;busy.current=false;setConnected(false);setShowForm(true);}}).finally(()=>{moveInFlight.current=false;scheduleMove();});
    });
  }
  function pointer(x:number,y:number,mask:number,move=false) {
    lastPointer.current={x,y,mask};
    const bytes=pointerEvent(x,y,mask);
    if(move){pendingMove.current=bytes;scheduleMove();}
    else {flushMove();send(bytes);}
  }
  const release = () => {flushMove();for(const k of pressed.current.values())send(keyEvent(k,false));pressed.current.clear();const {x,y}=lastPointer.current;pointer(x,y,0);};
  const clickMouseButton = (bit:1|4) => {flushMove();const {x,y,mask}=lastPointer.current;send(pointerEvent(x,y,mask|bit));send(pointerEvent(x,y,mask));};
  useEffect(() => {\n    const element=root.current,viewport=window.visualViewport;\n    if(!element)return;\n    const update=()=>{if(keyboardOpen)element.style.maxHeight=`${Math.max(240,viewport?.height??window.innerHeight)}px`;else element.style.removeProperty("max-height");};\n    update();viewport?.addEventListener("resize",update);window.addEventListener("resize",update);\n    return ()=>{viewport?.removeEventListener("resize",update);window.removeEventListener("resize",update);element.style.removeProperty("max-height");};\n  },[keyboardOpen]);\n  useEffect(() => {clientRef.current?.setActive(active);if(!active){release();canvas.current?.blur();}else if(connected)canvas.current?.focus();},[active,connected,fullscreen]);
  useEffect(() => {
    if (!attempt) return;
    let disposed = false;
    let socket: Awaited<ReturnType<typeof openVncTransport>> | undefined;
    const pending: Uint8Array[] = [];
    const fail = (message: string) => {
      if (disposed) return;
      setStatus(message); disposed = true; secret.current = ""; busy.current=false; setConnected(false); setShowForm(true); transport.current=null; pressed.current.clear();
      void socket?.close().catch(() => {});
    };
    const client = new RfbClient({
      send: bytes => { if (disposed) return; if (socket) void socket.write(bytes).catch(e => fail(String(e))); else pending.push(bytes); },
      resize: (w,h) => { if (!disposed && canvas.current) { canvas.current.width=w; canvas.current.height=h; if(lastPointer.current.x===0&&lastPointer.current.y===0)lastPointer.current={x:Math.floor(w/2),y:Math.floor(h/2),mask:0}; } },
      rectangle: (x,y,w,h,pixels) => { if (!disposed) canvas.current?.getContext("2d")?.putImageData(new ImageData(pixels,w,h),x,y); },
      copyRect: (x,y,w,h,sx,sy) => {const c=canvas.current;if(!disposed&&c)c.getContext("2d")?.drawImage(c,sx,sy,w,h,x,y,w,h);},
      authenticate: async challenge => Uint8Array.from(await api.vncAuthResponse(secret.current,Array.from(challenge))),
      error: fail,
      ready: () => { if (!disposed) { secret.current=""; setStatus("Connected"); setConnected(true); if(activeRef.current)canvas.current?.focus(); } },
    });
    clientRef.current=client;client.setActive(activeRef.current);
    setStatus("Connecting…");
    void openVncTransport(address,port,data => { if (!disposed) client.feed(data); },() => fail("Disconnected")).then(s => {
      if (disposed) { void s.close().catch(() => {}); return; }
      socket=s; transport.current=s;
      for (const bytes of pending.splice(0)) void s.write(bytes).catch(e => fail(String(e)));
    }).catch(e => fail(String(e)));
    return () => { disposed=true; clientRef.current=null; transport.current=null; pressed.current.clear();pendingMove.current=null;cancelAnimationFrame(moveRaf.current);moveRaf.current=0;void socket?.close().catch(() => {}); };
  },[address,port,attempt]);
  const touch=useRemoteTouch({canvas,active,connected,drag,
    move:p=>pointer(p.x,p.y,lastPointer.current.mask,true),
    button:(p,button,down)=>{const bit=button===2?4:1;pointer(p.x,p.y,down?lastPointer.current.mask|bit:lastPointer.current.mask&~bit);}});
  const statusKey: Record<string,string>={"Connected":"connected","Connecting…":"connecting","Disconnected":"disconnected","Enter VNC password":"enterVncPassword"};
  const displayStatus=statusKey[status]?t("hosts.remote."+statusKey[status]):status;
  const toolbarButton="rounded-md border border-[var(--border)] bg-[var(--surface-container)] px-2.5 py-1 text-xs hover:bg-[var(--surface-high)]";
  const canReconnect=showForm&&!!profile?.credential_id&&status==="Disconnected"&&!manualForm;
  return <div ref={root} className="relative flex h-full min-h-0 flex-col gap-2 p-2 bg-[var(--canvas)]">
    {(!touchRemote() || !connected) && <div className="flex flex-wrap items-center gap-2 text-xs">
      <span>{address}:{port} · {displayStatus}</span>
      {canReconnect && <><button className={toolbarButton} onClick={()=>void connect()}>{t("hosts.remote.reconnect")}</button><button className={toolbarButton} onClick={()=>setManualForm(true)}>{t("hosts.remote.editLogin")}</button></>}
      {showForm && !canReconnect && <form className="flex gap-2" onSubmit={e=>{e.preventDefault();void connect();}}>
        <input type="password" autoComplete="off" value={password} onChange={e=>setPassword(e.target.value)} placeholder={profile?.credential_id ? t("hosts.remote.useSavedPassword") : t("hosts.remote.password")} className="rounded border border-[var(--border)] bg-[var(--surface-container)] p-1"/>
        <button className={toolbarButton} type="submit" disabled={status === "Connecting…" || status === "Connected"}>{t("hosts.remote.connect")}</button>
      </form>}
      <button className={toolbarButton} onClick={onToggleFullscreen}>{t(fullscreen ? "hosts.remote.exitFullscreen" : "hosts.remote.fullscreen")}</button>
      <button className={toolbarButton} onClick={onClose}>{t("hosts.remote.close")}</button>
    </div>
    {connected && touchRemote() && <RemoteTouchControls drag={drag} setDrag={setDrag} zoom={touch.zoom} zoomBy={touch.zoomBy} resetZoom={touch.reset} text={value=>{for(const char of value){const k=keysym(char);if(k){send(keyEvent(k,true));send(keyEvent(k,false));}}}} specialKey={key=>{const k=keysym(key);if(k){send(keyEvent(k,true));send(keyEvent(k,false));}}} scroll={up=>{flushMove();const {x,y,mask}=lastPointer.current;send(pointerEvent(x,y,mask|(up?8:16)));send(pointerEvent(x,y,mask));}} leftClick={()=>clickMouseButton(1)} rightClick={()=>clickMouseButton(4)} fullscreen={!!fullscreen} onToggleFullscreen={onToggleFullscreen} onClose={onClose} status={displayStatus} onKeyboardOpenChange={setKeyboardOpen}/>}
    <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black" style={{visibility:connected?"visible":"hidden"}}>
      <canvas ref={canvas} tabIndex={0} className="block h-full w-full object-contain outline-none" style={touch.style}
        onContextMenu={e=>e.preventDefault()}
        onPointerDown={e=>{if(touch.onPointerDown(e))return;if(!e.isPrimary)return;const p=canvasPoint(e.currentTarget,e.clientX,e.clientY);if(!p.inside)return;e.preventDefault();e.currentTarget.focus();e.currentTarget.setPointerCapture(e.pointerId);pointer(p.x,p.y,(e.buttons&1)|((e.buttons&4)>>1)|((e.buttons&2)<<1));}}
        onPointerMove={e=>{if(touch.onPointerMove(e))return;const p=canvasPoint(e.currentTarget,e.clientX,e.clientY);if(e.isPrimary&&(p.inside||e.buttons))pointer(p.x,p.y,(e.buttons&1)|((e.buttons&4)>>1)|((e.buttons&2)<<1),true);}}
        onPointerUp={e=>{if(touch.onPointerUp(e))return;const p=canvasPoint(e.currentTarget,e.clientX,e.clientY);if(e.isPrimary)pointer(p.x,p.y,(e.buttons&1)|((e.buttons&4)>>1)|((e.buttons&2)<<1));}}
        onPointerCancel={e=>{if(!touch.onPointerCancel(e))release();}}
        onLostPointerCapture={e=>{touch.onPointerCancel(e);}}
        onWheel={e=>{const {x,y,inside}=canvasPoint(e.currentTarget,e.clientX,e.clientY);if(!inside)return;flushMove();const mask=lastPointer.current.mask; if(e.deltaY){send(pointerEvent(x,y,mask|(e.deltaY<0?8:16)));send(pointerEvent(x,y,mask));}if(e.deltaX){send(pointerEvent(x,y,mask|(e.deltaX<0?32:64)));send(pointerEvent(x,y,mask));}}}
        onKeyDown={e=>{const k=keysym(e.key);if(k){e.preventDefault();e.stopPropagation();flushMove();pressed.current.set(e.code,k);send(keyEvent(k,true));}}}
        onKeyUp={e=>{const k=pressed.current.get(e.code);if(k){e.preventDefault();flushMove();pressed.current.delete(e.code);send(keyEvent(k,false));}}}
        onBlur={release}
      />
      <div ref={touch.cursor} className="pointer-events-none absolute left-0 top-0 z-10" style={{display:"none"}}><MousePointer2 size={22} fill="white" stroke="black" strokeWidth={1.5}/></div>
    </div>
  </div>;
}
