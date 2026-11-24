"use client";

import React from "react";
import Link from "next/link";
import { Plus, Loader2, ClipboardList, FileText, Eye, ChevronDown, FileSpreadsheet, Calculator, Calendar, MapPin, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  extractSuratTugasDalamRangka,
  formatDateRangeIndonesian,
  formatSumberDanaLabel,
  formatSumberDanaShortLabel,
} from "@/lib/letter-utils";

interface SuratTugasItem {
  id: string;
  nomor_surat: string | null;
  maksud_tujuan: string;
  tempat_tujuan?: string | null;
  sumber_dana?: string | null;
  sumber_dana_other?: string | null;
  sumber_dana_label?: string | null;
  sumber_dana_short_label?: string | null;
  tanggal_mulai: string;
  tanggal_selesai: string;
  status: string;
  file_surat_path: string | null;
}

interface SuratTugasTabProps {
  stLoading: boolean;
  error?: string | null;
  onRetry?: () => void;
  suratTugas: SuratTugasItem[];
  fetchSTDetail: (id: string) => Promise<void>;
  stDetailLoading: boolean;
  onOpenReportModal: (type: "general" | "smart_patrol") => void;
  onOpenKalkulator?: (stId: string) => void;
}

const SUCCESS_BADGE =
  "bg-[var(--ds-status-success-bg)] text-[var(--ds-status-success-fg)] border-[var(--ds-status-success-border)]";

const STATUS_META: Record<string, { label: string; className: string }> = {
  approved: { label: "Disetujui", className: SUCCESS_BADGE },
  disetujui: { label: "Disetujui", className: SUCCESS_BADGE },
  diterbitkan: { label: "Diterbitkan", className: SUCCESS_BADGE },
  published: { label: "Diterbitkan", className: SUCCESS_BADGE },
  completed: { label: "Selesai", className: SUCCESS_BADGE },
  pending: {
    label: "Pengajuan",
    className: "bg-[var(--ds-status-warning-bg)] text-[var(--ds-status-warning-fg)] border-[var(--ds-status-warning-border)]",
  },
  rejected: {
    label: "Ditolak",
    className: "bg-[var(--ds-status-danger-bg)] text-[var(--ds-status-danger-fg)] border-[var(--ds-status-danger-border)]",
  },
  ditolak: {
    label: "Ditolak",
    className: "bg-[var(--ds-status-danger-bg)] text-[var(--ds-status-danger-fg)] border-[var(--ds-status-danger-border)]",
  },
};

function getStatusMeta(status: string) {
  return (
    STATUS_META[status.toLowerCase()] ?? {
      label: status,
      className: "bg-[var(--ds-status-neutral-bg)] text-[var(--ds-status-neutral-fg)] border-[var(--ds-status-neutral-border)]",
    }
  );
}

