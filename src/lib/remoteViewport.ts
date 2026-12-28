export type Point = {x:number;y:number};
export type Viewport = {zoom:number;x:number;y:number};
export type ViewSize = {width:number;height:number;desktopWidth:number;desktopHeight:number};
export type ScreenRect = {left:number;top:number;width:number;height:number};
export const touchCursorOffset:Point={x:28,y:-52};

// Move the remote cursor away from the fingertip and clamp it to the visible desktop image.
export function offsetTouchPoint(finger:Point,rect:ScreenRect,desktopWidth:number,desktopHeight:number,offset:Point=touchCursorOffset):Point {
  const scale=Math.min(rect.width/desktopWidth,rect.height/desktopHeight);
  if(!Number.isFinite(scale)||scale<=0||!desktopWidth||!desktopHeight)return finger;
  const left=rect.left+(rect.width-desktopWidth*scale)/2;
  const top=rect.top+(rect.height-desktopHeight*scale)/2;
  return {
    x:Math.max(left,Math.min(left+desktopWidth*scale-1,finger.x+offset.x)),
    y:Math.max(top,Math.min(top+desktopHeight*scale-1,finger.y+offset.y)),
  };
}
export const defaultViewport:Viewport={zoom:1,x:0,y:0};
const bound=(n:number,limit:number)=>limit>0?Math.max(-limit,Math.min(limit,n)):0;

export function clampViewport(view:Viewport,size:ViewSize):Viewport {
  const zoom=Math.max(1,Math.min(5,view.zoom));
  const fit=Math.min(size.width/size.desktopWidth,size.height/size.desktopHeight);
  if(!Number.isFinite(fit)||fit<=0)return {...defaultViewport};
  const maxX=Math.max(0,(size.desktopWidth*fit*zoom-size.width)/2);
  const maxY=Math.max(0,(size.desktopHeight*fit*zoom-size.height)/2);
  return {zoom,x:bound(view.x,maxX),y:bound(view.y,maxY)};
}

// Keep the remote point under the gesture's centre stationary as scale changes.
// Points are relative to the centre of the viewport, before and after the gesture.
export function zoomViewport(view:Viewport,size:ViewSize,factor:number,from:Point,to:Point=from):Viewport {
  const zoom=Math.max(1,Math.min(5,view.zoom*factor));
  const ratio=zoom/view.zoom;
  return clampViewport({zoom,x:to.x-(from.x-view.x)*ratio,y:to.y-(from.y-view.y)*ratio},size);
}

export function pinchPoints(a:Point,b:Point) {
  return {center:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
}

export const touchMoved=(start:Point,now:Point)=>Math.hypot(start.x-now.x,start.y-now.y)>9;
