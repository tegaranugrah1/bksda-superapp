"use client";

import React, { useState } from "react";
import {
  Download,
  Edit2,
  Eye,
  File,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  FolderInput,
  Lock,
  MoreVertical,
  RotateCcw,
  Share2,
  Shield,
  Star,
  Trash2,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn, formatBytes } from "@/lib/utils";

export interface DriveFolderItem {
  id: number;
  name: string;
  color?: string | null;
  is_starred: boolean;
  is_restricted?: boolean;
  is_protected_archive?: boolean;
  folder_scope?: "resor" | "ruangan" | "submission" | "umum" | "archive" | "archive_cuti" | "archive_st";
  resor_code?: string | null;
  room_code?: string | null;
  user_id?: number | null;
  can_write?: boolean;
  updated_at: string;
  deleted_at?: string | null;
}

export interface DriveFileItem {
  id: number;
  name: string;
  size_bytes: number;
  mime_type: string;
  is_starred: boolean;
  is_locked_archive?: boolean;
  can_write?: boolean;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}

interface DriveFileListProps {
  folders: DriveFolderItem[];
  files: DriveFileItem[];
  viewMode: "grid" | "list";
  isTrash: boolean;
  canWrite: boolean;
  onTransferOwnership?: (
    type: "folder" | "file",
    item: DriveFolderItem | DriveFileItem
  ) => void;
  onOpenFolder: (folderId: number) => void;
  onPreviewFile: (file: DriveFileItem) => void;
  onDownloadFile: (file: DriveFileItem) => void;
  onShareFile?: (file: DriveFileItem) => void;
  onShareFolder?: (folder: DriveFolderItem) => void;
  onDownloadFolderZip?: (folder: DriveFolderItem) => void;
  onMoveItem?: (
    type: "folder" | "file",
    item: DriveFolderItem | DriveFileItem
  ) => void;
  onToggleStar: (type: "folder" | "file", id: number) => void;
  onRename: (
    type: "folder" | "file",
    id: number,
    newName: string
  ) => Promise<string | null | void>;
  onTrash: (type: "folder" | "file", id: number) => void;
  onRestore: (type: "folder" | "file", id: number) => void;
  onForceDelete: (type: "folder" | "file", id: number) => void;
}

function getFileIcon(mime: string) {
  const m = mime.toLowerCase();
  if (m.includes("image"))
    return (
      <FileImage
        className="w-5 h-5 text-[var(--ds-accent-fg)] shrink-0"
        aria-hidden="true"
      />
    );
  if (m.includes("video"))
    return (
      <FileVideo
        className="w-5 h-5 text-[var(--ds-status-info-fg)] shrink-0"
        aria-hidden="true"
      />
    );
  if (m.includes("pdf"))
    return (
      <FileText
        className="w-5 h-5 text-[var(--ds-status-danger-fg)] shrink-0"
        aria-hidden="true"
      />
    );
  if (m.includes("sheet") || m.includes("excel") || m.includes("csv"))
    return (
      <FileSpreadsheet
        className="w-5 h-5 text-[var(--ds-status-success-fg)] shrink-0"
        aria-hidden="true"
      />
    );
  if (m.includes("zip") || m.includes("tar") || m.includes("rar"))
    return (
      <FileArchive
        className="w-5 h-5 text-[var(--ds-status-warning-fg)] shrink-0"
        aria-hidden="true"
      />
    );
  return (
    <File className="w-5 h-5 text-[var(--ds-fg-muted)] shrink-0" aria-hidden="true" />
  );
}

