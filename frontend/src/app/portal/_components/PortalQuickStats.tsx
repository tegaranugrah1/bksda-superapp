"use client";

import React from "react";
import { Award, Calendar, FileCheck, Package } from "lucide-react";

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
}

export function PortalQuickStats({
  rank,
  activeSuratTugasCount,
  myAssetsCount,
  leaveBalance,
  leaveBalanceUnavailable = false,
  year,
  onSelectTab,
  isMmp = false,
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
      ? `${leaveBalance.pending_cuti_tahunan} Hari Diajukan`
      : "Siap diajukan";

  const interactiveStats = [
    ...(!isMmp ? [{
      tab: "cuti" as const,
      icon: Calendar,
      iconBoxClass:
        "bg-[var(--ds-status-warning-bg)] text-[var(--ds-status-warning-fg)] border-[var(--ds-status-warning-border)]",
      label: `Sisa cuti (${year || new Date().getFullYear()})`,
      value: leaveBalance ? `${leaveBalance.sisa_cuti_tersedia} Hari Kerja` : "-",
      subtitle: leaveSubtitle,
      subtitleClass: leaveBalanceUnavailable || !leaveBalance ? "text-[var(--ds-fg-muted)]" : "text-[var(--ds-status-warning-fg)]",
    }] : []),
    {
      tab: "surat_tugas" as const,
      icon: FileCheck,
      iconBoxClass:
        "bg-[var(--ds-status-info-bg)] text-[var(--ds-status-info-fg)] border-[var(--ds-status-info-border)]",
      label: "Surat tugas",
      value: `${activeSuratTugasCount} ST Aktif`,
      subtitle: activeSuratTugasCount > 0 ? "Dalam penugasan" : "Tidak ada penugasan",
      subtitleClass: "text-[var(--ds-status-info-fg)]",
    },
    {
      tab: "aset" as const,
      icon: Package,
      iconBoxClass:
        "bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)] border-[var(--ds-accent-soft-border)]",
      label: "Aset saya",
      value: `${myAssetsCount} Barang / Alat`,
      subtitle: myAssetsCount > 0 ? "Dalam penguasaan" : "Tidak ada aset",
      subtitleClass: "text-[var(--ds-accent-fg)]",
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      <div className="bg-[var(--ds-surface-muted)]/60 rounded-2xl border border-[var(--ds-border-subtle)] p-4 flex flex-col h-full">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-[var(--ds-fg-muted)] whitespace-nowrap">Pangkat / Golongan</p>
          <div className="p-1.5 rounded-lg bg-[var(--ds-surface)] text-[var(--ds-fg-muted)] shrink-0 border border-[var(--ds-border-subtle)]">
            <Award aria-hidden="true" className="w-4 h-4" />
          </div>
        </div>
        <p className="mt-2 text-sm font-bold text-[var(--ds-fg)] leading-snug tabular-nums break-words">
          {rankValue}
        </p>
        <p className="mt-auto pt-1.5 text-xs text-[var(--ds-fg-muted)]">
          {rankSubtitle}
        </p>
      </div>

      {interactiveStats.map(({ tab, icon: Icon, iconBoxClass, label, value, subtitle, subtitleClass }) => (
        <button
          key={tab}
          type="button"
          onClick={() => onSelectTab?.(tab)}
          className="text-left w-full h-full min-h-11 bg-[var(--ds-surface)] rounded-2xl border border-[var(--ds-border-subtle)] p-4 shadow-xs hover:border-[var(--ds-border-control)] hover:bg-[var(--ds-surface-muted)]/50 transition-colors flex flex-col cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2 w-full">
            <p className="text-xs font-semibold text-[var(--ds-fg-muted)]">
              {label}
            </p>
            <div className={`p-1.5 rounded-lg shrink-0 border ${iconBoxClass}`}>
              <Icon aria-hidden="true" className="w-4 h-4" />
            </div>
          </div>
          <p className="mt-2 text-sm font-bold text-[var(--ds-fg)] leading-snug tabular-nums break-words">{value}</p>
          <p className={`mt-auto pt-1.5 text-xs font-semibold tabular-nums ${subtitleClass}`}>{subtitle}</p>
        </button>
      ))}
    </div>
  );
}
