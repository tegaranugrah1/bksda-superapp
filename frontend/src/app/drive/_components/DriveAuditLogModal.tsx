"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RotateCcw,
  Search,
  Shield,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { formatBytes } from "@/lib/utils";
import { DriveUnitItem } from "./DriveSidebar";

interface AuditLogRow {
  id: number;
  user_id: number | null;
  actor_name: string;
  action: string;
  office_scope: number | null;
  office_name: string;
  method: string;
  url: string;
  status_code: number;
  payload: Record<string, unknown>;
  created_at: string | null;
}

interface DriveAuditLogModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  units: DriveUnitItem[];
  isGlobal: boolean;
  managedUnitIds: number[];
}

function getErrMessage(err: unknown, fallback: string): string {
  const e = err as { response?: { data?: { message?: string } } };
  return e?.response?.data?.message || fallback;
}

function summarizePayload(payload: Record<string, unknown>): string {
  const parts: string[] = [];
  if (
    typeof payload.old_quota_bytes === "number" &&
    typeof payload.new_quota_bytes === "number"
  ) {
    parts.push(
      `${formatBytes(payload.old_quota_bytes)} -> ${formatBytes(payload.new_quota_bytes)}`
    );
  }
  if (typeof payload.share_type === "string") {
    parts.push(`Tipe share: ${payload.share_type}`);
  }
  if (typeof payload.reason === "string") {
    parts.push(`Alasan: ${payload.reason}`);
  }
  if (typeof payload.result === "string") {
    parts.push(`Hasil: ${payload.result}`);
  }
  return parts.join(" • ") || "Aktivitas administratif Drive";
}

