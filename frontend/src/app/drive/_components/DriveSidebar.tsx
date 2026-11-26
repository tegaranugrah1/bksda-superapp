"use client";

import React from "react";
import {
  Building2,
  ChevronDown,
  HardDrive,
  Share2,
  Star,
  Trash2,
  Users2,
} from "lucide-react";
import { cn, formatBytes } from "@/lib/utils";

export interface DriveUnitItem {
  id: number;
  slug: string;
  name: string;
  can_access: boolean;
  role: string | null;
}

export interface StorageStats {
  used_bytes: number;
  quota_bytes: number;
  used_percent: number;
}

interface DriveSidebarProps {
  currentSpace: string; // 'my' | unitId
  currentFilter: "all" | "starred" | "trash" | "shared_with_me";
  units: DriveUnitItem[];
  storage: StorageStats;
  collapsed?: boolean;
  onNavigate?: () => void;
  onSelectSpace: (space: string) => void;
  onSelectFilter: (
    filter: "all" | "starred" | "trash" | "shared_with_me"
  ) => void;
}

export function DriveSidebar({
  currentSpace,
  currentFilter,
  units,
  storage,
  collapsed = false,
  onNavigate,
  onSelectSpace,
  onSelectFilter,
}: DriveSidebarProps) {
  const [unitsExpanded, setUnitsExpanded] = React.useState(true);

  const navItemClass = (active: boolean) =>
    cn(
      "group relative w-full flex items-center min-h-11 rounded-[var(--radius-md)] text-[13px] transition-colors duration-150 select-none cursor-pointer text-left",
      collapsed ? "justify-center px-2 py-2" : "gap-2.5 px-2.5 py-2",
      active
        ? "bg-[var(--module-accent)] text-[var(--module-heading)] font-semibold"
        : "text-[var(--ds-fg-secondary)] font-medium hover:bg-[var(--module-soft)]/70 hover:text-[var(--ds-fg)]"
    );

  const navIconClass = (active: boolean) =>
    cn(
      "w-[18px] h-[18px] shrink-0 transition-colors",
      active
        ? "text-[var(--module-primary)]"
        : "text-[var(--ds-fg-muted)] group-hover:text-[var(--ds-fg-secondary)]"
    );

  const quotaBarClass =
    storage.used_percent > 90
      ? "bg-[var(--ds-danger-solid)]"
      : storage.used_percent > 75
        ? "bg-[var(--color-warning)]"
        : "bg-[var(--module-primary)]";

  return (
    <div className="flex-1 flex flex-col justify-between gap-4">
      <nav aria-label="Ruang penyimpanan BKSDA Drive" className="space-y-1">
        <button
          type="button"
          onClick={() => {
            onSelectSpace("my");
            onSelectFilter("all");
            onNavigate?.();
          }}
          title={collapsed ? "Drive Saya" : undefined}
          aria-label="Drive Saya"
          aria-current={
            currentSpace === "my" && currentFilter === "all" ? "page" : undefined
          }
          className={navItemClass(
            currentSpace === "my" && currentFilter === "all"
          )}
        >
          <HardDrive
            aria-hidden="true"
            className={navIconClass(
              currentSpace === "my" && currentFilter === "all"
            )}
          />
          {!collapsed && <span className="flex-1 truncate">Drive Saya</span>}
        </button>

        {!collapsed && units.length > 0 && (
          <div className="pt-2">
            <button
              type="button"
              onClick={() => setUnitsExpanded(!unitsExpanded)}
              aria-expanded={unitsExpanded}
              className="w-full flex items-center justify-between px-2.5 py-1.5 text-xs font-medium text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)] transition-colors"
            >
              <span className="flex items-center gap-1.5">
                <Users2 className="w-3.5 h-3.5" aria-hidden="true" />
                Drive Bersama
              </span>
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "w-3.5 h-3.5 transition-transform",
                  !unitsExpanded && "-rotate-90"
                )}
              />
            </button>

            {unitsExpanded && (
              <div className="mt-1 space-y-0.5 pl-1.5">
                {units.map((u) => {
                  const isSelected =
                    currentSpace === String(u.id) && currentFilter === "all";
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        onSelectSpace(String(u.id));
                        onSelectFilter("all");
                        onNavigate?.();
                      }}
                      aria-current={isSelected ? "page" : undefined}
                      className={cn(
                        "w-full flex items-center justify-between gap-2 min-h-10 px-2.5 py-1.5 rounded-[var(--radius-md)] text-xs transition-colors text-left",
                        isSelected
                          ? "bg-[var(--module-accent)] text-[var(--module-heading)] font-semibold"
                          : "text-[var(--ds-fg-secondary)] font-medium hover:bg-[var(--module-soft)]/70 hover:text-[var(--ds-fg)]"
                      )}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Building2
                          aria-hidden="true"
                          className={cn(
                            "w-3.5 h-3.5 shrink-0",
                            isSelected
                              ? "text-[var(--module-primary)]"
                              : "text-[var(--ds-fg-muted)]"
                          )}
                        />
                        <span className="truncate">{u.name}</span>
                      </span>
                      {u.role && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-[var(--radius-sm)] bg-[var(--ds-surface-muted)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg-muted)] font-medium shrink-0">
                          {u.role === "super_admin"
                            ? "Super Admin"
                            : u.role === "office_admin"
                              ? "Admin Kantor"
                              : u.role === "editor"
                                ? "Editor"
                                : u.role === "viewer"
                                  ? "Viewer"
                                  : u.role}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            onSelectFilter("shared_with_me");
            onNavigate?.();
          }}
          title={collapsed ? "Dibagikan ke Saya" : undefined}
          aria-label="Dibagikan ke Saya"
          aria-current={currentFilter === "shared_with_me" ? "page" : undefined}
          className={navItemClass(currentFilter === "shared_with_me")}
        >
          <Share2
            aria-hidden="true"
            className={navIconClass(currentFilter === "shared_with_me")}
          />
          {!collapsed && (
            <span className="flex-1 truncate">Dibagikan ke Saya</span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            onSelectFilter("starred");
            onNavigate?.();
          }}
          title={collapsed ? "Berbintang" : undefined}
          aria-label="Berbintang"
          aria-current={currentFilter === "starred" ? "page" : undefined}
          className={navItemClass(currentFilter === "starred")}
        >
          <Star
            aria-hidden="true"
            className={navIconClass(currentFilter === "starred")}
          />
          {!collapsed && <span className="flex-1 truncate">Berbintang</span>}
        </button>

        <button
          type="button"
          onClick={() => {
            onSelectFilter("trash");
            onNavigate?.();
          }}
          title={collapsed ? "Sampah" : undefined}
          aria-label="Sampah"
          aria-current={currentFilter === "trash" ? "page" : undefined}
          className={navItemClass(currentFilter === "trash")}
        >
          <Trash2
            aria-hidden="true"
            className={navIconClass(currentFilter === "trash")}
          />
          {!collapsed && <span className="flex-1 truncate">Sampah</span>}
        </button>
      </nav>

      {!collapsed && (
        <div className="p-3.5 rounded-xl bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)]">
          <div className="flex items-center justify-between text-xs font-semibold text-[var(--ds-fg)] mb-1.5 tabular-nums">
            <span>Kapasitas</span>
            <span>{storage.used_percent}%</span>
          </div>
          <div className="w-full h-2 rounded-full bg-[var(--ds-surface-muted)] overflow-hidden border border-[var(--ds-border-subtle)]">
            <div
              className={cn(
                "h-full rounded-full transition-all duration-500",
                quotaBarClass
              )}
              style={{ width: `${Math.min(100, storage.used_percent)}%` }}
            />
          </div>
          <p className="text-[11px] text-[var(--ds-fg-muted)] mt-2 tabular-nums">
            Terpakai {formatBytes(storage.used_bytes)} dari{" "}
            {formatBytes(storage.quota_bytes)}
          </p>
        </div>
      )}
    </div>
  );
}
