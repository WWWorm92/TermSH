import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export async function openVncTransport(address: string, port: number, onData: (data: Uint8Array) => void, onClose: () => void) {
  const id = crypto.randomUUID();
  const listeners: UnlistenFn[] = [];
  let closed = false;
  let queue: Promise<void> = Promise.resolve();
  const cleanup = () => { for (const off of listeners.splice(0)) off(); };
  const close = async () => {
    if (closed) return;
    closed = true;
    cleanup();
    await invoke("vnc_transport_close", { id });
  };
  try {
    listeners.push(await listen<{ id: string; data: number[] }>("vnc-transport-data", ({ payload }) => {
      if (!closed && payload.id === id) onData(Uint8Array.from(payload.data));
    }));
    listeners.push(await listen<string>("vnc-transport-closed", ({ payload }) => {
      if (payload !== id || closed) return;
      closed = true;
      cleanup();
      onClose();
    }));
    await invoke<string>("vnc_transport_open", { address, port, id });
  } catch (error) {
    closed = true;
    cleanup();
    await invoke("vnc_transport_close", { id }).catch(() => {});
    throw error;
  }
  return {
    id,
    close,
    write(data: Uint8Array): Promise<void> {
      const bytes = Array.from(data);
      const next = queue.then(async () => {
        if (closed) throw new Error("VNC session closed");
        await invoke("vnc_transport_write", { id, data: bytes });
      });
      queue = next.catch(() => {});
      return next;
    },
  };
}
