import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { api, Host, HostInput, Folder } from "../lib/api";

const probeGeneration = new Map<string, number>();

interface HostState {
  hosts: Host[];
  remotePorts: Record<string, Record<number, boolean>>;
  remoteProtocols: Record<string, Record<number, boolean>>;
  probeHost: (host: Host) => Promise<void>;
  folders: Folder[];
  isLoading: boolean;
  selectedTag: string | null;
  searchQuery: string;
  isHostModalOpen: boolean;
  editingHost: Host | null;
  defaultFolderId: string | null;
  templateHost: Host | null;

  isFolderModalOpen: boolean;
  editingFolder: Folder | null;
  /** Parent preselected when creating a group from inside another group. */
  defaultParentFolderId: string | null;

  refresh: () => Promise<void>;
  updateHostOsIcon: (hostId: string, osIcon: string) => void;
  saveHost: (input: HostInput, hostId?: string) => Promise<Host>;
  deleteHost: (id: string) => Promise<void>;

  saveFolder: (name: string, parentId?: string, id?: string) => Promise<void>;
  deleteFolder: (id: string) => Promise<void>;

  setSelectedTag: (tag: string | null) => void;
  setSearchQuery: (query: string) => void;
  openCreateModal: (folderId?: string) => void;
  openDuplicateModal: (host: Host) => void;
  openEditModal: (host: Host) => void;
  closeHostModal: () => void;

  openCreateFolderModal: (parentId?: string) => void;
  openEditFolderModal: (folder: Folder) => void;
  closeFolderModal: () => void;
}

export const useHostStore = create<HostState>((set, get) => ({
  hosts: [],
  remotePorts: {},
  remoteProtocols: {},
  probeHost: async (host) => {
    const generation = (probeGeneration.get(host.id) ?? 0) + 1;
    probeGeneration.set(host.id, generation);
    const current = (state: HostState) => probeGeneration.get(host.id) === generation && state.hosts.some(h => h.id === host.id && h.address === host.address && h.port === host.port);
    set(state => ({ remotePorts: { ...state.remotePorts, [host.id]: {} }, remoteProtocols: { ...state.remoteProtocols, [host.id]: {} } }));
    try {
      const ports = [...new Set([host.port, host.remote_desktop?.rdp?.port ?? 3389, host.remote_desktop?.vnc?.port ?? 5900, 22, 3389, 3390, 5900, 80, 443])].filter(p => Number.isInteger(p) && p > 0 && p <= 65535);
      const results = await invoke<[number, boolean][]>("probe_remote_ports", { address: host.address, ports });
      set(state => current(state) ? { remotePorts: { ...state.remotePorts, [host.id]: Object.fromEntries(results) } } : state);
      const rdpPort = host.remote_desktop?.rdp?.port ?? 3389;
      const vncPort = host.remote_desktop?.vnc?.port ?? 5900;
      await Promise.all(results.filter(([port, open]) => open && [3389, 3390, 5900, rdpPort, vncPort].includes(port)).map(async ([port]) => {
        const verified = await invoke<boolean>("identify_remote_desktop", { address: host.address, port, protocol: port === vncPort || (port === 5900 && port !== rdpPort) ? "vnc" : "rdp" });
        set(state => current(state) ? { remoteProtocols: { ...state.remoteProtocols, [host.id]: { ...state.remoteProtocols[host.id], [port]: verified } } } : state);
      }));
    } catch (e) { console.warn("Endpoint discovery failed", e); }
  },
  folders: [],
  isLoading: false,
  selectedTag: null,
  searchQuery: "",
  isHostModalOpen: false,
  editingHost: null,
  defaultFolderId: null,
  templateHost: null,

  isFolderModalOpen: false,
  editingFolder: null,
  defaultParentFolderId: null,

  refresh: async () => {
    if (get().hosts.length === 0 && get().folders.length === 0) {
      set({ isLoading: true });
    }
    try {
      const [hosts, folders] = await Promise.all([
        api.listHosts(),
        api.listFolders(),
      ]);
      set({ hosts, folders, isLoading: false });
    } catch (e) {
      console.error("Failed to load hosts:", e);
      set({ isLoading: false });
    }
  },

  updateHostOsIcon: (hostId: string, osIcon: string) => {
    set((state) => ({
      hosts: state.hosts.map((h) =>
        h.id === hostId && !h.os_icon?.startsWith("manual:") ? { ...h, os_icon: osIcon } : h
      ),
    }));
  },

  saveHost: async (input: HostInput, hostId?: string) => {
    const saved = await api.saveHost(input, hostId);
    await get().refresh();
    void get().probeHost(saved);
    import("./useSyncStore").then((m) => m.useSyncStore.getState().triggerAutoPush()).catch(() => {});
    return saved;
  },

  deleteHost: async (id: string) => {
    await api.deleteHost(id);
    await get().refresh();
    import("./useSyncStore").then((m) => m.useSyncStore.getState().triggerAutoPush()).catch(() => {});
  },

  saveFolder: async (name: string, parentId?: string, id?: string) => {
    await api.saveFolder(name, parentId, id);
    await get().refresh();
    import("./useSyncStore").then((m) => m.useSyncStore.getState().triggerAutoPush()).catch(() => {});
  },

  deleteFolder: async (id: string) => {
    await api.deleteFolder(id);
    await get().refresh();
    import("./useSyncStore").then((m) => m.useSyncStore.getState().triggerAutoPush()).catch(() => {});
  },

  setSelectedTag: (tag) => set({ selectedTag: tag }),
  setSearchQuery: (query) => set({ searchQuery: query }),

  openCreateModal: (folderId?: string) =>
    set({ isHostModalOpen: true, editingHost: null, templateHost: null, defaultFolderId: folderId ?? null }),

  openDuplicateModal: (host: Host) =>
    set({
      isHostModalOpen: true,
      editingHost: null,
      templateHost: host,
      defaultFolderId: host.folder_id ?? null,
    }),

  openEditModal: (host) =>
    set({ isHostModalOpen: true, editingHost: host, templateHost: null, defaultFolderId: null }),

  closeHostModal: () =>
    set({ isHostModalOpen: false, editingHost: null, templateHost: null, defaultFolderId: null }),

  openCreateFolderModal: (parentId?: string) =>
    set({ isFolderModalOpen: true, editingFolder: null, defaultParentFolderId: parentId ?? null }),
  openEditFolderModal: (folder) =>
    set({ isFolderModalOpen: true, editingFolder: folder, defaultParentFolderId: null }),
  closeFolderModal: () =>
    set({ isFolderModalOpen: false, editingFolder: null, defaultParentFolderId: null }),
}));

// Subscribe to OS detection events emitted by the Rust backend after
// each successful SSH login — update the host's icon in the store
// immediately without a full refresh.
listen<{ host_id: string; os_icon: string }>("host-os-detected", (event) => {
  const { host_id, os_icon } = event.payload;
  useHostStore.getState().updateHostOsIcon(host_id, os_icon);
}).catch((e) => console.error("Failed to listen host-os-detected:", e));
