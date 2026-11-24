"use client";

import React from "react";
import Image from "next/image";
import {
  LayoutDashboard,
  HandHelping,
  Briefcase,
  ClipboardList,
  Calendar,
  FileText,
  ChevronDown,
  ChevronRight,
  FileCheck,
  FileSpreadsheet,
  Calculator,
  User,
  Plus,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface PortalEmployeeProfile {
  id?: number;
  nip?: string;
  name?: string;
  position?: string;
  department?: string;
  email?: string | null;
  phone?: string | null;
  photo?: string | null;
  rank?: string | null;
  is_active?: boolean;
}

interface PortalProfileSidebarProps {
  user: { name: string; username: string; email: string | null; role: string } | null;
  employee: PortalEmployeeProfile | null;
  activeNavTab: string;
  onSelectNavTab: (tab: string) => void;
  pinjamanCount?: number;
  assetCount?: number;
  suratTugasCount?: number;
  leaveCount?: number;
  onOpenInlineReport: (type: "general" | "smart_patrol") => void;
  isInlineReportOpen: boolean;
  photoVersion?: number;
  part?: "all" | "profile" | "menu";
  className?: string;
}

export function getPortalPhotoUrl(photo?: string | null, photoVersion = 0): string | null {
  if (!photo) return null;
  return `${photo}${photo.includes("?") ? "&" : "?"}v=${photoVersion}`;
}

export function PortalProfileSidebar({
  user,
  employee,
  activeNavTab,
  onSelectNavTab,
  pinjamanCount = 0,
  assetCount = 0,
  suratTugasCount = 0,
  leaveCount = 0,
  onOpenInlineReport,
  isInlineReportOpen,
  photoVersion = 0,
  part = "all",
  className,
}: PortalProfileSidebarProps) {
  const displayName = employee?.name || user?.name || "Pegawai BKSDA";
  const displayPosition =
    employee?.position ||
    (user?.role === "super_admin" ? "Super Administrator" : "Staf Balai KSDA Kaltim");
  const isEmployeeActive = employee?.is_active !== false;
  const photoSrc = getPortalPhotoUrl(employee?.photo, photoVersion);
  const isProfileActive = activeNavTab === "profil" && !isInlineReportOpen;

  const isMmp = Boolean(employee?.nip && employee.nip.toUpperCase().startsWith("MMP-"));
  const navItems = [
    { id: "dashboard", label: "Dashboard Utama", icon: LayoutDashboard, count: 0 },
    { id: "pinjaman", label: "Pinjaman Aktif", icon: HandHelping, count: pinjamanCount },
    { id: "aset", label: "Aset Saya", icon: Briefcase, count: assetCount },
    { id: "surat_tugas", label: "Surat Tugas & Laporan", icon: ClipboardList, count: suratTugasCount },
    ...(!isMmp ? [{ id: "cuti", label: "Pengajuan Cuti", icon: Calendar, count: leaveCount }] : []),
    { id: "visum", label: "Visum SPD", icon: FileSpreadsheet, count: 0 },
    { id: "kalkulator_dinas", label: "Kalkulator Dinas", icon: Calculator, count: 0 },
  ];

  const compactAccountSummary = (
    <div className="shrink-0 bg-[var(--color-soft-accent)] border border-[var(--ds-accent-soft-border)] rounded-[var(--radius-lg)] p-3.5 space-y-3">
      <button
        type="button"
        onClick={() => onSelectNavTab("profil")}
        className="w-full flex items-start gap-3 text-left rounded-[var(--radius-sm)] focus-visible:outline-2 focus-visible:outline-[var(--ds-accent-fg)] cursor-pointer"
      >
        <div className="w-11 h-11 rounded-full overflow-hidden border border-[var(--ds-accent-soft-border)] bg-[var(--ds-accent-solid)] flex items-center justify-center shrink-0">
          {photoSrc ? (
            <Image
              src={photoSrc}
              alt={`Foto profil ${displayName}`}
              width={44}
              height={44}
              loading="eager"
              className="w-full h-full object-cover"
              unoptimized
            />
          ) : (
            <span className="text-[var(--ds-accent-on-solid)] text-sm font-semibold" aria-hidden="true">
              {displayName.charAt(0).toUpperCase()}
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-sm font-semibold text-[var(--ds-fg)] leading-[1.45] whitespace-normal [overflow-wrap:anywhere]">
            {displayName}
          </p>
          <p className="text-xs text-[var(--ds-fg-muted)] leading-[1.5] whitespace-normal [overflow-wrap:anywhere]">
            {displayPosition}
          </p>
          <div className="flex items-center gap-1.5 pt-0.5">
            <span
              aria-hidden="true"
              className={cn(
                "w-2 h-2 rounded-full shrink-0",
                isEmployeeActive ? "bg-[var(--color-success)]" : "bg-[var(--color-text-muted)]"
              )}
            />
            <span
              className={cn(
                "text-xs font-medium leading-tight",
                isEmployeeActive ? "text-[var(--ds-status-success-fg)]" : "text-[var(--ds-fg-muted)]"
              )}
            >
              {isEmployeeActive ? "Akun aktif" : "Akun nonaktif"}
            </span>
          </div>
        </div>
      </button>

      <button
        type="button"
        onClick={() => onSelectNavTab("profil")}
        aria-current={isProfileActive ? "page" : undefined}
        className={cn(
          "w-full h-9 min-h-9 lg:h-9 flex items-center justify-between px-3 rounded-[var(--radius-md)] text-[13px] font-medium border transition-colors duration-150 cursor-pointer",
          isProfileActive
            ? "bg-[var(--color-soft-sage)] text-[var(--ds-accent-fg)] border-[var(--ds-accent-fg)]/40 font-semibold"
            : "bg-[var(--ds-surface)] text-[var(--ds-fg)] border-[var(--ds-border-subtle)] hover:border-[var(--ds-accent-fg)]/40 hover:bg-[var(--color-sidebar)]"
        )}
      >
        <span className="flex items-center gap-2">
          <User aria-hidden="true" className="w-4 h-4 text-[var(--ds-accent-fg)]" />
          <span>Profil Saya</span>
        </span>
        <ChevronRight aria-hidden="true" className="w-4 h-4 text-[var(--ds-fg-muted)]" />
      </button>
    </div>
  );

  const navigationMenu = (
    <div className="flex-1 min-h-0 flex flex-col gap-3">
      <nav aria-label="Navigasi Portal" className="min-h-0 overflow-y-auto space-y-0.5 pr-0.5">
        <p className="px-2.5 pb-1 text-xs font-medium text-[var(--ds-fg-muted)]">
          Menu utama
        </p>

        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeNavTab === item.id && !isInlineReportOpen;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectNavTab(item.id)}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "w-full min-h-11 lg:min-h-[38px] lg:h-[38px] flex items-center justify-between px-2.5 py-1.5 rounded-[var(--radius-md)] text-[13px] transition-colors duration-150 text-left select-none cursor-pointer",
                isActive
                  ? "bg-[var(--color-soft-sage)] text-[var(--ds-accent-fg)] font-semibold"
                  : "text-[var(--ds-fg-secondary)] font-medium hover:bg-[var(--color-soft-accent)]/70 hover:text-[var(--ds-fg)]"
              )}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  aria-hidden="true"
                  className={cn(
                    "w-[18px] h-[18px] shrink-0",
                    isActive ? "text-[var(--ds-accent-fg)]" : "text-[var(--ds-fg-muted)]"
                  )}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {item.count > 0 && (
                <span
                  className={cn(
                    "ml-2 px-1.5 py-0.5 rounded-[var(--radius-sm)] text-xs font-semibold tabular-nums shrink-0",
                    isActive
                      ? "bg-[var(--ds-surface)] text-[var(--ds-accent-fg)]"
                      : "text-[var(--ds-fg-muted)]"
                  )}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {onOpenInlineReport && (
        <div className="shrink-0 pt-2.5 border-t border-[var(--color-divider)]">
          <DropdownMenu>
            <DropdownMenuTrigger className="w-full min-h-11 lg:min-h-10 lg:h-10 flex items-center justify-between px-3.5 py-2 font-semibold text-[13px] rounded-[var(--radius-md)] shadow-[var(--shadow-sm)] bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] transition-colors duration-150 cursor-pointer">
              <span className="flex items-center gap-2">
                {isInlineReportOpen ? (
                  <FileText aria-hidden="true" className="w-4 h-4" />
                ) : (
                  <Plus aria-hidden="true" className="w-4 h-4" />
                )}
                <span>{isInlineReportOpen ? "Form Laporan Aktif" : "Buat Laporan"}</span>
              </span>
              <ChevronDown aria-hidden="true" className="w-4 h-4 opacity-85" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              data-module="portal"
              align="start"
              className="w-64 p-1.5 rounded-[var(--radius-lg)] border border-[var(--ds-border-subtle)] shadow-md bg-[var(--ds-surface)]"
            >
              <DropdownMenuItem
                onClick={() => onOpenInlineReport("general")}
                className="flex items-start gap-3 p-2.5 min-h-11 rounded-[var(--radius-sm)] cursor-pointer hover:bg-[var(--ds-surface-muted)] focus-visible:bg-[var(--ds-accent-soft)] transition-colors"
              >
                <div className="p-2 rounded-[var(--radius-sm)] bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)] shrink-0">
                  <FileCheck aria-hidden="true" className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-[13px] font-semibold text-[var(--ds-fg)]">1. Laporan Pelaksanaan ST</p>
                  <p className="text-xs text-[var(--ds-fg-muted)] font-normal">Buka formulir laporan</p>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={() => onOpenInlineReport("smart_patrol")}
                className="flex items-start gap-3 p-2.5 min-h-11 rounded-[var(--radius-sm)] cursor-pointer hover:bg-[var(--ds-surface-muted)] focus-visible:bg-[var(--ds-accent-soft)] transition-colors"
              >
                <div className="p-2 rounded-[var(--radius-sm)] bg-[var(--ds-status-info-bg)] text-[var(--ds-status-info-fg)] shrink-0">
                  <FileSpreadsheet aria-hidden="true" className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-[13px] font-semibold text-[var(--ds-fg)]">2. Laporan SMART PATROL</p>
                  <p className="text-xs text-[var(--ds-fg-muted)] font-normal">Buka formulir patroli kawasan</p>
                </div>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      <div className="hidden lg:block mt-auto px-2 pt-2 text-xs text-[var(--ds-fg-muted)] leading-snug shrink-0">
        <p className="font-medium text-[var(--ds-fg-secondary)]">Balai KSDA Kalimantan Timur</p>
        <p>Kementerian Kehutanan</p>
      </div>
    </div>
  );

  if (part === "profile") {
    return <div className={cn("w-full", className)}>{compactAccountSummary}</div>;
  }

  if (part === "menu") {
    return <div className={cn("w-full", className)}>{navigationMenu}</div>;
  }

  return (
    <aside className={cn("w-full h-full min-h-0 flex flex-col gap-3.5", className)}>
      {compactAccountSummary}
      {navigationMenu}
    </aside>
  );
}
