"use client";

import React from "react";
import { Megaphone, BookOpen, HelpCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export function PortalInfoSidebar({
  isHorizontal = false,
  onOpenReport,
}: {
  isHorizontal?: boolean;
  onOpenReport?: () => void;
}) {
  return (
    <aside
      className={cn(
        "w-full shrink-0",
        isHorizontal
          ? "grid grid-cols-1 md:grid-cols-3 gap-4 items-start"
          : "w-full space-y-4"
      )}
    >
      <div className="bg-[var(--ds-surface)] rounded-3xl border border-slate-200/80 dark:border-zinc-800 p-4 shadow-xs space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold text-[var(--ds-fg)] border-b border-slate-200/70 dark:border-zinc-800 pb-2">
          <Megaphone aria-hidden="true" className="w-4 h-4 text-[var(--ds-accent-fg)]" />
          <span>Referensi Kedinasan</span>
        </div>

        <div className="space-y-3 text-xs">
          <div className="space-y-1 p-3 rounded-lg bg-[var(--ds-surface-muted)] border border-slate-200/80 dark:border-zinc-800">
            <span className="inline-block text-xs font-bold text-[var(--ds-accent-fg)] bg-[var(--ds-accent-soft)] px-2 py-1 rounded-lg border border-[var(--ds-accent-soft-border)] tabular-nums">
              DIPA 2026
            </span>
            <p className="font-semibold text-[var(--ds-fg)] pt-1">
              Nomor DIPA TA 2026
            </p>
            <p className="text-xs text-[var(--ds-fg-muted)] tabular-nums">
              DIPA Balai KSDA Kalimantan Timur Nomor: DIPA-143.04.2.693614/2026 tanggal 08 Juli 2026.
            </p>
          </div>

          <div className="space-y-1 p-3 rounded-lg bg-[var(--ds-surface-muted)] border border-slate-200/80 dark:border-zinc-800">
            <span className="inline-block text-xs font-bold text-[var(--ds-status-info-fg)] bg-[var(--ds-status-info-bg)] px-2 py-1 rounded-lg border border-[var(--ds-status-info-border)]">
              Aset BMN
            </span>
            <p className="font-semibold text-[var(--ds-fg)] pt-1">
              Pemeliharaan Data BMN
            </p>
            <p className="text-xs text-[var(--ds-fg-muted)]">
              Pastikan bukti peminjaman dan foto dokumentasi aset diperbarui melalui admin BMN masing-masing seksi.
            </p>
          </div>
        </div>
      </div>

      <div className="bg-linear-to-br from-[#164227] to-[#153e24] text-white rounded-3xl p-4 shadow-xs space-y-3 border border-[#164227]">
        <div className="flex items-center gap-2 text-xs font-bold text-emerald-300">
          <BookOpen aria-hidden="true" className="w-4 h-4" />
          <span>Panduan Laporan ST</span>
        </div>
        <p className="text-xs text-slate-200 leading-relaxed tabular-nums">
          Setiap Surat Tugas wajib dibuatkan Laporan Pelaksanaan paling lambat <span className="text-emerald-300 font-bold">7 hari kerja</span> setelah selesai kegiatan.
        </p>
        {onOpenReport && (
          <div>
            <button
              type="button"
              onClick={onOpenReport}
              className="inline-flex items-center min-h-11 text-xs font-bold text-emerald-300 hover:text-emerald-200 underline underline-offset-4 transition-colors cursor-pointer"
            >
              Buka Format Laporan Resmi
            </button>
          </div>
        )}
      </div>

      <div className="bg-[var(--ds-surface)] rounded-3xl border border-slate-200/80 dark:border-zinc-800 p-4 shadow-xs space-y-2 text-xs">
        <div className="flex items-center gap-2 font-bold text-[var(--ds-fg)]">
          <HelpCircle aria-hidden="true" className="w-4 h-4 text-[var(--ds-accent-fg)]" />
          <span>Pusat Bantuan Subbag TU</span>
        </div>
        <p className="text-[var(--ds-fg-muted)] text-xs">
          Kendala akun, reset kata sandi, atau hak akses modul dapat diajukan ke Admin Subbag Tata Usaha.
        </p>
        <a
          href="mailto:tu.bksdakaltim@ksdae.go.id?subject=Bantuan%20Akun%20Portal%20Pegawai"
          className="inline-flex items-center min-h-11 text-[var(--ds-accent-fg)] hover:underline font-mono font-bold text-xs"
        >
          tu.bksdakaltim@ksdae.go.id
        </a>
      </div>
    </aside>
  );
}
