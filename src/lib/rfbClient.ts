import { pixelFormat, encodings, framebufferRequest, decodeRawPixels } from "./rfbMessages";

import { RfbBuffer } from "./rfbBuffer";

type Callbacks = {
  send: (bytes: Uint8Array) => void;
  resize: (width: number, height: number) => void;
  rectangle: (x: number, y: number, width: number, height: number, pixels: Uint8ClampedArray<ArrayBuffer>) => void;
  copyRect?: (x:number,y:number,w:number,h:number,sourceX:number,sourceY:number)=>void;
  error: (message: string) => void;
  ready: () => void;
  authenticate?: (challenge: Uint8Array) => Promise<Uint8Array>;
};
export class RfbClient {
  private buffer = new RfbBuffer();
  private active = true;
  private requested = false;
  private hasRequested = false;
  private state = "version";
  private width = 0;
  private height = 0;
  private remaining = 0;
  private rect = { x: 0, y: 0, w: 0, h: 0 };
  constructor(private cb: Callbacks) {}
  private take(n: number) { return this.buffer.take(n); }
  setActive(active: boolean) { this.active = active; if (active && this.state === "message") this.request(); }
  private request(incremental = true) {
    if (!this.active || this.requested) return;
    this.requested = true;
    this.cb.send(framebufferRequest(this.width,this.height,incremental && this.hasRequested));
    this.hasRequested = true;
  }
  feed(bytes: Uint8Array) {
    if (this.state === "failed") return;
    try {
      this.buffer.append(bytes);
      while (this.step()) {}
    } catch (e) { this.fail(String(e)); }
  }
  private fail(message: string) { this.state = "failed"; this.buffer.clear(); this.cb.error(message); }
  private size(w: number, h: number) {
    if (!w || !h || w * h > 16777216) throw Error("Unsupported framebuffer size");
    this.width = w; this.height = h; this.cb.resize(w,h);
  }
  private step(): boolean {
    const b = this.buffer.view(), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    switch (this.state) {
      case "version": {
        if (b.length < 12) return false;
        const version = new TextDecoder().decode(this.take(12));
        if (!/^RFB 003\.00[78]\n$/.test(version)) throw Error("Only RFB 3.7/3.8 supported");
        this.cb.send(new TextEncoder().encode(version)); this.state = "security"; return true;
      }
      case "security": {
        if (!b.length) return false;
        const n = b[0]; if (!n) throw Error("Server rejected security negotiation");
        if (b.length < n+1) return false;
        const types = this.take(n+1).slice(1);
        if (types.includes(2) && this.cb.authenticate) { this.cb.send(Uint8Array.of(2)); this.state = "challenge"; }
        else throw Error("VNC password authentication required; unauthenticated sessions disabled");
        return true;
      }
      case "challenge": {
        if (b.length < 16) return false;
        const challenge = this.take(16).slice(); this.state = "authPending";
        this.cb.authenticate!(challenge).then(response => {
          if (this.state !== "authPending") return;
          if (response.length !== 16) { this.fail("Invalid authentication response"); return; }
          this.state = "result"; this.cb.send(response); this.feed(new Uint8Array(0));
        }).catch(e => this.fail(String(e)));
        return false;
      }
      case "result":
        if (b.length < 4) return false;
        if (v.getUint32(0)) throw Error("VNC authentication failed");
        this.take(4); this.cb.send(Uint8Array.of(1)); this.state = "init"; return true;
      case "init": {
        if (b.length < 24) return false;
        const n = v.getUint32(20); if (n > 1048576) throw Error("Invalid desktop name");
        if (b.length < 24+n) return false;
        this.size(v.getUint16(0),v.getUint16(2)); this.take(24+n);
        this.cb.send(pixelFormat()); this.cb.send(encodings(!!this.cb.copyRect)); this.request(false);
        this.state = "message"; this.cb.ready(); return true;
      }
      case "message":
        if (!b.length) return false;
        if (b[0] === 2) { this.take(1); return true; }
        if (b[0] === 3) {
          if (b.length < 8) return false;
          const n = v.getUint32(4); if (n > 1048576) throw Error("Clipboard message too large");
          if (b.length < 8+n) return false;
          this.take(8+n); return true;
        }
        if (b[0] !== 0) throw Error("Unsupported server message");
        if (b.length < 4) return false;
        this.remaining = v.getUint16(2); this.take(4); this.state = "rectangle"; return true;
      case "rectangle": {
        if (!this.remaining) { this.state = "message"; this.requested = false; this.request(); return true; }
        if (b.length < 12) return false;
        const x=v.getUint16(0), y=v.getUint16(2), w=v.getUint16(4), h=v.getUint16(6), encoding=v.getInt32(8);
        this.take(12);
        if (encoding === -223) { this.size(w,h); this.remaining--; return true; }
        if ((encoding !== 0 && !(encoding === 1 && this.cb.copyRect)) || !w || !h || x+w>this.width || y+h>this.height) throw Error("Invalid or unsupported rectangle");
        this.rect={x,y,w,h}; this.state=encoding===1?"copy":"pixels"; return true;
      }
      case "copy": {
        if(b.length<4)return false;
        const {x,y,w,h}=this.rect, sx=v.getUint16(0), sy=v.getUint16(2);
        if(sx+w>this.width||sy+h>this.height)throw Error("Invalid CopyRect source");
        this.take(4);this.cb.copyRect!(x,y,w,h,sx,sy);
        this.remaining--;this.state="rectangle";return true;
      }
      case "pixels": {
        const {x,y,w,h}=this.rect, n=w*h*4;
        if (b.length<n) return false;
        this.cb.rectangle(x,y,w,h,decodeRawPixels(this.take(n)));
        this.remaining--; this.state="rectangle"; return true;
      }
      default: return false;
    }
  }
}
