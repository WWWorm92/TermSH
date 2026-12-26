import { describe,expect,test } from "bun:test";
import { RfbBuffer } from "./rfbBuffer";
describe("RFB receive buffer",() => {
  test("fragmented large rectangle stays ordered",() => {
    const b = new RfbBuffer();
    const expected = Uint8Array.from({length: 100000},(_,i)=>i%251);
    for(let i=0;i<expected.length;i+=113) b.append(expected.subarray(i,i+113));
    expect(b.length).toBe(expected.length);
    expect(b.take(expected.length)).toEqual(expected);
    expect(b.length).toBe(0);
  });
  test("compacts unread bytes before appending",() => {
    const b = new RfbBuffer();
    b.append(new Uint8Array(4000).fill(7));
    b.take(3900);
    b.append(new Uint8Array(200).fill(9));
    expect(b.take(100)).toEqual(new Uint8Array(100).fill(7));
    expect(b.take(200)).toEqual(new Uint8Array(200).fill(9));
    expect(()=>b.take(1)).toThrow();
  });
});
