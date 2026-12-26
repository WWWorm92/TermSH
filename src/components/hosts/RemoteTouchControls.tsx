import { useRef } from "react";
import { useTranslation } from "react-i18next";

export const touchRemote = () => typeof navigator !== "undefined" && (navigator.maxTouchPoints > 0) && (typeof matchMedia === "undefined" || matchMedia("(pointer: coarse)").matches);
type Props = {drag:boolean; setDrag:(drag:boolean)=>void; zoom:number; zoomBy:(factor:number)=>void; resetZoom:()=>void; text:(value:string)=>void; specialKey:(key:string)=>void; scroll:(up:boolean)=>void};
export function RemoteTouchControls({drag,setDrag,zoom,zoomBy,resetZoom,text,specialKey,scroll}:Props) {
  const {t}=useTranslation();
  const input=useRef<HTMLInputElement>(null);
  const composing=useRef(false);
  const sentinel="\u200b";
  const sendInput=()=> {
    const field=input.current;
    if(!field)return;
    const value=field.value.replaceAll(sentinel,"");
    if(value)text(value); else if(!field.value)specialKey("Backspace");
    field.value=sentinel;field.setSelectionRange(1,1);
  };
  const button="min-h-10 shrink-0 rounded-md border border-[var(--border)] bg-[var(--surface-container)] px-2 text-xs";
  return <div className="relative flex shrink-0 flex-nowrap items-center gap-1 overflow-x-auto">
    <button className={button} onClick={()=>{input.current?.focus();input.current?.setSelectionRange(1,1);}}>{t("hosts.remote.keyboard")}</button>
    <input ref={input} defaultValue={sentinel} aria-label={t("hosts.remote.keyboard")} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} inputMode="text" className="absolute h-px w-px opacity-0" onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;sendInput();}} onChange={()=>{if(!composing.current)sendInput();}} onKeyDown={e=>{if(!composing.current&&["Enter","Tab","Escape"].includes(e.key)){e.preventDefault();specialKey(e.key);}}}/>
    <button className={button+(drag?" text-[var(--primary)] border-[var(--primary)]":"")} aria-pressed={drag} onClick={()=>setDrag(!drag)}>{t("hosts.remote.dragMode")}</button>
    <button className={button+" disabled:opacity-40"} disabled={zoom<=1} onClick={()=>zoomBy(1/1.35)} aria-label={t("hosts.remote.zoomOut")}>−</button>
    <button className={button} onClick={resetZoom} aria-label={t("hosts.remote.resetZoom")}>{Math.round(zoom*100)}%</button>
    <button className={button+" disabled:opacity-40"} disabled={zoom>=5} onClick={()=>zoomBy(1.35)} aria-label={t("hosts.remote.zoomIn")}>+</button>
    {["Escape","Tab","Enter","Backspace","ArrowLeft","ArrowUp","ArrowDown","ArrowRight"].map(k=><button key={k} className={button} onClick={()=>specialKey(k)}>{({Escape:"Esc",Backspace:"⌫",ArrowLeft:"←",ArrowUp:"↑",ArrowDown:"↓",ArrowRight:"→"} as Record<string,string>)[k]||k}</button>)}
    <button className={button} onClick={()=>scroll(true)} aria-label={t("hosts.remote.scrollUp")}>⇡</button>
    <button className={button} onClick={()=>scroll(false)} aria-label={t("hosts.remote.scrollDown")}>⇣</button>
  </div>;
}
