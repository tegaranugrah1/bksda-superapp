"use client";

import React from "react";
import Link from "next/link";
import { FileText, MapPin, ChevronRight } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { getStatusLabel } from "../surat-tugas/inbox/_lib/status-helpers";

export interface RecentActivityItem {
  id: string;
  title: string;
  tempat_tujuan: string;
  status: string;
  tanggal_surat?: string;
}

export interface SatkerBreakdownItem {
  code?: string;
  name: string;
  count: number;
  percentage: number;
  gradient?: string;
  dot?: string;
}

function resolveActivityStatusKind(status: string): "success" | "warning" | "danger" | "neutral" {
  const lower = status.toLowerCase();
  if (["approved", "completed", "published", "diterbitkan"].includes(lower)) return "success";
  if (lower === "pending") return "warning";
  if (lower === "rejected") return "danger";
  return "neutral";
}

export function RecentActivitiesFeedCard({ activities }: { activities: RecentActivityItem[] }) {
  const reducedMotion = useReducedMotion();

  return (
    <section
      aria-labelledby="kpg-recent-st-heading"
      className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-[var(--radius-xl)] shadow-[var(--shadow-sm)] overflow-hidden"
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5 border-b border-[var(--color-divider)]">
        <div className="min-w-0">
          <h2 id="kpg-recent-st-heading" className="text-base font-semibold text-[var(--ds-fg)] leading-snug">
            Aktivitas terkini Surat Tugas
          </h2>
          <p className="text-xs text-[var(--ds-fg-muted)] mt-0.5">
            Riwayat penerbitan ST dan penugasan terbaru
          </p>
        </div>
        <Link
          href="/kepegawaian/surat-tugas/inbox"
          className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--ds-accent-fg)] hover:text-[var(--module-hover)] shrink-0 whitespace-nowrap py-2 cursor-pointer"
        >
          <span>Lihat Semua</span>
          <ChevronRight aria-hidden="true" className="w-4 h-4" />
        </Link>
      </div>

      {activities.length === 0 ? (
        <div className="p-6 text-center space-y-2.5">
          <p className="text-xs text-[var(--ds-fg-muted)]">
            Belum ada aktivitas Surat Tugas terbaru.
          </p>
          <Link
            href="/surat-tugas"
            className="kpg-secondary inline-flex items-center justify-center min-h-11 px-4 py-2 rounded-[var(--radius-md)] text-xs font-semibold text-[var(--ds-accent-fg)]"
          >
            Buat Surat Tugas Baru
          </Link>
        </div>
      ) : (
        <div className="divide-y divide-[var(--color-divider)]">
          {activities.slice(0, 4).map((st, idx) => {
            const cleanId = st.id.replace(/^st-/, "");
            const lowerStatus = st.status.toLowerCase();
            return (
              <motion.div
                key={st.id || idx}
                whileHover={reducedMotion ? undefined : { x: 2 }}
                transition={{ duration: 0.14, ease: "easeOut" }}
              >
                <Link
                  href={`/kepegawaian/surat-tugas/builder/${cleanId}`}
                  title={st.title}
                  className="flex items-start gap-3 px-4 py-3.5 sm:px-5 hover:bg-[var(--module-soft)]/45 transition-colors group cursor-pointer"
                >
                  <div className="w-9 h-9 rounded-[var(--radius-md)] bg-[var(--module-soft)] text-[var(--ds-accent-fg)] flex items-center justify-center shrink-0 mt-0.5">
                    <FileText aria-hidden="true" className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] font-semibold text-[var(--ds-fg)] leading-snug line-clamp-2 [overflow-wrap:anywhere] group-hover:text-[var(--module-heading)] transition-colors">
                      {st.title}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 mt-1.5">
                      <span
                        data-status={resolveActivityStatusKind(st.status)}
                        className="kpg-support-badge max-w-full px-2 py-0.5 rounded-full text-xs font-semibold"
                      >
                        {getStatusLabel(lowerStatus)}
                      </span>
                      {st.tempat_tujuan && (
                        <span className="min-w-0 max-w-full text-xs text-[var(--ds-fg-muted)] flex items-center gap-1 whitespace-normal [overflow-wrap:anywhere]">
                          <MapPin aria-hidden="true" className="w-3.5 h-3.5 text-[var(--ds-accent-fg)] shrink-0" />
                          <span>{st.tempat_tujuan}</span>
                        </span>
                      )}
                      {st.tanggal_surat && (
                        <span className="text-xs text-[var(--ds-fg-muted)] ml-auto shrink-0 tabular-nums">
                          {st.tanggal_surat}
                        </span>
                      )}
                    </div>
                  </div>
                  <ChevronRight
                    aria-hidden="true"
                    className="w-4 h-4 text-[var(--ds-fg-muted)] group-hover:text-[var(--ds-accent-fg)] shrink-0 mt-1 transition-colors"
                  />
                </Link>
              </motion.div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function SatkerDistributionCard({ satkerBreakdown }: { satkerBreakdown: SatkerBreakdownItem[] }) {
  const reducedMotion = useReducedMotion();

  return (
    <section
      aria-labelledby="kpg-satker-dist-heading"
      className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-[var(--radius-xl)] shadow-[var(--shadow-sm)] overflow-hidden"
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5 border-b border-[var(--color-divider)]">
        <div className="min-w-0">
          <h2 id="kpg-satker-dist-heading" className="text-base font-semibold text-[var(--ds-fg)] leading-snug">
            Sebaran personil per wilayah Satker
          </h2>
          <p className="text-xs text-[var(--ds-fg-muted)] mt-0.5">
            Klik wilayah untuk memfilter Daftar Pegawai
          </p>
        </div>
        <span className="text-xs font-medium text-[var(--ds-fg-muted)] shrink-0 tabular-nums">
          {satkerBreakdown.length} wilayah
        </span>
      </div>

      <div className="divide-y divide-[var(--color-divider)]">
        {satkerBreakdown.map((satker) => {
          const href = satker.code
            ? `/kepegawaian/employees?wilayah=${encodeURIComponent(satker.code)}&status=all`
            : `/kepegawaian/employees?status=all`;
          const pct = Math.min(100, Math.max(0, satker.percentage));
          return (
            <Link
              key={satker.name}
              href={href}
              className="block px-4 py-3.5 sm:px-5 hover:bg-[var(--module-soft)]/45 transition-colors group cursor-pointer"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 mb-2">
                <span className="text-[13px] font-semibold text-[var(--ds-fg)] group-hover:text-[var(--module-heading)] flex items-center gap-2 min-w-0 whitespace-normal [overflow-wrap:anywhere] transition-colors">
                  <span aria-hidden="true" className="w-2 h-2 rounded-full bg-[var(--module-primary)] shrink-0" />
                  <span>{satker.name}</span>
                </span>
                <span className="text-xs font-medium text-[var(--ds-fg-muted)] shrink-0 flex items-center gap-1 tabular-nums">
                  <span>
                    {satker.count} personil ({satker.percentage}%)
                  </span>
                  <ChevronRight
                    aria-hidden="true"
                    className="w-4 h-4 text-[var(--ds-fg-muted)] group-hover:text-[var(--ds-accent-fg)] transition-colors"
                  />
                </span>
              </div>
              <div className="w-full h-2 bg-[var(--ds-surface-muted)] rounded-full overflow-hidden">
                <motion.div
                  className="h-full bg-[var(--module-primary)] rounded-full"
                  initial={{ width: 0 }}
                  animate={{ width: `${pct}%` }}
                  transition={{ duration: reducedMotion ? 0 : 0.6, ease: "easeOut" }}
                />
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
