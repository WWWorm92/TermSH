import { useRef } from "react";
import { useTranslation } from "react-i18next";

export const touchRemote = () => typeof navigator !== "undefined" && (navigator.maxTouchPoints > 0) && (typeof matchMedia === "undefined" || matchMedia("(pointer: coarse)").matches);
type Props = {right: boolean; setRight: (right:boolean)=>void; text: (value:string)=>void; key: (key:string)=>void; scroll: (up:boolean)=>void};
// 'key' is reserved by React, so the callback is named specialKey.
export function RemoteTouchControls({right,setRight,text,specialKey,scroll}:Omit<Props,"key">&{specialKey:(key:string)=>void}) {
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
  return <div className="flex shrink-0 flex-wrap gap-1">
    <button className={button} onClick={()=>{input.current?.focus();input.current?.setSelectionRange(1,1);}}>{t("hosts.remote.keyboard")}</button>
    <input ref={input} defaultValue={sentinel} aria-label={t("hosts.remote.keyboard")} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} inputMode="text" className="absolute h-px w-px opacity-0" onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;sendInput();}} onChange={()=>{if(!composing.current)sendInput();}} onKeyDown={e=>{if(!composing.current&&["Enter","Tab","Escape"].includes(e.key)){e.preventDefault();specialKey(e.key);}}}/>
    <button className={button+(right?" text-[var(--primary)]":"")} aria-pressed={right} onClick={()=>setRight(!right)}>{t(right?"hosts.remote.rightClick":"hosts.remote.leftClick")}</button>
    {["Escape","Tab","Enter","Backspace","ArrowLeft","ArrowUp","ArrowDown","ArrowRight"].map(k=><button key={k} className={button} onClick={()=>specialKey(k)}>{({Escape:"Esc",Backspace:"⌫",ArrowLeft:"←",ArrowUp:"↑",ArrowDown:"↓",ArrowRight:"→"} as Record<string,string>)[k]||k}</button>)}
    <button className={button} onClick={()=>scroll(true)} aria-label={t("hosts.remote.scrollUp")}>⇡</button>
    <button className={button} onClick={()=>scroll(false)} aria-label={t("hosts.remote.scrollDown")}>⇣</button>
  </div>;
}
