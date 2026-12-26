import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { api, FileEntry, Host } from "../lib/api";
import { parentPath } from "../lib/format";
import { useVaultStore } from "./useVaultStore";

export type SftpPane = "left" | "right";
export type SftpSourceType = "local" | "remote";

// Each pane owns an independent request generation; stale responses must never
// replace the contents of a newer path or a newly selected host.
const paneGeneration: Record<SftpPane, number> = {left:0,right:0};
const beginPaneRequest = (pane: SftpPane) => {const revision=++paneGeneration[pane];return () => paneGeneration[pane]===revision;};

export interface SelectMods {
  /** Shift+click: extend selection as a range from the anchor */
  shift: boolean;
  /** Cmd (macOS) or Ctrl (Windows/Linux) click: toggle item in selection */
  mod: boolean;
}

/** A directory to create or a file to transfer inside a bulk transfer */
export interface TransferItem {
  from: string;
  to: string;
  name: string;
  /** 0 for directories */
  size: number;
}

interface TransferPlan {
  /** Destination directories to create, parents before children */
  dirs: TransferItem[];
  /** Files to transfer with structure preserved under the target dir */
  files: TransferItem[];
  /** Items that could not be scanned (unreadable subtrees etc.) */
  scanErrors: string[];
}

export type ConflictDecision = "ignore" | "replace";
export type ConflictAction = ConflictDecision | "replaceAll" | "cancel";

/** A planned destination that already exists on the other side */
export interface ConflictItem {
  /** Destination path; unique across the queue */
  key: string;
  name: string;
  from: string;
  to: string;
  isDir: boolean;
  size: number;
  existing: FileEntry | null;
}

interface ConflictQueue {
  items: ConflictItem[];
  index: number;
  decisions: Record<string, ConflictDecision>;
  resolve: (decisions: Record<string, ConflictDecision> | null) => void;
}

export interface TransferProgress {
  done: number;
  total: number;
  bytesDone: number;
  bytesTotal: number;
  /** Bytes of files already finished; byte events for the current file add on top */
  completedBytes: number;
  startedAt: number;
  currentFile: { path: string; name: string; size: number } | null;
  currentFileDone: number;
  currentFileTotal: number;
}

interface TransferProgressEvent {
  sessionId: string;
  transferId?: string | null;
  path: string;
  bytesDone: number;
  bytesTotal: number;
}

interface PaneEndpoint {
  isRemote: boolean;
  sessionId?: string | null;
  path: string;
  host?: Pick<Host, "id" | "label"> | null;
}

export interface TransferJob {
  id: string;
  fromPane: SftpPane;
  roots: FileEntry[];
  source: PaneEndpoint;
  target: PaneEndpoint;
  externalLocal: boolean;
}

export interface TransferResult {
  status: "completed" | "failed" | "cancelled";
  message?: string;
}

export interface TransferHistoryItem extends TransferResult {
  job: TransferJob;
}

// Guard against symlink loops / pathological trees during recursive scans
const MAX_TRAVERSAL_DEPTH = 32;

const joinPath = (dir: string, name: string) => `${dir.replace(/\/+$/, "")}/${name}`;

const baseName = (path: string) => path.split("/").filter(Boolean).pop() ?? "";

/** A listed entry name must be a single path component, or joining it onto the
 *  destination could escape the target dir (e.g. a hostile server's "../x"). */
const isSafeEntryName = (name: string) =>
  name !== "" && name !== "." && name !== ".." && !/[/\\\0]/.test(name);

/**
 * Walk the selected roots and produce a flat, ordered transfer plan.
 */
async function buildTransferPlan(
  source: PaneEndpoint,
  roots: FileEntry[],
  targetDir: string,
  isCancelled: () => boolean
): Promise<TransferPlan> {
  const dirs: TransferItem[] = [];
  const files: TransferItem[] = [];
  const scanErrors: string[] = [];
  const visited = new Set<string>();

  const listChildren = (path: string): Promise<FileEntry[]> =>
    source.isRemote
      ? api.listSftp(source.sessionId!, path)
      : api.listLocal(path);

  const walkDir = async (entry: FileEntry, destDir: string, depth: number): Promise<void> => {
    if (isCancelled()) throw new Error("Transfer cancelled.");
    if (depth > MAX_TRAVERSAL_DEPTH) {
      scanErrors.push(`${entry.path}: directory tree too deep (max ${MAX_TRAVERSAL_DEPTH})`);
      return;
    }
    if (visited.has(entry.path)) return; // already covered by another selected root
    visited.add(entry.path);

    const dest = joinPath(destDir, entry.name);
    dirs.push({ from: entry.path, to: dest, name: entry.name, size: 0 });

    let children: FileEntry[];
    try {
      children = await listChildren(entry.path);
    } catch (e) {
      scanErrors.push(`${entry.path}: ${String(e)}`);
      return;
    }
    for (const child of children) {
      if (isCancelled()) throw new Error("Transfer cancelled.");
      if (!isSafeEntryName(child.name)) {
        scanErrors.push(`${entry.path}: skipped entry with unsafe name ${JSON.stringify(child.name)}`);
        continue;
      }
      if (child.is_dir) {
        await walkDir(child, dest, depth + 1);
      } else {
        files.push({
          from: child.path,
          to: joinPath(dest, child.name),
          name: child.name,
          size: child.size,
        });
      }
    }
  };

  for (const root of roots) {
    if (isCancelled()) throw new Error("Transfer cancelled.");
    if (!isSafeEntryName(root.name)) {
      scanErrors.push(`${root.path}: unsafe file name`);
      continue;
    }
    if (root.is_dir) {
      await walkDir(root, targetDir, 0);
    } else {
      files.push({
        from: root.path,
        to: joinPath(targetDir, root.name),
        name: root.name,
        size: root.size,
      });
    }
  }

  // A selected folder and a file inside it may both be in the selection —
  // keep the first occurrence so the same destination is not written twice.
  const seen = new Set<string>();
  const uniqueFiles = files.filter((f) => (seen.has(f.to) ? false : (seen.add(f.to), true)));

  return { dirs, files: uniqueFiles, scanErrors };
}

