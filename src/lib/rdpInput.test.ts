import { describe, expect, test } from "bun:test";
import { desktopPoint, enqueueRdpInput, rdpKey } from "./rdpInput";
import type { RdpInputEvent } from "./api";
describe("RDP input", () => {
  test("physical and extended scan codes; Unicode fallback", () => {
    expect(rdpKey("KeyA","ф",true)).toEqual({kind:"key",scan:0x1e,down:true});
    expect(rdpKey("ArrowLeft","ArrowLeft",false)).toEqual({kind:"key",scan:0xe04b,down:false});
    expect(rdpKey("Unidentified","😀",true)).toEqual({kind:"unicode",codepoint:0x1f600,down:true});
  });
  test("letterboxed coordinate conversion", () => {
    const rect={left:0,top:0,width:1600,height:1000};
    expect(desktopPoint(rect,1280,720,800,500)).toEqual({x:640,y:360,inside:true});
    expect(desktopPoint(rect,1280,720,800,10).inside).toBe(false);
  });
  test("coalesces move without dropping button events", () => {
    const q:RdpInputEvent[]=[];
    enqueueRdpInput(q,{kind:"move",x:1,y:1});
    enqueueRdpInput(q,{kind:"move",x:2,y:2});
    enqueueRdpInput(q,{kind:"button",x:2,y:2,button:0,down:true});
    enqueueRdpInput(q,{kind:"move",x:3,y:3});
    expect(q).toHaveLength(3);
    expect(q[1].kind).toBe("button");
  });
});
