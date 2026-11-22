"use client";

import React from "react";
import { Sun, Sunset, Moon, FileSpreadsheet, Calculator } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface PortalHeaderBannerProps {
  displayName: string;
  onOpenVisum?: () => void;
  onOpenKalkulator?: () => void;
  className?: string;
}

function getGreeting(): { text: string; icon: React.ReactNode } {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 11) return { text: "Selamat Pagi", icon: <Sun aria-hidden="true" className="w-4 h-4 text-emerald-200" /> };
  if (hour >= 11 && hour < 15) return { text: "Selamat Siang", icon: <Sun aria-hidden="true" className="w-4 h-4 text-amber-200" /> };
  if (hour >= 15 && hour < 18) return { text: "Selamat Sore", icon: <Sunset aria-hidden="true" className="w-4 h-4 text-amber-200" /> };
  return { text: "Selamat Malam", icon: <Moon aria-hidden="true" className="w-4 h-4 text-indigo-200" /> };
}

function formatDate(): string {
  return new Date().toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function PortalHeaderBanner({
  displayName,
  onOpenVisum,
  onOpenKalkulator,
  className,
}: PortalHeaderBannerProps) {
  const greeting = getGreeting();

  return (
    <div className={cn("rounded-3xl bg-linear-to-r from-[#1e5433] via-[#164227] to-[#153e24] p-4 sm:p-6 text-white shadow-xs border border-[#164227] flex flex-col justify-between gap-4", className)}>
      <div className="flex items-center gap-2 text-emerald-100 text-xs font-semibold">
        {greeting.icon}
        <span className="tabular-nums">{formatDate()}</span>
      </div>

      <div className="space-y-2">
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white leading-tight">
          {greeting.text}, {((displayName || "").trim() || "Pegawai").split(",")[0]}!
        </h1>
        <p className="text-xs sm:text-sm text-emerald-100 font-medium max-w-2xl leading-relaxed">
          Kelola penugasan, pengajuan cuti, aset BMN, dan laporan kegiatan Anda.
        </p>
      </div>

      {(onOpenKalkulator || onOpenVisum) && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {onOpenKalkulator && (
            <Button
              type="button"
              onClick={onOpenKalkulator}
              className="min-h-11 rounded-lg border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-white/20 hover:text-white transition-colors cursor-pointer"
            >
              <Calculator aria-hidden="true" className="mr-2 h-4 w-4 text-emerald-200" />
              Kalkulator Dinas
            </Button>
          )}

          {onOpenVisum && (
            <Button
              type="button"
              onClick={onOpenVisum}
              className="min-h-11 rounded-lg border border-white bg-white px-4 py-2 text-xs font-bold text-[#1e5433] shadow-xs hover:bg-[#edf3ee] transition-colors cursor-pointer"
            >
              <FileSpreadsheet aria-hidden="true" className="mr-2 h-4 w-4 text-[#1e5433]" />
              Buat Visum SPD
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
