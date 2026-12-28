import { useEffect, useRef, useState } from "react";
import type { RefObject, PointerEvent } from "react";
import { canvasPoint } from "../lib/rdpInput";
import { clampViewport, defaultViewport, offsetTouchPoint, pinchPoints, touchMoved, zoomViewport, type Point, type Viewport, type ViewSize } from "../lib/remoteViewport";

type RemotePoint=ReturnType<typeof canvasPoint>;
type Gesture="idle"|"pending"|"move"|"drag"|"long"|"pinch"|"suppressed";
type Options={ canvas:RefObject<HTMLCanvasElement|null>; active:boolean; connected:boolean; drag:boolean;
  move:(point:RemotePoint)=>void; button:(point:RemotePoint,button:0|2,down:boolean)=>void; };

export function useRemoteTouch(options:Options) {
  const {canvas,active,connected}=options;
  const callbacks=useRef(options);callbacks.current=options;
  const [view,setView]=useState<Viewport>(defaultViewport);
  const current=useRef<Viewport>(defaultViewport);
  const cursor=useRef<HTMLDivElement>(null);
  const fingers=useRef(new Map<number,Point>());
  const mode=useRef<Gesture>("idle");
  const start=useRef<Point>({x:0,y:0});
  const startedInside=useRef(false);
  const last=useRef<RemotePoint>({x:0,y:0,inside:false});
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const pinch=useRef<{view:Viewport;center:Point;distance:number}|null>(null);
  const size=():ViewSize|null=>{
    const c=canvas.current,p=c?.parentElement;
    if(!c||!p)return null;
    return {width:p.clientWidth,height:p.clientHeight,desktopWidth:c.width,desktopHeight:c.height};
  };
  function update(next:Viewport) {
    const s=size();
    current.current=s?clampViewport(next,s):defaultViewport;
    setView(current.current);
  }
  function hideCursor(){if(cursor.current)cursor.current.style.display="none";}
  function clearTimer(){if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}}
  function cancel(){
    clearTimer();
    if(mode.current==="drag")callbacks.current.button(last.current,0,false);
    fingers.current.clear();mode.current="idle";pinch.current=null;hideCursor();
  }
  function showCursor(point:Point){
    const rect=canvas.current?.parentElement?.getBoundingClientRect();
    const el=cursor.current;
    if(!rect||!el)return;
    el.style.transform=`translate(${point.x-rect.left}px,${point.y-rect.top}px)`;
    el.style.display="block";
  }
  function emitMove(point:Point,force=false){
    const c=canvas.current;if(!c)return;
    const fingerInside=canvasPoint(c,point.x,point.y).inside;
    const rect=c.getBoundingClientRect();
    const cursorPoint=offsetTouchPoint(point,rect,c.width,c.height);
    const p=canvasPoint(c,cursorPoint.x,cursorPoint.y);
    if((fingerInside&&p.inside)||force){last.current=p;callbacks.current.move(p);if(p.inside)showCursor(cursorPoint);else hideCursor();}
    else hideCursor();
    return {...p,inside:fingerInside&&p.inside};
  }
  function beginPinch(){
    clearTimer();
    if(mode.current==="drag")callbacks.current.button(last.current,0,false);
    hideCursor();
    const [a,b]=Array.from(fingers.current.values());
    if(!a||!b)return;
    const p=pinchPoints(a,b);
    pinch.current={...p,view:{...current.current}};mode.current="pinch";
  }
  function onPointerDown(e:PointerEvent<HTMLCanvasElement>):boolean {
    if(e.pointerType!=="touch")return false;
    e.preventDefault();
    if(!callbacks.current.active||!callbacks.current.connected)return true;
    const point={x:e.clientX,y:e.clientY};
    e.currentTarget.focus({preventScroll:true});
    e.currentTarget.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId,point);
    if(fingers.current.size>=2){beginPinch();return true;}
    start.current=point;mode.current="pending";
    const p=emitMove(point);
    startedInside.current=Boolean(p?.inside);
    if(p?.inside){
      timer.current=setTimeout(()=>{
        timer.current=null;
        if(mode.current!=="pending"||fingers.current.size!==1)return;
        const pos=last.current;
        if(!pos.inside)return;
        mode.current="long";callbacks.current.button(pos,2,true);callbacks.current.button(pos,2,false);
      },500);
    }
    return true;
  }
  function onPointerMove(e:PointerEvent<HTMLCanvasElement>):boolean {
    if(e.pointerType!=="touch")return false;
    if(!fingers.current.has(e.pointerId))return true;
    const point={x:e.clientX,y:e.clientY};
    fingers.current.set(e.pointerId,point);
    if(mode.current==="pinch"){
      const [a,b]=Array.from(fingers.current.values());
      const rect=canvas.current?.parentElement?.getBoundingClientRect();
      const p=pinch.current,s=size();
      if(a&&b&&rect&&p&&s){
        const now=pinchPoints(a,b),cx=rect.left+rect.width/2,cy=rect.top+rect.height/2;
        update(zoomViewport(p.view,s,now.distance/p.distance,{x:p.center.x-cx,y:p.center.y-cy},{x:now.center.x-cx,y:now.center.y-cy}));
      }
    }else if(mode.current!=="suppressed"){
      if(mode.current==="pending"&&touchMoved(start.current,point)){
        clearTimer();
        if(callbacks.current.drag&&startedInside.current){callbacks.current.button(last.current,0,true);mode.current="drag";}
        else mode.current="move";
      }
      emitMove(point,mode.current==="drag");
    }
    return true;
  }
  function finish(e:PointerEvent<HTMLCanvasElement>,aborted=false):boolean {
    if(e.pointerType!=="touch")return false;
    if(!fingers.current.has(e.pointerId))return true;
    clearTimer();
    if(mode.current==="pending"&&!aborted){
      const p=emitMove({x:e.clientX,y:e.clientY});
      if(startedInside.current&&p?.inside&&!touchMoved(start.current,{x:e.clientX,y:e.clientY})){callbacks.current.button(p,0,true);callbacks.current.button(p,0,false);}
    }else if(mode.current==="drag"){
      if(!aborted)emitMove({x:e.clientX,y:e.clientY},true);
      callbacks.current.button(last.current,0,false);
    }
    fingers.current.delete(e.pointerId);
    if(fingers.current.size>=2)beginPinch();
    else if(fingers.current.size) {mode.current="suppressed";pinch.current=null;}
    else {mode.current="idle";pinch.current=null;}
    if(aborted)hideCursor();
    return true;
  }
  function zoomBy(factor:number){
    const s=size();if(!s)return;
    hideCursor();update(zoomViewport(current.current,s,factor,{x:0,y:0}));
  }
  function reset(){hideCursor();update(defaultViewport);}
  useEffect(()=>{
    const parent=canvas.current?.parentElement;
    if(!parent||typeof ResizeObserver==="undefined")return;
    const observer=new ResizeObserver(()=>{cancel();update(current.current);});
    observer.observe(parent);
    return ()=>{observer.disconnect();cancel();};
  },[canvas]);
  useEffect(()=>{if(!active||!connected)cancel();if(!connected)reset();},[active,connected]);
  return {cursor,zoom:view.zoom,zoomBy,reset,cancel,
    style:{touchAction:"none" as const,transform:`translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,transformOrigin:"center center"},
    onPointerDown,onPointerMove,onPointerUp:(e:PointerEvent<HTMLCanvasElement>)=>finish(e),onPointerCancel:(e:PointerEvent<HTMLCanvasElement>)=>finish(e,true)};
}
