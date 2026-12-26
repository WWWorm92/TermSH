import { useEffect, useState, useCallback, useRef, lazy, Suspense } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { LogicalSize } from "@tauri-apps/api/dpi";
import { Server, Terminal, FolderOpen, KeyRound, Settings, Layers, Braces, Waypoints, Menu, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "./lib/api";
import { useVaultStore } from "./stores/useVaultStore";
import { useHostStore } from "./stores/useHostStore";
import { useSessionStore, restoreSavedSessions } from "./stores/useSessionStore";
import { useSnippetStore } from "./stores/useSnippetStore";
import { useTunnelStore } from "./stores/useTunnelStore";
import { useWorkspaceStore } from "./stores/useWorkspaceStore";
import { Sidebar, ActiveTab } from "./components/layout/Sidebar";
import { Header } from "./components/layout/Header";
import { ResizeHandles } from "./components/layout/ResizeHandles";
import { RdpView } from "./components/hosts/RdpView";
import { VncView } from "./components/hosts/VncView";
import { HostList } from "./components/hosts/HostList";
import { HostModal } from "./components/hosts/HostModal";
import { VaultModal } from "./components/vault/VaultModal";
import { AppLockScreen } from "./components/vault/AppLockScreen";
import { TerminalWorkspace } from "./components/terminal/TerminalWorkspace";
import { ErrorBoundary } from "./components/ui/ErrorBoundary";
import { ConfirmModal } from "./components/layout/ConfirmModal";
import { AuthPromptModal } from "./components/terminal/AuthPromptModal";
import { HostKeyChangedModal } from "./components/terminal/HostKeyChangedModal";
import { SnippetModal } from "./components/snippets/SnippetModal";
import { useKeychainStore } from "./stores/useKeychainStore";
import { useUpdateStore } from "./stores/useUpdateStore";
import { useAutoLock } from "./hooks/useAutoLock";

const WorkspaceView = lazy(() => import("./components/workspaces/WorkspaceView").then(m => ({ default: m.WorkspaceView })));
const SftpView = lazy(() => import("./components/sftp/SftpView").then(m => ({ default: m.SftpView })));
const TunnelView = lazy(() => import("./components/tunnels/TunnelView").then(m => ({ default: m.TunnelView })));
const SnippetView = lazy(() => import("./components/snippets/SnippetView").then(m => ({ default: m.SnippetView })));
const KeychainView = lazy(() => import("./components/keychain/KeychainView").then(m => ({ default: m.KeychainView })));
const SettingsView = lazy(() => import("./components/settings/SettingsView").then(m => ({ default: m.SettingsView })));

// Helper component for native-feel stacked views:
// Keeps views mounted in the DOM once visited, switching visibility in 0ms
// with zero unmount cost, zero redundant IPC fetches, and perfect scroll/input preservation.
/** Keep-alive page container; each page gets its own error boundary so one
 *  broken view can't blank the whole window (or tear down the terminals). */
function PageView({
  active,
  scope,
  children,
}: {
  active: boolean;
  scope: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="absolute inset-0 flex flex-col overflow-hidden"
      style={{
        visibility: active ? "visible" : "hidden",
        pointerEvents: active ? "auto" : "none",
        zIndex: active ? 5 : 0,
      }}
    >
      <ErrorBoundary scope={scope}>
        <Suspense fallback={<div className="flex flex-1 items-center justify-center" role="status" aria-label="Loading"><div className="h-5 w-5 animate-spin rounded-full border-2 border-[var(--border)] border-t-[var(--primary)]" /></div>}>
          {children}
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}

const isAndroid = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);

function AndroidNavigation({ active, navigate, close }: {
  active: ActiveTab; navigate: (tab: ActiveTab) => void; close: () => void;
}) {
  const { t, i18n } = useTranslation();
  const closeRef = useRef<HTMLButtonElement>(null);
  const ru = i18n.language.startsWith("ru");
  const hasUpdate = useUpdateStore(s => s.hasUpdate);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); close(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);
  const items = [
    { id: "hosts", icon: Server }, { id: "terminal", icon: Terminal },
    { id: "sftp", icon: FolderOpen }, { id: "keychain", icon: KeyRound },
    { id: "snippets", icon: Braces }, { id: "tunnels", icon: Waypoints },
    { id: "workspaces", icon: Layers }, { id: "settings", icon: Settings },
  ] as const;
  return <div className="fixed inset-0 z-40 flex">
    <button type="button" className="absolute inset-0 bg-black/55" aria-label={ru ? "Закрыть меню" : "Close menu"} onClick={close} tabIndex={-1} />
    <aside id="android-navigation" role="dialog" aria-modal="true" aria-label={ru ? "Навигация" : "Navigation"}
      className="relative flex h-full w-[min(82vw,304px)] flex-col border-r border-[var(--border)] bg-[var(--surface-low)] shadow-2xl pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
      <div className="flex min-h-14 shrink-0 items-center justify-between border-b border-[var(--border)] px-4">
        <strong className="text-base text-[var(--primary)]">TermSH</strong>
        <button ref={closeRef} type="button" onClick={close} aria-label={ru ? "Закрыть меню" : "Close menu"} className="flex h-11 w-11 items-center justify-center rounded-lg text-[var(--text-secondary)]"><X size={21} /></button>
      </div>
      <nav className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-3">
        {items.map(({ id, icon: Icon }) => <button key={id} type="button" onClick={() => { navigate(id); close(); }}
          className={`flex min-h-12 shrink-0 items-center gap-3 rounded-xl px-3 text-left text-sm font-medium ${id === active ? "bg-[var(--surface-high)] text-[var(--primary)]" : "text-[var(--text-secondary)] active:bg-[var(--surface-container)]"}`}
          aria-current={id === active ? "page" : undefined}>
          <Icon size={21} className="shrink-0" />
          <span>{t(`nav.${id}`, { defaultValue: id === "terminal" ? (ru ? "Терминал" : "Terminal") : id })}</span>
          {id === "settings" && hasUpdate ? <span className="ml-auto h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--primary)]" aria-label={ru ? "Доступно обновление" : "Update available"} /> : id === active && <span className="ml-auto h-2 w-2 shrink-0 rounded-full bg-[var(--primary)]" />}
        </button>)}
      </nav>
    </aside>
  </div>;
}

