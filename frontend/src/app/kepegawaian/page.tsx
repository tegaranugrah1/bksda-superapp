"use client";

import { useQuery } from "@tanstack/react-query";
import {
  Users,
  FileText,
  Calendar,
  CheckCircle2,
  ShieldCheck,
  Briefcase,
  UserCheck,
  UserPlus,
  Inbox,
  Archive,
  ChevronRight,
} from "lucide-react";
import { api } from "@/lib/api";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { useRole } from "@/hooks/useRole";
import {
  RecentActivitiesFeedCard,
  SatkerDistributionCard,
} from "./_components/KepegawaianDashboardComponents";

interface KepegawaianDashboardStats {
  total_employees: number;
  active_employees: number;
  pns_count: number;
  pppk_count: number;
  mmp_count: number;
  active_rate: string;
  active_surat_tugas: number;
  pending_surat_tugas: number;
  pending_cuti: number;
  approved_cuti: number;
  total_surat_masuk: number;
  unreplied_surat_masuk: number;
  satker_breakdown: Array<{
    code?: string;
    name: string;
    count: number;
    percentage: number;
    gradient?: string;
    dot?: string;
  }>;
  recent_activities: Array<{
    id: string;
    title: string;
    tempat_tujuan: string;
    status: string;
    tanggal_surat: string;
  }>;
}

const DEFAULT_SATKER_BREAKDOWN = [
  { code: "BALAI", name: "Kantor Balai (Samarinda)", count: 0, percentage: 0 },
  { code: "SKW_1", name: "Seksi KSDA Wilayah I Berau", count: 0, percentage: 0 },
  { code: "SKW_2", name: "Seksi KSDA Wilayah II Tenggarong", count: 0, percentage: 0 },
  { code: "SKW_3", name: "Seksi KSDA Wilayah III Balikpapan", count: 0, percentage: 0 },
];

