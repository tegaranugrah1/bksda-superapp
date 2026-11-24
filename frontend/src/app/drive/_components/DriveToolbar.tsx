"use client";

import React, { useState } from "react";
import {
  Building2,
  ChevronRight,
  HardDrive,
  LayoutGrid,
  List,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

interface BreadcrumbItem {
  id: number;
  name: string;
}

interface DriveToolbarProps {
  breadcrumbs: BreadcrumbItem[];
  spaceName: string;
  isUnit: boolean;
  search: string;
  viewMode: "grid" | "list";
  categoryFilter?: string;
  folderModalOpen?: boolean;
  onFolderModalOpenChange?: (open: boolean) => void;
  onCategoryFilterChange?: (cat: string) => void;
  onSearchChange: (search: string) => void;
  onViewModeChange: (mode: "grid" | "list") => void;
  onNavigateFolder: (folderId: number | null) => void;
  onCreateFolder: (name: string) => Promise<void>;
}

const CATEGORY_CHIPS = [
  { id: "all", label: "Semua Berkas" },
  { id: "image", label: "Foto & Gambar" },
  { id: "pdf", label: "Dokumen PDF" },
  { id: "data", label: "Excel & Data" },
  { id: "archive", label: "Arsip / ZIP" },
];

export function DriveToolbar({
  breadcrumbs,
  spaceName,
  isUnit,
  search,
  viewMode,
  categoryFilter = "all",
  folderModalOpen: controlledFolderOpen,
  onFolderModalOpenChange,
  onCategoryFilterChange,
  onSearchChange,
  onViewModeChange,
  onNavigateFolder,
  onCreateFolder,
}: DriveToolbarProps) {
  const [internalFolderOpen, setInternalFolderOpen] = useState(false);
  const folderModalOpen = controlledFolderOpen ?? internalFolderOpen;
  const setFolderModalOpen = onFolderModalOpenChange ?? setInternalFolderOpen;
  const [newFolderName, setNewFolderName] = useState("");
  const [creating, setCreating] = useState(false);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setCreating(true);
    try {
      await onCreateFolder(newFolderName.trim());
      setNewFolderName("");
      setFolderModalOpen(false);
    } finally {
      setCreating(false);
    }
  };

  return (
    <>
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-3.5 sm:p-4 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl shadow-xs">
          <nav
            aria-label="Jejak folder"
            className="flex items-center gap-1.5 overflow-x-auto text-xs font-semibold py-1"
          >
            <button
              type="button"
              onClick={() => onNavigateFolder(null)}
              className="flex items-center gap-1.5 text-[var(--ds-fg-secondary)] hover:text-[var(--ds-accent-fg)] transition-colors shrink-0"
            >
              {isUnit ? (
                <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{spaceName}</span>
            </button>

            {breadcrumbs.map((b, idx) => (
              <React.Fragment key={b.id}>
                <ChevronRight
                  className="w-3.5 h-3.5 text-[var(--ds-fg-muted)] shrink-0"
                  aria-hidden="true"
                />
                <button
                  type="button"
                  onClick={() => onNavigateFolder(b.id)}
                  className={cn(
                    "truncate max-w-36 transition-colors shrink-0",
                    idx === breadcrumbs.length - 1
                      ? "font-semibold text-[var(--ds-fg)]"
                      : "text-[var(--ds-fg-muted)] hover:text-[var(--ds-accent-fg)]"
                  )}
                >
                  {b.name}
                </button>
              </React.Fragment>
            ))}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="relative flex-1 sm:w-64">
              <Search
                className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ds-fg-muted)]"
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label="Cari berkas atau folder"
                placeholder="Cari berkas atau folder..."
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                className="h-9 pl-9 text-xs rounded-xl bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
              />
            </div>

            <div
              role="group"
              aria-label="Mode tampilan berkas"
              className="relative flex items-center p-0.5 rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-muted)]"
            >
              <button
                type="button"
                aria-label="Tampilan Grid"
                aria-pressed={viewMode === "grid"}
                onClick={() => onViewModeChange("grid")}
                className={cn(
                  "relative inline-flex items-center justify-center min-h-8 min-w-8 rounded-lg transition-colors cursor-pointer select-none",
                  viewMode === "grid"
                    ? "text-[var(--module-heading)] font-semibold"
                    : "text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)]"
                )}
                title="Tampilan Grid"
              >
                {viewMode === "grid" && (
                  <motion.span
                    layoutId="activeDriveViewModeIndicator"
                    className="absolute inset-0 bg-[var(--module-accent)] border border-[var(--ds-accent-soft-border)] rounded-lg shadow-2xs"
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                  />
                )}
                <LayoutGrid
                  className="w-4 h-4 relative z-10"
                  aria-hidden="true"
                />
              </button>
              <button
                type="button"
                aria-label="Tampilan Daftar"
                aria-pressed={viewMode === "list"}
                onClick={() => onViewModeChange("list")}
                className={cn(
                  "relative inline-flex items-center justify-center min-h-8 min-w-8 rounded-lg transition-colors cursor-pointer select-none",
                  viewMode === "list"
                    ? "text-[var(--module-heading)] font-semibold"
                    : "text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)]"
                )}
                title="Tampilan Daftar"
              >
                {viewMode === "list" && (
                  <motion.span
                    layoutId="activeDriveViewModeIndicator"
                    className="absolute inset-0 bg-[var(--module-accent)] border border-[var(--ds-accent-soft-border)] rounded-lg shadow-2xs"
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                  />
                )}
                <List className="w-4 h-4 relative z-10" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        <div
          role="group"
          aria-label="Filter tipe berkas"
          className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-xs"
        >
          {CATEGORY_CHIPS.map((chip) => {
            const active = categoryFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                aria-pressed={active}
                onClick={() => onCategoryFilterChange?.(chip.id)}
                className={cn(
                  "min-h-9 px-3.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap",
                  active
                    ? "bg-[var(--ds-accent-solid)] border-[var(--ds-accent-solid)] text-[var(--ds-accent-on-solid)]"
                    : "bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg-secondary)] hover:bg-[var(--ds-surface-muted)] hover:text-[var(--ds-fg)]"
                )}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      <Dialog open={folderModalOpen} onOpenChange={setFolderModalOpen}>
        <DialogContent
          data-module="drive"
          className="sm:max-w-md rounded-2xl p-6 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
        >
          <DialogHeader>
            <DialogTitle className="text-base font-semibold text-[var(--ds-fg)]">
              Buat Folder Baru
            </DialogTitle>
            <DialogDescription className="text-xs text-[var(--ds-fg-muted)]">
              Masukkan nama folder untuk mengelompokkan dokumen Anda.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateSubmit} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-[var(--ds-fg)]">
                Nama Folder
              </Label>
              <Input
                type="text"
                placeholder="Contoh: Laporan Lapangan 2026"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                autoFocus
                required
                className="h-10 text-sm bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setFolderModalOpen(false)}
                disabled={creating}
                className="min-h-9 rounded-xl text-xs"
              >
                Batal
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={creating || !newFolderName.trim()}
                className="min-h-9 rounded-xl text-xs bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] font-semibold"
              >
                {creating ? "Membuat..." : "Buat Folder"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
