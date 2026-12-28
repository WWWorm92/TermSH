import { ConnectionProgress, type ConnectionLog } from "../terminal/ConnectionProgress";
import { MousePointer2, Maximize2, Minimize2, X } from "lucide-react";
import { useRemoteTouch } from "../../hooks/useRemoteTouch";
import { RemoteTouchControls, touchRemote } from "./RemoteTouchControls";
import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { useTranslation } from "react-i18next";
import { api, type RdpInputEvent } from "../../lib/api";
import { decodeRdpFrame } from "../../lib/rdpFrame";
import { canvasPoint, enqueueRdpInput, rdpKey } from "../../lib/rdpInput";
import { useHostStore } from "../../stores/useHostStore";

type Props = { address: string; port: number; hostId?: string; active?: boolean; fullscreen?: boolean; onToggleFullscreen?: () => void; onClose: () => void };
type Event = { id: string; event: string; message?: string; fingerprint?: string; step?: number };

export function RdpView({address, port, hostId, active = true, fullscreen, onToggleFullscreen, onClose}: Props) {
  const { t } = useTranslation();
  const host = useHostStore(s => s.hosts.find(h => h.id === hostId && h.address === address));
  const saved = host?.remote_desktop?.rdp;
  const profile = saved?.port === port ? saved : undefined;
  const canvas = useRef<HTMLCanvasElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [keyboardOpen,setKeyboardOpen] = useState(false);
  const [drag,setDrag]=useState(false);
  const pointer=useRef({x:0,y:0});
  const session = useRef<string | null>(null);
  const frameSequence = useRef(0);
  const [username, setUsername] = useState(profile?.username ?? "");
  const [password, setPassword] = useState("");
  const trustKey = "termsh.rdp.pin:" + JSON.stringify([address.toLowerCase(), port]);
  const [fingerprint, setFingerprint] = useState(() => localStorage.getItem(trustKey) || "");
  const [candidate, setCandidate] = useState("");
  const [remember, setRemember] = useState(true);
  const pendingCert = useRef(false);
  const [status, setStatus] = useState("Disconnected");
  const [logs, setLogs] = useState<ConnectionLog[]>([]);
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const autoEligible = Boolean(hostId && profile?.credential_id && profile.username);
  const autoAttempted = useRef(false);
  const [showForm, setShowForm] = useState(!autoEligible);
  const [connected, setConnected] = useState(false);
  const [manualForm,setManualForm]=useState(false);
  const live = useRef(false);
  const mounted = useRef(false);
  const activeRef = useRef(active);
  activeRef.current = active;
  const queue = useRef<RdpInputEvent[]>([]);
  const sending = useRef(false);
  const raf = useRef(0);
  const pressed = useRef(new Map<string, RdpInputEvent>());
  function schedule() {
    if (raf.current || sending.current || !live.current || !queue.current.length) return;
    raf.current = requestAnimationFrame(() => { raf.current = 0; void flush(); });
  }
  async function flush() {
    const id = session.current;
    if (!id || !live.current || sending.current) return;
    sending.current = true;
    try {
      await api.sendRdpInput(id, queue.current.splice(0,128));
    } catch (error) {
      if (session.current === id && mounted.current) {
        live.current = false; queue.current = []; setStatus(String(error)); setConnected(false);
        void api.closeRdp(id).catch(() => {});
      }
    } finally { sending.current = false; schedule(); }
  }
  function send(event: RdpInputEvent) {
    if (!live.current) return;
    enqueueRdpInput(queue.current,event);
    schedule();
  }
  function release() { pressed.current.clear(); send({kind:"release_all"}); }
  function clickButton(button:0|2) { const p=pointer.current; send({kind:"button",x:p.x,y:p.y,button,down:true}); send({kind:"button",x:p.x,y:p.y,button,down:false}); }
  function sendCtrlAltDel() { release(); for (const scan of [0x1d,0x38,0xe053]) send({kind:"key",scan,down:true}); for (const scan of [0xe053,0x38,0x1d]) send({kind:"key",scan,down:false}); canvas.current?.focus(); }
  useEffect(() => {
    const element = root.current;
    const viewport = window.visualViewport;
    if (!element) return;
    const update = () => {
      if (keyboardOpen) element.style.maxHeight = `${Math.max(240, viewport?.height ?? window.innerHeight)}px`;
      else element.style.removeProperty("max-height");
    };
    update();
    viewport?.addEventListener("resize", update);
    window.addEventListener("resize", update);
    return () => { viewport?.removeEventListener("resize", update); window.removeEventListener("resize", update); element.style.removeProperty("max-height"); };
  }, [keyboardOpen]);

  useEffect(() => { if (!active) { release(); canvas.current?.blur(); } else if (connected) canvas.current?.focus(); if(connected)send({kind:"rendering",enabled:active}); }, [active, connected, fullscreen]);

  useEffect(() => {
    let disposed = false; mounted.current = true;
    const subscription = listen<Event>("rdp-event", ({payload:e}) => {
      if (disposed || e.id !== session.current) return;
      if (e.event === "progress" && e.step && e.message) { setStep(e.step); setLogs(previous => [...previous, {timestamp:new Date().toISOString(),step:e.step!,message:e.message!,isError:false}]); }
      if (e.event === "connected") { setStep(5); setBusy(false); live.current = true; setConnected(true); setStatus("Connected"); setPassword(""); if (activeRef.current) canvas.current?.focus(); }
      if (e.event === "certificate" && e.fingerprint && /^[a-f0-9]{64}$/.test(e.fingerprint)) {
        pendingCert.current = true;
        setCandidate(e.fingerprint);
        setStatus("Certificate confirmation required");
      }
      if (e.event === "error" && !pendingCert.current) { setStatus(e.message || "Connection failed"); setLogs(previous => [...previous,{timestamp:new Date().toISOString(),step:e.step ?? 1,message:e.message || "Connection failed",isError:true}]); }
      if (e.event === "closed") { session.current = null; live.current = false; queue.current = []; pressed.current.clear(); setConnected(false); setBusy(false); setShowForm(!pendingCert.current); setStatus(s => s === "Connected" ? "Disconnected" : s); }
    });
    void subscription.then(() => { if (!disposed) setReady(true); }).catch(e => { if (!disposed) {setStatus(String(e)); setShowForm(true);} });
    return () => { disposed = true; mounted.current = false; live.current = false; cancelAnimationFrame(raf.current); raf.current=0; queue.current=[]; pressed.current.clear(); void subscription.then(fn => fn()).catch(()=>{}); if (session.current) void api.closeRdp(session.current).catch(()=>{}); session.current=null; };
  }, []);
  useEffect(() => {
    if (!active || !connected) return;
    let disposed = false;
    let drawRaf = 0;
    let lastPull = 0;
    const id = session.current;
    const tick = (now: number) => {
      if (disposed || !id || session.current !== id) return;
      if (now - lastPull < 30) { drawRaf = requestAnimationFrame(tick); return; }
      lastPull = now;
      // At most one binary frame request is in flight. If rendering is slow,
      // the backend keeps only the newest complete snapshot.
      void api.getRdpFrame(id,frameSequence.current).then(buffer => {
        if (disposed || session.current !== id || !canvas.current) return;
        const frame = decodeRdpFrame(buffer);
        if (!frame) return;
        const c = canvas.current;
        if (c.width !== frame.width) c.width = frame.width;
        if (c.height !== frame.height) c.height = frame.height;\n        if (frameSequence.current === 0) pointer.current = {x:Math.floor(frame.width/2),y:Math.floor(frame.height/2)};
        c.getContext("2d")?.putImageData(new ImageData(frame.pixels,frame.width,frame.height),0,0);
        frameSequence.current = frame.sequence;
      }).catch(() => {
        // A pending pull can race with normal session closure.
      }).finally(() => { if (!disposed) drawRaf = requestAnimationFrame(tick); });
    };
    drawRaf = requestAnimationFrame(tick);
    return () => { disposed = true; cancelAnimationFrame(drawRaf); };
  },[active,connected]);
  async function connect(pin = fingerprint) {
    if (session.current) return;
    pendingCert.current = false; setCandidate(""); setShowForm(false); setManualForm(false);
    const id = crypto.randomUUID(); frameSequence.current=0; session.current = id; setBusy(true); setStatus("Connecting…"); setStep(1); setLogs([{timestamp:new Date().toISOString(),step:1,message:`RDP ${address}:${port}`,isError:false}]);
    try {
      const secret = password || (hostId && profile?.credential_id && profile.username === username ? await api.getRemotePassword(hostId,"rdp",address,port,username) ?? "" : "");
      if (!mounted.current || session.current !== id) return;
      if (!secret && profile?.credential_id && profile.username === username) throw new Error(t("hosts.remote.savedPasswordMissing"));
      await api.openRdp(id,address,port,username,secret,pin.trim() || null);
      if (!mounted.current || session.current !== id) void api.closeRdp(id).catch(()=>{});
    }
    catch(e) { if (mounted.current && session.current === id) {session.current = null; setBusy(false); setShowForm(true); setStatus(String(e));} }
  }
  useEffect(() => {
    if (ready && active && autoEligible && !autoAttempted.current) {
      autoAttempted.current = true; void connect();
    }
  }, [ready, active, autoEligible]);
  const touch = useRemoteTouch({canvas,active,connected,drag,
    move:p=>{pointer.current=p;send({kind:"move",x:p.x,y:p.y});},
    button:(p,button,down)=>{pointer.current=p;send({kind:"button",x:p.x,y:p.y,button,down});}});
  const statusKey: Record<string,string> = {"Connected":"connected","Connecting…":"connecting","Disconnected":"disconnected","Certificate confirmation required":"certificateRequired","Certificate rejected":"certificateRejected","Connection failed":"connectionFailed"};
  const displayStatus=statusKey[status]?t("hosts.remote."+statusKey[status]):status;
  const toolbarButton="rounded-md border border-[var(--border)] bg-[var(--surface-container)] px-2.5 py-1 text-xs hover:bg-[var(--surface-high)]";
  const waiting = !busy && !connected && !candidate && (manualForm || (!autoEligible && status === "Disconnected"));
  const error = !busy && !connected && !candidate && !waiting && status !== "Disconnected" ? displayStatus : null;
  const canReconnect=showForm && autoEligible && !manualForm && !busy && !candidate;
  return <div ref={root} className="relative flex h-full min-h-0 flex-col gap-1 overflow-hidden p-1 sm:gap-2 sm:p-2">
    {(!touchRemote() || !connected) && <div className="flex min-h-9 shrink-0 items-center gap-1.5">
      <span className="min-w-0 flex-1 truncate text-xs sm:text-sm">RDP · {address}:{port}{connected ? ` · ${displayStatus}` : ""}</span>
      {connected && <button className={toolbarButton+" !min-h-9 !px-2"} onClick={sendCtrlAltDel} title="Ctrl+Alt+Del">CAD</button>}
      <button className={toolbarButton+" !min-h-9 !px-2"} onClick={onToggleFullscreen} title={t(fullscreen ? "hosts.remote.exitFullscreen" : "hosts.remote.fullscreen")} aria-label={t(fullscreen ? "hosts.remote.exitFullscreen" : "hosts.remote.fullscreen")}>{fullscreen ? <Minimize2 size={16}/> : <Maximize2 size={16}/>}<span className="hidden sm:inline">{t(fullscreen ? "hosts.remote.exitFullscreen" : "hosts.remote.fullscreen")}</span></button>
      <button className={toolbarButton+" !min-h-9 !min-w-9 !px-2"} onClick={onClose} title={t("hosts.remote.close")} aria-label={t("hosts.remote.close")}><X size={17}/><span className="hidden sm:inline">{t("hosts.remote.close")}</span></button>
    </div>}
    {connected && touchRemote() && <RemoteTouchControls drag={drag} setDrag={setDrag} zoom={touch.zoom} zoomBy={touch.zoomBy} resetZoom={touch.reset} text={value=>{for(const char of value){const codepoint=char.codePointAt(0)!;send({kind:"unicode",codepoint,down:true});send({kind:"unicode",codepoint,down:false});}}} specialKey={key=>{const down=rdpKey(key,key,true),up=rdpKey(key,key,false);if(down&&up){send(down);send(up);}}} scroll={up=>send({kind:"wheel",...pointer.current,units:up?120:-120,vertical:true})} leftClick={()=>clickButton(0)} rightClick={()=>clickButton(2)} fullscreen={!!fullscreen} onToggleFullscreen={onToggleFullscreen} onClose={onClose} sendCtrlAltDel={sendCtrlAltDel} status={displayStatus} onKeyboardOpenChange={setKeyboardOpen}/>}
    <div className="relative min-h-0 flex-1">
    {!connected && <ConnectionProgress sessionId={session.current ?? address} host={host} protocol="RDP" endpoint={{address,port}} logs={logs} currentStep={step} error={error} waiting={waiting || Boolean(candidate)} onRetry={()=>void connect()} onClose={onClose} onEditLogin={()=>{setManualForm(true);setShowForm(true);}}>
    {!busy && candidate && <div className="flex flex-col gap-2 rounded border p-3"><strong>{t(fingerprint ? "hosts.remote.certificateChanged" : "hosts.remote.certificateUnknown")}</strong><span>{t("hosts.remote.verifyFingerprint")}</span><code className="break-all">{candidate}</code><label><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/> {t("hosts.remote.rememberCertificate")}</label><div className="flex gap-3"><button onClick={()=>{setCandidate("");setPassword("");pendingCert.current=false;setShowForm(true);setStatus("Certificate rejected");}}>{t("common.cancel")}</button><button onClick={()=>{const pin=candidate;if(remember)localStorage.setItem(trustKey,pin);else localStorage.removeItem(trustKey);setFingerprint(pin);void connect(pin);}}>{t("hosts.remote.trustConnect")}</button></div></div>}
    {canReconnect && !error && <div className="flex gap-2"><button className={toolbarButton} onClick={()=>void connect()}>{t("hosts.remote.reconnect")}</button><button className={toolbarButton} onClick={()=>setManualForm(true)}>{t("hosts.remote.editLogin")}</button></div>}
    {showForm && !canReconnect && !busy && !candidate && <form className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[#161b22] p-4" onSubmit={e=>{e.preventDefault();void connect();}}>
      <input aria-label={t("hosts.remote.username")} placeholder={t("hosts.remote.username")} className="w-full rounded-lg border border-[var(--border)] bg-[#0d1117] px-3 py-2 text-sm" value={username} onChange={e=>setUsername(e.target.value)} required/>
      <input aria-label={t("hosts.remote.password")} className="rounded border border-[var(--border)] bg-[var(--surface-container)] px-2 py-1" placeholder={profile?.credential_id && profile.username === username ? t("hosts.remote.useSavedPassword") : t("hosts.remote.password")} type="password" value={password} onChange={e=>setPassword(e.target.value)}/>
      <button className="rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--on-primary)] disabled:opacity-50" disabled={!ready}>{t("hosts.remote.connect")}</button>
    </form>}
    </ConnectionProgress>}
    <div className="absolute inset-0 flex items-center justify-center overflow-hidden bg-black" style={{visibility:connected?"visible":"hidden"}}>
      <canvas ref={canvas} tabIndex={0} className="block h-full w-full object-contain outline-none" style={touch.style}
        onContextMenu={e=>e.preventDefault()}
        onPointerDown={e=>{if(touch.onPointerDown(e))return;const p=canvasPoint(e.currentTarget,e.clientX,e.clientY);if(!p.inside||!e.isPrimary)return;e.preventDefault();e.currentTarget.focus();e.currentTarget.setPointerCapture(e.pointerId);pointer.current=p;send({kind:"button",x:p.x,y:p.y,button:e.button,down:true});}}
        onPointerMove={e=>{if(touch.onPointerMove(e))return;const p=canvasPoint(e.currentTarget,e.clientX,e.clientY);if(e.isPrimary&&(p.inside||e.buttons)){pointer.current=p;send({kind:"move",x:p.x,y:p.y});}}}
        onPointerUp={e=>{if(touch.onPointerUp(e))return;const p=canvasPoint(e.currentTarget,e.clientX,e.clientY);if(e.isPrimary){pointer.current=p;send({kind:"button",x:p.x,y:p.y,button:e.button,down:false});}}}
        onPointerCancel={e=>{if(!touch.onPointerCancel(e))release();}}
        onLostPointerCapture={e=>{touch.onPointerCancel(e);}}
        onWheel={e=>{const p=canvasPoint(e.currentTarget,e.clientX,e.clientY);if(!p.inside)return;if(e.deltaY)send({kind:"wheel",x:p.x,y:p.y,units:e.deltaY<0?120:-120,vertical:true});if(e.deltaX)send({kind:"wheel",x:p.x,y:p.y,units:e.deltaX>0?120:-120,vertical:false});}}
        onKeyDown={e=>{const k=rdpKey(e.code,e.key,true);if(k){e.preventDefault();e.stopPropagation();pressed.current.set(e.code,k);send(k);}}}
        onKeyUp={e=>{const k=pressed.current.get(e.code);if(k&&(k.kind==="key"||k.kind==="unicode")){e.preventDefault();e.stopPropagation();pressed.current.delete(e.code);send({...k,down:false});}}}
        onBlur={release}
      />
      <div ref={touch.cursor} className="pointer-events-none absolute left-0 top-0 z-10" style={{display:"none"}}><MousePointer2 size={22} fill="white" stroke="black" strokeWidth={1.5}/></div>
    </div>
    </div>
  </div>;
}
