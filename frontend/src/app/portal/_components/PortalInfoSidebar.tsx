"use client";

import React from "react";
import { FileText, Package, BookOpen, HelpCircle, ChevronRight } from "lucide-react";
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
      aria-label="Referensi dan bantuan kedinasan"
      className={cn(
        "w-full shrink-0 grid gap-3.5 items-start",
        isHorizontal ? "grid-cols-1 md:grid-cols-3" : "grid-cols-1 md:grid-cols-3 xl:grid-cols-1"
      )}
    >
      <section aria-labelledby="portal-ref-heading" className="md:col-span-3 xl:col-span-1">
        <h2 id="portal-ref-heading" className="text-base font-semibold text-[var(--ds-fg)] mb-2.5">
          Referensi kedinasan
        </h2>

        <div className="bg-[var(--ds-surface)] rounded-[var(--radius-lg)] border border-[var(--ds-border-subtle)] shadow-[var(--shadow-sm)] divide-y divide-[var(--color-divider)] md:grid md:grid-cols-2 md:divide-y-0 md:divide-x xl:block xl:divide-x-0 xl:divide-y">
          <div className="p-3.5 space-y-1">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--ds-fg)]">
              <FileText aria-hidden="true" className="w-4 h-4 text-[var(--ds-accent-fg)] shrink-0" />
              <span>DIPA TA 2026</span>
            </div>
            <p className="text-xs font-sans font-medium text-[var(--ds-fg-secondary)] tabular-nums">
              DIPA-143.04.2.693614/2026
            </p>
            <p className="text-xs text-[var(--ds-fg-muted)] tabular-nums">
              Tanggal 8 Juli 2026
            </p>
          </div>

          <div className="p-3.5 space-y-1">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--ds-fg)]">
              <Package aria-hidden="true" className="w-4 h-4 text-[var(--ds-accent-fg)] shrink-0" />
              <span>Pemeliharaan data BMN</span>
            </div>
            <p className="text-xs text-[var(--ds-fg-muted)] leading-relaxed">
              Perbarui bukti peminjaman dan foto dokumentasi aset melalui admin BMN masing-masing seksi.
            </p>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="portal-guide-heading"
        className="bg-[var(--color-soft-accent)] border border-[var(--ds-accent-soft-border)] rounded-[var(--radius-lg)] p-3.5 space-y-2 md:col-span-1 xl:col-span-1"
      >
        <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--ds-accent-fg)]">
          <BookOpen aria-hidden="true" className="w-4 h-4 shrink-0" />
          <h3 id="portal-guide-heading">Panduan laporan ST</h3>
        </div>
        <p className="text-xs text-[var(--ds-fg-secondary)] leading-relaxed tabular-nums">
          Laporan pelaksanaan wajib dibuat paling lambat{" "}
          <span className="font-semibold text-[var(--ds-fg)]">7 hari kerja</span>{" "}
          setelah kegiatan selesai.
        </p>
        {onOpenReport && (
          <div>
            <button
              type="button"
              onClick={onOpenReport}
              className="inline-flex items-center gap-1 min-h-9 text-xs font-semibold text-[var(--ds-accent-fg)] hover:underline underline-offset-4 transition-colors cursor-pointer"
            >
              <span>Buka format laporan resmi</span>
              <ChevronRight aria-hidden="true" className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </section>

      <section
        aria-labelledby="portal-help-heading"
        className="bg-[var(--ds-surface)] rounded-[var(--radius-lg)] border border-[var(--ds-border-subtle)] p-3.5 shadow-[var(--shadow-sm)] space-y-1.5 text-xs md:col-span-2 xl:col-span-1"
      >
        <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--ds-fg)]">
          <HelpCircle aria-hidden="true" className="w-4 h-4 text-[var(--ds-accent-fg)] shrink-0" />
          <h3 id="portal-help-heading">Pusat bantuan Subbag TU</h3>
        </div>
        <p className="text-xs text-[var(--ds-fg-muted)] leading-relaxed">
          Bantuan akun, reset kata sandi, dan hak akses modul dapat diajukan ke Admin Subbag Tata Usaha.
        </p>
        <a
          href="mailto:tu.bksdakaltim@ksdae.go.id?subject=Bantuan%20Akun%20Portal%20Pegawai"
          className="inline-flex items-center min-h-8 text-[var(--ds-accent-fg)] hover:underline font-sans font-semibold text-xs break-all"
        >
          tu.bksdakaltim@ksdae.go.id
        </a>
      </section>
    </aside>
  );
}
