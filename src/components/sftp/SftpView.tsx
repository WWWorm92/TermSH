import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useVaultStore } from "../../stores/useVaultStore";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  ArrowLeft,
  Server,
  Laptop,
  AlertCircle,
  Unplug,
  CloudLightning,
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { SelectMods, useSftpStore } from "../../stores/useSftpStore";
import { useHostStore } from "../../stores/useHostStore";
import { FilePane } from "./FilePane";
import { FileEditorModal } from "./FileEditorModal";
import { TransferConflictModal } from "./TransferConflictModal";
import { TransferProgressOverlay } from "./TransferProgressOverlay";
import { FileEntry, api } from "../../lib/api";
import { CustomSelect } from "../ui/CustomSelect";

function getTransferButtonTitle(
  files: FileEntry[],
  direction: "leftToRight" | "rightToLeft",
  leftLabel: string,
  rightLabel: string,
  leftIsRemote: boolean,
  rightIsRemote: boolean
): string {
  let verb = "Copy";
  if (!leftIsRemote && rightIsRemote) {
    verb = direction === "leftToRight" ? "Upload" : "Download";
  } else if (leftIsRemote && !rightIsRemote) {
    verb = direction === "leftToRight" ? "Download" : "Upload";
  } else if (leftIsRemote && rightIsRemote) {
    const target = direction === "leftToRight" ? rightLabel : leftLabel;
    verb = `Copy to ${target}`;
  }

  if (files.length === 0) {
    const source = direction === "leftToRight" ? leftLabel : rightLabel;
    return `Select items in ${source} to transfer`;
  }
  if (files.length === 1) {
    const first = files[0];
    return first.is_dir
      ? `${verb} folder "${first.name}" (recursive)`
      : `${verb} "${first.name}"`;
  }
  const dirCount = files.filter((f) => f.is_dir).length;
  const fileCount = files.length - dirCount;
  const parts: string[] = [];
  if (fileCount > 0) parts.push(`${fileCount} file${fileCount > 1 ? "s" : ""}`);
  if (dirCount > 0) parts.push(`${dirCount} folder${dirCount > 1 ? "s" : ""}`);
  return `${verb} ${parts.join(" & ")} (folders recursive)`;
}

