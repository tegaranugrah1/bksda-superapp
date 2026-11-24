"use client";

import React from "react";
import { FileSpreadsheet, Calculator } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface PortalHeaderBannerProps {
  displayName: string;
  onOpenVisum?: () => void;
  onOpenKalkulator?: () => void;
  className?: string;
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 11) return "Selamat pagi";
  if (hour >= 11 && hour < 15) return "Selamat siang";
  if (hour >= 15 && hour < 18) return "Selamat sore";
  return "Selamat malam";
}

export function PortalHeaderBanner({
  displayName,
  onOpenVisum,
  onOpenKalkulator,
  className,
}: PortalHeaderBannerProps) {
  const greeting = getGreeting();
  const shortName = ((displayName || "").trim() || "Pegawai").split(",")[0];

  return (
    <section
      aria-label="Sambutan portal"
      className={cn(
        "rounded-[var(--radius-xl)] bg-[var(--color-soft-sage)] border border-[var(--ds-accent-soft-border)] px-5 py-4 flex flex-col justify-between gap-2.5",
        className
      )}
    >
      <div className="space-y-0.5">
        <p className="text-[13px] font-medium text-[var(--ds-accent-fg)] leading-snug">
          {greeting},
        </p>
        <h2 className="text-2xl sm:text-[26px] font-semibold tracking-tight text-[var(--ds-fg)] leading-tight">
          {shortName}!
        </h2>
        <p className="text-[13px] text-[var(--ds-fg-secondary)] max-w-2xl leading-snug">
          Kelola penugasan, pengajuan cuti, aset BMN, dan laporan kegiatan kedinasan Anda.
        </p>
      </div>

      {(onOpenKalkulator || onOpenVisum) && (
        <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
          {onOpenKalkulator && (
            <Button
              type="button"
              onClick={onOpenKalkulator}
              className="h-9 sm:h-[38px] min-h-9 rounded-[var(--radius-md)] bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] px-3.5 text-[13px] font-semibold text-[var(--ds-accent-on-solid)] shadow-[var(--shadow-sm)] transition-colors duration-150 cursor-pointer"
            >
              <Calculator aria-hidden="true" className="mr-1.5 h-4 w-4" />
              Kalkulator Dinas
            </Button>
          )}

          {onOpenVisum && (
            <Button
              type="button"
              variant="outline"
              onClick={onOpenVisum}
              className="h-9 sm:h-[38px] min-h-9 rounded-[var(--radius-md)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--color-sidebar)] px-3.5 text-[13px] font-semibold text-[var(--ds-accent-fg)] shadow-[var(--shadow-sm)] transition-colors duration-150 cursor-pointer"
            >
              <FileSpreadsheet aria-hidden="true" className="mr-1.5 h-4 w-4" />
              Buat Visum SPD
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