export function DriveFileList({
  folders,
  files,
  viewMode,
  isTrash,
  canWrite,
  onTransferOwnership,
  onOpenFolder,
  onPreviewFile,
  onDownloadFile,
  onShareFile,
  onShareFolder,
  onDownloadFolderZip,
  onMoveItem,
  onToggleStar,
  onRename,
  onTrash,
  onRestore,
  onForceDelete,
}: DriveFileListProps) {
  const [renameItem, setRenameItem] = useState<{
    type: "folder" | "file";
    id: number;
    name: string;
  } | null>(null);
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);

  const openRenameDialog = (
    type: "folder" | "file",
    id: number,
    name: string
  ) => {
    setRenameItem({ type, id, name });
    setNewName(name);
    setRenameError(null);
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameItem || !newName.trim() || renaming) return;
    setRenaming(true);
    setRenameError(null);
    try {
      const errMsg = await onRename(renameItem.type, renameItem.id, newName.trim());
      if (typeof errMsg === "string" && errMsg.length > 0) {
        setRenameError(errMsg);
        return;
      }
      setRenameItem(null);
    } catch {
      setRenameError("Gagal mengubah nama.");
    } finally {
      setRenaming(false);
    }
  };

  const isEmpty = folders.length === 0 && files.length === 0;

  if (isEmpty) {
    return (
      <div className="flex flex-col items-center justify-center p-14 rounded-2xl bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] shadow-xs text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--ds-surface-muted)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg-muted)] mb-3">
          <Folder className="h-7 w-7" aria-hidden="true" />
        </div>
        <h2 className="text-sm font-semibold text-[var(--ds-fg)]">
          {isTrash ? "Tempat Sampah Kosong" : "Belum Ada Berkas atau Folder"}
        </h2>
        <p className="text-xs text-[var(--ds-fg-muted)] mt-1 max-w-sm">
          {isTrash
            ? "Berkas atau folder yang Anda hapus akan tersimpan di sini selama 30 hari sebelum dimusnahkan."
            : "Gunakan tombol Unggah di kanan atas untuk menyimpan dokumen ke penyimpanan awan BKSDA."}
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="space-y-6">
        {folders.length > 0 && (
          <div>
            <h2 className="text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider mb-3 px-1 tabular-nums">
              Folder ({folders.length})
            </h2>
            <div
              className={cn(
                viewMode === "grid"
                  ? "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3"
                  : "space-y-2"
              )}
            >
              {folders.map((folder) => {
                const isProtectedArchive = Boolean(folder.is_protected_archive);
                const folderCanWrite =
                  !isProtectedArchive && Boolean(folder.can_write ?? canWrite);
                return (
                  <div
                    key={folder.id}
                    onDoubleClick={() => !isTrash && onOpenFolder(folder.id)}
                    className={cn(
                      "group flex items-center justify-between p-3.5 rounded-2xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] shadow-xs transition-colors hover:border-[var(--module-primary)]/50 cursor-pointer select-none",
                      viewMode === "grid"
                        ? "flex-col items-start gap-3"
                        : "flex-row gap-3"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => !isTrash && onOpenFolder(folder.id)}
                      className="flex items-center gap-2.5 truncate w-full text-left min-w-0"
                    >
                      <Folder
                        className="w-5 h-5 text-[var(--ds-status-warning-fg)] shrink-0"
                        aria-hidden="true"
                      />
                      <span className="text-xs font-semibold text-[var(--ds-fg)] truncate">
                        {folder.name}
                      </span>
                      {isProtectedArchive && (
                        <span
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--ds-surface-muted)] text-[var(--ds-fg-secondary)] border border-[var(--ds-border-subtle)] shrink-0"
                          title="Arsip Resmi Kedinasan Terkunci"
                        >
                          <Shield className="w-2.5 h-2.5" aria-hidden="true" />
                          <span>Arsip Resmi</span>
                        </span>
                      )}
                      {folder.is_restricted && (
                        <span
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--ds-status-warning-bg)] text-[var(--ds-status-warning-fg)] border border-[var(--ds-status-warning-border)] shrink-0"
                          title={
                            folder.folder_scope === "resor"
                              ? "Folder Terisolasi Resor (Hanya Staf Resor, Admin Kantor terkait & Super Admin)"
                              : "Folder Terbatas"
                          }
                        >
                          <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                          <span>
                            {folder.folder_scope === "resor"
                              ? "Resor"
                              : "Terbatas"}
                          </span>
                        </span>
                      )}
                    </button>

                    <div className="flex items-center gap-1 shrink-0 self-end">
                      {!isTrash && (
                        <button
                          type="button"
                          aria-label={
                            folder.is_starred
                              ? `Hapus bintang folder ${folder.name}`
                              : `Beri bintang folder ${folder.name}`
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleStar("folder", folder.id);
                          }}
                          className={cn(
                            "inline-flex items-center justify-center min-h-8 min-w-8 rounded-lg transition-opacity",
                            folder.is_starred
                              ? "text-[var(--ds-status-warning-fg)] opacity-100"
                              : "text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)] opacity-0 group-hover:opacity-100 focus:opacity-100"
                          )}
                        >
                          <Star
                            className={cn(
                              "w-3.5 h-3.5",
                              folder.is_starred && "fill-current"
                            )}
                            aria-hidden="true"
                          />
                        </button>
                      )}

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Opsi folder ${folder.name}`}
                            className="h-8 w-8 text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)]"
                          >
                            <MoreVertical className="w-4 h-4" aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          data-module="drive"
                          align="end"
                          className="w-44 text-xs bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
                        >
                          {!isTrash ? (
                            <>
                              <DropdownMenuItem
                                onClick={() => onOpenFolder(folder.id)}
                              >
                                <Eye className="w-3.5 h-3.5 mr-2" aria-hidden="true" />
                                Buka
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => onDownloadFolderZip?.(folder)}
                              >
                                <FileArchive
                                  className="w-3.5 h-3.5 mr-2 text-[var(--ds-status-warning-fg)]"
                                  aria-hidden="true"
                                />
                                Unduh sebagai ZIP
                              </DropdownMenuItem>
                              {folderCanWrite && (
                                <>
                                  <DropdownMenuItem
                                    onClick={() =>
                                      onMoveItem?.("folder", folder)
                                    }
                                  >
                                    <FolderInput
                                      className="w-3.5 h-3.5 mr-2 text-[var(--ds-status-info-fg)]"
                                      aria-hidden="true"
                                    />
                                    Pindahkan ke...
                                  </DropdownMenuItem>
                                  {onShareFolder && (
                                    <DropdownMenuItem
                                      onClick={() => onShareFolder(folder)}
                                    >
                                      <Share2
                                        className="w-3.5 h-3.5 mr-2 text-[var(--ds-accent-fg)]"
                                        aria-hidden="true"
                                      />
                                      Bagikan Folder
                                    </DropdownMenuItem>
                                  )}
                                  {onTransferOwnership && (
                                    <DropdownMenuItem
                                      onClick={() =>
                                        onTransferOwnership("folder", folder)
                                      }
                                    >
                                      <Shield
                                        className="w-3.5 h-3.5 mr-2 text-[var(--ds-status-warning-fg)]"
                                        aria-hidden="true"
                                      />
                                      Alihkan Kepemilikan
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuItem
                                    onClick={() => openRenameDialog("folder", folder.id, folder.name)}
                                  >
                                    <Edit2
                                      className="w-3.5 h-3.5 mr-2"
                                      aria-hidden="true"
                                    />
                                    Ganti Nama
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    onClick={() => onTrash("folder", folder.id)}
                                    className="text-[var(--ds-status-danger-fg)] focus:text-[var(--ds-status-danger-fg)]"
                                  >
                                    <Trash2
                                      className="w-3.5 h-3.5 mr-2"
                                      aria-hidden="true"
                                    />
                                    Buang ke Sampah
                                  </DropdownMenuItem>
                                </>
                              )}
                            </>
                          ) : folderCanWrite ? (
                            <>
                              <DropdownMenuItem
                                onClick={() => onRestore("folder", folder.id)}
                              >
                                <RotateCcw
                                  className="w-3.5 h-3.5 mr-2"
                                  aria-hidden="true"
                                />
                                Pulihkan
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() =>
                                  onForceDelete("folder", folder.id)
                                }
                                className="text-[var(--ds-status-danger-fg)] focus:text-[var(--ds-status-danger-fg)] font-semibold"
                              >
                                <Trash2
                                  className="w-3.5 h-3.5 mr-2"
                                  aria-hidden="true"
                                />
                                Hapus Permanen
                              </DropdownMenuItem>
                            </>
                          ) : null}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {files.length > 0 && (
          <div>
            <h2 className="text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider mb-3 px-1 tabular-nums">
              Berkas ({files.length})
            </h2>
            <div
              className={cn(
                viewMode === "grid"
                  ? "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3"
                  : "space-y-2"
              )}
            >
              {files.map((file) => {
                const isLockedArchive = Boolean(file.is_locked_archive);
                const fileCanWrite =
                  !isLockedArchive && Boolean(file.can_write ?? canWrite);
                return (
                  <div
                    key={file.id}
                    onDoubleClick={() => !isTrash && onPreviewFile(file)}
                    className={cn(
                      "group flex items-center justify-between p-3.5 rounded-2xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] shadow-xs transition-colors hover:border-[var(--module-primary)]/50 cursor-pointer select-none",
                      viewMode === "grid"
                        ? "flex-col items-start gap-3"
                        : "flex-row gap-3"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => !isTrash && onPreviewFile(file)}
                      className="flex items-center gap-2.5 truncate w-full text-left min-w-0"
                    >
                      {getFileIcon(file.mime_type)}
                      <div className="truncate min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="text-xs font-semibold text-[var(--ds-fg)] truncate">
                            {file.name}
                          </p>
                          {isLockedArchive && (
                            <span
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--ds-surface-muted)] text-[var(--ds-fg-secondary)] border border-[var(--ds-border-subtle)] shrink-0"
                              title="Arsip Resmi Kedinasan Terkunci"
                            >
                              <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                              <span>Arsip Resmi</span>
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[var(--ds-fg-muted)] tabular-nums">
                          {formatBytes(file.size_bytes)}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0 self-end">
                      {!isTrash && (
                        <button
                          type="button"
                          aria-label={
                            file.is_starred
                              ? `Hapus bintang berkas ${file.name}`
                              : `Beri bintang berkas ${file.name}`
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleStar("file", file.id);
                          }}
                          className={cn(
                            "inline-flex items-center justify-center min-h-8 min-w-8 rounded-lg transition-opacity",
                            file.is_starred
                              ? "text-[var(--ds-status-warning-fg)] opacity-100"
                              : "text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)] opacity-0 group-hover:opacity-100 focus:opacity-100"
                          )}
                        >
                          <Star
                            className={cn(
                              "w-3.5 h-3.5",
                              file.is_starred && "fill-current"
                            )}
                            aria-hidden="true"
                          />
                        </button>
                      )}

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Opsi berkas ${file.name}`}
                            className="h-8 w-8 text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)]"
                          >
                            <MoreVertical className="w-4 h-4" aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          data-module="drive"
                          align="end"
                          className="w-44 text-xs bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
                        >
                          {!isTrash ? (
                            <>
                              <DropdownMenuItem onClick={() => onPreviewFile(file)}>
                                <Eye className="w-3.5 h-3.5 mr-2" aria-hidden="true" />
                                Preview
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => onDownloadFile(file)}
                              >
                                <Download
                                  className="w-3.5 h-3.5 mr-2"
                                  aria-hidden="true"
                                />
                                Unduh
                              </DropdownMenuItem>
                              {fileCanWrite && (
                                <>
                                  <DropdownMenuItem
                                    onClick={() => onMoveItem?.("file", file)}
                                  >
                                    <FolderInput
                                      className="w-3.5 h-3.5 mr-2 text-[var(--ds-status-info-fg)]"
                                      aria-hidden="true"
                                    />
                                    Pindahkan ke...
                                  </DropdownMenuItem>
                                  {onShareFile && (
                                    <DropdownMenuItem
                                      onClick={() => onShareFile(file)}
                                    >
                                      <Share2
                                        className="w-3.5 h-3.5 mr-2 text-[var(--ds-accent-fg)]"
                                        aria-hidden="true"
                                      />
                                      Bagikan Berkas
                                    </DropdownMenuItem>
                                  )}
                                  {onTransferOwnership && (
                                    <DropdownMenuItem
                                      onClick={() =>
                                        onTransferOwnership("file", file)
                                      }
                                    >
                                      <Shield
                                        className="w-3.5 h-3.5 mr-2 text-[var(--ds-status-warning-fg)]"
                                        aria-hidden="true"
                                      />
                                      Alihkan Kepemilikan
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuItem
                                    onClick={() => openRenameDialog("file", file.id, file.name)}
                                  >
                                    <Edit2
                                      className="w-3.5 h-3.5 mr-2"
                                      aria-hidden="true"
                                    />
                                    Ganti Nama
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    onClick={() => onTrash("file", file.id)}
                                    className="text-[var(--ds-status-danger-fg)] focus:text-[var(--ds-status-danger-fg)]"
                                  >
                                    <Trash2
                                      className="w-3.5 h-3.5 mr-2"
                                      aria-hidden="true"
                                    />
                                    Buang ke Sampah
                                  </DropdownMenuItem>
                                </>
                              )}
                            </>
                          ) : fileCanWrite ? (
                            <>
                              <DropdownMenuItem
                                onClick={() => onRestore("file", file.id)}
                              >
                                <RotateCcw
                                  className="w-3.5 h-3.5 mr-2"
                                  aria-hidden="true"
                                />
                                Pulihkan
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => onForceDelete("file", file.id)}
                                className="text-[var(--ds-status-danger-fg)] focus:text-[var(--ds-status-danger-fg)] font-semibold"
                              >
                                <Trash2
                                  className="w-3.5 h-3.5 mr-2"
                                  aria-hidden="true"
                                />
                                Hapus Permanen
                              </DropdownMenuItem>
                            </>
                          ) : null}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <Dialog
        open={renameItem !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !renaming) {
            setRenameItem(null);
            setRenameError(null);
          }
        }}
      >
        <DialogContent
          data-module="drive"
          className="sm:max-w-md rounded-2xl p-6 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
        >
          <DialogHeader>
            <DialogTitle className="text-base font-semibold text-[var(--ds-fg)]">
              Ganti Nama {renameItem?.type === "folder" ? "Folder" : "Berkas"}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleRenameSubmit} className="space-y-4 pt-2">
            {renameError && (
              <div className="rounded-xl border border-[var(--ds-status-danger-border)] bg-[var(--ds-status-danger-bg)] p-3 text-xs text-[var(--ds-status-danger-fg)]">
                {renameError}
              </div>
            )}

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-[var(--ds-fg)]">
                Nama Baru
              </Label>
              <Input
                type="text"
                value={newName}
                onChange={(e) => {
                  setNewName(e.target.value);
                  if (renameError) setRenameError(null);
                }}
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
                onClick={() => {
                  setRenameItem(null);
                  setRenameError(null);
                }}
                disabled={renaming}
                className="min-h-9 rounded-xl text-xs"
              >
                Batal
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={renaming || !newName.trim()}
                className="min-h-9 rounded-xl text-xs bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] font-semibold"
              >
                {renaming ? "Menyimpan..." : "Simpan Perubahan"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
