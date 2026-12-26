import { test,expect } from "bun:test";
import { RfbClient } from "./rfbClient";

test("VNC requests stop while hidden and resume with the first full frame", async () => {
  const sent: Uint8Array[]=[];
  const errors: string[]=[];
  const rectangles: number[][]=[];
  const client=new RfbClient({send:b=>sent.push(b.slice()),resize:()=>{},rectangle:(_x,_y,_w,_h,p)=>rectangles.push(Array.from(p)),error:e=>errors.push(e),ready:()=>{},authenticate:async()=>new Uint8Array(16)});
  client.setActive(false);
  client.feed(new TextEncoder().encode("RFB 003.008\n"));
  client.feed(Uint8Array.of(1,2));
  client.feed(new Uint8Array(16));
  await Promise.resolve();
  client.feed(new Uint8Array(4));
  const init=new Uint8Array(24);
  new DataView(init.buffer).setUint16(0,1);new DataView(init.buffer).setUint16(2,1);
  client.feed(init);
  expect(sent.map(x=>x[0])).not.toContain(3);
  client.setActive(true);
  expect(sent.at(-1)?.[0]).toBe(3);
  expect(sent.at(-1)?.[1]).toBe(0);
  client.setActive(false);
  const update=new Uint8Array(20);
  const v=new DataView(update.buffer);v.setUint16(2,1);v.setUint16(8,1);v.setUint16(10,1);
  update.set([3,2,1,0],16);
  for(const byte of update)client.feed(Uint8Array.of(byte));
  expect(rectangles).toEqual([[1,2,3,255]]);
  const count=sent.length;
  client.setActive(true);
  expect(sent.length).toBe(count+1);expect(sent.at(-1)?.[1]).toBe(1);
  expect(errors).toEqual([]);
});

test("VNC CopyRect supports fragmented packets", async () => {
  const copies:number[][]=[], errors:string[]=[];
  const client=new RfbClient({send:()=>{},resize:()=>{},rectangle:()=>{},copyRect:(...args)=>copies.push(args),error:e=>errors.push(e),ready:()=>{},authenticate:async()=>new Uint8Array(16)});
  client.feed(new TextEncoder().encode("RFB 003.008\n"));
  client.feed(Uint8Array.of(1,2));client.feed(new Uint8Array(16));await Promise.resolve();client.feed(new Uint8Array(4));
  const init=new Uint8Array(24);const iv=new DataView(init.buffer);iv.setUint16(0,100);iv.setUint16(2,100);client.feed(init);
  const update=new Uint8Array(20);const v=new DataView(update.buffer);v.setUint16(2,1);v.setUint16(4,20);v.setUint16(6,25);v.setUint16(8,10);v.setUint16(10,12);v.setInt32(12,1);v.setUint16(16,3);v.setUint16(18,4);
  for(const byte of update)client.feed(Uint8Array.of(byte));
  expect(copies).toEqual([[20,25,10,12,3,4]]);expect(errors).toEqual([]);
});
