"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  BarChart3,
  Clock,
  FileText,
  Globe,
  Loader2,
  TrendingUp,
} from "lucide-react";
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "@/lib/api";
import { PageHeader } from "@/components/layout/page-header";

const CHART_COLORS = [
  "#725E91",
  "#584771",
  "#8E7BAC",
  "#45365C",
  "#A592C4",
  "#635080",
];

export default function DeReportingDashboardPage() {
  const [mounted, setMounted] = useState(false);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    setMounted(true);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  const { data: stats, isLoading } = useQuery({
    queryKey: ["dr-dashboard-stats"],
    queryFn: async () => {
      const [internals, eksternal, bidangList] = await Promise.all([
        api
          .get("/dereporting/internals", { params: { paginate: "false" } })
          .catch(() => ({ data: { data: [] } })),
        api
          .get("/dereporting/eksternals", { params: { paginate: "false" } })
          .catch(() => ({ data: { data: [] } })),
        api
          .get("/dereporting/master/bidang", { params: { paginate: "false" } })
          .catch(() => ({ data: { data: [] } })),
      ]);

      const internalData = internals.data?.data || [];
      const eksternalData = eksternal.data?.data || [];
      const bidangData = bidangList.data?.data || [];

      const bidangCounts = bidangData.map((b: { id: string; nama: string }) => ({
        nama: b.nama,
        total: internalData.filter(
          (r: { bidang_id: string }) => r.bidang_id === b.id
        ).length,
      }));

      return {
        totalInternal: internalData.length,
        totalEksternal: eksternalData.length,
        menungguTinjauan: eksternalData.filter(
          (e: { status: string }) => e.status === "Menunggu Tinjauan"
        ).length,
        totalBidang: bidangData.length,
        bidangCounts,
      };
    },
  });

  const statCards = [
    {
      label: "Laporan Internal",
      sublabel: "Arsip Dokumen Kedinasan",
      value: stats?.totalInternal ?? 0,
      icon: FileText,
      iconTone:
        "bg-[var(--ds-accent-soft)] border-[var(--ds-accent-soft-border)] text-[var(--ds-accent-fg)]",
      badge: "Utama",
      badgeTone:
        "bg-[var(--ds-accent-soft)] border-[var(--ds-accent-soft-border)] text-[var(--ds-accent-fg)]",
      href: "/dereporting/internal",
    },
    {
      label: "Laporan Publik",
      sublabel: "Aduan & Laporan Masyarakat",
      value: stats?.totalEksternal ?? 0,
      icon: Globe,
      iconTone:
        "bg-[var(--ds-status-info-bg)] border-[var(--ds-status-info-border)] text-[var(--ds-status-info-fg)]",
      badge: "Eksternal",
      badgeTone:
        "bg-[var(--ds-status-info-bg)] border-[var(--ds-status-info-border)] text-[var(--ds-status-info-fg)]",
      href: "/dereporting/eksternal",
    },
    {
      label: "Menunggu Tinjauan",
      sublabel: "Perlu Verifikasi Operator",
      value: stats?.menungguTinjauan ?? 0,
      icon: Clock,
      iconTone:
        "bg-[var(--ds-status-warning-bg)] border-[var(--ds-status-warning-border)] text-[var(--ds-status-warning-fg)]",
      badge: "Pending",
      badgeTone:
        "bg-[var(--ds-status-warning-bg)] border-[var(--ds-status-warning-border)] text-[var(--ds-status-warning-fg)]",
      href: "/dereporting/eksternal",
    },
    {
      label: "Bidang Aktif",
      sublabel: "Klasifikasi Data TSL Balai",
      value: stats?.totalBidang ?? 0,
      icon: BarChart3,
      iconTone:
        "bg-[var(--ds-status-success-bg)] border-[var(--ds-status-success-border)] text-[var(--ds-status-success-fg)]",
      badge: "Master",
      badgeTone:
        "bg-[var(--ds-status-success-bg)] border-[var(--ds-status-success-border)] text-[var(--ds-status-success-fg)]",
      href: "/dereporting/internal",
    },
  ];

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <PageHeader
        title="Pusat Komando Laporan"
        description="Ikhtisar rekapitulasi seluruh laporan internal dan publik BKSDA Kalimantan Timur."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/dereporting/eksternal"
              className="inline-flex items-center justify-center gap-1.5 min-h-10 px-4 text-xs font-semibold rounded-[var(--radius-md)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] text-[var(--ds-fg)] hover:bg-[var(--ds-surface-muted)] transition-colors"
            >
              <Globe className="w-4 h-4 text-[var(--ds-status-info-fg)]" aria-hidden="true" />
              Laporan Publik
            </Link>
            <Link
              href="/dereporting/internal"
              className="inline-flex items-center justify-center gap-1.5 min-h-10 px-4 text-xs font-semibold rounded-[var(--radius-md)] bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] transition-colors"
            >
              <FileText className="w-4 h-4" aria-hidden="true" />
              Buka Laporan Internal
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        }
      />

      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-20 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl shadow-xs">
          <Loader2 className="w-8 h-8 animate-spin text-[var(--ds-accent-fg)] mb-3" />
          <p className="text-xs font-medium text-[var(--ds-fg-muted)]">
            Memuat ikhtisar pelaporan...
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {statCards.map((card) => {
              const Icon = card.icon;
              return (
                <Link
                  key={card.label}
                  href={card.href}
                  className="group bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] hover:border-[var(--module-primary)]/50 rounded-2xl p-5 shadow-xs transition-colors flex flex-col justify-between h-full"
                >
                  <div className="flex items-start justify-between gap-3 mb-3">
                    <div
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${card.iconTone}`}
                    >
                      <Icon className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${card.badgeTone}`}
                    >
                      {card.badge}
                    </span>
                  </div>
                  <div>
                    <p className="text-2xl sm:text-3xl font-semibold text-[var(--ds-fg)] tabular-nums">
                      {card.value}
                    </p>
                    <p className="text-sm font-semibold text-[var(--ds-fg)] group-hover:text-[var(--ds-accent-fg)] transition-colors mt-1">
                      {card.label}
                    </p>
                    <p className="text-xs text-[var(--ds-fg-muted)] mt-0.5">
                      {card.sublabel}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>

          <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-5 sm:p-6 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <div>
                <h2 className="text-base font-semibold text-[var(--ds-fg)] flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-[var(--ds-accent-fg)]" aria-hidden="true" />
                  Distribusi Laporan Internal per Bidang
                </h2>
                <p className="text-xs text-[var(--ds-fg-muted)] mt-0.5">
                  Sebaran dokumen internal berdasarkan bidang dan perizinan konservasi.
                </p>
              </div>
              <span className="text-xs font-medium text-[var(--ds-fg-secondary)] px-2.5 py-1 rounded-lg bg-[var(--ds-surface-muted)] border border-[var(--ds-border-subtle)]">
                Tahun Berjalan
              </span>
            </div>

            {stats?.bidangCounts?.length ? (
              <div className="h-[320px] w-full">
                {mounted ? (
                  <ResponsiveContainer width="100%" height={320} minWidth={0} debounce={50}>
                    <BarChart
                      data={stats.bidangCounts}
                      margin={{ top: 5, right: 20, left: 0, bottom: 40 }}
                    >
                      <XAxis
                        dataKey="nama"
                        tick={{ fill: "var(--ds-fg-muted)", fontSize: 11 }}
                        angle={-25}
                        textAnchor="end"
                        interval={0}
                      />
                      <YAxis
                        tick={{ fill: "var(--ds-fg-muted)", fontSize: 12 }}
                        allowDecimals={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "var(--ds-surface)",
                          border: "1px solid var(--ds-border-subtle)",
                          borderRadius: "12px",
                          color: "var(--ds-fg)",
                          fontSize: "12px",
                          boxShadow: "var(--shadow-sm)",
                        }}
                      />
                      <Bar dataKey="total" radius={[8, 8, 0, 0]}>
                        {stats.bidangCounts.map(
                          (_: { nama: string; total: number }, i: number) => (
                            <Cell
                              key={`cell-${i}`}
                              fill={CHART_COLORS[i % CHART_COLORS.length]}
                            />
                          )
                        )}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="w-full h-full bg-[var(--ds-surface-muted)] animate-pulse rounded-xl" />
                )}
              </div>
            ) : (
              <div className="py-16 text-center text-[var(--ds-fg-muted)]">
                <BarChart3 className="w-8 h-8 mx-auto mb-2 opacity-40" aria-hidden="true" />
                <p className="text-xs font-medium">
                  Belum ada data laporan untuk divisualisasikan.
                </p>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
