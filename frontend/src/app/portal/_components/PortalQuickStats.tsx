"use client";

import React from "react";
import { Award, Calendar, FileCheck, Package, ShieldCheck, LayoutGrid } from "lucide-react";

interface PortalQuickStatsProps {
  rank?: string | null;
  activeSuratTugasCount: number;
  myAssetsCount: number;
  leaveBalance?: {
    sisa_cuti_tersedia: number;
    total_hak_cuti: number;
    pending_cuti_tahunan?: number;
    sisa_cuti_dapat_diajukan?: number;
  } | null;
  leaveBalanceUnavailable?: boolean;
  year?: number;
  onSelectTab?: (tab: "pinjaman" | "aset" | "surat_tugas" | "cuti") => void;
  isMmp?: boolean;
  isSuperAdminMode?: boolean;
  authorizedModuleCount?: number;
  roleLabel?: string;
}

interface StatCardItem {
  key: string;
  tab?: "pinjaman" | "aset" | "surat_tugas" | "cuti";
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  label: string;
  value: string;
  subtitle: string;
  subtitleTone?: "default" | "accent" | "warning" | "info";
}

const SUBTITLE_TONE_CLASS: Record<NonNullable<StatCardItem["subtitleTone"]>, string> = {
  default: "text-[var(--ds-fg-muted)]",
  accent: "text-[var(--ds-accent-fg)]",
  warning: "text-[var(--ds-status-warning-fg)]",
  info: "text-[var(--ds-status-info-fg)]",
};

export function PortalQuickStats({
  rank,
  activeSuratTugasCount,
  myAssetsCount,
  leaveBalance,
  leaveBalanceUnavailable = false,
  year,
  onSelectTab,
  isMmp = false,
  isSuperAdminMode = false,
  authorizedModuleCount = 0,
  roleLabel = "Super Admin",
}: PortalQuickStatsProps) {
  const trimmedRank = rank?.trim() || "";
  const rankMatch = trimmedRank.match(/^(.+?)\s*\(([^)]+)\)$/);
  const rankValue = rankMatch ? rankMatch[1].trim() : (trimmedRank || "-");
  const rankSubtitle = rankMatch
    ? `Golongan ${rankMatch[2].trim()}`
    : trimmedRank
      ? "Golongan aktif"
      : "Belum diatur";

  const leaveSubtitle = leaveBalanceUnavailable || !leaveBalance
    ? "Saldo belum tersedia"
    : (leaveBalance.pending_cuti_tahunan ?? 0) > 0
      ? `${leaveBalance.pending_cuti_tahunan} hari diajukan`
      : "Siap diajukan";

  const cards: StatCardItem[] = isSuperAdminMode
    ? [
        {
          key: "access",
          icon: ShieldCheck,
          label: "Tingkat akses",
          value: roleLabel,
          subtitle: "Akses penuh sistem",
          subtitleTone: "accent",
        },
        {
          key: "modules",
          icon: LayoutGrid,
          label: "Modul sistem",
          value: `${authorizedModuleCount} modul`,
          subtitle: "Terotorisasi aktif",
          subtitleTone: "default",
        },
        {
          key: "surat_tugas",
          tab: "surat_tugas",
          icon: FileCheck,
          label: "Surat tugas",
          value: `${activeSuratTugasCount} ST aktif`,
          subtitle: activeSuratTugasCount > 0 ? "Dalam penugasan" : "Tidak ada penugasan",
          subtitleTone: activeSuratTugasCount > 0 ? "info" : "default",
        },
        {
          key: "aset",
          tab: "aset",
          icon: Package,
          label: "Aset saya",
          value: `${myAssetsCount} barang`,
          subtitle: myAssetsCount > 0 ? "Dalam penguasaan" : "Tidak ada aset",
          subtitleTone: myAssetsCount > 0 ? "accent" : "default",
        },
      ]
    : [
        {
          key: "rank",
          icon: Award,
          label: "Pangkat / Golongan",
          value: rankValue,
          subtitle: rankSubtitle,
          subtitleTone: "default",
        },
        ...(!isMmp
          ? [
              {
                key: "cuti",
                tab: "cuti" as const,
                icon: Calendar,
                label: `Sisa cuti (${year || new Date().getFullYear()})`,
                value: leaveBalance ? `${leaveBalance.sisa_cuti_tersedia} hari` : "-",
                subtitle: leaveSubtitle,
                subtitleTone: (leaveBalanceUnavailable || !leaveBalance ? "default" : "warning") as "default" | "warning",
              },
            ]
          : []),
        {
          key: "surat_tugas",
          tab: "surat_tugas",
          icon: FileCheck,
          label: "Surat tugas",
          value: `${activeSuratTugasCount} ST aktif`,
          subtitle: activeSuratTugasCount > 0 ? "Dalam penugasan" : "Tidak ada penugasan",
          subtitleTone: activeSuratTugasCount > 0 ? "info" : "default",
        },
        {
          key: "aset",
          tab: "aset",
          icon: Package,
          label: "Aset saya",
          value: `${myAssetsCount} barang`,
          subtitle: myAssetsCount > 0 ? "Dalam penguasaan" : "Tidak ada aset",
          subtitleTone: myAssetsCount > 0 ? "accent" : "default",
        },
      ];

  return (
    <section aria-labelledby="portal-stats-heading">
      <h2 id="portal-stats-heading" className="text-base font-semibold text-[var(--ds-fg)] mb-3">
        {isSuperAdminMode ? "Ringkasan akses" : "Ringkasan pegawai"}
      </h2>

      <div className="portal-summary-grid">
        {cards.map(({ key, tab, icon: Icon, label, value, subtitle, subtitleTone = "default" }) => {
          const content = (
            <>
              <div className="flex items-center justify-between gap-1.5 w-full">
                <span className="text-xs font-medium text-[var(--ds-fg-muted)] leading-tight">
                  {label}
                </span>
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)]">
                  <Icon aria-hidden={true} className="w-3.5 h-3.5" />
                </span>
              </div>
              <p className="mt-1.5 text-[20px] xl:text-[22px] font-semibold tracking-tight text-[var(--ds-fg)] leading-snug tabular-nums break-words">
                {value}
              </p>
              <p className={`mt-auto pt-1 text-xs font-medium tabular-nums truncate ${SUBTITLE_TONE_CLASS[subtitleTone]}`}>
                {subtitle}
              </p>
            </>
          );

          if (tab) {
            return (
              <button
                key={key}
                type="button"
                onClick={() => onSelectTab?.(tab)}
                className="text-left w-full h-full min-h-[98px] bg-[var(--ds-surface)] rounded-[var(--radius-lg)] border border-[var(--ds-border-subtle)] p-4 shadow-[var(--shadow-sm)] hover:border-[var(--ds-accent-fg)]/45 hover:bg-[var(--color-sidebar)] transition-colors duration-150 flex flex-col cursor-pointer"
              >
                {content}
              </button>
            );
          }

          return (
            <div
              key={key}
              className="w-full h-full min-h-[98px] bg-[var(--ds-surface)] rounded-[var(--radius-lg)] border border-[var(--ds-border-subtle)] p-4 shadow-[var(--shadow-sm)] flex flex-col"
            >
              {content}
            </div>
          );
        })}
      </div>
    </section>
  );
}
