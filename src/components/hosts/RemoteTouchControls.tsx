import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Keyboard, Mouse, Plus, Minus,
  RotateCcw, SlidersHorizontal, X, Maximize2, Minimize2, Power, MousePointer2,
} from "lucide-react";

export const touchRemote = () => typeof navigator !== "undefined" && navigator.maxTouchPoints > 0 && (typeof matchMedia === "undefined" || matchMedia("(pointer: coarse)").matches);

type Props = {
  drag:boolean;
  setDrag:(drag:boolean)=>void;
  zoom:number;
  zoomBy:(factor:number)=>void;
  resetZoom:()=>void;
  text:(value:string)=>void;
  specialKey:(key:string)=>void;
  scroll:(up:boolean)=>void;
  leftClick?:()=>void;
  rightClick?:()=>void;
  fullscreen?:boolean;
  onToggleFullscreen?:()=>void;
  onClose?:()=>void;
  sendCtrlAltDel?:()=>void;
  status?:string;
  onKeyboardOpenChange?:(open:boolean)=>void;
};

export function RemoteTouchControls({
  drag,setDrag,zoom,zoomBy,resetZoom,text,specialKey,scroll,leftClick,rightClick,
  fullscreen,onToggleFullscreen,onClose,sendCtrlAltDel,status,onKeyboardOpenChange,
}:Props) {
  const {t}=useTranslation();
  const input=useRef<HTMLInputElement>(null);
  const composing=useRef(false);
  const [open,setOpen]=useState(false);
  const [keyboardOpen,setKeyboardOpen]=useState(false);
  const sentinel="\u200b";
  const sendInput=()=> {
    const field=input.current;
    if(!field)return;
    const value=field.value.replaceAll(sentinel,"");
    if(value)text(value); else if(!field.value)specialKey("Backspace");
    field.value=sentinel;
    field.setSelectionRange(1,1);
  };
  const button="flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold active:scale-[0.98] transition-transform";
  const neutral=button+" border-[var(--border)] bg-[var(--surface-container)] text-[var(--text-primary)]";
  const selected=button+" border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--primary)]";
  const keyButton="flex min-h-11 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-container)] px-2 text-xs font-medium text-[var(--text-primary)] active:bg-[var(--primary)]/20";
  useEffect(()=>{onKeyboardOpenChange?.(keyboardOpen);},[keyboardOpen,onKeyboardOpenChange]);
  const toggleKeyboard=()=>{
    const field=input.current;
    if(!field)return;
    if(document.activeElement===field){field.blur();setKeyboardOpen(false);}
    else {field.focus();field.setSelectionRange(1,1);setKeyboardOpen(true);setOpen(false);}
  };
  const runAction=(action?:()=>void)=>{action?.();setOpen(false);};
  return <div className="pointer-events-none absolute inset-0 z-40">
    {open && <div className="pointer-events-auto absolute inset-0 bg-black/10" onPointerDown={e=>{if(e.target===e.currentTarget)setOpen(false);}}/>}
    {open && <section className="pointer-events-auto absolute bottom-[calc(5rem+env(safe-area-inset-bottom))] right-3 flex max-h-[min(72dvh,560px)] w-[min(360px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl backdrop-blur-xl">
      <header className="flex shrink-0 items-center justify-between border-b border-[var(--border)] px-3 py-2.5">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-[var(--text-primary)]">{t("hosts.remote.controlPanel")}</div>
          {status && <div className="mt-0.5 truncate text-[10px] text-[var(--text-muted)]">{status}</div>}
        </div>
        <button type="button" className="ml-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--surface-high)]" onClick={()=>setOpen(false)} aria-label={t("hosts.remote.close")}><X size={18}/></button>
      </header>
      <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain p-3">
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={keyboardOpen?selected:neutral} onClick={toggleKeyboard}><Keyboard size={17}/><span>{t("hosts.remote.keyboard")}</span></button>
          <button type="button" className={drag?selected:neutral} onClick={()=>setDrag(!drag)} aria-pressed={drag}><Mouse size={17}/><span>{t("hosts.remote.dragMode")}</span></button>
          <button type="button" className={neutral} onClick={()=>runAction(leftClick)} disabled={!leftClick}><MousePointer2 size={17}/><span>{t("hosts.remote.leftClick")}</span></button>
          <button type="button" className={neutral} onClick={()=>runAction(rightClick)} disabled={!rightClick}><MousePointer2 size={17}/><span>{t("hosts.remote.rightClick")}</span></button>
        </div>
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-low)] p-2">
          <span className="pl-1 text-xs font-medium text-[var(--text-secondary)]">{t("hosts.remote.zoom")}</span>
          <div className="flex items-center gap-1.5">
            <button type="button" className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-container)] disabled:opacity-40" disabled={zoom<=1} onClick={()=>zoomBy(1/1.25)} aria-label={t("hosts.remote.zoomOut")}><Minus size={17}/></button>
            <button type="button" className="min-w-14 rounded-lg px-1 py-2 text-center text-xs font-semibold tabular-nums" onClick={resetZoom} aria-label={t("hosts.remote.resetZoom")}>{Math.round(zoom*100)}%</button>
            <button type="button" className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-container)] disabled:opacity-40" disabled={zoom>=5} onClick={()=>zoomBy(1.25)} aria-label={t("hosts.remote.zoomIn")}><Plus size={17}/></button>
            <button type="button" className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-container)]" onClick={resetZoom} aria-label={t("hosts.remote.resetZoom")}><RotateCcw size={16}/></button>
          </div>
        </div>
        <div>
          <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">{t("hosts.remote.keys")}</div>
          <div className="grid grid-cols-4 gap-1.5">
            {["Escape","Tab","Enter","Backspace","Home","End","PageUp","PageDown","ArrowLeft","ArrowUp","ArrowDown","ArrowRight"].map(k=><button type="button" key={k} className={keyButton} onClick={()=>specialKey(k)}>{({Escape:"Esc",Backspace:"⌫",PageUp:"PgUp",PageDown:"PgDn",ArrowLeft:"←",ArrowUp:"↑",ArrowDown:"↓",ArrowRight:"→"} as Record<string,string>)[k]||k}</button>)}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={neutral} onClick={()=>scroll(true)}><ArrowUp size={16}/>{t("hosts.remote.scrollUp")}</button>
          <button type="button" className={neutral} onClick={()=>scroll(false)}><ArrowDown size={16}/>{t("hosts.remote.scrollDown")}</button>
        </div>
        {sendCtrlAltDel && <button type="button" className={neutral+" w-full"} onClick={()=>runAction(sendCtrlAltDel)}>Ctrl + Alt + Del</button>}
        <div className="grid grid-cols-2 gap-2 border-t border-[var(--border)] pt-3">
          {onToggleFullscreen && <button type="button" className={neutral} onClick={()=>runAction(onToggleFullscreen)}>{fullscreen?<Minimize2 size={16}/>:<Maximize2 size={16}/>}<span>{t(fullscreen?"hosts.remote.exitFullscreen":"hosts.remote.fullscreen")}</span></button>}
          {onClose && <button type="button" className={neutral+" !border-[var(--danger)]/40 !text-[var(--danger)]"} onClick={()=>runAction(onClose)}><Power size={16}/><span>{t("hosts.remote.close")}</span></button>}
        </div>
      </div>
    </section>}
    <button type="button" className="pointer-events-auto absolute bottom-[max(12px,env(safe-area-inset-bottom))] right-3 flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-[var(--surface-high)]/95 text-[var(--text-primary)] shadow-xl backdrop-blur-md active:scale-95" onClick={()=>setOpen(v=>!v)} aria-label={t("hosts.remote.openControls")} aria-expanded={open} title={t("hosts.remote.openControls")}>
      {open?<X size={21}/>:<SlidersHorizontal size={21}/>}
      <span className="absolute -left-1 -top-1 h-2.5 w-2.5 rounded-full border border-[var(--surface)] bg-[var(--primary)]"/>
    </button>
    <input ref={input} defaultValue={sentinel} aria-label={t("hosts.remote.keyboard")} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} inputMode="text" enterKeyHint="done" className="pointer-events-none fixed bottom-0 left-0 h-px w-px opacity-[0.01]" onFocus={()=>setKeyboardOpen(true)} onBlur={()=>setKeyboardOpen(false)} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;sendInput();}} onChange={()=>{if(!composing.current)sendInput();}} onKeyDown={e=>{if(!composing.current&&["Enter","Tab","Escape"].includes(e.key)){e.preventDefault();specialKey(e.key);}}}/>
  </div>;
}
