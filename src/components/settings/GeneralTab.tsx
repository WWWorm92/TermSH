import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { HostCsvTransfer } from "./HostCsvTransfer";
import { Globe, Cpu, Shield, Layers, ArrowUpCircle, CheckCircle2, RotateCw, ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useUpdateStore } from "../../stores/useUpdateStore";
import { SupportedLanguage, SUPPORTED_LANGUAGES } from "../../i18n";
import { CustomSelect } from "../ui/CustomSelect";
import { openExternalUrl } from "../../lib/openUrl";

export function GeneralTab() {
  const { t, i18n } = useTranslation();
  const ru = i18n.language.startsWith('ru');
  const isAndroid = /Android/i.test(navigator.userAgent);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<{received:number;total:number} | null>(null);
  const [installNotice, setInstallNotice] = useState<string | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const installUpdate = async () => {
    if (!window.confirm(ru ? 'Активные SSH-сессии будут закрыты. Обновить приложение?' : 'Active SSH sessions will close. Install update?')) return;
    setInstalling(true); setInstallError(null); setInstallNotice(null); setProgress(null);
    let unlisten: (() => void) | undefined;
    try {
      if (isAndroid) {
        if (!latestVersion) throw new Error("No update version");
        unlisten = await listen<{received:number;total:number}>("android-update-progress", event => setProgress(event.payload));
        const status = await invoke<string>("android_install_update", { version: latestVersion });
        if (status === "permission_required") setInstallNotice(ru ? "Разреши TermSH устанавливать приложения в настройках Android, вернись и нажми обновление ещё раз." : "Allow TermSH to install apps in Android settings, return, then tap update again.");
        else if (status === "installer_opened") setInstallNotice(ru ? "Подтверди установку в системном окне." : "Confirm installation in the Android installer.");
      } else await invoke("install_signed_update");
    } catch (e) { setInstallError(String(e)); } finally { unlisten?.(); setInstalling(false); }
  };
  const { language, setLanguage } = useSettingsStore();
  const { currentVersion, latestVersion, hasUpdate, releaseUrl, isChecking, checkForUpdates, error } =
    useUpdateStore();

  return (
    <div className="space-y-5">
      <InterfaceThemePicker />
      <HostCsvTransfer />
      {/* ── Section 1: Language ────────────────────────────────────────────── */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-low)] p-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--primary)]/30 bg-[var(--primary)]/10 text-[var(--primary)]">
              <Globe size={22} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {t("settings.general.languageTitle")}
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">
                {t("settings.general.languageDesc")}
              </p>
            </div>
          </div>

          <div className="w-56 shrink-0">
            <CustomSelect
              value={language}
              onChange={(val) => setLanguage(val as SupportedLanguage)}
              options={SUPPORTED_LANGUAGES.map((lang) => ({
                value: lang.code,
                label: lang.nativeName,
                description: lang.label !== lang.nativeName ? `(${lang.label})` : undefined,
              }))}
            />
          </div>
        </div>
      </div>

      {/* ── Section 2: Software Updates ────────────────────────────────────── */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-low)] p-5 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <div
              className={`flex h-11 w-11 items-center justify-center rounded-xl shrink-0 ${
                hasUpdate
                  ? "bg-[var(--primary)]/15 text-[var(--primary)] border border-[var(--primary)]/30"
                  : "bg-[var(--surface-container)] text-[var(--text-muted)]"
              }`}
            >
              {hasUpdate ? (
                <ArrowUpCircle size={22} className="animate-bounce" />
              ) : (
                <CheckCircle2 size={22} className="text-[var(--success)]" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                  {hasUpdate
                    ? t("settings.general.updateAvailable", { version: latestVersion })
                    : isAndroid && error ? (ru ? "Обновления недоступны" : "Updates unavailable") : t("settings.general.upToDate")}
                </h4>
                {hasUpdate && (
                  <span className="rounded bg-[var(--primary)]/15 px-2 py-0.5 text-[10px] font-mono font-semibold text-[var(--primary)] border border-[var(--primary)]/30 animate-pulse">
                    {t("settings.general.newUpdateBadge")}
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                {hasUpdate
                  ? t("settings.general.updateVersionDetails", { latestVersion, currentVersion })
                  : t("settings.general.latestVersionDetails", { currentVersion })}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hasUpdate && releaseUrl && (
              <button
                onClick={installUpdate}
                disabled={installing}
                className="flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3.5 py-2 text-xs font-semibold text-[var(--on-primary)] hover:bg-[var(--primary)]/90 transition-colors cursor-pointer"
              >
                <ArrowUpCircle size={13} />
                {installing ? (ru ? "Обновление…" : "Updating…") : (ru ? "Обновить сейчас" : "Update now")}
              </button>
            )}
            <button
              onClick={() => checkForUpdates(true)}
              disabled={isChecking || installing}
              className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-high)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-highest)] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <RotateCw size={13} className={isChecking ? "animate-spin text-[var(--primary)]" : ""} />
              {isChecking ? t("settings.general.checkingUpdates") : t("settings.general.checkForUpdates")}
            </button>
          </div>
        </div>
        {isAndroid && installing && progress && <div role="status" className="space-y-1"><progress className="w-full h-2" value={progress.total > 0 ? progress.received : undefined} max={progress.total || 1}/><p className="text-xs text-[var(--text-muted)]">{(progress.received / (1024*1024)).toFixed(1)} MB{progress.total > 0 ? ` / ${(progress.total / (1024*1024)).toFixed(1)} MB` : ""}</p></div>}
        {installNotice && <p role="status" className="text-xs text-[var(--text-muted)]">{installNotice}</p>}
        {isAndroid && error && <p role="status" className="text-xs text-[var(--text-muted)]">{ru ? (latestVersion ? "Не удалось проверить обновления." : "Подписанные Android-релизы пока недоступны.") : error}</p>}
        {isAndroid && hasUpdate && <p className="text-xs text-[var(--text-muted)]">{ru ? "Android попросит подтвердить установку. Сессии закроются при обновлении." : "Android will ask you to confirm installation. Sessions will close when updating."}</p>}
        {installError && <p className="text-xs text-[var(--text-muted)]">{installError} <button className="underline" onClick={() => openExternalUrl(releaseUrl)}>{ru ? 'Скачать вручную' : 'Download manually'}</button></p>}
      </div>

      {/* ── Section 3: App Banner & Architecture ───────────────────────────── */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-low)] p-6 shadow-sm">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--primary)]/15 text-[var(--primary)] shrink-0">
            <Cpu size={26} />
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <h3 className="text-base font-semibold text-[var(--text-primary)]">TermSH</h3>
              <span className="rounded bg-[var(--primary)]/15 px-2 py-0.5 text-[10px] font-mono font-semibold text-[var(--primary)] border border-[var(--primary)]/30">
                v{currentVersion}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {t("settings.general.appInfoDesc")}
            </p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-container)]/40 p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
              <Shield size={14} className="text-[var(--primary)]" />
              <span>{t("settings.general.zeroKnowledgeTitle")}</span>
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              {t("settings.general.zeroKnowledgeDesc")}
            </p>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-container)]/40 p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
              <Layers size={14} className="text-[var(--secondary)]" />
              <span>{t("settings.general.localFirstTitle")}</span>
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              {t("settings.general.localFirstDesc")}
            </p>
          </div>

        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-[var(--border)] pt-4">
          <button
            onClick={() => openExternalUrl("https://github.com/WWWorm92/TermSH")}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-high)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-highest)] transition-colors cursor-pointer"
          >
            <ExternalLink size={12} />
            {t("settings.general.viewOnGithub")}
          </button>
        </div>
      </div>
    </div>
  );
}

