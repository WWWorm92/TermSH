import { describe, expect, test } from "bun:test";
import { decodeRdpFrame } from "./rdpFrame";
describe("RDP binary frame", () => {
  test("reads pixel data without copying", () => {
    const bytes = new Uint8Array([2,0,0,0,1,0,0,0,7,0,0,0,255,1,2,255,3,4,5,255]);
    const frame = decodeRdpFrame(bytes.buffer)!;
    expect([frame.width, frame.height]).toEqual([2,1]);
    expect(frame.sequence).toBe(7);
    expect(frame.pixels.buffer).toBe(bytes.buffer);
    expect(Array.from(frame.pixels)).toEqual([255,1,2,255,3,4,5,255]);
  });
  test("rejects empty or malformed frames", () => {
    expect(decodeRdpFrame(new ArrayBuffer(0))).toBeUndefined();
    expect(decodeRdpFrame([255,255,255,255,1,0,0,0,1,0,0,0])).toBeUndefined();
    expect(decodeRdpFrame([1,0,0,0,1,0,0,0,1,0,0,0,1])).toBeUndefined();
  });
});
