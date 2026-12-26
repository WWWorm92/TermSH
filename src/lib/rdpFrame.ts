// Binary IPC: width, height and sequence in little-endian u32, followed by tightly packed RGBA.
export function decodeRdpFrame(data: ArrayBuffer | number[]) {
  const buffer = Array.isArray(data) ? Uint8Array.from(data).buffer : data;
  if (buffer.byteLength < 12) return undefined;
  const header = new DataView(buffer);
  const width = header.getUint32(0,true);
  const height = header.getUint32(4,true);
  const sequence = header.getUint32(8,true);
  const size = width * height * 4;
  if (!width || !height || width > 8192 || height > 8192 || size > 67_108_864 || buffer.byteLength !== size + 12) return undefined;
  return { width, height, sequence, pixels: new Uint8ClampedArray(buffer,12,size) };
}