export function SftpView({ active = true }: { active?: boolean }) {
  const { t, i18n } = useTranslation();
  const android = /Android/i.test(navigator.userAgent);
  const ru = i18n.language.startsWith("ru");
  const [localRoot, setLocalRoot] = useState<string>();
  const [storageMode, setStorageMode] = useState<"granted" | "permission_required" | "unsupported" | null>(null);
  const [storageBusy, setStorageBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [pickerError, setPickerError] = useState<string | null>(null);

  const hosts = useHostStore((s) => s.hosts);
  const [nativeDropPane, setNativeDropPane] = useState<"left" | "right" | null>(null);
  const [editingFile, setEditingFile] = useState<{
    file: FileEntry;
    isRemote: boolean;
    sessionId?: string | null;
    pane: "left" | "right";
  } | null>(null);

  const {
    leftSourceType,
    leftHost,
    leftSessionId,
    leftPath,
    leftEntries,
    leftLoading,
    selectedLeftFiles,

    rightHost,
    rightSessionId,
    rightPath,
    rightEntries,
    rightLoading,
    selectedRightFiles,

    transferring,
    error,

    initLocal,
    setLeftSourceLocal,
    connectLeftRemote,
    disconnectLeft,
    connectRightRemote,
    disconnectRight,
    navigatePane,
    createFolder,
    deleteItems,
    selectFiles,
    setSelection,
    clearSelection,
    selectAll,
    transferLeftToRight,
    transferRightToLeft,
  } = useSftpStore(
    useShallow((s) => ({
      leftSourceType: s.leftSourceType,
      leftHost: s.leftHost,
      leftSessionId: s.leftSessionId,
      leftPath: s.leftPath,
      leftEntries: s.leftEntries,
      leftLoading: s.leftLoading,
      selectedLeftFiles: s.selectedLeftFiles,

      rightHost: s.rightHost,
      rightSessionId: s.rightSessionId,
      rightPath: s.rightPath,
      rightEntries: s.rightEntries,
      rightLoading: s.rightLoading,
      selectedRightFiles: s.selectedRightFiles,

      transferring: s.transferring,
      error: s.error,

      initLocal: s.initLocal,
      setLeftSourceLocal: s.setLeftSourceLocal,
      connectLeftRemote: s.connectLeftRemote,
      disconnectLeft: s.disconnectLeft,
      connectRightRemote: s.connectRightRemote,
      disconnectRight: s.disconnectRight,
      navigatePane: s.navigatePane,
      createFolder: s.createFolder,
      deleteItems: s.deleteItems,
      selectFiles: s.selectFiles,
      setSelection: s.setSelection,
      clearSelection: s.clearSelection,
      selectAll: s.selectAll,
      transferLeftToRight: s.transferLeftToRight,
      transferRightToLeft: s.transferRightToLeft,
    }))
  );

  const refreshAndroidStorage = useCallback(async () => {
    if (!android) return;
    try {
      const info = await invoke<{status:"granted" | "permission_required" | "unsupported";root:string}>("android_storage_status");
      setStorageMode(info.status);
      setLocalRoot(info.root);
      const state = useSftpStore.getState();
      if (state.leftSourceType === "local" && !state.transferring && !state.leftLoading && (!state.leftPath || (state.leftPath !== info.root && !state.leftPath.startsWith(info.root + "/")))) {
        await state.navigatePane("left", info.root);
      }
    } catch (e) { setPickerError(String(e)); }
  }, [android]);

  useEffect(() => {
    if (!android || !active) return;
    const refresh = () => { if (document.visibilityState === "visible") void refreshAndroidStorage(); };
    void refreshAndroidStorage();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [android, active, leftSourceType, refreshAndroidStorage]);

  useEffect(() => {
    if (!android || !active || !localRoot || leftSourceType !== "local" || leftLoading || transferring || error || !leftPath) return;
    if (leftPath !== localRoot && !leftPath.startsWith(localRoot + "/")) void navigatePane("left", localRoot);
  }, [android, active, localRoot, leftSourceType, leftLoading, transferring, error, leftPath, navigatePane]);

  async function enablePhoneFiles() {
    setStorageBusy(true); setPickerError(null);
    try {
      const status = await invoke<string>("android_request_storage_access");
      if (status === "granted") await refreshAndroidStorage();
    } catch (e) { setPickerError(String(e)); }
    finally { setStorageBusy(false); }
  }

  // Left pane connect / switch handler
  const handleLeftSourceChange = useCallback(
    (value: string) => {
      if (value === "local" || !value) {
        setLeftSourceLocal();
      } else {
        const host = hosts.find((h) => h.id === value);
        if (host) connectLeftRemote(host);
      }
    },
    [hosts, setLeftSourceLocal, connectLeftRemote]
  );

  // Right pane connect handler
  const handleRightHostChange = useCallback(
    (hostId: string) => {
      const host = hosts.find((h) => h.id === hostId);
      if (host) connectRightRemote(host);
    },
    [hosts, connectRightRemote]
  );

  // Selection callbacks
  const selectLeft = useCallback(
    (entry: FileEntry, mods: SelectMods, ordered: FileEntry[]) =>
      selectFiles("left", entry, mods, ordered),
    [selectFiles]
  );
  const selectRight = useCallback(
    (entry: FileEntry, mods: SelectMods, ordered: FileEntry[]) =>
      selectFiles("right", entry, mods, ordered),
    [selectFiles]
  );

  const replaceLeftSelection = useCallback(
    (entries: FileEntry[]) => setSelection("left", entries),
    [setSelection]
  );
  const replaceRightSelection = useCallback(
    (entries: FileEntry[]) => setSelection("right", entries),
    [setSelection]
  );

  const clearLeftSelection = useCallback(() => clearSelection("left"), [clearSelection]);
  const clearRightSelection = useCallback(() => clearSelection("right"), [clearSelection]);

  const selectAllLeft = useCallback(
    (entries: FileEntry[]) => selectAll("left", entries),
    [selectAll]
  );
  const selectAllRight = useCallback(
    (entries: FileEntry[]) => selectAll("right", entries),
    [selectAll]
  );

  // Navigation & CRUD
  const navigateLeft = useCallback(
    (path: string) => navigatePane("left", path),
    [navigatePane]
  );
  const navigateRight = useCallback(
    (path: string) => navigatePane("right", path),
    [navigatePane]
  );

  const refreshLeft = useCallback(() => navigatePane("left", leftPath), [navigatePane, leftPath]);
  const refreshRight = useCallback(() => navigatePane("right", rightPath), [navigatePane, rightPath]);

  const createLeftFolder = useCallback(
    (name: string) => createFolder("left", name),
    [createFolder]
  );
  const createRightFolder = useCallback(
    (name: string) => createFolder("right", name),
    [createFolder]
  );

  const deleteLeftItems = useCallback(
    (entries: FileEntry[]) => deleteItems("left", entries),
    [deleteItems]
  );
  const deleteRightItems = useCallback(
    (entries: FileEntry[]) => deleteItems("right", entries),
    [deleteItems]
  );

  const openLeftFile = useCallback(
    (entry: FileEntry) =>
      setEditingFile({
        file: entry,
        isRemote: leftSourceType === "remote",
        sessionId: leftSessionId,
        pane: "left",
      }),
    [leftSourceType, leftSessionId]
  );

  const openRightFile = useCallback(
    (entry: FileEntry) =>
      setEditingFile({
        file: entry,
        isRemote: true,
        sessionId: rightSessionId,
        pane: "right",
      }),
    [rightSessionId]
  );

  const transferLeft = useCallback(
    (entries: FileEntry[]) => transferLeftToRight(entries),
    [transferLeftToRight]
  );
  const transferRight = useCallback(
    (entries: FileEntry[]) => transferRightToLeft(entries),
    [transferRightToLeft]
  );

  const handleDropEntries = useCallback((source: "left" | "right", paths: string[], targetDir?: string) => {
    const state = useSftpStore.getState();
    if (state.leftLoading || state.rightLoading) return;
    const requested = new Set(paths);
    const entries = (source === "left" ? state.leftEntries : state.rightEntries).filter(e => requested.has(e.path));
    if (entries.length === 0) return;
    // Use actual listed entries, not arbitrary paths supplied by a drag payload.
    if (source === "left") void state.transferLeftToRight(entries, targetDir);
    else void state.transferRightToLeft(entries, targetDir);
  }, []);

  useEffect(() => {
    if (!active) {
      setNativeDropPane(null);
      return;
    }
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const subscription = getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (disposed) return;
      if (payload.type === "leave") {
        setNativeDropPane(null);
        return;
      }
      const vault = useVaultStore.getState();
      const state = useSftpStore.getState();
      const element = document.elementFromPoint(
        payload.position.x / window.devicePixelRatio,
        payload.position.y / window.devicePixelRatio
      );
      const pane = element?.closest<HTMLElement>("[data-sftp-pane]")?.dataset.sftpPane;
      const enabled = vault.isUnlocked && !vault.isAppLocked &&
        !state.leftLoading && !state.rightLoading &&
        ((pane === "right" && !!state.rightSessionId) ||
          (pane === "left" && state.leftSourceType === "remote" && !!state.leftSessionId));
      if (!enabled || (pane !== "left" && pane !== "right")) {
        setNativeDropPane(null);
        return;
      }
      if (payload.type === "drop") {
        setNativeDropPane(null);
        const folder = element?.closest<HTMLElement>("[data-drop-folder]")?.dataset.dropFolder;
        void state.uploadDroppedPaths(pane, payload.paths, folder);
      } else {
        setNativeDropPane(pane);
      }
    });
    subscription.then(fn => {
      if (disposed) fn();
      else unlisten = fn;
    }).catch(() => { /* Native drag/drop unavailable in browser preview. */ });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [active]);

  useEffect(() => {
    initLocal();
  }, [initLocal]);

  const leftIsRemote = leftSourceType === "remote";
  async function importAndroid() {
    setPickerError(null); setPicking(true);
    try {
      const picked = await open({multiple:true, directory:false});
      for (const uri of Array.isArray(picked) ? picked : picked ? [picked] : []) {
        await invoke("android_import_sftp_file", {uri});
      }
      if (picked) await navigatePane("left", localRoot || await api.getLocalHomeDir());
    } catch (e) { setPickerError(String(e)); } finally { setPicking(false); }
  }
  async function exportAndroid() {
    const file = selectedLeftFiles[0];
    if (!file || file.is_dir) return;
    setPickerError(null); setPicking(true);
    try {
      const uri = await save({defaultPath:file.name});
      if (uri) await invoke("android_export_sftp_file", {uri,path:file.path});
    } catch (e) { setPickerError(String(e)); } finally { setPicking(false); }
  }
  const rightIsRemote = true;
  const isCloudToCloud = leftIsRemote && Boolean(rightSessionId);

  const leftTitle = leftIsRemote ? (leftHost?.label ?? t("sftp.remote")) : t("sftp.localMachine");
  const rightTitle = rightHost?.label ?? t("sftp.remote");

  const leftDisabled = leftIsRemote && !leftSessionId;
  const rightDisabled = !rightSessionId;

  // Header selector for Left Pane
  const leftHeaderSelector = (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <div className="flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface-container)] px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
        {leftIsRemote ? (
          <Server size={12} className="text-[var(--accent)]" />
        ) : (
          <Laptop size={12} className="text-[var(--text-muted)]" />
        )}
        <span>{t("sftp.source")}</span>
      </div>

      <div className="min-w-0 max-w-[260px] sm:max-w-xs flex-1">
        <CustomSelect
          value={leftIsRemote ? (leftHost?.id ?? "") : "local"}
          onChange={handleLeftSourceChange}
          disabled={leftLoading || transferring}
          placeholder={t("sftp.selectHost")}
          searchable
          compact
          options={[
            {
              value: "local",
              label: android ? (storageMode === "granted" ? (ru ? "Память телефона" : "Phone storage") : (ru ? "Файлы TermSH" : "TermSH files")) : `💻 ${t("sftp.localMachine")}`,
              description: android ? undefined : "(Local)",
            },
            ...hosts.map((h) => ({
              value: h.id,
              label: `🖥️ ${h.label}`,
              description: `(${h.username}@${h.address})`,
            })),
          ]}
        />
      </div>

      {leftIsRemote && leftSessionId && (
        <button
          onClick={disconnectLeft}
          disabled={transferring}
          title="Disconnect and switch back to Local Machine"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-container)] text-[var(--text-muted)] hover:border-[var(--danger)]/40 hover:bg-[var(--danger)]/15 hover:text-[var(--danger)] transition cursor-pointer"
        >
          <Unplug size={12} />
        </button>
      )}
    </div>
  );

  // Header selector for Right Pane
  const rightHeaderSelector = (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <div className="flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--primary)]/30 bg-[var(--primary)]/10 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--primary)]">
        <Server size={12} />
        <span>{t("sftp.destination")}</span>
      </div>

      <div className="min-w-0 max-w-[260px] sm:max-w-xs flex-1">
        <CustomSelect
          value={rightHost?.id ?? ""}
          onChange={handleRightHostChange}
          disabled={rightLoading || transferring}
          placeholder={t("sftp.selectHost")}
          searchable
          compact
          options={[
            { value: "", label: t("sftp.selectHost") },
            ...hosts.map((h) => ({
              value: h.id,
              label: `🖥️ ${h.label}`,
              description: `(${h.username}@${h.address})`,
            })),
          ]}
        />
      </div>

      {rightSessionId && (
        <button
          onClick={disconnectRight}
          disabled={transferring}
          title="Disconnect SFTP Session"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-container)] text-[var(--text-muted)] hover:border-[var(--danger)]/40 hover:bg-[var(--danger)]/15 hover:text-[var(--danger)] transition cursor-pointer"
        >
          <Unplug size={12} />
        </button>
      )}
    </div>
  );

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--canvas)] p-3">
      {/* Error alert if any */}
      {error && (
        <div className="mb-3 flex items-start gap-2 rounded-md border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-3 py-2 text-xs text-[var(--danger)]">
          <AlertCircle size={14} className="shrink-0" />
          <span className="whitespace-pre-wrap">{error}</span>
        </div>
      )}

      {android && !leftIsRemote && storageMode !== "granted" && <div className="mb-2 flex flex-wrap gap-2">
        {storageMode !== "unsupported" && <button type="button" disabled={storageBusy || transferring} onClick={() => void enablePhoneFiles()} className="basis-full rounded-lg bg-[var(--primary)] px-3 py-2 text-xs font-semibold text-[var(--on-primary)] disabled:opacity-40">{ru ? "Разрешить доступ к памяти телефона" : "Allow phone storage access"}</button>}
        {storageMode !== "unsupported" && <p className="basis-full text-[10px] text-[var(--text-muted)]">{ru ? "Android попросит доступ к общей памяти. Файлы останутся на телефоне." : "Android will request shared storage access. Files stay on the phone."}</p>}
        <button type="button" disabled={picking || transferring || leftLoading} onClick={() => void importAndroid()} className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-high)] px-2 py-2 text-xs disabled:opacity-40">{ru ? "Добавить файлы" : "Add files"}</button>
        <button type="button" disabled={picking || transferring || selectedLeftFiles.length !== 1 || selectedLeftFiles[0]?.is_dir} onClick={() => void exportAndroid()} className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-high)] px-2 py-2 text-xs disabled:opacity-40">{ru ? "Сохранить в телефон" : "Save to phone"}</button>
      </div>}
      {pickerError && <p role="alert" className="mb-2 text-xs text-[var(--danger)] break-words">{pickerError}</p>}
      {/* Dual Pane + Center Transfer Buttons */}
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden md:flex-row">
        {/* Left Pane: Local or Remote 1 */}
        <FilePane
          headerLeft={leftHeaderSelector}
          path={leftPath}
          rootPath={android && !leftIsRemote ? localRoot : undefined}
          entries={leftEntries}
          loading={leftLoading}
          selectedFiles={selectedLeftFiles}
          onSelect={selectLeft}
          onSelectionReplace={replaceLeftSelection}
          onClearSelection={clearLeftSelection}
          onSelectAll={selectAllLeft}
          onNavigate={navigateLeft}
          onCreateFolder={createLeftFolder}
          onDeleteItems={deleteLeftItems}
          onRefresh={refreshLeft}
          onOpenFile={openLeftFile}
          disabled={leftDisabled}
          onTransfer={transferLeft}
          paneId="left"
          nativeDropActive={nativeDropPane === "left"}
          transferDisabled={rightDisabled || rightLoading}
          onDropEntries={handleDropEntries}
        />

        {/* Center Transfer Buttons & Bridge Badge */}
        <div className="flex shrink-0 items-center justify-center gap-2 px-1 md:flex-col">
          {isCloudToCloud && (
            <div
              className="mb-1 flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/15 text-[var(--accent)] shadow-sm transition hover:bg-[var(--accent)]/25 cursor-help"
              title={t("sftp.cloudBridgeInfo")}
            >
              <CloudLightning size={16} />
            </div>
          )}

          <button
            onClick={() => transferLeftToRight()}
            disabled={
              selectedLeftFiles.length === 0 ||
              rightDisabled ||
              leftDisabled ||
              leftLoading || rightLoading
            }
            title={getTransferButtonTitle(
              selectedLeftFiles,
              "leftToRight",
              leftTitle,
              rightTitle,
              leftIsRemote,
              rightIsRemote
            )}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--accent)] text-white shadow-md transition hover:bg-[var(--accent-hover)] disabled:opacity-20 cursor-pointer disabled:cursor-not-allowed"
          >
            <ArrowRight size={16} className="rotate-90 md:rotate-0" />
          </button>

          <button
            onClick={() => transferRightToLeft()}
            disabled={
              selectedRightFiles.length === 0 ||
              rightDisabled ||
              leftDisabled ||
              leftLoading || rightLoading
            }
            title={getTransferButtonTitle(
              selectedRightFiles,
              "rightToLeft",
              leftTitle,
              rightTitle,
              leftIsRemote,
              rightIsRemote
            )}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--accent)] text-white shadow-md transition hover:bg-[var(--accent-hover)] disabled:opacity-20 cursor-pointer disabled:cursor-not-allowed"
          >
            <ArrowLeft size={16} className="rotate-90 md:rotate-0" />
          </button>
        </div>

        {/* Right Pane: Remote Server 2 */}
        <FilePane
          headerLeft={rightHeaderSelector}
          path={rightPath}
          entries={rightEntries}
          loading={rightLoading}
          selectedFiles={selectedRightFiles}
          onSelect={selectRight}
          onSelectionReplace={replaceRightSelection}
          onClearSelection={clearRightSelection}
          onSelectAll={selectAllRight}
          onNavigate={navigateRight}
          onCreateFolder={createRightFolder}
          onDeleteItems={deleteRightItems}
          onRefresh={refreshRight}
          onOpenFile={openRightFile}
          disabled={rightDisabled}
          onTransfer={transferRight}
          paneId="right"
          nativeDropActive={nativeDropPane === "right"}
          transferDisabled={leftDisabled || leftLoading}
          onDropEntries={handleDropEntries}
        />
      </div>

      <TransferProgressOverlay />

      {/* Transfer-conflict modal (self-subscribing, renders null when idle) */}
      <TransferConflictModal />

      {/* In-App SFTP File Editor Modal */}
      {editingFile && (
        <FileEditorModal
          file={editingFile.file}
          isRemote={editingFile.isRemote}
          sessionId={editingFile.sessionId}
          onClose={() => setEditingFile(null)}
          onSaved={() => {
            if (editingFile.pane === "left") {
              navigatePane("left", leftPath);
            } else {
              navigatePane("right", rightPath);
            }
          }}
        />
      )}
    </div>
  );
}