export default function KepegawaianDashboardPage() {
  const { canWrite } = useRole();
  const reducedMotion = useReducedMotion();

  const { data: statsResponse, isLoading, isError, refetch } = useQuery({
    queryKey: ["kepegawaian-dashboard-stats"],
    queryFn: async () => {
      const { data } = await api.get<{ data: KepegawaianDashboardStats }>("/kepegawaian/dashboard-stats");
      return data.data;
    },
    staleTime: 15000,
  });

  const totalEmployees = statsResponse?.total_employees ?? 0;
  const activeEmployees = statsResponse?.active_employees ?? 0;
  const pnsCount = statsResponse?.pns_count ?? 0;
  const pppkCount = statsResponse?.pppk_count ?? 0;
  const mmpCount = statsResponse?.mmp_count ?? 0;
  const activeStCount = statsResponse?.active_surat_tugas ?? 0;
  const pendingStCount = statsResponse?.pending_surat_tugas ?? 0;
  const pendingCutiCount = statsResponse?.pending_cuti ?? 0;
  const approvedCutiCount = statsResponse?.approved_cuti ?? 0;
  const totalSuratMasuk = statsResponse?.total_surat_masuk ?? 0;
  const unrepliedSuratMasuk = statsResponse?.unreplied_surat_masuk ?? 0;
  const activeRate = statsResponse?.active_rate ?? "0%";
  const satkerBreakdown = statsResponse?.satker_breakdown ?? DEFAULT_SATKER_BREAKDOWN;
  const stList = statsResponse?.recent_activities ?? [];

  const denom = Math.max(1, totalEmployees);
  const pnsPct = Math.round((pnsCount / denom) * 100);
  const pppkPct = Math.round((pppkCount / denom) * 100);
  const mmpPct = Math.round((mmpCount / denom) * 100);

  return (
    <div
      data-module="kepegawaian"
      className="kpg-ui kpg-dashboard w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)]"
    >
      {/* Direct Page Header (Integrated on open workspace, no breadcrumb, no card wrapper) */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-[26px] font-semibold text-[var(--ds-fg)] tracking-tight leading-tight">
            Dashboard Kepegawaian
          </h1>
          <p className="text-[13px] sm:text-sm text-[var(--ds-fg-muted)] mt-1 leading-relaxed">
            Ringkasan komposisi personil, Surat Tugas, layanan cuti, dan arsip surat masuk.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            href="/kepegawaian/employees"
            className="kpg-secondary min-h-11 inline-flex items-center gap-2 px-3.5 py-2 font-semibold text-xs rounded-[var(--radius-md)] transition-colors cursor-pointer"
          >
            <Users aria-hidden="true" className="w-4 h-4 text-[var(--ds-accent-fg)]" />
            <span>Daftar Pegawai</span>
          </Link>
          {canWrite && (
            <Link
              href="/kepegawaian/employees/create"
              className="kpg-secondary min-h-11 inline-flex items-center gap-2 px-3.5 py-2 font-semibold text-xs rounded-[var(--radius-md)] transition-colors cursor-pointer"
            >
              <UserPlus aria-hidden="true" className="w-4 h-4 text-[var(--ds-accent-fg)]" />
              <span>Tambah Pegawai</span>
            </Link>
          )}
          {canWrite && (
            <Link
              href="/surat-tugas"
              className="min-h-11 inline-flex items-center gap-2 px-4 py-2 bg-[var(--module-primary)] hover:bg-[var(--module-hover)] text-[var(--ds-accent-on-solid)] font-semibold text-xs rounded-[var(--radius-md)] shadow-[var(--shadow-sm)] transition-colors cursor-pointer"
            >
              <FileText aria-hidden="true" className="w-4 h-4" />
              <span>Buat Surat Tugas</span>
            </Link>
          )}
        </div>
      </div>

      {isError && (
        <div
          role="alert"
          className="p-4 text-sm text-[var(--ds-status-danger-fg)] rounded-[var(--radius-lg)] border border-[var(--ds-status-danger-border)] bg-[var(--ds-status-danger-bg)] shadow-[var(--shadow-sm)]"
        >
          Gagal memuat ringkasan Kepegawaian.{" "}
          <button
            type="button"
            className="kpg-secondary rounded-[var(--radius-md)] px-3 py-2 ml-2 text-xs font-semibold"
            onClick={() => refetch()}
          >
            Coba lagi
          </button>
        </div>
      )}

      {isLoading && (
        <p role="status" className="text-sm text-[var(--ds-fg-muted)]">
          Memuat ringkasan Kepegawaian...
        </p>
      )}

      <div
        aria-busy={isLoading}
        className={
          isError
            ? "hidden"
            : isLoading
            ? "space-y-5 opacity-60 pointer-events-none"
            : "space-y-5"
        }
      >
        {/* Top Row: Komposisi Personil (50%) + Operational Summary / User View (50%) */}
        <div className="kpg-dash-split">
          {/* Komposisi Personil — Single grouped white surface */}
          <section
            aria-labelledby="kpg-komposisi-heading"
            className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-[var(--radius-xl)] shadow-[var(--shadow-sm)] overflow-hidden"
          >
            <div className="p-4 sm:p-5 border-b border-[var(--color-divider)] space-y-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 id="kpg-komposisi-heading" className="text-base font-semibold text-[var(--ds-fg)] leading-snug">
                    Komposisi personil
                  </h2>
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
                    <span className="text-2xl font-bold text-[var(--ds-fg)] tracking-tight tabular-nums">
                      {totalEmployees} Personil
                    </span>
                    <span className="text-xs font-medium text-[var(--ds-fg-muted)] tabular-nums">
                      ({pnsCount + pppkCount} ASN · {mmpCount} Mitra Polhut)
                    </span>
                  </div>
                </div>

                <Link
                  href="/kepegawaian/employees?status=all"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--ds-accent-fg)] hover:text-[var(--module-hover)] py-2 shrink-0 cursor-pointer"
                >
                  <span>Kelola personil</span>
                  <ChevronRight aria-hidden="true" className="w-4 h-4" />
                </Link>
              </div>

              {/* Segmented Horizontal Proportion Bar */}
              <div className="space-y-2">
                <div className="w-full h-2.5 rounded-full bg-[var(--ds-surface-muted)] overflow-hidden flex gap-0.5">
                  <motion.div
                    className="h-full bg-[var(--module-primary)]"
                    initial={{ width: 0 }}
                    animate={{ width: `${pnsPct}%` }}
                    transition={{ duration: reducedMotion ? 0 : 0.6, ease: "easeOut" }}
                    title={`PNS: ${pnsCount} (${pnsPct}%)`}
                  />
                  <motion.div
                    className="h-full bg-[var(--color-warning)]"
                    initial={{ width: 0 }}
                    animate={{ width: `${pppkPct}%` }}
                    transition={{ duration: reducedMotion ? 0 : 0.6, ease: "easeOut", delay: reducedMotion ? 0 : 0.1 }}
                    title={`PPPK: ${pppkCount} (${pppkPct}%)`}
                  />
                  <motion.div
                    className="h-full bg-[var(--color-success)]"
                    initial={{ width: 0 }}
                    animate={{ width: `${mmpPct}%` }}
                    transition={{ duration: reducedMotion ? 0 : 0.6, ease: "easeOut", delay: reducedMotion ? 0 : 0.2 }}
                    title={`MMP: ${mmpCount} (${mmpPct}%)`}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ds-fg-muted)] tabular-nums">
                  <span className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="w-2 h-2 rounded-full bg-[var(--module-primary)]" />
                    <span>PNS {pnsPct}%</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="w-2 h-2 rounded-full bg-[var(--color-warning)]" />
                    <span>PPPK {pppkPct}%</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="w-2 h-2 rounded-full bg-[var(--color-success)]" />
                    <span>MMP {mmpPct}%</span>
                  </span>
                </div>
              </div>
            </div>

            {/* Category Rows with Subtle Dividers */}
            <div className="divide-y divide-[var(--color-divider)]">
              <Link
                href="/kepegawaian/employees?jenis=PNS&status=all"
                className="group flex items-center justify-between gap-3 px-4 py-3 sm:px-5 hover:bg-[var(--module-soft)]/45 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-[var(--radius-md)] bg-[var(--module-soft)] text-[var(--ds-accent-fg)] flex items-center justify-center shrink-0">
                    <ShieldCheck aria-hidden="true" className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-[var(--ds-fg)] group-hover:text-[var(--module-heading)] transition-colors">
                      Pegawai PNS
                    </p>
                    <p className="text-xs text-[var(--ds-fg-muted)]">ASN pemilik NIP</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 tabular-nums">
                  <span className="text-base font-bold text-[var(--ds-fg)]">{pnsCount}</span>
                  <span className="text-xs font-medium text-[var(--ds-fg-muted)]">({pnsPct}%)</span>
                  <ChevronRight aria-hidden="true" className="w-4 h-4 text-[var(--ds-fg-muted)] group-hover:text-[var(--ds-accent-fg)] transition-colors" />
                </div>
              </Link>

              <Link
                href="/kepegawaian/employees?jenis=PPPK&status=all"
                className="group flex items-center justify-between gap-3 px-4 py-3 sm:px-5 hover:bg-[var(--module-soft)]/45 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-[var(--radius-md)] bg-[var(--ds-status-warning-bg)] text-[var(--ds-status-warning-fg)] flex items-center justify-center shrink-0">
                    <Briefcase aria-hidden="true" className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-[var(--ds-fg)] group-hover:text-[var(--module-heading)] transition-colors">
                      Pegawai PPPK (P3K)
                    </p>
                    <p className="text-xs text-[var(--ds-fg-muted)]">ASN pemilik NIPPPK</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 tabular-nums">
                  <span className="text-base font-bold text-[var(--ds-fg)]">{pppkCount}</span>
                  <span className="text-xs font-medium text-[var(--ds-fg-muted)]">({pppkPct}%)</span>
                  <ChevronRight aria-hidden="true" className="w-4 h-4 text-[var(--ds-fg-muted)] group-hover:text-[var(--ds-accent-fg)] transition-colors" />
                </div>
              </Link>

              <Link
                href="/kepegawaian/employees?jenis=MMP&status=all"
                className="group flex items-center justify-between gap-3 px-4 py-3 sm:px-5 hover:bg-[var(--module-soft)]/45 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-[var(--radius-md)] bg-[var(--ds-status-success-bg)] text-[var(--ds-status-success-fg)] flex items-center justify-center shrink-0">
                    <UserCheck aria-hidden="true" className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-[var(--ds-fg)] group-hover:text-[var(--module-heading)] transition-colors">
                      Personil MMP
                    </p>
                    <p className="text-xs text-[var(--ds-fg-muted)]">Masyarakat Mitra Polhut</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 tabular-nums">
                  <span className="text-base font-bold text-[var(--ds-fg)]">{mmpCount}</span>
                  <span className="text-xs font-medium text-[var(--ds-fg-muted)]">({mmpPct}%)</span>
                  <ChevronRight aria-hidden="true" className="w-4 h-4 text-[var(--ds-fg-muted)] group-hover:text-[var(--ds-accent-fg)] transition-colors" />
                </div>
              </Link>
            </div>
          </section>

          {/* Right Half: 2x2 Operational Summary (Admin) OR Keaktifan + Satker (User) */}
          <div className={canWrite ? "kpg-ops-wrap" : "space-y-4"}>
            {canWrite ? (
              <div className="kpg-ops-grid">
                <Link
                  href="/kepegawaian/surat-tugas/inbox"
                  className="group bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-[var(--radius-xl)] p-4 shadow-[var(--shadow-sm)] hover:border-[var(--module-primary)]/45 transition-colors flex flex-col justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-[var(--ds-fg-secondary)]">
                      Surat Tugas
                    </span>
                    <div className="w-9 h-9 rounded-[var(--radius-md)] bg-[var(--module-soft)] text-[var(--ds-accent-fg)] flex items-center justify-center shrink-0">
                      <Inbox aria-hidden="true" className="w-4 h-4" />
                    </div>
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-[var(--ds-fg)] tracking-tight tabular-nums leading-tight">
                      {activeStCount}
                    </p>
                    <p className="text-xs text-[var(--ds-fg-muted)] mt-1 leading-snug tabular-nums">
                      Diterbitkan · {pendingStCount} draft/pending
                    </p>
                  </div>
                </Link>

                <Link
                  href="/kepegawaian/cuti"
                  className="group bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-[var(--radius-xl)] p-4 shadow-[var(--shadow-sm)] hover:border-[var(--module-primary)]/45 transition-colors flex flex-col justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-[var(--ds-fg-secondary)]">
                      Layanan Cuti
                    </span>
                    <div
                      className={
                        pendingCutiCount > 0
                          ? "w-9 h-9 rounded-[var(--radius-md)] bg-[var(--ds-status-warning-bg)] text-[var(--ds-status-warning-fg)] flex items-center justify-center shrink-0"
                          : "w-9 h-9 rounded-[var(--radius-md)] bg-[var(--ds-status-success-bg)] text-[var(--ds-status-success-fg)] flex items-center justify-center shrink-0"
                      }
                    >
                      <Calendar aria-hidden="true" className="w-4 h-4" />
                    </div>
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-[var(--ds-fg)] tracking-tight tabular-nums leading-tight">
                      {pendingCutiCount}
                    </p>
                    <p
                      className={
                        pendingCutiCount > 0
                          ? "text-xs font-medium text-[var(--ds-status-warning-fg)] mt-1 leading-snug tabular-nums"
                          : "text-xs text-[var(--ds-fg-muted)] mt-1 leading-snug tabular-nums"
                      }
                    >
                      Menunggu review · {approvedCutiCount} disetujui
                    </p>
                  </div>
                </Link>

                <Link
                  href="/kepegawaian/surat-masuk"
                  className="group bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-[var(--radius-xl)] p-4 shadow-[var(--shadow-sm)] hover:border-[var(--module-primary)]/45 transition-colors flex flex-col justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-[var(--ds-fg-secondary)]">
                      Surat Masuk
                    </span>
                    <div className="w-9 h-9 rounded-[var(--radius-md)] bg-[var(--module-soft)] text-[var(--ds-accent-fg)] flex items-center justify-center shrink-0">
                      <Archive aria-hidden="true" className="w-4 h-4" />
                    </div>
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-[var(--ds-fg)] tracking-tight tabular-nums leading-tight">
                      {totalSuratMasuk}
                    </p>
                    <p
                      className={
                        unrepliedSuratMasuk > 0
                          ? "text-xs font-medium text-[var(--ds-status-warning-fg)] mt-1 leading-snug tabular-nums"
                          : "text-xs text-[var(--ds-fg-muted)] mt-1 leading-snug tabular-nums"
                      }
                    >
                      {unrepliedSuratMasuk} belum dibalas
                    </p>
                  </div>
                </Link>

                <Link
                  href="/kepegawaian/employees?status=active"
                  className="group bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-[var(--radius-xl)] p-4 shadow-[var(--shadow-sm)] hover:border-[var(--module-primary)]/45 transition-colors flex flex-col justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-[var(--ds-fg-secondary)]">
                      Keaktifan Personil
                    </span>
                    <div className="w-9 h-9 rounded-[var(--radius-md)] bg-[var(--ds-status-success-bg)] text-[var(--ds-status-success-fg)] flex items-center justify-center shrink-0">
                      <CheckCircle2 aria-hidden="true" className="w-4 h-4" />
                    </div>
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-[var(--ds-fg)] tracking-tight tabular-nums leading-tight">
                      {activeRate}
                    </p>
                    <p className="text-xs text-[var(--ds-fg-muted)] mt-1 leading-snug tabular-nums">
                      {activeEmployees} dari {totalEmployees} personil aktif
                    </p>
                  </div>
                </Link>
              </div>
            ) : (
              <div className="space-y-4">
                <Link
                  href="/kepegawaian/employees?status=active"
                  className="group bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-[var(--radius-xl)] p-4 sm:p-5 shadow-[var(--shadow-sm)] hover:border-[var(--module-primary)]/45 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-[var(--ds-fg-secondary)]">
                      Keaktifan Personil
                    </p>
                    <p className="text-2xl font-bold text-[var(--ds-fg)] tracking-tight tabular-nums mt-1 leading-tight">
                      {activeRate}
                    </p>
                    <p className="text-xs text-[var(--ds-fg-muted)] mt-1 tabular-nums">
                      Status keaktifan personil SDM ({activeEmployees} aktif)
                    </p>
                  </div>
                  <div className="w-10 h-10 rounded-[var(--radius-md)] bg-[var(--ds-status-success-bg)] text-[var(--ds-status-success-fg)] flex items-center justify-center shrink-0">
                    <CheckCircle2 aria-hidden="true" className="w-5 h-5" />
                  </div>
                </Link>
                <SatkerDistributionCard satkerBreakdown={satkerBreakdown} />
              </div>
            )}
          </div>
        </div>

        {/* Bottom Split: Sebaran Personil + Aktivitas Terkini Surat Tugas (Admin) */}
        {canWrite && (
          <div className="kpg-dash-split">
            <SatkerDistributionCard satkerBreakdown={satkerBreakdown} />
            <RecentActivitiesFeedCard activities={stList} />
          </div>
        )}
      </div>
    </div>
  );
}
