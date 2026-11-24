"use client";

import React, { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ArrowRight, Check, Folder, HardDrive, Loader2 } from "lucide-react";
import { DriveFolderItem } from "./DriveFileList";

interface DriveMoveDialogProps {
  isOpen: boolean;
  onClose: () => void;
  item: { type: "folder" | "file"; id: number; name: string } | null;
  folders: DriveFolderItem[];
  spaceName: string;
  onMove: (
    type: "folder" | "file",
    id: number,
    targetFolderId: number | null
  ) => Promise<void>;
}

export function DriveMoveDialog({
  isOpen,
  onClose,
  item,
  folders,
  spaceName,
  onMove,
}: DriveMoveDialogProps) {
  const [selectedFolderId, setSelectedFolderId] = useState<number | null>(null);
  const [moving, setMoving] = useState(false);

  if (!item) return null;

  const validFolders = folders.filter((f) => {
    if (item.type === "folder" && f.id === item.id) return false;
    return true;
  });

  const handleConfirmMove = async () => {
    setMoving(true);
    try {
      await onMove(item.type, item.id, selectedFolderId);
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
            Pilih folder tujuan untuk memindahkan{" "}
            <strong className="text-[var(--ds-fg)]">
              &ldquo;{item.name}&rdquo;
            </strong>
            .
          </DialogDescription>
        </DialogHeader>

        <div className="py-2 space-y-2 max-h-64 overflow-y-auto pr-1">
          <button
            type="button"
            onClick={() => setSelectedFolderId(null)}
            className={`w-full flex items-center justify-between p-3 rounded-xl border text-xs font-semibold transition-colors text-left ${
              selectedFolderId === null
                ? "bg-[var(--ds-accent-soft)] border-[var(--ds-accent-soft-border)] text-[var(--ds-accent-fg)]"
                : "border-[var(--ds-border-subtle)] hover:bg-[var(--ds-surface-muted)] text-[var(--ds-fg-secondary)]"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <HardDrive
                className="w-4 h-4 text-[var(--ds-accent-fg)]"
                aria-hidden="true"
              />
              <span>{spaceName} (Tingkat Utama / Root)</span>
            </div>
            {selectedFolderId === null && (
              <Check
                className="w-4 h-4 text-[var(--ds-accent-fg)]"
                aria-hidden="true"
              />
            )}
          </button>

          {validFolders.map((f) => {
            const isSelected = selectedFolderId === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setSelectedFolderId(f.id)}
                className={`w-full flex items-center justify-between p-3 rounded-xl border text-xs font-semibold transition-colors text-left ${
                  isSelected
                    ? "bg-[var(--ds-accent-soft)] border-[var(--ds-accent-soft-border)] text-[var(--ds-accent-fg)]"
                    : "border-[var(--ds-border-subtle)] hover:bg-[var(--ds-surface-muted)] text-[var(--ds-fg-secondary)]"
                }`}
              >
                <div className="flex items-center gap-2.5 truncate">
                  <Folder
                    className="w-4 h-4 text-[var(--ds-status-warning-fg)] shrink-0"
                    aria-hidden="true"
                  />
                  <span className="truncate">{f.name}</span>
                </div>
                {isSelected && (
                  <Check
                    className="w-4 h-4 text-[var(--ds-accent-fg)] shrink-0"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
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
            disabled={moving}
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