export function DriveAuditLogModal({
  open,
  onOpenChange,
  units,
  isGlobal,
  managedUnitIds,
}: DriveAuditLogModalProps) {
  const availableUnits = isGlobal
    ? units
    : units.filter((u) => managedUnitIds.includes(u.id));

  const [unitFilter, setUnitFilter] = useState<string>("");
  const [actionFilter, setActionFilter] = useState<string>("");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [page, setPage] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [meta, setMeta] = useState({
    current_page: 1,
    last_page: 1,
    per_page: 15,
    total: 0,
  });

  const loadLogs = useCallback(
    async (targetPage: number) => {
      setLoading(true);
      setError(null);
      try {
        const params: Record<string, string | number> = {
          page: targetPage,
          per_page: 15,
        };
        if (unitFilter) params.unit_id = unitFilter;
        if (actionFilter.trim()) params.action = actionFilter.trim();
        if (dateFrom) params.date_from = dateFrom;
        if (dateTo) params.date_to = dateTo;

        const res = await api.get("/drive/admin/audit-logs", { params });
        setLogs(Array.isArray(res.data?.data) ? res.data.data : []);
        if (res.data?.meta) {
          setMeta(res.data.meta);
        }
      } catch (err) {
        setError(getErrMessage(err, "Gagal memuat log audit Drive."));
      } finally {
        setLoading(false);
      }
    },
    [unitFilter, actionFilter, dateFrom, dateTo]
  );

  useEffect(() => {
    if (open) {
      loadLogs(page);
    }
  }, [open, page, loadLogs]);

  const handleApplyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    if (page === 1) {
      loadLogs(1);
    } else {
      setPage(1);
    }
  };

  const handleResetFilters = () => {
    setUnitFilter("");
    setActionFilter("");
    setDateFrom("");
    setDateTo("");
    setPage(1);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-module="drive"
        className="max-w-3xl max-h-[88vh] flex flex-col rounded-2xl p-5 sm:p-6 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
      >
        <DialogHeader className="shrink-0">
          <DialogTitle className="text-base font-semibold flex items-center gap-2 text-[var(--ds-fg)]">
            <Shield
              className="w-5 h-5 text-[var(--module-primary)] shrink-0"
              aria-hidden="true"
            />
            Log Audit Administratif Drive
          </DialogTitle>
          <DialogDescription className="text-xs text-[var(--ds-fg-muted)]">
            {isGlobal
              ? "Riwayat aktivitas administratif Drive di seluruh satuan kerja (tidak termasuk berkas pribadi Drive Saya)."
              : "Riwayat aktivitas administratif Drive yang terisolasi pada satuan kerja yang Anda kelola."}
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={handleApplyFilters}
          className="shrink-0 mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-muted)]/40 p-3"
        >
          <div className="space-y-1">
            <Label
              htmlFor="audit-filter-unit"
              className="text-[11px] font-semibold text-[var(--ds-fg-secondary)]"
            >
              Satuan Kerja
            </Label>
            <select
              id="audit-filter-unit"
              data-testid="audit-filter-unit"
              value={unitFilter}
              onChange={(e) => {
                setUnitFilter(e.target.value);
                setPage(1);
              }}
              className="w-full h-9 px-2.5 rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] text-[var(--ds-fg)] text-xs focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30"
            >
              <option value="">
                {isGlobal ? "Semua Satuan Kerja" : "Kantor Terkelola"}
              </option>
              {availableUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <Label
              htmlFor="audit-filter-action"
              className="text-[11px] font-semibold text-[var(--ds-fg-secondary)]"
            >
              Cari Aksi
            </Label>
            <Input
              id="audit-filter-action"
              data-testid="audit-filter-action"
              placeholder="Contoh: Quota, Share"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="h-9 rounded-xl text-xs"
            />
          </div>

          <div className="space-y-1">
            <Label
              htmlFor="audit-filter-from"
              className="text-[11px] font-semibold text-[var(--ds-fg-secondary)]"
            >
              Dari Tanggal
            </Label>
            <Input
              id="audit-filter-from"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="h-9 rounded-xl text-xs"
            />
          </div>

          <div className="space-y-1 flex flex-col justify-end">
            <Label
              htmlFor="audit-filter-to"
              className="text-[11px] font-semibold text-[var(--ds-fg-secondary)]"
            >
              Sampai Tanggal
            </Label>
            <div className="flex items-center gap-1.5">
              <Input
                id="audit-filter-to"
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="h-9 rounded-xl text-xs flex-1 min-w-0"
              />
              <Button
                type="submit"
                size="sm"
                data-testid="audit-apply-filters"
                aria-label="Terapkan filter log audit"
                className="h-9 px-2.5 rounded-xl bg-[var(--module-primary)] hover:bg-[var(--module-hover)] text-white shrink-0"
              >
                <Search className="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleResetFilters}
                aria-label="Reset filter log audit"
                className="h-9 px-2.5 rounded-xl shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </form>

        <div className="flex-1 overflow-y-auto mt-3 space-y-2 pr-0.5">
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-[var(--ds-fg-muted)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--module-primary)]" />
              <span>Memuat log audit...</span>
            </div>
          ) : error ? (
            <div className="rounded-xl border border-[var(--ds-status-danger-border)] bg-[var(--ds-status-danger-bg)] p-4 flex items-center gap-2.5 text-xs text-[var(--ds-status-danger-fg)]">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : logs.length === 0 ? (
            <p className="py-10 text-center text-xs text-[var(--ds-fg-muted)]">
              Tidak ada log audit yang sesuai dengan filter.
            </p>
          ) : (
            logs.map((row) => (
              <article
                key={row.id}
                data-testid={`audit-log-row-${row.id}`}
                className="rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] p-3.5 space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="text-xs font-semibold text-[var(--ds-fg)]">
                      {row.action}
                    </span>
                    <span className="text-[11px] px-2 py-0.5 rounded-md bg-[var(--module-accent)] text-[var(--module-heading)] font-medium">
                      {row.office_name}
                    </span>
                    <span className="text-[11px] px-2 py-0.5 rounded-md bg-[var(--ds-surface-muted)] text-[var(--ds-fg-secondary)] tabular-nums">
                      HTTP {row.status_code}
                    </span>
                  </div>
                  <time className="text-[11px] text-[var(--ds-fg-muted)] tabular-nums">
                    {row.created_at
                      ? new Date(row.created_at).toLocaleString("id-ID")
                      : "-"}
                  </time>
                </div>

                <p className="text-xs text-[var(--ds-fg-secondary)] break-words">
                  Pelaku: <strong className="font-medium text-[var(--ds-fg)]">{row.actor_name}</strong>{" "}
                  — {summarizePayload(row.payload)}
                </p>
              </article>
            ))
          )}
        </div>

        <div className="shrink-0 pt-3 mt-2 border-t border-[var(--ds-border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ds-fg-muted)]">
          <span className="tabular-nums">
            Total {meta.total} log • Halaman {meta.current_page} dari{" "}
            {meta.last_page}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading || meta.current_page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-h-8 rounded-xl text-xs gap-1"
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Sebelumnya
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading || meta.current_page >= meta.last_page}
              onClick={() => setPage((p) => Math.min(meta.last_page, p + 1))}
              className="min-h-8 rounded-xl text-xs gap-1"
            >
              Berikutnya
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