export function SuratTugasTab({
  stLoading,
  error,
  onRetry,
  suratTugas,
  fetchSTDetail,
  stDetailLoading,
  onOpenReportModal,
  onOpenKalkulator,
}: SuratTugasTabProps) {
  const [activeLoadingId, setActiveLoadingId] = React.useState<string | null>(null);

  return (
    <div className="bg-[var(--ds-surface)] p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-bold text-[var(--ds-fg)] flex items-center gap-2 flex-wrap">
            <span>Surat Tugas Saya</span>
            {!stLoading && (
              <span className="text-xs font-medium text-[var(--ds-fg-muted)] tabular-nums">
                {suratTugas.length} Data
              </span>
            )}
          </h1>
          <p className="text-xs text-[var(--ds-fg-muted)] mt-1">Ajukan permohonan surat tugas pegawai dan buat laporan kegiatan.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenReportModal && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 px-3 border-[var(--ds-border-control)] text-[var(--ds-fg)] hover:bg-[var(--ds-surface-muted)] font-semibold text-xs rounded-lg shadow-xs gap-2 cursor-pointer transition-colors"
                >
                  <FileText aria-hidden="true" className="w-4 h-4 text-[var(--ds-accent-fg)]" />
                  Buat Laporan
                  <ChevronDown aria-hidden="true" className="w-4 h-4 opacity-70 ml-1" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent data-module="portal" align="end" className="w-64 p-2 rounded-2xl shadow-lg bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)]">
                <DropdownMenuItem
                  onClick={() => onOpenReportModal("general")}
                  className="min-h-11 rounded-lg px-3 py-2 cursor-pointer flex items-center gap-3 hover:bg-[var(--ds-surface-muted)] focus-visible:bg-[var(--ds-accent-soft)] text-xs font-semibold text-[var(--ds-fg)] transition-colors"
                >
                  <div className="w-8 h-8 rounded-lg bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)] flex items-center justify-center shrink-0">
                    <FileText aria-hidden="true" className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-bold leading-tight">Laporan Pelaksanaan</p>
                    <p className="text-xs text-[var(--ds-fg-muted)] font-normal">Format resmi Surat Tugas BKSDA</p>
                  </div>
                </DropdownMenuItem>

                <DropdownMenuItem
                  onClick={() => onOpenReportModal("smart_patrol")}
                  className="min-h-11 rounded-lg px-3 py-2 cursor-pointer flex items-center gap-3 hover:bg-[var(--ds-surface-muted)] focus-visible:bg-[var(--ds-accent-soft)] text-xs font-semibold text-[var(--ds-fg)] transition-colors"
                >
                  <div className="w-8 h-8 rounded-lg bg-[var(--ds-surface-muted)] text-[var(--ds-fg-secondary)] flex items-center justify-center shrink-0">
                    <FileSpreadsheet aria-hidden="true" className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-bold leading-tight">Laporan SMART Patrol</p>
                    <p className="text-xs text-[var(--ds-fg-muted)] font-normal">Form Patroli Kawasan</p>
                  </div>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          <Button asChild className="min-h-11 px-4 bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] font-semibold text-xs rounded-lg shadow-xs gap-2 cursor-pointer transition-colors">
            <Link href="/surat-tugas">
              <Plus aria-hidden="true" className="w-4 h-4" />
              Ajukan Surat Tugas
            </Link>
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-lg border border-[var(--ds-status-danger-border)] bg-[var(--ds-status-danger-bg)] flex items-center justify-between gap-3 text-xs text-[var(--ds-status-danger-fg)]">
          <span className="font-medium">{error}</span>
          {onRetry && (
            <Button type="button" variant="outline" onClick={onRetry} className="min-h-11 rounded-lg text-xs cursor-pointer">
              Muat Ulang
            </Button>
          )}
        </div>
      )}

      {stLoading ? (
        <div role="status" className="flex flex-col h-32 items-center justify-center gap-2 text-[var(--ds-fg-muted)]">
          <Loader2 aria-hidden="true" className="w-6 h-6 animate-spin text-[var(--ds-accent-fg)]" />
          <span className="text-xs">Memuat surat tugas...</span>
        </div>
      ) : suratTugas.length === 0 ? (
        <div className="p-12 text-center space-y-2">
          <ClipboardList aria-hidden="true" className="w-12 h-12 mx-auto text-[var(--ds-fg-muted)]" />
          <p className="text-sm font-semibold text-[var(--ds-fg)]">Belum ada surat tugas yang diterbitkan</p>
          <p className="text-xs text-[var(--ds-fg-muted)]">Ajukan permohonan surat tugas baru atau buat laporan kegiatan secara manual.</p>
        </div>
      ) : (
        <div className="divide-y divide-[var(--ds-border-subtle)]">
          {suratTugas.map((st) => {
            const shortFundingLabel = formatSumberDanaShortLabel(st.sumber_dana, st.sumber_dana_short_label);
            const fullFundingLabel = formatSumberDanaLabel(
              st.sumber_dana,
              st.sumber_dana_other,
              st.sumber_dana_label
            );
            const statusMeta = st.status ? getStatusMeta(st.status) : null;
            const cleanLocation = st.tempat_tujuan?.trim().replace(/^di\s+/i, "");

            return (
              <div
                key={st.id}
                className="p-4 sm:px-5 sm:py-4 hover:bg-[var(--ds-surface-muted)]/60 transition-colors flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4"
              >
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-[var(--ds-fg)] leading-snug line-clamp-2">
                      {extractSuratTugasDalamRangka(st.maksud_tujuan, st.tempat_tujuan) || st.maksud_tujuan}
                    </p>
                    {statusMeta && (
                      <span className={cn("text-xs font-semibold px-2 py-0.5 rounded-lg border shrink-0", statusMeta.className)}>
                        {statusMeta.label}
                      </span>
                    )}
                  </div>

                  {st.nomor_surat && (
                    <p className="font-sans text-xs font-medium text-[var(--ds-fg-secondary)] tabular-nums break-all sm:break-words">
                      {st.nomor_surat}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-xs text-[var(--ds-fg-muted)]">
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <Calendar aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
                      {formatDateRangeIndonesian(st.tanggal_mulai, st.tanggal_selesai)}
                    </span>
                    {cleanLocation && (
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
                        {cleanLocation}
                      </span>
                    )}
                    {shortFundingLabel && (
                      <span
                        title={fullFundingLabel || shortFundingLabel}
                        className="inline-flex items-center gap-1.5 font-medium text-[var(--ds-fg-secondary)]"
                      >
                        <Wallet aria-hidden="true" className="w-3.5 h-3.5 shrink-0 text-[var(--ds-fg-muted)]" />
                        {shortFundingLabel}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 sm:self-center pt-1 sm:pt-0">
                  {onOpenKalkulator && (
                    <button
                      type="button"
                      onClick={() => onOpenKalkulator(st.id)}
                      aria-label="Hitung biaya dan pengeluaran dinas"
                      className="flex-1 sm:flex-none min-h-11 px-3 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:border-[var(--ds-border-control)] hover:bg-[var(--ds-surface-muted)] text-xs font-semibold text-[var(--ds-fg-secondary)] hover:text-[var(--ds-fg)] transition-colors cursor-pointer"
                      title="Hitung Biaya & Pengeluaran Dinas"
                    >
                      <Calculator aria-hidden="true" className="w-4 h-4 shrink-0" />
                      <span>Biaya</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      setActiveLoadingId(st.id);
                      try {
                        await fetchSTDetail(st.id);
                      } finally {
                        setActiveLoadingId(null);
                      }
                    }}
                    disabled={stDetailLoading}
                    aria-label="Lihat detail surat tugas"
                    className="flex-1 sm:flex-none min-h-11 px-3 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--ds-accent-soft-border)] bg-[var(--ds-accent-soft)] hover:bg-[var(--ds-accent-solid)] text-xs font-semibold text-[var(--ds-accent-fg)] hover:text-[var(--ds-accent-on-solid)] transition-colors disabled:opacity-50 cursor-pointer"
                    title="Lihat Detail Surat Tugas"
                  >
                    {activeLoadingId === st.id ? <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin shrink-0" /> : <Eye aria-hidden="true" className="w-4 h-4 shrink-0" />}
                    <span>Lihat</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