/** Create a destination directory, tolerating "already exists". */
async function ensureDir(
  target: PaneEndpoint,
  dir: string
): Promise<void> {
  try {
    if (target.isRemote) await api.mkdirSftp(target.sessionId!, dir);
    else await api.mkdirLocal(dir);
  } catch (e) {
    // mkdir may fail because the directory already exists. Verify via parent listing.
    const parent = parentPath(dir);
    if (!parent || parent === dir) throw e;
    const siblings =
      target.isRemote
        ? await api.listSftp(target.sessionId!, parent)
        : await api.listLocal(parent);
    const exists = siblings.some((s) => s.name === baseName(dir) && s.is_dir);
    if (!exists) throw e;
  }
}

/**
 * Stat every planned destination and, for the ones that already exist, let the
 * user decide via the conflict modal.
 */
async function resolveTransferConflicts(
  target: PaneEndpoint,
  plan: TransferPlan,
  openQueue: (items: ConflictItem[]) => Promise<Record<string, ConflictDecision> | null>,
  isCancelled: () => boolean
): Promise<{ dirs: TransferItem[]; files: TransferItem[] } | null> {
  const dests = [...plan.dirs.map((d) => d.to), ...plan.files.map((f) => f.to)];
  const stats: (FileEntry | null)[] = [];
  // Bound IPC payload sizes and allow cancellation during long preflight checks.
  for (let offset = 0; offset < dests.length; offset += 128) {
    if (isCancelled()) return null;
    const batch = dests.slice(offset, offset + 128);
    const result = target.isRemote
      ? await api.sftpStatMany(target.sessionId!, batch)
      : await api.localStatMany(batch);
    if (result.length !== batch.length) throw new Error("Incomplete destination status response.");
    stats.push(...result);
  }
  if (isCancelled()) return null;

  const items: ConflictItem[] = [];
  plan.dirs.forEach((dir, i) => {
    if (stats[i]) {
      items.push({
        key: dir.to,
        name: dir.name,
        from: dir.from,
        to: dir.to,
        isDir: true,
        size: 0,
        existing: stats[i],
      });
    }
  });
  plan.files.forEach((file, i) => {
    const stat = stats[plan.dirs.length + i];
    if (stat) {
      items.push({
        key: file.to,
        name: file.name,
        from: file.from,
        to: file.to,
        isDir: false,
        size: file.size,
        existing: stat,
      });
    }
  });

  if (items.length === 0) {
    return { dirs: plan.dirs, files: plan.files };
  }

  const decisions = await openQueue(items);
  if (!decisions) return null;

  const ignoredPrefixes = Object.entries(decisions)
    .filter(([, d]) => d === "ignore")
    .map(([key]) => `${key.replace(/\/+$/, "")}/`);
  const isIgnored = (dest: string) =>
    decisions[dest] === "ignore" || ignoredPrefixes.some((p) => dest.startsWith(p));

  return {
    dirs: plan.dirs.filter((d) => !isIgnored(d.to)),
    files: plan.files.filter((f) => !isIgnored(f.to)),
  };
}

export interface SftpState {
  // Left Pane State (Local first, can switch to remote server)
  leftSourceType: SftpSourceType;
  leftHost: Host | null;
  leftSessionId: string | null;
  leftPath: string;
  leftEntries: FileEntry[];
  leftLoading: boolean;
  selectedLeftFiles: FileEntry[];
  leftAnchorPath: string | null;

  // Right Pane State (Remote server)
  rightHost: Host | null;
  rightSessionId: string | null;
  rightPath: string;
  rightEntries: FileEntry[];
  rightLoading: boolean;
  selectedRightFiles: FileEntry[];
  rightAnchorPath: string | null;

  // Backward-compatible mirror fields
  remoteHost: Host | null;
  remoteSessionId: string | null;
  remotePath: string;
  remoteEntries: FileEntry[];
  remoteLoading: boolean;
  selectedRemoteFiles: FileEntry[];
  remoteAnchorPath: string | null;

  localPath: string;
  localEntries: FileEntry[];
  localLoading: boolean;
  selectedLocalFiles: FileEntry[];
  localAnchorPath: string | null;

  // Transfer State
  transferQueue: TransferJob[];
  activeJob: TransferJob | null;
  transferHistory: TransferHistoryItem[];
  removeQueuedTransfer: (id: string) => void;
  retryTransfer: (id: string) => void;
  clearTransferHistory: () => void;
  activeTransferSessionId: string | null;
  activeTransferId: string | null;
  transferring: boolean;
  transferMessage: string | null;
  transferProgress: TransferProgress | null;
  cancelRequested: boolean;
  pendingConflicts: ConflictQueue | null;
  error: string | null;