function AndroidHeader({ terminal, menuOpen, openMenu }: { terminal: boolean; menuOpen: boolean; openMenu: () => void }) {
  const { i18n } = useTranslation();
  const hasUpdate = useUpdateStore(s => s.hasUpdate);
  const tabs = useSessionStore(s => s.tabs);
  const active = useSessionStore(s => s.activeTabId);
  const choose = useSessionStore(s => s.setActiveTab);
  const close = useSessionStore(s => s.closeSession);
  return <header className="flex shrink-0 items-center gap-2 border-b border-[var(--border)] bg-[var(--surface-low)] px-3 py-2 pt-[max(8px,env(safe-area-inset-top))]">
    <button type="button" aria-label={i18n.language.startsWith("ru") ? "Открыть меню" : "Open menu"} aria-expanded={menuOpen} aria-controls={menuOpen ? "android-navigation" : undefined} onClick={openMenu} className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] active:bg-[var(--surface-container)]"><Menu size={23} />{hasUpdate && <span className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-[var(--primary)]" />}</button>
    <strong className="shrink-0 text-sm text-[var(--primary)]">TermSH</strong>
    {terminal && tabs.length > 0 && <>
      <select aria-label="SSH session" value={active ?? ""} onChange={event => choose(event.target.value)}
        className="min-w-0 flex-1 rounded-md bg-[var(--surface-container)] px-2 py-2 text-xs">
        {tabs.map(tab => <option key={tab.id} value={tab.id}>{tab.hostLabel}</option>)}
      </select>
      <button type="button" className="p-2" aria-label="Close session" onClick={() => active && void close(active)}><X size={18} /></button>
    </>}
  </header>;
}

function AndroidTerminalKeys() {
  const keys = [["Esc", "\x1b"], ["Tab", "\t"], ["Ctrl+C", "\x03"], ["Ctrl+D", "\x04"],
    ["↑", "\x1b[A"], ["↓", "\x1b[B"], ["←", "\x1b[D"], ["→", "\x1b[C"], ["Enter", "\r"]];
  const send = (data: string) => {
    const { activeTabId, tabs } = useSessionStore.getState();
    const tab = tabs.find(item => item.id === activeTabId);
    if (!tab?.connected || tab.isLocal) return;
    void api.writeSsh(tab.id, Array.from(new TextEncoder().encode(data))).catch(console.error);
  };
  return <div className="flex shrink-0 gap-1 overflow-x-auto border-t border-[var(--border)] bg-[var(--surface-low)] p-1.5 pb-[max(6px,env(safe-area-inset-bottom))]">
    {keys.map(([label, code]) => <button key={label} type="button" onPointerDown={event => event.preventDefault()} onClick={() => send(code)}
      className="min-h-9 shrink-0 rounded bg-[var(--surface-container)] px-3 font-mono text-xs">{label}</button>)}
  </div>;
}

