import {test,expect} from "bun:test";
import {clampViewport,defaultViewport,offsetTouchPoint,pinchPoints,touchMoved,zoomViewport,touchCursorOffset} from "./remoteViewport";
const size={width:400,height:800,desktopWidth:1600,desktopHeight:900};
test("fit desktop and clamp pan to actual image bounds",()=>{
  expect(clampViewport({zoom:1,x:1000,y:-1000},size)).toEqual(defaultViewport);
  expect(clampViewport({zoom:2,x:1000,y:-1000},size)).toEqual({zoom:2,x:200,y:0});
  expect(clampViewport({zoom:5,x:-2000,y:2000},size)).toEqual({zoom:5,x:-800,y:162.5});
});
test("pinch anchor stays under fingers and pan follows midpoint",()=>{
  const wide={width:800,height:450,desktopWidth:1600,desktopHeight:900};
  const before={zoom:2,x:20,y:-10};
  const after=zoomViewport(before,wide,1.5,{x:100,y:50},{x:120,y:70});
  expect(after).toEqual({zoom:3,x:0,y:-20});
  expect(zoomViewport(after,wide,0.01,{x:0,y:0})).toEqual(defaultViewport);
});
test("two fingers and tap movement thresholds",()=>{
  expect(pinchPoints({x:0,y:10},{x:30,y:50})).toEqual({center:{x:15,y:30},distance:50});
  expect(touchMoved({x:0,y:0},{x:3,y:4})).toBe(false);
  expect(touchMoved({x:0,y:0},{x:10,y:0})).toBe(true);
});

test("touch cursor stays above and beside finger without leaving desktop image",()=>{
  const rect={left:0,top:0,width:400,height:800};
  expect(offsetTouchPoint({x:180,y:300},rect,400,800)).toEqual({x:208,y:248});
  expect(offsetTouchPoint({x:0,y:0},rect,400,800)).toEqual({x:28,y:0});
  expect(offsetTouchPoint({x:399,y:799},rect,400,800)).toEqual({x:399,y:747});
  expect(touchCursorOffset).toEqual({x:28,y:-52});
});
test("touch cursor offset respects letterboxed desktop image",()=>{
  const rect={left:0,top:0,width:400,height:800};
  expect(offsetTouchPoint({x:200,y:5},rect,1600,900)).toEqual({x:228,y:287.5});
});