  // Left Pane Operations
  initLocal: () => Promise<void>;
  setLeftSourceLocal: () => Promise<void>;
  connectLeftRemote: (host: Host) => Promise<void>;
  disconnectLeft: () => Promise<void>;

  // Right Pane Operations
  connectRightRemote: (host: Host) => Promise<void>;
  connectRemote: (host: Host) => Promise<void>; // alias to connectRightRemote
  disconnectRight: () => Promise<void>;
  disconnectRemote: () => Promise<void>; // alias to disconnectRight

  // Generic Pane Operations
  navigatePane: (pane: SftpPane, path: string) => Promise<void>;
  navigateLocal: (path: string) => Promise<void>;
  navigateRemote: (path: string) => Promise<void>;
  selectFiles: (
    pane: SftpPane,
    entry: FileEntry,
    mods: SelectMods,
    orderedEntries: FileEntry[]
  ) => void;
  setSelection: (pane: SftpPane, entries: FileEntry[]) => void;
  clearSelection: (pane: SftpPane) => void;
  selectAll: (pane: SftpPane, entries: FileEntry[]) => void;
  createFolder: (pane: SftpPane, name: string) => Promise<void>;
  createLocalFolder: (name: string) => Promise<void>;
  createRemoteFolder: (name: string) => Promise<void>;
  deleteItems: (pane: SftpPane, entries: FileEntry[]) => Promise<void>;
  deleteLocalItems: (entries: FileEntry[]) => Promise<void>;
  deleteRemoteItems: (entries: FileEntry[]) => Promise<void>;

  // Transfers
  transferLeftToRight: (entries?: FileEntry[], targetDir?: string) => Promise<void>;
  transferRightToLeft: (entries?: FileEntry[], targetDir?: string) => Promise<void>;
  uploadSelected: (entries?: FileEntry[]) => Promise<void>; // alias to transferLeftToRight
  downloadSelected: (entries?: FileEntry[]) => Promise<void>; // alias to transferRightToLeft
  uploadDroppedPaths: (pane: SftpPane, paths: string[], targetDir?: string) => Promise<void>;
  cancelTransfer: () => void;

  resolveConflict: (action: ConflictAction) => void;
  applyTransferBytes: (event: TransferProgressEvent) => void;
}

