"use client";

import React from "react";
import Link from "next/link";
import { TrendingUp, FileText, MapPin, ChevronRight, Building2 } from "lucide-react";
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
  gradient: string;
  dot: string;
}

export function RecentActivitiesFeedCard({ activities }: { activities: RecentActivityItem[] }) {
  const reducedMotion = useReducedMotion();
  return (
    <div className="bg-[var(--ds-surface)] border border-slate-200/80 dark:border-zinc-800 p-4 rounded-3xl shadow-xs flex flex-col">
      <div className="flex items-center justify-between pb-3 border-b border-slate-200/70 dark:border-zinc-800 mb-4">
        <div className="flex items-center gap-3">
          <div className="kpg-support-icon w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-200/60 dark:border-emerald-500/20 flex items-center justify-center shrink-0">
            <TrendingUp className="w-4 h-4" />
          </div>
          <div>
            <h2 className="font-bold text-sm text-[var(--ds-fg)]">
              Aktivitas Terkini Surat Tugas
            </h2>
            <p className="text-xs text-[var(--ds-fg-muted)]">
              Riwayat penerbitan ST dan penugasan terbaru
            </p>
          </div>
        </div>
        <Link
          href="/kepegawaian/surat-tugas/inbox"
          className="min-h-11 inline-flex items-center gap-1 text-xs font-bold text-[var(--ds-accent-fg)] hover:opacity-80 cursor-pointer"
        >
          <span>Lihat Semua</span>
          <ChevronRight aria-hidden="true" className="w-4 h-4" />
        </Link>
      </div>

      <div className="space-y-3">
        {activities.slice(0, 4).map((st, idx) => {
          const cleanId = st.id.replace(/^st-/, "");
          return (
            <motion.div
              key={st.id || idx}
              whileHover={reducedMotion ? undefined : { x: 3 }}
              transition={{ duration: 0.15, ease: "easeOut" }}
            >
              <Link
                href={`/kepegawaian/surat-tugas/builder/${cleanId}`}
                className="flex items-center gap-3 p-4 rounded-lg bg-slate-50/70 dark:bg-zinc-800/40 hover:bg-blue-50/60 dark:hover:bg-blue-950/30 border border-slate-200/70 dark:border-zinc-800 hover:border-blue-300/60 transition-colors group cursor-pointer"
              >
              <div className="kpg-support-icon w-9 h-9 rounded-lg bg-blue-600/10 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400 border border-blue-200/60 dark:border-blue-500/20 flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold text-[var(--ds-fg)] truncate group-hover:text-[var(--ds-accent-fg)] transition-colors">
                  {st.title}
                </p>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
                  <span data-status={["approved", "completed", "published"].includes(st.status.toLowerCase()) ? "success" : st.status.toLowerCase() === "pending" ? "warning" : st.status.toLowerCase() === "rejected" ? "danger" : "neutral"} className="kpg-support-badge max-w-full px-2 py-1 rounded-full text-xs font-bold">
                    {getStatusLabel(st.status.toLowerCase())}
                  </span>
                  {st.tempat_tujuan && (
                    <span className="min-w-0 max-w-full text-xs text-[var(--ds-fg-muted)] flex items-center gap-1 truncate font-medium">
                      <MapPin className="w-3 h-3 text-blue-500 shrink-0" />
                      {st.tempat_tujuan}
                    </span>
                  )}
                  {st.tanggal_surat && (
                    <span className="text-xs text-[var(--ds-fg-muted)] ml-auto shrink-0 tabular-nums">
                      {st.tanggal_surat}
                    </span>
                  )}
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[var(--ds-fg-muted)] group-hover:text-[var(--ds-accent-fg)] shrink-0 transition-colors" />
              </Link>
            </motion.div>
          );
        })}
        {activities.length === 0 && (
          <div className="p-6 text-center text-[var(--ds-fg-muted)] text-xs font-medium bg-slate-50/40 dark:bg-zinc-800/20 rounded-lg border border-dashed border-slate-200/80 dark:border-zinc-800 space-y-2">
            <p>Belum ada aktivitas Surat Tugas terbaru.</p>
            <Link
              href="/surat-tugas"
              className="inline-flex items-center justify-center min-h-11 px-3 py-2 rounded-lg kpg-secondary text-xs font-bold text-[var(--ds-accent-fg)]"
            >
              Buat Surat Tugas Baru
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

export function SatkerDistributionCard({ satkerBreakdown }: { satkerBreakdown: SatkerBreakdownItem[] }) {
  const reducedMotion = useReducedMotion();
  return (
    <div className="bg-[var(--ds-surface)] border border-slate-200/80 dark:border-zinc-800 p-4 rounded-3xl shadow-xs flex flex-col">
      <div className="flex items-center justify-between pb-3 border-b border-slate-200/70 dark:border-zinc-800 mb-4">
        <div className="flex items-center gap-3">
          <div className="kpg-support-icon w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-200/60 dark:border-blue-500/20 flex items-center justify-center shrink-0">
            <Building2 className="w-4 h-4" />
          </div>
          <div>
            <h2 className="font-bold text-sm text-[var(--ds-fg)]">
              Sebaran Personil per Wilayah Satker
            </h2>
            <p className="text-xs text-[var(--ds-fg-muted)]">
              Klik wilayah untuk memfilter Daftar Pegawai
            </p>
          </div>
        </div>
        <span className="kpg-support-badge text-xs font-bold text-[var(--ds-accent-fg)] bg-blue-50 dark:bg-blue-950 px-2 py-1 rounded-lg">
          {satkerBreakdown.length} Wilayah
        </span>
      </div>

      <div className="space-y-3">
        {satkerBreakdown.map((satker) => {
          const href = satker.code
            ? `/kepegawaian/employees?wilayah=${encodeURIComponent(satker.code)}&status=all`
            : `/kepegawaian/employees?status=all`;
          return (
            <motion.div
              key={satker.name}
              whileHover={reducedMotion ? undefined : { x: 2 }}
              transition={{ duration: 0.15, ease: "easeOut" }}
            >
              <Link
                href={href}
                className="block p-4 rounded-lg bg-slate-50/70 dark:bg-zinc-800/40 hover:bg-blue-50/50 dark:hover:bg-blue-950/25 border border-slate-200/70 dark:border-zinc-800 hover:border-blue-300/60 transition-colors group cursor-pointer"
              >
                <div className="flex items-center justify-between text-xs font-bold mb-2">
                  <span className="text-[var(--ds-fg)] group-hover:text-[var(--ds-accent-fg)] flex items-center gap-2 truncate transition-colors">
                    <span className="w-2 h-2 rounded-full bg-[var(--ds-accent-solid)]" />
                    {satker.name}
                  </span>
                  <span className="text-[var(--ds-fg-muted)] font-mono text-xs shrink-0 ml-2 flex items-center gap-1 tabular-nums">
                    <span>
                      {satker.count} Personil ({satker.percentage}%)
                    </span>
                    <ChevronRight aria-hidden="true" className="w-4 h-4 text-[var(--ds-fg-muted)] group-hover:text-[var(--ds-accent-fg)] transition-colors" />
                  </span>
                </div>
                <div className="w-full h-2 bg-slate-200/80 dark:bg-zinc-800 rounded-full overflow-hidden">
                  <motion.div
                    className="h-full bg-[var(--ds-accent-solid)] rounded-full"
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.min(100, Math.max(0, satker.percentage))}%` }}
                    transition={{ duration: reducedMotion ? 0 : 0.6, ease: "easeOut" }}
                  />
                </div>
              </Link>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
