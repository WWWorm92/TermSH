import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Loader2, RotateCw, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useSftpStore, type TransferJob } from "../../stores/useSftpStore";
import { formatBytes } from "../../lib/format";

function jobName(job: TransferJob): string {
  return job.roots.length === 1 ? job.roots[0].name : `${job.roots.length} items`;
}

function destination(job: TransferJob): string {
  return `${job.target.host?.label ?? "Local"}:${job.target.path}`;
}

function formatEta(seconds: number): string {
  const total = Math.ceil(seconds);
  if (total < 60) return `${total}s`;
  if (total < 3600) return `${Math.floor(total / 60)}m ${total % 60}s`;
  return `${Math.floor(total / 3600)}h ${Math.floor((total % 3600) / 60)}m`;
}

/** Docked transfer manager. Only this subtree subscribes to byte progress. */
export function TransferProgressOverlay() {
  const { t } = useTranslation();
  const transferring = useSftpStore(s => s.transferring);
  const progress = useSftpStore(s => s.transferProgress);
  const message = useSftpStore(s => s.transferMessage);
  const cancelTransfer = useSftpStore(s => s.cancelTransfer);
  const cancelling = useSftpStore(s => s.cancelRequested);
  const activeJob = useSftpStore(s => s.activeJob);
  const queue = useSftpStore(s => s.transferQueue);
  const history = useSftpStore(s => s.transferHistory);
  const removeQueued = useSftpStore(s => s.removeQueuedTransfer);
  const retry = useSftpStore(s => s.retryTransfer);
  const clearHistory = useSftpStore(s => s.clearTransferHistory);
  const [expanded, setExpanded] = useState(true);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (!transferring) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [transferring]);

  const percent = progress && progress.bytesTotal > 0
    ? Math.min(100, Math.floor(progress.bytesDone / progress.bytesTotal * 100))
    : progress && progress.total > 0 ? Math.floor(progress.done / progress.total * 100) : 0;
  const elapsed = progress ? Math.max(0, (now - progress.startedAt) / 1000) : 0;
  const speed = elapsed >= 1 && progress ? progress.bytesDone / elapsed : 0;
  const eta = speed > 0 && progress ? Math.max(0, progress.bytesTotal - progress.bytesDone) / speed : null;
  const control = "rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-container)] hover:text-[var(--text-primary)] disabled:opacity-40";

  return (
    <section className="mt-2 shrink-0 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--sidebar)] text-xs">
      <div className="flex items-center gap-2 px-3 py-1.5">
        <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left font-semibold text-[var(--text-primary)]"
          onClick={() => setExpanded(value => !value)} aria-expanded={expanded}>
          {expanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          {t("sftp.transfers", { defaultValue: "Transfers" })}
          <span className="font-normal text-[var(--text-muted)]">
            {queue.length} {t("sftp.queued", { defaultValue: "queued" })}
          </span>
          {transferring && <span className="ml-auto shrink-0 font-mono text-[var(--primary)]">{progress ? `${percent}%` : "…"}</span>}
        </button>
        {!!history.length && <button type="button" className={control} onClick={clearHistory} title={t("sftp.clearHistory", { defaultValue: "Clear history" })}>
          {t("sftp.clearHistory", { defaultValue: "Clear history" })}
        </button>}
      </div>
      {expanded && <div className="max-h-44 overflow-y-auto border-t border-[var(--border)]">
        {activeJob && <div className="space-y-1 px-3 py-2">
          <div className="flex items-center gap-2">
            <Loader2 className="shrink-0 animate-spin text-[var(--primary)]" size={14} />
            <span className="min-w-0 flex-1 truncate font-medium text-[var(--text-primary)]" title={destination(activeJob)}>
              {cancelling ? t("sftp.overlay.cancelling", { defaultValue: "Cancelling…" }) : jobName(activeJob)}
            </span>
            <span className="shrink-0 font-mono text-[var(--text-muted)]">{progress ? `${percent}%` : "…"}</span>
            <button type="button" disabled={cancelling || !transferring} onClick={cancelTransfer} className={control}
              aria-label={t("sftp.cancelTransfer")} title={t("sftp.cancelTransfer")}><X size={14} /></button>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-[var(--border)]">
            <div className={`h-full rounded-full bg-[var(--primary)] ${progress ? "transition-[width] duration-150" : "animate-pulse"}`}
              style={{ width: progress ? `${percent}%` : "33%" }} />
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10px] text-[var(--text-muted)]">
            <span>{progress ? `${formatBytes(progress.bytesDone)} / ${formatBytes(progress.bytesTotal)}` : t("sftp.overlay.preparing")}</span>
            {progress && <span>{progress.done}/{progress.total}</span>}
            {speed > 0 && <span>{formatBytes(speed)}/s</span>}
            {eta !== null && <span>~{formatEta(eta)}</span>}
            <span className="min-w-0 flex-1 truncate" title={message ?? ""}>{cancelling ? message : progress?.currentFile?.name ?? message}</span>
          </div>
        </div>}
        {queue.map(job => <div key={job.id} className="flex items-center gap-2 border-t border-[var(--border)] px-3 py-1.5">
          <span className="shrink-0 text-[var(--text-muted)]">{t("sftp.waiting", { defaultValue: "Waiting" })}</span>
          <span className="min-w-0 truncate text-[var(--text-primary)]">{jobName(job)}</span>
          <span className="min-w-0 flex-1 truncate text-[var(--text-muted)]" title={destination(job)}>→ {destination(job)}</span>
          <button type="button" className={control} onClick={() => removeQueued(job.id)} aria-label={t("sftp.removeQueued", { defaultValue: "Remove from queue" })} title={t("sftp.removeQueued", { defaultValue: "Remove from queue" })}><X size={14} /></button>
        </div>)}
        {history.map(item => <div key={item.job.id} className="flex items-center gap-2 border-t border-[var(--border)] px-3 py-1.5">
          <span className={`shrink-0 ${item.status === "failed" ? "text-[var(--danger)]" : "text-[var(--text-muted)]"}`}>
            {t(`sftp.transferStatus.${item.status}`, { defaultValue: item.status })}
          </span>
          <span className="min-w-0 truncate text-[var(--text-primary)]">{jobName(item.job)}</span>
          <span className="min-w-0 flex-1 truncate text-[var(--text-muted)]" title={item.message ?? destination(item.job)}>{item.message ?? destination(item.job)}</span>
          {item.status !== "completed" && <button type="button" className={control} onClick={() => retry(item.job.id)}
            title={t("sftp.retryTransfer", { defaultValue: "Retry entire transfer" })} aria-label={t("sftp.retryTransfer", { defaultValue: "Retry entire transfer" })}><RotateCw size={14} /></button>}
        </div>)}
        {!activeJob && !queue.length && !history.length && <div className="px-3 py-2 text-[var(--text-muted)]">{t("sftp.noTransfers", { defaultValue: "No transfers" })}</div>}
      </div>}
    </section>
  );
}