export const useSftpStore = create<SftpState>((set, get) => {
  const clearPaneSelection = (pane: SftpPane) => {
    if (pane === "left") {
      set({
        selectedLeftFiles: [],
        leftAnchorPath: null,
        selectedLocalFiles: [],
        localAnchorPath: null,
      });
    } else {
      set({
        selectedRightFiles: [],
        rightAnchorPath: null,
        selectedRemoteFiles: [],
        remoteAnchorPath: null,
      });
    }
  };

  const captureJob = (
    fromPane: SftpPane,
    roots: FileEntry[],
    targetDir?: string,
    externalLocal = false
  ): TransferJob | undefined => {
    const state = get();
    if (roots.length === 0 || state.leftLoading || state.rightLoading) return;

    const source: PaneEndpoint =
      externalLocal ? { isRemote: false, path: "" } : fromPane === "left"
        ? {
            isRemote: state.leftSourceType === "remote",
            sessionId: state.leftSessionId,
            path: state.leftPath,
            host: state.leftHost ? { id: state.leftHost.id, label: state.leftHost.label } : null,
          }
        : {
            isRemote: true,
            sessionId: state.rightSessionId,
            path: state.rightPath,
            host: state.rightHost ? { id: state.rightHost.id, label: state.rightHost.label } : null,
          };

    const target: PaneEndpoint =
      fromPane === "left"
        ? {
            isRemote: true,
            sessionId: state.rightSessionId,
            path: state.rightPath,
            host: state.rightHost ? { id: state.rightHost.id, label: state.rightHost.label } : null,
          }
        : {
            isRemote: state.leftSourceType === "remote",
            sessionId: state.leftSessionId,
            path: state.leftPath,
            host: state.leftHost ? { id: state.leftHost.id, label: state.leftHost.label } : null,
          };

    if (targetDir) target.path = targetDir;
    if (externalLocal && !target.isRemote) return;
    if (source.isRemote && !source.sessionId) return;
    if (target.isRemote && !target.sessionId) return;
    // Avoid copying a directory into itself on the same saved server.
    if (source.isRemote && target.isRemote && source.host?.id === target.host?.id) {
      const normalize = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");
      const dest = normalize(target.path);
      if (roots.some(root => {
        const path = normalize(root.path);
        return normalize(joinPath(target.path, root.name)) === path || (root.is_dir && (dest === path || dest.startsWith(path + "/")));
      })) {
        set({ error: "Cannot copy an item onto itself or into its own subfolder." }); return;
      }
    }

    return { id: `transfer-${Date.now()}-${Math.random().toString(36).slice(2)}`, fromPane,
      roots: roots.map(entry => ({ ...entry })), source, target, externalLocal };
  };

  const endpointMatches = (endpoint: PaneEndpoint, pane: SftpPane, allowReconnect = false): boolean => {
    const current = get();
    const isRemote = pane === "right" || current.leftSourceType === "remote";
    if (endpoint.isRemote !== isRemote) return false;
    if (!isRemote) return true;
    const host = pane === "right" ? current.rightHost : current.leftHost;
    const sessionId = pane === "right" ? current.rightSessionId : current.leftSessionId;
    return !!sessionId && host?.id === endpoint.host?.id &&
      (allowReconnect || sessionId === endpoint.sessionId);
  };

  /** Execute an immutable snapshot, not the currently displayed folders. */
  const runTransfer = async (job: TransferJob): Promise<TransferResult> => {
    const { source, target, roots, fromPane, externalLocal } = job;
    const targetPane = fromPane === "left" ? "right" : "left";
    if (!useVaultStore.getState().isUnlocked || useVaultStore.getState().isAppLocked ||
        (!externalLocal && !endpointMatches(source, fromPane)) || !endpointMatches(target, targetPane)) {
      return { status: "failed", message: "Connection changed or app is locked. Reconnect and retry." };
    }
    const refreshTarget = async () => {
      if (!endpointMatches(target, targetPane)) return;
      await get().navigatePane(targetPane, targetPane === "right" ? get().rightPath : get().leftPath);
    };

    // Determine user-friendly action verb
    let verb = "Copying";
    if (!source.isRemote && target.isRemote) verb = "Uploading";
    else if (source.isRemote && !target.isRemote) verb = "Downloading";
    else if (source.isRemote && target.isRemote) {
      verb = `Transferring to ${target.host?.label ?? "server"}`;
    }

    const mkDirVerb = target.isRemote
      ? `Creating folder on ${target.host?.label ?? "remote"}`
      : "Creating local folder";

    // Track active session id whose byte events we should listen to
    const activeSession = source.isRemote ? source.sessionId! : target.sessionId!;

    set({
      transferring: true,
      activeTransferSessionId: activeSession,
      transferMessage: "Scanning selected items...",
      transferProgress: null,
      cancelRequested: false,
      error: null,
    });

    let transferId: string | undefined;
    try {
      const plan = await buildTransferPlan(source, roots, target.path, () => get().cancelRequested);
      const failed: string[] = [...plan.scanErrors];

      const effective = await resolveTransferConflicts(target, plan, (items) =>
        new Promise<Record<string, ConflictDecision> | null>((resolve) =>
          set({ pendingConflicts: { items, index: 0, decisions: {}, resolve } })
        ),
        () => get().cancelRequested
      );
      if (!effective) {
        set({ error: "Transfer cancelled." });
        return { status: "cancelled" };
      }
      const { dirs, files } = effective;
      if (get().cancelRequested) {
        set({ error: "Transfer cancelled." });
        return { status: "cancelled" };
      }
      transferId = await api.beginSftpTransfer();
      set({ activeTransferId: transferId });
      if (get().cancelRequested) {
        set({ error: "Transfer cancelled." });
        return { status: "cancelled" };
      }

      const total = files.length;
      const bytesTotal = files.reduce((sum, f) => sum + f.size, 0);
      let doneCount = 0;
      let completedBytes = 0;
      const startedAt = Date.now();
      const baseProgress = (): TransferProgress => ({
        done: doneCount,
        total,
        bytesDone: completedBytes,
        bytesTotal,
        completedBytes,
        startedAt,
        currentFile: null,
        currentFileDone: 0,
        currentFileTotal: 0,
      });
      set({ transferProgress: baseProgress() });

      let cancelled = false;

      // 1) Create the directory structure (parents before children)
      for (const dir of dirs) {
        if (get().cancelRequested) {
          cancelled = true;
          break;
        }
        set({ transferMessage: `${mkDirVerb}: ${dir.to}` });
        try {
          await ensureDir(target, dir.to);
        } catch (e) {
          failed.push(`${dir.to}: ${String(e)}`);
        }
      }

      // 2) Transfer files sequentially so message tracks real progress
      if (!cancelled) {
        for (const file of files) {
          if (get().cancelRequested) {
            cancelled = true;
            break;
          }
          set({
            transferMessage: `${verb}: ${file.name}`,
            transferProgress: {
              ...baseProgress(),
              currentFile: { path: file.from, name: file.name, size: file.size },
              currentFileTotal: file.size,
            },
          });
          try {
            if (!source.isRemote && target.isRemote) {
              await api.uploadSftp(target.sessionId!, file.from, file.to, transferId);
            } else if (source.isRemote && !target.isRemote) {
              await api.downloadSftp(source.sessionId!, file.from, file.to, transferId);
            } else if (source.isRemote && target.isRemote) {
              await api.transferRemoteSftp(
                source.sessionId!,
                file.from,
                target.sessionId!,
                file.to,
                transferId
              );
            }
            doneCount++;
            completedBytes += file.size;
          } catch (e) {
            if (get().cancelRequested) {
              cancelled = true;
              break;
            }
            failed.push(`${file.from}: ${String(e)}`);
          }
        }
      }

      cancelled ||= get().cancelRequested;
      set({ transferProgress: baseProgress() });
      await refreshTarget();

      if (cancelled) {
        set({
          error: `Transfer cancelled at ${doneCount}/${total}.${
            failed.length > 0 ? ` ${failed.length} item(s) had failed before cancellation.` : ""
          }`,
        });
        return { status: "cancelled", message: get().error ?? undefined };
      } else if (failed.length > 0) {
        const sample = failed.slice(0, 5).join("\n");
        const more = failed.length > 5 ? `\n...and ${failed.length - 5} more` : "";
        const message = `${failed.length} item(s) failed to transfer:\n${sample}${more}`;
        set({ error: message });
        return { status: "failed", message };
      }
      return { status: "completed" };
    } catch (e) {
      const status = get().cancelRequested ? "cancelled" : "failed";
      const message = status === "cancelled" ? "Transfer cancelled." : `Transfer failed: ${String(e)}`;
      set({ error: message });
      return { status, message };
    } finally {
      if (transferId) await api.endSftpTransfer(transferId).catch(() => {});
      set({
        transferring: false,
        activeTransferSessionId: null,
        activeTransferId: null,
        transferMessage: null,
        transferProgress: null,
        cancelRequested: false,
      });
    }
  };

  let draining = false;
  const drainQueue = async () => {
    if (draining) return;
    draining = true;
    try {
      while (get().transferQueue.length) {
        const [job, ...rest] = get().transferQueue;
        set({ transferQueue: rest, activeJob: job });
        const result = await runTransfer(job);
        set(state => ({
          activeJob: null,
          transferHistory: [{ job, ...result }, ...state.transferHistory].slice(0, 20),
        }));
      }
    } finally {
      draining = false;
    }
  };

  const enqueue = (job: TransferJob | undefined): boolean => {
    if (!job) return false;
    if (get().transferQueue.length >= 50) {
      set({ error: "Transfer queue is full (50 waiting jobs)." });
      return false;
    }
    set(state => ({ transferQueue: [...state.transferQueue, job] }));
    void drainQueue();
    return true;
  };

  return {
    // Left Pane
    leftSourceType: "local",
    leftHost: null,
    leftSessionId: null,
    leftPath: "",
    leftEntries: [],
    leftLoading: false,
    selectedLeftFiles: [],
    leftAnchorPath: null,

    // Right Pane
    rightHost: null,
    rightSessionId: null,
    rightPath: "/",
    rightEntries: [],
    rightLoading: false,
    selectedRightFiles: [],
    rightAnchorPath: null,

    // Backward-compatible mirrors
    localPath: "",
    localEntries: [],
    localLoading: false,
    selectedLocalFiles: [],
    localAnchorPath: null,

    remoteHost: null,
    remoteSessionId: null,
    remotePath: "/",
    remoteEntries: [],
    remoteLoading: false,
    selectedRemoteFiles: [],
    remoteAnchorPath: null,

    // Transfers
    transferQueue: [],
    activeJob: null,
    transferHistory: [],
    removeQueuedTransfer: id => set(state => ({ transferQueue: state.transferQueue.filter(job => job.id !== id) })),
    clearTransferHistory: () => set({ transferHistory: [] }),
    retryTransfer: id => {
      const item = get().transferHistory.find(entry => entry.job.id === id);
      if (!item || item.status === "completed") return;
      const job = item.job;
      const targetPane = job.fromPane === "left" ? "right" : "left";
      if ((!job.externalLocal && !endpointMatches(job.source, job.fromPane, true)) ||
          !endpointMatches(job.target, targetPane, true)) {
        set({ error: "Reconnect the original hosts before retrying." });
        return;
      }
      const sessionFor = (pane: SftpPane) => pane === "right" ? get().rightSessionId : get().leftSessionId;
      if (enqueue({ ...job, id: `transfer-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        source: { ...job.source, sessionId: job.source.isRemote ? sessionFor(job.fromPane) : null },
        target: { ...job.target, sessionId: job.target.isRemote ? sessionFor(targetPane) : null } })) {
        set(state => ({ transferHistory: state.transferHistory.filter(entry => entry.job.id !== id) }));
      }
    },
    activeTransferSessionId: null,
    activeTransferId: null,
    transferring: false,
    transferMessage: null,
    transferProgress: null,
    cancelRequested: false,
    pendingConflicts: null,
    error: null,

    initLocal: async () => {
      if (get().leftSourceType !== "local" || get().leftLoading) return;
      if (get().leftPath && get().leftEntries.length > 0) {
        return;
      }
      const current = beginPaneRequest("left");
      set({ leftLoading: true, localLoading: true, error: null });
      try {
        const home = await api.getLocalHomeDir();
        const entries = await api.listLocal(home);
        if (!current()) return;
        set({
          leftPath: home,
          leftEntries: entries,
          leftLoading: false,
          localPath: home,
          localEntries: entries,
          localLoading: false,
        });
      } catch (e) {
        if (!current()) return;
        set({
          leftLoading: false,
          localLoading: false,
          error: `Local fs error: ${String(e)}`,
        });
      }
    },

    setLeftSourceLocal: async () => {
      const current = beginPaneRequest("left");
      const oldSession = get().leftSessionId;
      if (oldSession) {
        api.disconnectSftp(oldSession).catch(() => {});
      }
      set({
        leftSourceType: "local",
        leftEntries: [],
        leftHost: null,
        leftSessionId: null,
        leftLoading: true,
        selectedLeftFiles: [],
        leftAnchorPath: null,
        localLoading: true,
        selectedLocalFiles: [],
        localAnchorPath: null,
        error: null,
      });
      try {
        const home = get().localPath || (await api.getLocalHomeDir());
        const entries = await api.listLocal(home);
        if (!current()) return;
        set({
          leftPath: home,
          leftEntries: entries,
          leftLoading: false,
          localPath: home,
          localEntries: entries,
          localLoading: false,
        });
      } catch (e) {
        if (!current()) return;
        set({
          leftLoading: false,
          localLoading: false,
          error: `Local fs error: ${String(e)}`,
        });
      }
    },

    connectLeftRemote: async (host: Host) => {
      const current = beginPaneRequest("left");
      const oldSession = get().leftSessionId;
      if (oldSession) {
        api.disconnectSftp(oldSession).catch(() => {});
      }

      const sessionId = `sftp-left-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
      set({
        leftSourceType: "remote",
        leftEntries: [],
        leftPath: "/",
        leftHost: host,
        leftSessionId: sessionId,
        leftLoading: true,
        error: null,
        selectedLeftFiles: [],
        leftAnchorPath: null,
      });

      try {
        const initialPath = await api.connectSftp(host.id, sessionId);
        if (!current()) { void api.disconnectSftp(sessionId).catch(()=>{}); return; }
        const entries = await api.listSftp(sessionId, initialPath);
        if (!current()) return;
        set({
          leftPath: initialPath,
          leftEntries: entries,
          leftLoading: false,
        });
      } catch (e) {
        // A newer connect/switch already took over the left pane; leave it alone.
        if (!current() || get().leftSessionId !== sessionId) { void api.disconnectSftp(sessionId).catch(()=>{}); return; }
        void api.disconnectSftp(sessionId).catch(()=>{});
        // Fall back to Local so the pane isn't stranded as "remote" with no host.
        set({ leftSessionId: null });
        await get().setLeftSourceLocal();
        set({ error: `Left SFTP Connection failed: ${String(e)}` });
      }
    },

    disconnectLeft: async () => {
      await get().setLeftSourceLocal();
    },

    connectRightRemote: async (host: Host) => {
      const current = beginPaneRequest("right");
      const oldSession = get().rightSessionId;
      if (oldSession) {
        api.disconnectSftp(oldSession).catch(() => {});
      }

      const sessionId = `sftp-right-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
      set({
        rightLoading: true,
        rightEntries: [], remoteEntries: [], rightPath: "/", remotePath: "/",
        rightHost: host,
        rightSessionId: sessionId,
        remoteLoading: true,
        remoteHost: host,
        remoteSessionId: sessionId,
        error: null,
        selectedRightFiles: [],
        rightAnchorPath: null,
        selectedRemoteFiles: [],
        remoteAnchorPath: null,
      });

      try {
        const initialPath = await api.connectSftp(host.id, sessionId);
        if (!current()) { void api.disconnectSftp(sessionId).catch(()=>{}); return; }
        const entries = await api.listSftp(sessionId, initialPath);
        if (!current()) return;
        set({
          rightPath: initialPath,
          rightEntries: entries,
          rightLoading: false,
          remotePath: initialPath,
          remoteEntries: entries,
          remoteLoading: false,
        });
      } catch (e) {
        // A newer connect already took over the right pane; leave it alone.
        if (!current() || get().rightSessionId !== sessionId) { void api.disconnectSftp(sessionId).catch(()=>{}); return; }
        void api.disconnectSftp(sessionId).catch(()=>{});
        set({
          rightLoading: false,
          remoteLoading: false,
          error: `SFTP Connection failed: ${String(e)}`,
          rightSessionId: null,
          remoteSessionId: null,
          rightHost: null,
          remoteHost: null,
          rightEntries: [],
          remoteEntries: [],
          rightPath: "/",
          remotePath: "/",
        });
      }
    },

    connectRemote: async (host: Host) => {
      return get().connectRightRemote(host);
    },

    disconnectRight: async () => {
      beginPaneRequest("right");
      const { rightSessionId } = get();
      set({
        rightLoading: false, remoteLoading: false,
        rightHost: null,
        rightSessionId: null,
        rightEntries: [],
        selectedRightFiles: [],
        rightAnchorPath: null,
        remoteHost: null,
        remoteSessionId: null,
        remoteEntries: [],
        selectedRemoteFiles: [],
        remoteAnchorPath: null,
      });
      if (rightSessionId) await api.disconnectSftp(rightSessionId).catch(()=>{});
    },

    disconnectRemote: async () => {
      return get().disconnectRight();
    },

    navigatePane: async (pane: SftpPane, path: string) => {
      const isLeft = pane === "left";
      if (isLeft && get().leftLoading && !get().leftEntries.length || !isLeft && get().rightLoading && !get().rightEntries.length) return;
      const current = beginPaneRequest(pane);
      if (isLeft) {
        const { leftSourceType, leftSessionId } = get();
        set({
          leftLoading: true,
          localLoading: leftSourceType === "local",
          error: null,
          selectedLeftFiles: [],
          leftAnchorPath: null,
          selectedLocalFiles: leftSourceType === "local" ? [] : get().selectedLocalFiles,
        });
        try {
          const entries =
            leftSourceType === "local"
              ? await api.listLocal(path)
              : await api.listSftp(leftSessionId!, path);
          if (!current()) return;
          set({
            leftPath: path,
            leftEntries: entries,
            leftLoading: false,
            localPath: leftSourceType === "local" ? path : get().localPath,
            localEntries: leftSourceType === "local" ? entries : get().localEntries,
            localLoading: false,
          });
        } catch (e) {
          if (!current()) return;
          set({
            leftLoading: false,
            localLoading: false,
            error: `Failed to open ${path}: ${String(e)}`,
          });
        }
      } else {
        const { rightSessionId } = get();
        if (!rightSessionId) return;
        set({
          rightLoading: true,
          remoteLoading: true,
          error: null,
          selectedRightFiles: [],
          rightAnchorPath: null,
          selectedRemoteFiles: [],
          remoteAnchorPath: null,
        });
        try {
          const entries = await api.listSftp(rightSessionId, path);
          if (!current()) return;
          set({
            rightPath: path,
            rightEntries: entries,
            rightLoading: false,
            remotePath: path,
            remoteEntries: entries,
            remoteLoading: false,
          });
        } catch (e) {
          if (!current()) return;
          set({
            rightLoading: false,
            remoteLoading: false,
            error: `Remote list error: ${String(e)}`,
          });
        }
      }
    },

    navigateLocal: async (path: string) => {
      return get().navigatePane("left", path);
    },

    navigateRemote: async (path: string) => {
      return get().navigatePane("right", path);
    },

    selectFiles: (pane, entry, mods, orderedEntries) => {
      const state = get();
      const isLeft = pane === "left";
      const current = isLeft ? state.selectedLeftFiles : state.selectedRightFiles;
      const anchor = isLeft ? state.leftAnchorPath : state.rightAnchorPath;

      let next: FileEntry[];
      let nextAnchor = anchor;

      if (mods.shift && anchor) {
        const anchorIdx = orderedEntries.findIndex((e) => e.path === anchor);
        const targetIdx = orderedEntries.findIndex((e) => e.path === entry.path);
        if (anchorIdx !== -1 && targetIdx !== -1) {
          const [start, end] = anchorIdx <= targetIdx ? [anchorIdx, targetIdx] : [targetIdx, anchorIdx];
          const range = orderedEntries.slice(start, end + 1);
          if (mods.mod) {
            const existing = new Set(current.map((e) => e.path));
            next = [...current, ...range.filter((e) => !existing.has(e.path))];
          } else {
            next = range;
          }
        } else {
          next = [entry];
          nextAnchor = entry.path;
        }
      } else if (mods.mod) {
        const alreadySelected = current.some((e) => e.path === entry.path);
        if (alreadySelected) {
          next = current.filter((e) => e.path !== entry.path);
        } else {
          next = [...current, entry];
          nextAnchor = entry.path;
        }
      } else {
        next = [entry];
        nextAnchor = entry.path;
      }

      if (isLeft) {
        set({
          selectedLeftFiles: next,
          leftAnchorPath: nextAnchor,
          selectedLocalFiles: next,
          localAnchorPath: nextAnchor,
        });
      } else {
        set({
          selectedRightFiles: next,
          rightAnchorPath: nextAnchor,
          selectedRemoteFiles: next,
          remoteAnchorPath: nextAnchor,
        });
      }
    },

    setSelection: (pane, entries) => {
      const anchor = entries.length > 0 ? entries[entries.length - 1].path : null;
      if (pane === "left") {
        set({
          selectedLeftFiles: entries,
          leftAnchorPath: anchor,
          selectedLocalFiles: entries,
          localAnchorPath: anchor,
        });
      } else {
        set({
          selectedRightFiles: entries,
          rightAnchorPath: anchor,
          selectedRemoteFiles: entries,
          remoteAnchorPath: anchor,
        });
      }
    },

    clearSelection: (pane) => clearPaneSelection(pane),

    selectAll: (pane, entries) => {
      const anchor = entries.length > 0 ? entries[entries.length - 1].path : null;
      if (pane === "left") {
        set({
          selectedLeftFiles: [...entries],
          leftAnchorPath: anchor,
          selectedLocalFiles: [...entries],
          localAnchorPath: anchor,
        });
      } else {
        set({
          selectedRightFiles: [...entries],
          rightAnchorPath: anchor,
          selectedRemoteFiles: [...entries],
          remoteAnchorPath: anchor,
        });
      }
    },

    createFolder: async (pane: SftpPane, name: string) => {
      const isLeft = pane === "left";
      const { leftSourceType, leftSessionId, leftPath, rightSessionId, rightPath, navigatePane } = get();

      if (isLeft) {
        if (leftSourceType === "local") {
          const target = `${leftPath.replace(/\/$/, "")}/${name}`;
          await api.mkdirLocal(target);
        } else if (leftSessionId) {
          const target = `${leftPath.replace(/\/$/, "")}/${name}`;
          await api.mkdirSftp(leftSessionId, target);
        }
        await navigatePane("left", leftPath);
      } else {
        if (!rightSessionId) return;
        const target = `${rightPath.replace(/\/$/, "")}/${name}`;
        await api.mkdirSftp(rightSessionId, target);
        await navigatePane("right", rightPath);
      }
    },

    createLocalFolder: async (name: string) => {
      return get().createFolder("left", name);
    },

    createRemoteFolder: async (name: string) => {
      return get().createFolder("right", name);
    },

    deleteItems: async (pane: SftpPane, entries: FileEntry[]) => {
      const isLeft = pane === "left";
      const { leftSourceType, leftSessionId, leftPath, rightSessionId, rightPath, navigatePane } = get();
      const failed: string[] = [];

      if (isLeft) {
        for (const entry of entries) {
          try {
            if (leftSourceType === "local") {
              await api.deleteLocal(entry.path, entry.is_dir);
            } else if (leftSessionId) {
              await api.deleteSftp(leftSessionId, entry.path, entry.is_dir);
            }
          } catch (e) {
            failed.push(`${entry.name}: ${String(e)}`);
          }
        }
        await navigatePane("left", leftPath);
      } else {
        if (!rightSessionId) return;
        for (const entry of entries) {
          try {
            await api.deleteSftp(rightSessionId, entry.path, entry.is_dir);
          } catch (e) {
            failed.push(`${entry.name}: ${String(e)}`);
          }
        }
        await navigatePane("right", rightPath);
      }

      if (failed.length > 0) {
        set({ error: `Failed to delete ${failed.length} item(s):\n${failed.slice(0, 5).join("\n")}` });
      }
    },

    deleteLocalItems: async (entries: FileEntry[]) => {
      return get().deleteItems("left", entries);
    },

    deleteRemoteItems: async (entries: FileEntry[]) => {
      return get().deleteItems("right", entries);
    },

    transferLeftToRight: async (entries, targetDir) => {
      const { selectedLeftFiles, rightSessionId } = get();
      const roots = entries ?? selectedLeftFiles;
      if (!rightSessionId || roots.length === 0) return;
      enqueue(captureJob("left", roots, targetDir));
    },

    transferRightToLeft: async (entries, targetDir) => {
      const { selectedRightFiles, rightSessionId } = get();
      const roots = entries ?? selectedRightFiles;
      if (!rightSessionId || roots.length === 0) return;
      enqueue(captureJob("right", roots, targetDir));
    },

    uploadSelected: async (entries) => {
      return get().transferLeftToRight(entries);
    },

    downloadSelected: async (entries) => {
      return get().transferRightToLeft(entries);
    },

    uploadDroppedPaths: async (pane, paths, targetDir) => {
      const initial = get();
      const sessionId = pane === "right" ? initial.rightSessionId : initial.leftSessionId;
      const path = pane === "right" ? initial.rightPath : initial.leftPath;
      if (!sessionId || initial.leftLoading || initial.rightLoading || !paths.length) return;
      if (pane === "left" && initial.leftSourceType !== "remote") return;
      try {
        const unique = [...new Set(paths)];
        const stats = await api.localStatMany(unique);
        const current = get();
        if (!useVaultStore.getState().isUnlocked || useVaultStore.getState().isAppLocked ||
            current.leftLoading || current.rightLoading ||
            sessionId !== (pane === "right" ? current.rightSessionId : current.leftSessionId) ||
            path !== (pane === "right" ? current.rightPath : current.leftPath)) return;
        if (stats.length !== unique.length || stats.some(entry => !entry || !isSafeEntryName(entry.name))) {
          set({ error: "Some dropped files are missing, inaccessible, or have unsafe names." });
          return;
        }
        const entries = stats.filter((entry): entry is FileEntry => entry !== null);
        enqueue(captureJob(pane === "right" ? "left" : "right", entries, targetDir ?? path, true));
      } catch (e) {
        set({ error: `Unable to read dropped files: ${String(e)}` });
      }
    },

    cancelTransfer: () => {
      const { pendingConflicts: queue, activeTransferId, transferring, cancelRequested } = get();
      if (!transferring || cancelRequested) return;
      set({ cancelRequested: true, pendingConflicts: null, transferMessage: "Cancelling transfer..." });
      if (queue) queue.resolve(null);
      if (activeTransferId) void api.cancelSftpTransfer(activeTransferId).catch(() => {
        set({ transferMessage: "Waiting for current operation to finish..." });
      });
    },

    resolveConflict: (action) => {
      const queue = get().pendingConflicts;
      if (!queue) return;

      if (action === "cancel") {
        queue.resolve(null);
        set({ pendingConflicts: null });
        return;
      }

      const item = queue.items[queue.index];
      const decisions: Record<string, ConflictDecision> = { ...queue.decisions };

      if (action === "replaceAll") {
        for (let i = queue.index; i < queue.items.length; i++) {
          if (!decisions[queue.items[i].key]) decisions[queue.items[i].key] = "replace";
        }
        queue.resolve(decisions);
        set({ pendingConflicts: null });
        return;
      }

      decisions[item.key] = action;
      if (action === "ignore" && item.isDir) {
        const prefix = `${item.key.replace(/\/+$/, "")}/`;
        for (const q of queue.items) {
          if (q.key.startsWith(prefix)) decisions[q.key] = "ignore";
        }
      }

      let next = queue.index + 1;
      while (next < queue.items.length && decisions[queue.items[next].key]) next++;
      if (next >= queue.items.length) {
        queue.resolve(decisions);
        set({ pendingConflicts: null });
      } else {
        set({
          pendingConflicts: {
            items: queue.items,
            index: next,
            decisions,
            resolve: queue.resolve,
          },
        });
      }
    },

    applyTransferBytes: (event) => {
      const state = get();
      const prog = state.transferProgress;
      if (!prog?.currentFile || state.cancelRequested || event.transferId !== state.activeTransferId) return;
      // Match active transfer session
      if (state.activeTransferSessionId && event.sessionId !== state.activeTransferSessionId) {
        return;
      }
      if (event.path !== prog.currentFile.path) return;
      const currentTotal = Math.max(prog.currentFile.size, event.bytesTotal);
      const done = Math.min(event.bytesDone, currentTotal);
      set({
        transferProgress: {
          ...prog,
          bytesTotal: prog.bytesTotal - prog.currentFileTotal + currentTotal,
          bytesDone: prog.completedBytes + done,
          currentFileDone: done,
          currentFileTotal: currentTotal,
        },
      });
    },
  };
});

listen<TransferProgressEvent>("sftp-transfer-progress", (e) => {
  useSftpStore.getState().applyTransferBytes(e.payload);
}).catch(() => {});