function InterfaceThemePicker() {
  const { t, i18n } = useTranslation();
  const ru = i18n.language.startsWith("ru");
  const themes = [
    { id: "gray", label: ru ? "Серая" : "Gray", colors: ["#292929","#303030","#818cf8"] },
    { id: "graphite", label: ru ? "Графит" : "Graphite", colors: ["#1b1b1b","#202020","#818cf8"] },
    { id: "slate", label: ru ? "Сланец" : "Slate", colors: ["#29313d","#303846","#93b4ff"] },
    { id: "warm", label: ru ? "Тёплая" : "Warm", colors: ["#302d2a","#383532","#e2b78a"] },
  ];
  return <section className="rounded-xl border border-[var(--border)] bg-[var(--surface-low)] p-5">
    <h3 className="text-sm font-semibold mb-3">{t("settings.interfaceTheme", { defaultValue: ru ? "Тема интерфейса" : "Interface theme" })}</h3>
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {themes.map(theme => <button key={theme.id} type="button" className="rounded-lg border border-[var(--border-subtle)] p-2 text-left hover:border-[var(--primary)] focus-visible:outline-2 focus-visible:outline-[var(--primary)]" onClick={() => { document.documentElement.dataset.termshTheme = theme.id; try { localStorage.setItem("termsh-interface-theme", theme.id); } catch {} }}>
        <div className="flex h-12 overflow-hidden rounded-md mb-2" style={{background:theme.colors[1]}}><div className="w-1/4" style={{background:theme.colors[0]}}/><div className="m-2 h-2 w-8 rounded" style={{background:theme.colors[2]}}/></div>
        <span className="text-xs">{theme.label}</span>
      </button>)}
    </div>
  </section>;
}
