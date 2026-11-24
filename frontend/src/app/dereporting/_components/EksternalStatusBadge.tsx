import { CheckCircle2, Clock, XCircle } from "lucide-react";

export function EksternalStatusBadge({ status }: { status: string }) {
  if (status === "Diterima") {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--ds-status-success-bg)] text-[var(--ds-status-success-fg)] border border-[var(--ds-status-success-border)]">
        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
        Diterima
      </span>
    );
  }
  if (status === "Ditolak") {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--ds-status-danger-bg)] text-[var(--ds-status-danger-fg)] border border-[var(--ds-status-danger-border)]">
        <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
        Ditolak
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--ds-status-warning-bg)] text-[var(--ds-status-warning-fg)] border border-[var(--ds-status-warning-border)]">
      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
      Menunggu Tinjauan
    </span>
  );
}
