// RFB 3.x client messages, network byte order.
export function pixelFormat(): Uint8Array {
  return Uint8Array.of(0,0,0,0,32,24,0,1,0,255,0,255,0,255,16,8,0,0,0,0);
}
export function encodings(copyRect = false): Uint8Array {
  // Prefer CopyRect for window moves and scrolling when supported.
  const b = new Uint8Array(copyRect ? 16 : 12);
  const v = new DataView(b.buffer);
  b[0] = 2;
  v.setUint16(2, copyRect ? 3 : 2);
  if (copyRect) { v.setInt32(4, 1); v.setInt32(8, 0); v.setInt32(12, -223); }
  else { v.setInt32(4, 0); v.setInt32(8, -223); }
  return b;
}
export function framebufferRequest(width: number, height: number, incremental: boolean): Uint8Array {
  const b = new Uint8Array(10);
  const v = new DataView(b.buffer);
  b[0] = 3;
  b[1] = incremental ? 1 : 0;
  v.setUint16(6, width);
  v.setUint16(8, height);
  return b;
}
export function keyEvent(keysym: number, down: boolean): Uint8Array {
  const b = new Uint8Array(8);
  b[0] = 4;
  b[1] = down ? 1 : 0;
  new DataView(b.buffer).setUint32(4, keysym);
  return b;
}
export function pointerEvent(x: number, y: number, mask: number): Uint8Array {
  const b = new Uint8Array(6);
  const v = new DataView(b.buffer);
  b[0] = 5;
  b[1] = mask & 255;
  v.setUint16(2, Math.max(0, Math.min(65535, Math.round(x))));
  v.setUint16(4, Math.max(0, Math.min(65535, Math.round(y))));
  return b;
}
export function decodeRawPixels(data: Uint8Array): Uint8ClampedArray<ArrayBuffer> {
  if (data.length % 4) throw new Error("Invalid RFB pixel data");
  const rgba = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    rgba[i] = data[i + 2];
    rgba[i + 1] = data[i + 1];
    rgba[i + 2] = data[i];
    rgba[i + 3] = 255;
  }
  return rgba;
}
