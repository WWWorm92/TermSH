import { useEffect, useRef } from "react";
import type { MouseEvent, PointerEvent } from "react";

export function useLongPressMenu(open: (event: MouseEvent) => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef({x:0,y:0});
  const suppressed = useRef(false);
  const cancel = () => { if (timer.current !== null) clearTimeout(timer.current); timer.current = null; };
  useEffect(() => cancel, []);
  return {
    handlers: {
      onPointerDown: (e: PointerEvent) => {
        cancel(); suppressed.current = false;
        if (e.pointerType !== "touch" || !e.isPrimary || (e.target as HTMLElement).closest("button,input,select")) return;
        start.current = {x:e.clientX,y:e.clientY};
        timer.current = setTimeout(() => { timer.current=null; suppressed.current=true; open(e); }, 500);
      },
      onPointerMove: (e: PointerEvent) => {if (Math.hypot(e.clientX-start.current.x,e.clientY-start.current.y)>12) cancel();},
      onPointerUp: cancel,
      onPointerCancel: cancel,
    },
    contextMenu: (e: MouseEvent) => {
      cancel(); e.preventDefault(); e.stopPropagation();
      if (!suppressed.current) open(e);
    },
    consumeClick: (e: MouseEvent) => {
      if (!suppressed.current) return false;
      suppressed.current=false; e.preventDefault(); e.stopPropagation(); return true;
    },
  };
}
