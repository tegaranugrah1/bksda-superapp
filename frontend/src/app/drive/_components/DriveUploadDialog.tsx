"use client";

import React, { useRef, useState } from "react";
import axios from "axios";
import {
  AlertCircle,
  CheckCircle2,
  File,
  Loader2,
  UploadCloud,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { api } from "@/lib/api";

interface DriveUploadDialogProps {
  open: boolean;
  unitId?: number | null;
  folderId?: number | null;
  onOpenChange: (open: boolean) => void;
  onUploadComplete: () => void;
}

interface UploadingFile {
  id: string;
  file: File;
  progress: number;
  status: "pending" | "uploading" | "completed" | "error";
  errorMessage?: string;
}

export function DriveUploadDialog({
  open,
  unitId,
  folderId,
  onOpenChange,
  onUploadComplete,
}: DriveUploadDialogProps) {
  const [filesList, setFilesList] = useState<UploadingFile[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = (selected: FileList | null) => {
    if (!selected || selected.length === 0) return;
    const newItems: UploadingFile[] = Array.from(selected).map((f) => ({
      id: Math.random().toString(36).substring(7),
      file: f,
      progress: 0,
      status: "pending",
    }));
    setFilesList((prev) => [...prev, ...newItems]);
  };

  const withRateLimitRetry = async <T,>(
    fn: () => Promise<T>,
    maxRetries = 3
  ): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await fn();
      } catch (err: unknown) {
        const e = err as {
          response?: { status?: number; headers?: Record<string, string> };
        };
        if (e?.response?.status === 429 && attempt < maxRetries) {
          const retryAfter = parseInt(
            e?.response?.headers?.["retry-after"] || "2",
            10
          );
          const delayMs = Math.min(
            (Number.isFinite(retryAfter) ? retryAfter : 2) * 1000,
            15000
          );
          await new Promise((r) => setTimeout(r, delayMs));
          continue;
        }
        throw err;
      }
    }
  };

  const uploadSingleFile = async (item: UploadingFile) => {
    const f = item.file;
    const isLarge = f.size > 50 * 1024 * 1024;

    const initResp = await withRateLimitRetry(() =>
      api.post("/drive/upload/init", {
        name: f.name,
        size: f.size,
        mime: f.type || "application/octet-stream",
        unit_id: unitId || undefined,
        folder_id: folderId || undefined,
        is_multipart: isLarge,
      })
    );

    const initData = initResp.data;

    try {
      if (!initData.is_multipart) {
        const uploadUrl =
          typeof initData.presigned_url === "string"
            ? initData.presigned_url
            : initData.presigned_url?.url || "";
        await axios.put(uploadUrl, f, {
          headers: {
            "Content-Type": f.type || "application/octet-stream",
          },
          onUploadProgress: (progressEvent) => {
            if (progressEvent.total) {
              const p = Math.round(
                (progressEvent.loaded * 100) / progressEvent.total
              );
              setFilesList((prev) =>
                prev.map((it) => (it.id === item.id ? { ...it, progress: p } : it))
              );
            }
          },
        });

        await withRateLimitRetry(() =>
          api.post("/drive/upload/complete", {
            upload_id: initData.upload_id,
          })
        );
      } else {
        const partSize = initData.part_size || 25 * 1024 * 1024;
        const parts = initData.parts as { part_number: number; url: string }[];
        const completedParts: { PartNumber: number; ETag: string }[] = [];

        let totalUploadedBytes = 0;

        for (const p of parts) {
          const start = (p.part_number - 1) * partSize;
          const end = Math.min(start + partSize, f.size);
          const chunk = f.slice(start, end);

          const partRes = await axios.put(p.url, chunk, {
            onUploadProgress: (progressEvent) => {
              const currentTotal = totalUploadedBytes + progressEvent.loaded;
              const pct = Math.round((currentTotal * 100) / f.size);
              setFilesList((prev) =>
                prev.map((it) =>
                  it.id === item.id ? { ...it, progress: pct } : it
                )
              );
            },
          });

          totalUploadedBytes += chunk.size;
          const etag = partRes.headers.etag || partRes.headers.ETag || "";
          completedParts.push({
            PartNumber: p.part_number,
            ETag: etag.replace(/"/g, ""),
          });
        }

        await withRateLimitRetry(() =>
          api.post("/drive/upload/complete", {
            upload_id: initData.upload_id,
            parts: completedParts,
          })
        );
      }
    } catch (err) {
      if (initData?.upload_id) {
        api.post(`/drive/upload/${initData.upload_id}/abort`).catch(() => {});
      }
      throw err;
    }
  };

  const startUploadAll = async () => {
    setIsUploading(true);

    for (let i = 0; i < filesList.length; i++) {
      const item = filesList[i];
      if (item.status === "completed") continue;

      setFilesList((prev) =>
        prev.map((it) =>
          it.id === item.id ? { ...it, status: "uploading" } : it
        )
      );

      try {
        await uploadSingleFile(item);
        setFilesList((prev) =>
          prev.map((it) =>
            it.id === item.id
              ? { ...it, status: "completed", progress: 100 }
              : it
          )
        );
      } catch (err: unknown) {
        const e = err as {
          response?: { data?: { message?: string } };
          message?: string;
        };
        const msg =
          e.response?.data?.message || e.message || "Gagal mengunggah berkas.";
        setFilesList((prev) =>
          prev.map((it) =>
            it.id === item.id
              ? { ...it, status: "error", errorMessage: msg }
              : it
          )
        );
        toast.error(`Gagal mengunggah ${item.file.name}: ${msg}`);
      }
    }

    setIsUploading(false);
    onUploadComplete();
  };

  const removeFile = (id: string) => {
    setFilesList((prev) => prev.filter((it) => it.id !== id));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-module="drive"
        className="sm:max-w-lg rounded-2xl p-6 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
      >
        <DialogHeader>
          <DialogTitle className="text-base font-semibold text-[var(--ds-fg)]">
            Unggah Berkas ke Drive
          </DialogTitle>
          <DialogDescription className="text-xs text-[var(--ds-fg-muted)]">
            Seret berkas ke sini atau pilih dokumen langsung dari komputer Anda.
            Mendukung video dan dokumen umum hingga 5 GB (inspeksi arsip/GIS
            seperti ZIP, Office, KML, GPKG maks. 50 MiB; JSON/GeoJSON maks. 10 MiB).
          </DialogDescription>
        </DialogHeader>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            handleFileSelect(e.dataTransfer.files);
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`flex flex-col items-center justify-center p-8 border-2 border-dashed rounded-2xl cursor-pointer transition-colors ${
            dragOver
              ? "border-[var(--module-primary)] bg-[var(--ds-accent-soft)]"
              : "border-[var(--ds-border-subtle)] hover:border-[var(--module-primary)]/60 bg-[var(--ds-surface-muted)]/60"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.doc,.docx,.odt,.txt,.rtf,.xls,.xlsx,.ods,.csv,.ppt,.pptx,.odp,.jpg,.jpeg,.png,.webp,.gif,.bmp,.tif,.tiff,.mp3,.wav,.m4a,.aac,.ogg,.flac,.mp4,.mov,.avi,.mkv,.webm,.zip,.rar,.7z,.kml,.kmz,.gpx,.geojson,.shp,.shx,.dbf,.prj,.cpg,.gpkg,.gml,.json"
            className="hidden"
            onChange={(e) => handleFileSelect(e.target.files)}
          />
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--ds-accent-soft)] border border-[var(--ds-accent-soft-border)] text-[var(--ds-accent-fg)] mb-3">
            <UploadCloud className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="text-xs font-semibold text-[var(--ds-fg)]">
            Klik untuk memilih berkas atau seret ke sini
          </p>
          <p className="text-[11px] text-[var(--ds-fg-muted)] mt-1 text-center">
            PDF, Dokumen Kantor (maks. 50 MiB), Gambar, Audio/Video (hingga 5 GB),
            Arsip/GIS (KML/GPKG/KMZ maks. 50 MiB, JSON/GeoJSON maks. 10 MiB)
          </p>
        </div>

        {filesList.length > 0 && (
          <div className="max-h-52 overflow-y-auto space-y-2 pr-1">
            {filesList.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between p-2.5 rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-muted)]/40 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1 pr-2">
                  <File
                    className="w-4 h-4 text-[var(--ds-fg-muted)] shrink-0"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-[var(--ds-fg)] truncate">
                      {item.file.name}
                    </p>
                    <div className="flex items-center gap-2 mt-1">
                      <div className="flex-1 h-1.5 rounded-full bg-[var(--ds-surface-muted)] overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${
                            item.status === "error"
                              ? "bg-[var(--ds-danger-solid)]"
                              : "bg-[var(--module-primary)]"
                          }`}
                          style={{ width: `${item.progress}%` }}
                        />
                      </div>
                      <span className="text-[11px] text-[var(--ds-fg-muted)] tabular-nums">
                        {item.progress}%
                      </span>
                    </div>
                  </div>
                </div>

                <div className="shrink-0 flex items-center gap-1.5">
                  {item.status === "completed" && (
                    <CheckCircle2
                      className="w-4 h-4 text-[var(--ds-status-success-fg)]"
                      aria-hidden="true"
                    />
                  )}
                  {item.status === "error" && (
                    <AlertCircle
                      className="w-4 h-4 text-[var(--ds-status-danger-fg)]"
                      aria-hidden="true"
                    />
                  )}
                  {item.status === "uploading" && (
                    <Loader2 className="w-4 h-4 text-[var(--ds-accent-fg)] animate-spin" />
                  )}
                  {!isUploading && item.status !== "completed" && (
                    <button
                      type="button"
                      aria-label={`Hapus ${item.file.name} dari antrean`}
                      onClick={() => removeFile(item.id)}
                      className="text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)] p-1"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={isUploading}
            className="min-h-9 rounded-xl text-xs"
          >
            Tutup
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={startUploadAll}
            disabled={isUploading || filesList.length === 0}
            className="min-h-9 rounded-xl text-xs bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] font-semibold tabular-nums"
          >
            {isUploading ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Mengunggah (
                {filesList.filter((f) => f.status === "completed").length}/
                {filesList.length})
              </>
            ) : (
              "Mulai Unggah"
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