function App() {
  const [androidMenuOpen, setAndroidMenuOpen] = useState(false);
  const closeAndroidMenu = useCallback(() => setAndroidMenuOpen(false), []);
  const [vncTabs, setVncTabs] = useState<{id:string; address:string; port:number; hostId?: string; protocol?: "rdp" | "vnc"}[]>([]);
  const [activeVnc, setActiveVnc] = useState<string | null>(null);
  const [fullscreenRemote, setFullscreenRemote] = useState<string | null>(null);
  const [activeNav, setActiveNav] = useState<ActiveTab>("hosts");
  const [visitedTabs, setVisitedTabs] = useState<Set<ActiveTab>>(() => new Set(["hosts"]));

  const isUnlocked = useVaultStore((s) => s.isUnlocked);
  const isAppLocked = useVaultStore((s) => s.isAppLocked);
  const refreshVault = useVaultStore((s) => s.refresh);
  const refreshHosts = useHostStore((s) => s.refresh);
  const refreshKeychain = useKeychainStore((s) => s.refresh);
  const tabsCount = useSessionStore((s) => s.tabs.length);
  const prevTabsCountRef = useRef(tabsCount);

  const handleNavChange = useCallback((tab: ActiveTab) => {
    setActiveVnc(null);
    setActiveNav(tab);
    setVisitedTabs((prev) => {
      if (prev.has(tab)) return prev;
      const next = new Set(prev);
      next.add(tab);
      return next;
    });
  }, []);

  const openRemote = useCallback((protocol: "rdp"|"vnc", address: string, port: number, hostId?: string) => {
    if (!useVaultStore.getState().isUnlocked) {useVaultStore.getState().openUnlockPrompt();return;}
    const existing = vncTabs.find(tab => (tab.protocol ?? "vnc") === protocol && tab.address === address && tab.port === port && tab.hostId === hostId);
    if (existing) {setActiveVnc(existing.id);return;}
    const id=crypto.randomUUID();setVncTabs(t=>[...t,{id,address,port,hostId,protocol}]);setActiveVnc(id);
  },[vncTabs]);
  const openRdp = useCallback((address:string,port:number,hostId?:string)=>openRemote("rdp",address,port,hostId),[openRemote]);
  const openVnc = useCallback((address:string,port:number,hostId?:string)=>openRemote("vnc",address,port,hostId),[openRemote]);

  const openHosts = useCallback(() => handleNavChange("hosts"), [handleNavChange]);
  const openTerminal = useCallback(() => handleNavChange("terminal"), [handleNavChange]);
  const openSftp = useCallback(() => handleNavChange("sftp"), [handleNavChange]);
  const openTunnels = useCallback(() => handleNavChange("tunnels"), [handleNavChange]);
  const openWorkspaces = useCallback(() => handleNavChange("workspaces"), [handleNavChange]);
  const openKeychain = useCallback(() => handleNavChange("keychain"), [handleNavChange]);

  // Active auto-lock watcher based on user settings (idle timer, focus loss, on-close).
  useAutoLock();


  // Enforce small minimum window size (480x360) so users can snap/tile to half screen
  // on sub-1080p displays (e.g. 1366x768 half is 683px, 1280x800 half is 640px).
  useEffect(() => {
    if (isAndroid) return;
    getCurrentWindow()
      .setMinSize(new LogicalSize(480, 360))
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshVault();
    void useUpdateStore.getState().init();
  }, [refreshVault]);

  useEffect(() => {
    if (isUnlocked) {
      // Preload all domain data in parallel on unlock so sidebar badges and tabs
      // are instantly available with zero spinner delay.
      refreshHosts().then(() => {
        if (useVaultStore.getState().isUnlocked) restoreSavedSessions(useHostStore.getState().hosts);
      });
      refreshKeychain();
      useSnippetStore.getState().refresh();
      useTunnelStore.getState().refresh();
      useWorkspaceStore.getState().refresh();
    }
  }, [isUnlocked, refreshHosts, refreshKeychain]);

  // When a new tab/session is opened, switch to the terminal view;
  // when all tabs close, automatically return to hosts view.
  // Note: Only tracks tabsCount changes, so switching active tabs causes ZERO App re-renders.
  useEffect(() => {
    if (tabsCount > prevTabsCountRef.current) {
      handleNavChange("terminal");
    } else if (prevTabsCountRef.current > 0 && tabsCount === 0 && activeNav === "terminal") {
      handleNavChange("hosts");
    }
    prevTabsCountRef.current = tabsCount;
  }, [tabsCount, activeNav, handleNavChange]);

  // Disable default browser context menu across the app (sidebar, empty areas, cards).
  // Dedicated custom context menus (Terminal in XtermView, Tabs in Header) handle their own events.
  useEffect(() => {
    function handleGlobalContextMenu(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      const isInput = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA");
      if (!isInput) {
        e.preventDefault();
      }
    }
    window.addEventListener("contextmenu", handleGlobalContextMenu);
    return () => window.removeEventListener("contextmenu", handleGlobalContextMenu);
  }, []);

  useEffect(() => { if (isAppLocked || !isUnlocked) closeAndroidMenu(); }, [isAppLocked, isUnlocked, closeAndroidMenu]);
  const showTerminal = activeNav === "terminal";
  const remoteFullscreen = Boolean(fullscreenRemote && fullscreenRemote === activeVnc && isUnlocked && !isAppLocked);
  const windowTransition = useRef(Promise.resolve());
  const previousFullscreen = useRef(false);
  useEffect(() => {
    if (fullscreenRemote && !remoteFullscreen) setFullscreenRemote(null);
  }, [fullscreenRemote, remoteFullscreen]);
  useEffect(() => {
    if (!remoteFullscreen) return;
    if (isAndroid) {
      windowTransition.current=windowTransition.current.then(()=>invoke<void>("android_remote_fullscreen",{enabled:true})).catch(console.warn);
      return ()=>{windowTransition.current=windowTransition.current.then(()=>invoke<void>("android_remote_fullscreen",{enabled:false})).catch(console.warn);};
    }
    const win = getCurrentWindow();
    windowTransition.current = windowTransition.current.then(async () => {
      previousFullscreen.current = await win.isFullscreen();
      await win.setFullscreen(true);
    }).catch(console.warn);
    return () => {
      windowTransition.current = windowTransition.current.then(() => win.setFullscreen(previousFullscreen.current)).catch(console.warn);
    };
  },[remoteFullscreen]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!activeVnc || !isUnlocked || isAppLocked || !e.ctrlKey || !e.altKey || e.code !== "Enter") return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat) setFullscreenRemote(id => id === activeVnc ? null : activeVnc);
    };
    window.addEventListener("keydown",key,true);
    return () => window.removeEventListener("keydown",key,true);
  },[activeVnc,isUnlocked,isAppLocked]);

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-[var(--canvas)] text-[var(--text-primary)]">
      {/* Invisible edge/corner handles restoring OS resize cursors on this frameless window */}
      {!remoteFullscreen && !isAndroid && <ResizeHandles />}

      {/* Top Unified Frameless Window Bar (Termius-style: Menu + Tabs + Window Controls) */}
      {!remoteFullscreen && (isAndroid ? <AndroidHeader terminal={showTerminal && !activeVnc} menuOpen={androidMenuOpen} openMenu={() => setAndroidMenuOpen(true)} /> : <Header
        activeNav={activeNav}
        onGoHome={openHosts}
        onSelectTab={openTerminal}
        isTerminalActive={showTerminal}
      />)}

      {!remoteFullscreen && vncTabs.length > 0 && <div className="flex shrink-0 gap-2 overflow-x-auto p-1">
        <button onClick={() => setActiveVnc(null)}>Workspace</button>
        {vncTabs.map(t => <button key={t.id} onClick={() => setActiveVnc(t.id)} aria-pressed={activeVnc===t.id} className={activeVnc===t.id?"font-bold":""}>{t.protocol === "rdp" ? "RDP" : "VNC"} · {t.address}:{t.port}</button>)}
      </div>}
      {/* Main Workspace Body */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left Obsidian Sidebar — hidden when terminal is active so terminal gets fullscreen width */}
        {!remoteFullscreen && !showTerminal && !isAndroid && (
          <Sidebar
            activeNav={activeNav}
            onNavChange={handleNavChange}
          />
        )}

        {/* Viewport Content Area */}
        <main className="relative flex flex-1 overflow-hidden bg-[var(--canvas)]">
          {isUnlocked && !isAppLocked && vncTabs.map(t => <div key={t.id} className="absolute inset-0 z-20 bg-[var(--canvas)]" style={{visibility:activeVnc===t.id?"visible":"hidden",pointerEvents:activeVnc===t.id?"auto":"none"}}><ErrorBoundary scope="vnc"><RemoteView protocol={t.protocol} address={t.address} port={t.port} hostId={t.hostId} active={activeVnc===t.id} fullscreen={remoteFullscreen && fullscreenRemote===t.id} onToggleFullscreen={() => setFullscreenRemote(id=>id===t.id?null:t.id)} onClose={() => {setVncTabs(ts=>ts.filter(x=>x.id!==t.id));setActiveVnc(a=>a===t.id?null:a);}} /></ErrorBoundary></div>)}
          {/* Terminal sessions stay mounted and retain their layout geometry (never collapse to 0x0),
              preventing bogus SIGWINCH resize events (which breaks htop/curses TUIs). */}
          <ErrorBoundary scope="terminal">
            <TerminalWorkspace
              visible={showTerminal && !activeVnc && !isAppLocked}
              onOpenWorkspaces={openWorkspaces}
            />
          </ErrorBoundary>

          {/* Lazy-mounted Native-Grade Keep-Alive Views:
              Each view is mounted on first visit and preserved across tab switches.
              Switches happen in 0ms (1 frame), scroll positions are remembered,
              and inputs/folder drill-downs stay intact. */}
          {visitedTabs.has("workspaces") && (
            <PageView active={!activeVnc && !isAppLocked && activeNav === "workspaces"} scope="workspaces">
              <WorkspaceView onOpenTerminal={openTerminal} />
            </PageView>
          )}

          {visitedTabs.has("hosts") && (
            <PageView active={!activeVnc && !isAppLocked && activeNav === "hosts"} scope="hosts">
              <HostList
                active={!activeVnc && !isAppLocked && isUnlocked && activeNav === "hosts"}
                onOpenTerminal={openTerminal}
                onOpenRdp={openRdp}
                onOpenVnc={openVnc}
                onOpenSftp={openSftp}
                onOpenTunnels={openTunnels}
              />
            </PageView>
          )}

          {visitedTabs.has("sftp") && (
            <PageView active={!activeVnc && !isAppLocked && activeNav === "sftp"} scope="sftp">
              <SftpView active={!activeVnc && !isAppLocked && activeNav === "sftp"} />
            </PageView>
          )}

          {visitedTabs.has("keychain") && (
            <PageView active={!activeVnc && !isAppLocked && activeNav === "keychain"} scope="keychain">
              <KeychainView />
            </PageView>
          )}

          {visitedTabs.has("tunnels") && (
            <PageView active={!activeVnc && !isAppLocked && activeNav === "tunnels"} scope="tunnels">
              <TunnelView />
            </PageView>
          )}

          {visitedTabs.has("snippets") && (
            <PageView active={!activeVnc && !isAppLocked && activeNav === "snippets"} scope="snippets">
              <SnippetView />
            </PageView>
          )}

          {visitedTabs.has("settings") && (
            <PageView active={!activeVnc && !isAppLocked && activeNav === "settings"} scope="settings">
              <SettingsView />
            </PageView>
          )}
        </main>
      </div>

      {isAndroid && showTerminal && !activeVnc && <AndroidTerminalKeys />}
      {isAndroid && androidMenuOpen && isUnlocked && !isAppLocked && <AndroidNavigation active={activeNav} navigate={handleNavChange} close={closeAndroidMenu} />}

      {/* Full App Lock Screen (Header padlock): opaque overlay above everything,
          sessions/terminals keep running underneath */}
      {isAppLocked && <AppLockScreen />}

      {/* Vault Setup/Unlock Modal (superseded by AppLockScreen while app-locked) */}
      {!isUnlocked && !isAppLocked && <VaultModal />}

      {/* Host Create/Edit Modal */}
      <HostModal onOpenKeychain={openKeychain} />

      {/* Snippet Create/Edit Modal */}
      <SnippetModal />

      {/* App-wide Delete & Action Confirmation Modal */}
      <ConfirmModal />

      {/* SSH keyboard-interactive prompts (password / 2FA code) */}
      <AuthPromptModal />
      <HostKeyChangedModal />
    </div>
  );
}

export default App;

function RemoteView({protocol, ...props}: {protocol?: "rdp" | "vnc"; address:string; port:number; hostId?:string; active?:boolean; fullscreen?:boolean; onToggleFullscreen?:()=>void; onClose:()=>void}) { return protocol === "rdp" ? <RdpView {...props}/> : <VncView {...props}/>; }
