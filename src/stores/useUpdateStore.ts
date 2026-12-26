import { create } from "zustand";
import { getVersion } from "@tauri-apps/api/app";

interface UpdateState {
  currentVersion: string;
  latestVersion: string | null;
  hasUpdate: boolean;
  releaseUrl: string;
  releaseNotes: string | null;
  isChecking: boolean;
  lastChecked: number | null;
  error: string | null;
  init: () => Promise<void>;
  checkForUpdates: (manual?: boolean) => Promise<boolean>;
}

function parseSemver(v: string): number[] {
  return v.replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
}

export function isNewerVersion(latest: string, current: string): boolean {
  const l = parseSemver(latest);
  const c = parseSemver(current);
  for (let i = 0; i < Math.max(l.length, c.length); i++) {
    const lPart = l[i] ?? 0;
    const cPart = c[i] ?? 0;
    if (lPart > cPart) return true;
    if (lPart < cPart) return false;
  }
  return false;
}

export const useUpdateStore = create<UpdateState>((set, get) => ({
  currentVersion: "0.10.20",
  latestVersion: null,
  hasUpdate: false,
  releaseUrl: "https://github.com/WWWorm92/TermSH/releases",
  releaseNotes: null,
  isChecking: false,
  lastChecked: null,
  error: null,

  init: async () => {
    try {
      const ver = await getVersion();
      if (ver) {
        set({ currentVersion: ver });
      }
    } catch {
      // Running outside Tauri or preview; keep the compiled default version
    }

    // Auto-check on launch (fire & forget)
    get().checkForUpdates(false);
  },

  checkForUpdates: async (manual = false) => {
    // Prevent spamming check within 5 minutes unless manual
    const { lastChecked, isChecking, currentVersion } = get();
    const now = Date.now();
    if (!manual && lastChecked && now - lastChecked < 5 * 60 * 1000) {
      return get().hasUpdate;
    }

    if (isChecking) return get().hasUpdate;

    set({ isChecking: true, error: null });

    try {
      // Only a published release can be installed. A tag can exist while
      // Windows/Linux artifacts and their signed updater manifest are building.
      const controller = new AbortController();
      const timer = setTimeout(()=>controller.abort(),10000);
      let data: {tag_name?:string; html_url?:string; body?:string; draft?:boolean; prerelease?:boolean};
      try {
        const response = await fetch("https://api.github.com/repos/WWWorm92/TermSH/releases/latest", {
          headers: {Accept:"application/vnd.github.v3+json"}, signal:controller.signal,
        });
        if(!response.ok)throw new Error("No published release available");
        data=await response.json();
      } finally {clearTimeout(timer);}
      if(!data.tag_name || data.draft || data.prerelease)throw new Error("No published release available");
      const latestTag=data.tag_name;
      const targetUrl=data.html_url || "https://github.com/WWWorm92/TermSH/releases";
      const notes=data.body || null;

      const cleanLatest = latestTag.replace(/^v/, "");
      const cleanCurrent = currentVersion.replace(/^v/, "");
      const hasUpdate = isNewerVersion(cleanLatest, cleanCurrent);

      set({
        latestVersion: cleanLatest,
        hasUpdate,
        releaseUrl: targetUrl,
        releaseNotes: notes,
        isChecking: false,
        lastChecked: now,
        error: null,
      });

      return hasUpdate;
    } catch (err) {
      console.warn("Update check failed:", err);
      set({
        isChecking: false,
        lastChecked: now,
        error: "Failed to connect to update server.",
      });
      return false;
    }
  },
}));
