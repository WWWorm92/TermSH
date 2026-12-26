// RFB arrives in arbitrary TCP chunks. Grow geometrically, compact only when
// needed, and avoid copying the entire partial rectangle on every read.
export class RfbBuffer {
  private data = new Uint8Array(4096);
  private start = 0;
  private end = 0;
  private readonly limit = 128 * 1024 * 1024;
  get length() { return this.end - this.start; }
  view() { return this.data.subarray(this.start,this.end); }
  clear() { this.data = new Uint8Array(4096); this.start = this.end = 0; }
  append(bytes: Uint8Array) {
    if (!bytes.length) return;
    const needed = this.length + bytes.length;
    if (needed > this.limit) throw new Error("RFB buffer limit");
    if (this.end + bytes.length > this.data.length) {
      if (needed <= this.data.length) this.data.copyWithin(0,this.start,this.end);
      else {
        const grown = new Uint8Array(Math.min(this.limit,Math.max(needed,this.data.length * 2)));
        grown.set(this.view()); this.data = grown;
      }
      this.end = this.length; this.start = 0;
    }
    this.data.set(bytes,this.end); this.end += bytes.length;
  }
  take(n: number) {
    if (n < 0 || n > this.length) throw new Error("Incomplete RFB packet");
    const result = this.data.subarray(this.start,this.start+n);
    this.start += n;
    if (this.start === this.end) this.start = this.end = 0;
    return result;
  }
}
