"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  HardDrive,
  Info,
  Loader2,
  RefreshCw,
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
import { toast } from "sonner";
import { api } from "@/lib/api";
import { cn, formatBytes } from "@/lib/utils";

const GIB = 1024 * 1024 * 1024;

export interface DriveAdminQuotaItem {
  id: number;
  name: string;
  slug: string;
  storage_quota_bytes: number;
  used_bytes: number;
  reserved_bytes: number;
  available_bytes: number;
  usage_percent: number;
  pending_archive_count?: number;
  pending_archive_bytes?: number;
  quota_shortfall_bytes?: number;
  archive_status?: string;
  needs_quota_action?: boolean;
  can_edit: boolean;
}

interface DriveQuotaModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onQuotaUpdated?: () => void;
}

function getErrMessage(err: unknown, fallback: string): string {
  const e = err as { response?: { data?: { message?: string } } };
  return e?.response?.data?.message || fallback;
}

export function DriveQuotaModal({
  open,
  onOpenChange,
  onQuotaUpdated,
}: DriveQuotaModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<DriveAdminQuotaItem[]>([]);
  const [canManageQuota, setCanManageQuota] = useState(false);
  const [draftGb, setDraftGb] = useState<Record<number, string>>({});
  const [savingUnitId, setSavingUnitId] = useState<number | null>(null);

  const loadQuotas = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get("/drive/admin/quotas");
      const list: DriveAdminQuotaItem[] = Array.isArray(res.data?.data)
        ? res.data.data
        : [];
      setItems(list);
      setCanManageQuota(Boolean(res.data?.scope?.can_manage_quota));
      const drafts: Record<number, string> = {};
      for (const u of list) {
        const gb = u.storage_quota_bytes / GIB;
        drafts[u.id] = Number.isInteger(gb) ? String(gb) : gb.toFixed(2);
      }
      setDraftGb(drafts);
    } catch (err) {
      setError(getErrMessage(err, "Gagal memuat data kuota ruang kantor."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      loadQuotas();
    }
  }, [open, loadQuotas]);

  const handleSave = async (unit: DriveAdminQuotaItem) => {
    const rawGb = parseFloat(draftGb[unit.id] ?? "");
    if (!Number.isFinite(rawGb) || rawGb <= 0) {
      toast.error("Masukkan ukuran kuota dalam GB yang valid (> 0).");
      return;
    }

    const bytes = Math.round(rawGb * GIB);
    const minRequired = unit.used_bytes + unit.reserved_bytes;
    if (bytes < minRequired) {
      toast.error(
        `Kuota minimal harus ${formatBytes(minRequired)} (terpakai + reservasi aktif).`
      );
      return;
    }

    setSavingUnitId(unit.id);
    try {
      await api.put(`/drive/admin/units/${unit.id}/quota`, {
        storage_quota_bytes: bytes,
      });
      toast.success(`Kuota ${unit.name} berhasil diperbarui.`);
      await loadQuotas();
      onQuotaUpdated?.();
    } catch (err) {
      toast.error(getErrMessage(err, "Gagal memperbarui kuota unit kantor."));
    } finally {
      setSavingUnitId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-module="drive"
        className="max-w-2xl max-h-[85vh] flex flex-col rounded-2xl p-5 sm:p-6 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
      >
        <DialogHeader className="shrink-0">
          <div className="flex items-start justify-between gap-3 pr-6">
            <div>
              <DialogTitle className="text-base font-semibold flex items-center gap-2 text-[var(--ds-fg)]">
                <HardDrive
                  className="w-5 h-5 text-[var(--module-primary)] shrink-0"
                  aria-hidden="true"
                />
                Kuota Penyimpanan Kantor
              </DialogTitle>
              <DialogDescription className="text-xs text-[var(--ds-fg-muted)] mt-1">
                {canManageQuota
                  ? "Kelola alokasi ruang penyimpanan BKSDA Drive per satuan kerja."
                  : "Pantau kapasitas, pemakaian, dan reservasi unggahan ruang penyimpanan kantor Anda."}
              </DialogDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={loadQuotas}
              disabled={loading}
              aria-label="Segarkan kuota kantor"
              className="min-h-9 rounded-xl text-xs gap-1.5 shrink-0"
            >
              <RefreshCw
                className={cn("w-3.5 h-3.5", loading && "animate-spin")}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">Segarkan</span>
            </Button>
          </div>
        </DialogHeader>

        {!loading && !error && !canManageQuota && items.length > 0 && (
          <div className="shrink-0 mt-2 flex items-start gap-2.5 rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--module-soft)] px-3.5 py-2.5 text-xs text-[var(--module-heading)]">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-[var(--module-primary)]" aria-hidden="true" />
            <span>
              Mode pantau saja. Perubahan alokasi kuota kantor hanya dapat
              dilakukan oleh Super Admin.
            </span>
          </div>
        )}

        <div className="flex-1 overflow-y-auto space-y-3 mt-3 pr-0.5">
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-[var(--ds-fg-muted)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--module-primary)]" />
              <span>Memuat data kuota kantor...</span>
            </div>
          ) : error ? (
            <div className="rounded-xl border border-[var(--ds-status-danger-border)] bg-[var(--ds-status-danger-bg)] p-4 flex items-center gap-2.5 text-xs text-[var(--ds-status-danger-fg)]">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : items.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--ds-fg-muted)]">
              Tidak ada data unit penyimpanan yang dapat ditampilkan.
            </p>
          ) : (
            items.map((unit) => {
              const barClass =
                unit.usage_percent > 90
                  ? "bg-[var(--ds-danger-solid)]"
                  : unit.usage_percent > 75
                    ? "bg-[var(--color-warning)]"
                    : "bg-[var(--module-primary)]";
              const isSaving = savingUnitId === unit.id;

              return (
                <section
                  key={unit.id}
                  data-testid={`quota-unit-card-${unit.id}`}
                  className="rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-muted)]/40 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-[var(--ds-fg)] truncate">
                        {unit.name}
                      </h3>
                      <p className="text-[11px] text-[var(--ds-fg-muted)] tabular-nums">
                        Alokasi total: {formatBytes(unit.storage_quota_bytes)}
                      </p>
                    </div>
                    <span className="text-xs font-semibold tabular-nums px-2.5 py-1 rounded-lg bg-[var(--module-accent)] text-[var(--module-heading)]">
                      {unit.usage_percent.toFixed(1)}% terpakai
                    </span>
                  </div>

                  <div className="w-full h-2 rounded-full bg-[var(--ds-surface)] overflow-hidden border border-[var(--ds-border-subtle)]">
                    <div
                      className={cn(
                        "h-full rounded-full transition-all duration-300",
                        barClass
                      )}
                      style={{
                        width: `${Math.min(100, Math.max(0, unit.usage_percent))}%`,
                      }}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                    <div className="rounded-lg bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] px-3 py-2">
                      <span className="block text-[11px] text-[var(--ds-fg-muted)]">
                        Terpakai
                      </span>
                      <span className="font-semibold tabular-nums text-[var(--ds-fg)]">
                        {formatBytes(unit.used_bytes)}
                      </span>
                    </div>
                    <div className="rounded-lg bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] px-3 py-2">
                      <span className="block text-[11px] text-[var(--ds-fg-muted)]">
                        Direservasi
                      </span>
                      <span className="font-semibold tabular-nums text-[var(--ds-fg)]">
                        {formatBytes(unit.reserved_bytes)}
                      </span>
                    </div>
                    <div className="rounded-lg bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] px-3 py-2">
                      <span className="block text-[11px] text-[var(--ds-fg-muted)]">
                        Tersedia
                      </span>
                      <span className="font-semibold tabular-nums text-[var(--ds-fg)]">
                        {formatBytes(unit.available_bytes)}
                      </span>
                    </div>
                  </div>

                  {(unit.pending_archive_count ?? 0) > 0 && (
                    <div
                      data-testid={`quota-pending-archive-${unit.id}`}
                      className="rounded-lg border border-[var(--color-warning)]/40 bg-[var(--ds-status-warning-bg,rgba(245,158,11,0.1))] px-3 py-2 text-[11px] text-[var(--ds-fg)] flex items-start gap-2"
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--color-warning)]" aria-hidden="true" />
                      <span>
                        {unit.pending_archive_count} arsip resmi tertunda karena kuota penuh (butuh{" "}
                        <strong className="tabular-nums">{formatBytes(unit.pending_archive_bytes ?? 0)}</strong>
                        {(unit.quota_shortfall_bytes ?? 0) > 0
                          ? `, kekurangan ${formatBytes(unit.quota_shortfall_bytes ?? 0)}`
                          : ""}
                        ).{" "}
                        {unit.can_edit
                          ? "Tambah kuota lalu jalankan backfill arsip."
                          : "Hubungi Super Admin untuk penambahan kuota."}
                      </span>
                    </div>
                  )}

                  {unit.can_edit && (
                    <div className="pt-2 border-t border-[var(--ds-border-subtle)] flex flex-col sm:flex-row sm:items-end gap-2">
                      <div className="flex-1 space-y-1">
                        <Label
                          htmlFor={`quota-input-${unit.id}`}
                          className="text-[11px] font-semibold text-[var(--ds-fg-secondary)]"
                        >
                          Ubah Alokasi Kuota (GB)
                        </Label>
                        <Input
                          id={`quota-input-${unit.id}`}
                          data-testid={`quota-input-${unit.id}`}
                          type="number"
                          step="0.25"
                          min="0.01"
                          max="10240"
                          value={draftGb[unit.id] ?? ""}
                          onChange={(e) =>
                            setDraftGb((prev) => ({
                              ...prev,
                              [unit.id]: e.target.value,
                            }))
                          }
                          disabled={isSaving}
                          className="h-9 rounded-xl text-xs tabular-nums"
                        />
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        data-testid={`quota-save-${unit.id}`}
                        disabled={isSaving}
                        onClick={() => handleSave(unit)}
                        className="min-h-9 rounded-xl text-xs font-semibold gap-1.5 bg-[var(--module-primary)] hover:bg-[var(--module-hover)] text-white"
                      >
                        {isSaving ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        {isSaving ? "Menyimpan..." : "Simpan Kuota"}
                      </Button>
                    </div>
                  )}
                </section>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
