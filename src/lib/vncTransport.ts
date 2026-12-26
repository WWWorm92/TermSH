import { api } from "./api";

export async function openVncTransport(address: string, port: number, onData: (data: Uint8Array) => void, onClose: () => void) {
  const id = crypto.randomUUID();
  let closed = false;
  let queue: Promise<void> = Promise.resolve();
  let queued = 0;
  const close = async () => {
    if (closed) return;
    closed = true;
    await api.closeVncTransport(id);
  };
  await api.openVncTransport(id,address,port);
  const read = async () => {
    try {
      while (!closed) {
        const response = await api.readVncTransport(id);
        if (closed) return;
        const data = new Uint8Array(response);
        if (!data.length || data[0] === 1) break;
        if (data[0] === 0) onData(data.subarray(1));
        else if (data[0] !== 2) throw new Error("Invalid VNC transport response");
      }
    } catch { /* connection closed or transport failed */ }
    if (!closed) { await close().catch(() => {}); onClose(); }
  };
  void read();
  return {
    id,
    close,
    write(data: Uint8Array): Promise<void> {
      if (closed) return Promise.reject(new Error("VNC session closed"));
      if (queued >= 256) return Promise.reject(new Error("VNC input queue full"));
      queued++;
      const bytes = Array.from(data);
      const next = queue.then(async () => {
        if (closed) throw new Error("VNC session closed");
        await api.writeVncTransport(id,bytes);
      }).finally(() => { queued--; });
      queue = next.catch(() => {});
      return next;
    },
  };
}
