import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Keyboard, MoreHorizontal, Mouse, Plus, Minus, RotateCcw } from "lucide-react";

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
  rightClick?:()=>void;
  onKeyboardOpenChange?:(open:boolean)=>void;
};

export function RemoteTouchControls({drag,setDrag,zoom,zoomBy,resetZoom,text,specialKey,scroll,rightClick,onKeyboardOpenChange}:Props) {
  const {t}=useTranslation();
  const input=useRef<HTMLInputElement>(null);
  const composing=useRef(false);
  const [more,setMore]=useState(false);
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
  const button="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-medium active:scale-[0.97] transition-transform";
  const neutral=button+" border-[var(--border)] bg-[var(--surface-container)] text-[var(--text-primary)]";
  const active=button+" border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--primary)]";
  useEffect(()=>{onKeyboardOpenChange?.(keyboardOpen);},[keyboardOpen,onKeyboardOpenChange]);
  const toggleKeyboard=()=>{
    const field=input.current;
    if(!field)return;
    if(document.activeElement===field){field.blur();setKeyboardOpen(false);}
    else {field.focus();field.setSelectionRange(1,1);setKeyboardOpen(true);}
  };
  return <section className="relative z-20 flex shrink-0 flex-col gap-1.5 border-y border-[var(--border)] bg-[var(--surface)] px-1 py-1.5 sm:rounded-lg sm:border">
    <div className="flex min-w-0 items-center gap-1 overflow-x-auto overscroll-x-contain">
      <button type="button" className={keyboardOpen?active:neutral} onClick={toggleKeyboard} aria-pressed={keyboardOpen} title={t("hosts.remote.keyboard")}>
        <Keyboard size={16}/><span className="hidden sm:inline">{t("hosts.remote.keyboard")}</span>
      </button>
      <button type="button" className={drag?active:neutral} onClick={()=>setDrag(!drag)} aria-pressed={drag} title={t("hosts.remote.dragMode")}>
        <Mouse size={16}/><span className="hidden sm:inline">{t("hosts.remote.dragMode")}</span>
      </button>
      <button type="button" className={neutral} onClick={rightClick} disabled={!rightClick} title={t("hosts.remote.rightClick")} aria-label={t("hosts.remote.rightClick")}>
        <Mouse size={16}/><span className="hidden sm:inline">{t("hosts.remote.rightClick")}</span><span className="sm:hidden">R</span>
      </button>
      <span className="mx-0.5 h-7 w-px shrink-0 bg-[var(--border)]"/>
      <button type="button" className={neutral+" !min-w-10 !px-2"} disabled={zoom<=1} onClick={()=>zoomBy(1/1.25)} aria-label={t("hosts.remote.zoomOut")} title={t("hosts.remote.zoomOut")}><Minus size={16}/></button>
      <button type="button" className={neutral+" !px-2 tabular-nums"} onClick={resetZoom} aria-label={t("hosts.remote.resetZoom")} title={t("hosts.remote.resetZoom")}>{Math.round(zoom*100)}%</button>
      <button type="button" className={neutral+" !min-w-10 !px-2"} disabled={zoom>=5} onClick={()=>zoomBy(1.25)} aria-label={t("hosts.remote.zoomIn")} title={t("hosts.remote.zoomIn")}><Plus size={16}/></button>
      <button type="button" className={more?active:neutral+" !min-w-10 !px-2"} onClick={()=>setMore(v=>!v)} aria-expanded={more} aria-label={t("hosts.remote.moreControls")} title={t("hosts.remote.moreControls")}><MoreHorizontal size={19}/></button>
    </div>
    {more && <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] pt-1.5">
      {["Escape","Tab","Enter","Backspace","Home","End","PageUp","PageDown"].map(k=><button type="button" key={k} className={neutral+" !min-h-10 !px-3"} onClick={()=>specialKey(k)}>{({Escape:"Esc",Backspace:"⌫",PageUp:"PgUp",PageDown:"PgDn"} as Record<string,string>)[k]||k}</button>)}
      <span className="mx-0.5 h-7 w-px bg-[var(--border)]"/>
      <button type="button" className={neutral+" !min-h-10 !px-3"} onClick={()=>specialKey("ArrowLeft")} aria-label="Left"><ArrowLeft size={17}/></button>
      <button type="button" className={neutral+" !min-h-10 !px-3"} onClick={()=>specialKey("ArrowUp")} aria-label="Up"><ArrowUp size={17}/></button>
      <button type="button" className={neutral+" !min-h-10 !px-3"} onClick={()=>specialKey("ArrowDown")} aria-label="Down"><ArrowDown size={17}/></button>
      <button type="button" className={neutral+" !min-h-10 !px-3"} onClick={()=>specialKey("ArrowRight")} aria-label="Right"><ArrowRight size={17}/></button>
      <span className="mx-0.5 h-7 w-px bg-[var(--border)]"/>
      <button type="button" className={neutral+" !min-h-10 !px-3"} onClick={()=>scroll(true)}>{t("hosts.remote.scrollUp")}</button>
      <button type="button" className={neutral+" !min-h-10 !px-3"} onClick={()=>scroll(false)}>{t("hosts.remote.scrollDown")}</button>
      <button type="button" className={neutral+" !min-h-10 !px-3"} onClick={resetZoom}><RotateCcw size={15}/>{t("hosts.remote.resetZoom")}</button>
    </div>}
    <input ref={input} defaultValue={sentinel} aria-label={t("hosts.remote.keyboard")} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} inputMode="text" enterKeyHint="done" className="pointer-events-none fixed bottom-0 left-0 h-px w-px opacity-[0.01]" onFocus={()=>setKeyboardOpen(true)} onBlur={()=>setKeyboardOpen(false)} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;sendInput();}} onChange={()=>{if(!composing.current)sendInput();}} onKeyDown={e=>{if(!composing.current&&["Enter","Tab","Escape"].includes(e.key)){e.preventDefault();specialKey(e.key);}}}/>
  </section>;
}
