"use client";

import React, { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  ArrowRight,
  ChevronRight,
  Folder,
  HardDrive,
  Loader2,
  Lock,
} from "lucide-react";
import { api } from "@/lib/api";
import { DriveFolderItem } from "./DriveFileList";
import { DriveUnitItem } from "./DriveSidebar";

interface DriveMoveDialogProps {
  isOpen: boolean;
  onClose: () => void;
  item: { type: "folder" | "file"; id: number; name: string } | null;
  currentSpace: string;
  currentFolderId: number | null;
  units: DriveUnitItem[];
  onMove: (
    type: "folder" | "file",
    id: number,
    targetFolderId: number | null,
    targetUnitId: number | null
  ) => Promise<void>;
}

export function DriveMoveDialog({
  isOpen,
  onClose,
  item,
  currentSpace,
  currentFolderId,
  units,
  onMove,
}: DriveMoveDialogProps) {
  const [browseSpace, setBrowseSpace] = useState<string>(currentSpace);
  const [browseFolderId, setBrowseFolderId] = useState<number | null>(
    currentFolderId
  );
  const [browseFolders, setBrowseFolders] = useState<DriveFolderItem[]>([]);
  const [browseBreadcrumbs, setBrowseBreadcrumbs] = useState<
    Array<{ id: number; name: string }>
  >([]);
  const [browseCanWrite, setBrowseCanWrite] = useState<boolean>(true);
  const [loadingBrowse, setLoadingBrowse] = useState<boolean>(false);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!isOpen || !item) return;
    setBrowseSpace(currentSpace);
    setBrowseFolderId(currentFolderId);
  }, [isOpen, item, currentSpace, currentFolderId]);

  useEffect(() => {
    if (!isOpen || !item) return;
    let active = true;
    setLoadingBrowse(true);
    setBrowseError(null);

    const params = new URLSearchParams();
    params.set("space", browseSpace);
    if (browseFolderId !== null) {
      params.set("folder_id", String(browseFolderId));
    }

    api
      .get(`/drive?${params.toString()}`)
      .then((res) => {
        if (!active) return;
        setBrowseFolders(res.data?.folders || []);
        setBrowseBreadcrumbs(res.data?.breadcrumbs || []);
        setBrowseCanWrite(
          browseFolderId !== null ? true : Boolean(res.data?.can_write ?? true)
        );
      })
      .catch(() => {
        if (!active) return;
        setBrowseFolders([]);
        setBrowseBreadcrumbs([]);
        setBrowseCanWrite(false);
        setBrowseError("Folder tujuan tidak dapat diakses.");
      })
      .finally(() => {
        if (active) setLoadingBrowse(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, item, browseSpace, browseFolderId]);
  /* eslint-enable react-hooks/set-state-in-effect */

  if (!item) return null;

  const writableUnits = units.filter(
    (u) =>
      u.role === "super_admin" ||
      u.role === "office_admin" ||
      u.role === "editor" ||
      String(u.id) === currentSpace
  );

  const selectedUnitId =
    browseSpace === "my" ? null : parseInt(browseSpace, 10) || null;
  const activeSpaceLabel =
    browseSpace === "my"
      ? "Drive Saya"
      : units.find((u) => String(u.id) === browseSpace)?.name || "Drive Unit";
  const destinationLabel =
    browseBreadcrumbs.length > 0
      ? browseBreadcrumbs[browseBreadcrumbs.length - 1].name
      : `${activeSpaceLabel} (Utama)`;

  const validSubfolders = browseFolders.filter((f) => {
    if (item.type === "folder" && f.id === item.id) return false;
    return true;
  });

  const isSelfTarget = item.type === "folder" && browseFolderId === item.id;

  const handleConfirmMove = async () => {
    if (isSelfTarget) return;
    setMoving(true);
    try {
      await onMove(item.type, item.id, browseFolderId, selectedUnitId);
      onClose();
    } finally {
      setMoving(false);
    }
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => !open && !moving && onClose()}
    >
      <DialogContent
        data-module="drive"
        className="sm:max-w-md rounded-2xl p-6 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
      >
        <DialogHeader>
          <DialogTitle className="text-base font-semibold flex items-center gap-2 text-[var(--ds-fg)]">
            <ArrowRight
              className="w-5 h-5 text-[var(--ds-accent-fg)]"
              aria-hidden="true"
            />
            Pindahkan {item.type === "folder" ? "Folder" : "Berkas"}
          </DialogTitle>
          <DialogDescription className="text-xs text-[var(--ds-fg-muted)]">
            Telusuri ruang atau folder tujuan untuk{" "}
            <strong className="text-[var(--ds-fg)]">
              &ldquo;{item.name}&rdquo;
            </strong>
            .
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          <div className="space-y-1">
            <label
              htmlFor="move-space-select"
              className="text-[11px] font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider"
            >
              Ruang Penyimpanan
            </label>
            <select
              id="move-space-select"
              value={browseSpace}
              onChange={(e) => {
                setBrowseSpace(e.target.value);
                setBrowseFolderId(null);
              }}
              className="w-full h-9 rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] text-[var(--ds-fg)] px-3 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)]"
            >
              <option value="my">Drive Saya (Pribadi)</option>
              {writableUnits.map((u) => (
                <option key={u.id} value={String(u.id)}>
                  {u.name}
                </option>
              ))}
            </select>
          </div>

          <nav
            aria-label="Jejak lokasi tujuan"
            className="flex items-center gap-1 overflow-x-auto text-xs px-2.5 py-2 rounded-xl bg-[var(--ds-surface-muted)] border border-[var(--ds-border-subtle)]"
          >
            <button
              type="button"
              onClick={() => setBrowseFolderId(null)}
              className="flex items-center gap-1 font-semibold text-[var(--ds-accent-fg)] hover:underline shrink-0"
            >
              <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{activeSpaceLabel}</span>
            </button>
            {browseBreadcrumbs.map((b) => (
              <React.Fragment key={b.id}>
                <ChevronRight
                  className="w-3.5 h-3.5 text-[var(--ds-fg-muted)] shrink-0"
                  aria-hidden="true"
                />
                <button
                  type="button"
                  onClick={() => setBrowseFolderId(b.id)}
                  className="truncate max-w-32 font-semibold text-[var(--ds-fg)] hover:text-[var(--ds-accent-fg)] shrink-0"
                >
                  {b.name}
                </button>
              </React.Fragment>
            ))}
          </nav>

          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
            {loadingBrowse ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-[var(--ds-fg-muted)]">
                <Loader2 className="w-4 h-4 animate-spin text-[var(--ds-accent-fg)]" />
                <span>Memuat folder...</span>
              </div>
            ) : browseError ? (
              <p className="py-6 text-center text-xs text-[var(--ds-status-danger-fg)]">
                {browseError}
              </p>
            ) : validSubfolders.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--ds-fg-muted)] italic">
                Tidak ada subfolder di lokasi ini.
              </p>
            ) : (
              validSubfolders.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setBrowseFolderId(f.id)}
                  className="w-full flex items-center justify-between p-2.5 rounded-xl border border-[var(--ds-border-subtle)] hover:bg-[var(--ds-surface-muted)] text-xs font-semibold text-[var(--ds-fg)] transition-colors text-left"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Folder
                      className="w-4 h-4 text-[var(--ds-status-warning-fg)] shrink-0"
                      aria-hidden="true"
                    />
                    <span className="truncate">{f.name}</span>
                    {f.is_restricted && (
                      <Lock
                        className="w-3 h-3 text-[var(--ds-status-warning-fg)] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <ChevronRight
                    className="w-4 h-4 text-[var(--ds-fg-muted)] shrink-0"
                    aria-hidden="true"
                  />
                </button>
              ))
            )}
          </div>

          <p className="text-[11px] text-[var(--ds-fg-muted)]">
            Tujuan terpilih:{" "}
            <strong className="text-[var(--ds-fg)]">{destinationLabel}</strong>
          </p>
        </div>

        <DialogFooter className="pt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={moving}
            className="min-h-9 rounded-xl text-xs"
          >
            Batal
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleConfirmMove}
            disabled={
              moving || loadingBrowse || Boolean(browseError) || isSelfTarget || !browseCanWrite
            }
            className="min-h-9 bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] rounded-xl text-xs font-semibold gap-1.5"
          >
            {moving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Memindahkan...
              </>
            ) : (
              "Pindahkan ke Sini"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
