"use client";

import React, { useState, useEffect } from "react";
import {
  Download,
  FileQuestion,
  FileText,
  Loader2,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { DriveFileItem } from "./DriveFileList";

interface DrivePreviewModalProps {
  file: DriveFileItem | null;
  onClose: () => void;
}

export function DrivePreviewModal({ file, onClose }: DrivePreviewModalProps) {
  const [urlData, setUrlData] = useState<{
    url: string;
    is_inline: boolean;
    mime_type: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (file) {
      setLoading(true);
      setUrlData(null);
      api
        .get(`/drive/files/${file.id}/url`)
        .then((resp) => {
          setUrlData(resp.data);
        })
        .catch(() => {
          toast.error("Gagal mendapatkan tautan pratinjau berkas.");
        })
        .finally(() => {
          setLoading(false);
        });
    }
  }, [file]);
  /* eslint-enable react-hooks/set-state-in-effect */

  if (!file) return null;

  const mime = (urlData?.mime_type || file.mime_type || "").toLowerCase();
  const isImage = mime.startsWith("image/");
  const isPdf = mime === "application/pdf";
  const isVideo = mime.startsWith("video/");
  const isAudio = mime.startsWith("audio/");

  const handleDownload = () => {
    if (!file) return;
    api
      .get(`/drive/files/${file.id}/url?download=1`)
      .then((resp) => {
        window.open(resp.data.url, "_blank", "noopener,noreferrer");
      })
      .catch(() => {
        toast.error("Gagal memulai unduhan.");
      });
  };

  return (
    <Dialog open={file !== null} onOpenChange={onClose}>
      <DialogContent
        data-module="drive"
        className="max-w-4xl h-[85vh] flex flex-col p-0 overflow-hidden bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-2xl"
      >
        <DialogHeader className="sr-only">
          <DialogTitle>Pratinjau {file.name}</DialogTitle>
        </DialogHeader>

        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--ds-border-subtle)] shrink-0 bg-[var(--ds-surface)]">
          <div className="flex items-center gap-2.5 truncate pr-4">
            <div className="w-8 h-8 rounded-lg bg-[var(--ds-accent-soft)] border border-[var(--ds-accent-soft-border)] text-[var(--ds-accent-fg)] flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" aria-hidden="true" />
            </div>
            <span className="text-sm font-semibold truncate">{file.name}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={handleDownload}
              className="min-h-9 text-xs font-semibold rounded-xl"
            >
              <Download className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
              Unduh
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
              aria-label="Tutup pratinjau"
              className="min-h-9 min-w-9 text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)] hover:bg-[var(--ds-surface-muted)] rounded-xl"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </Button>
          </div>
        </div>

        <div className="flex-1 min-h-0 flex items-center justify-center p-4 bg-[var(--ds-surface-muted)]">
          {loading ? (
            <div className="flex flex-col items-center gap-2">
              <Loader2 className="w-8 h-8 animate-spin text-[var(--ds-accent-fg)]" />
              <p className="text-xs text-[var(--ds-fg-muted)] font-medium">
                Memuat pratinjau...
              </p>
            </div>
          ) : !urlData ? (
            <div className="text-center text-[var(--ds-fg-muted)]">
              <p className="text-xs">Pratinjau tidak tersedia.</p>
            </div>
          ) : isImage ? (
            <div className="relative max-h-full max-w-full flex items-center justify-center overflow-auto">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={urlData.url}
                alt={file.name}
                className="max-h-[70vh] max-w-full object-contain rounded-lg shadow-sm border border-[var(--ds-border-subtle)]"
              />
            </div>
          ) : isPdf ? (
            <iframe
              src={urlData.url}
              className="w-full h-full rounded-lg border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)]"
              title={file.name}
            />
          ) : isVideo ? (
            <video
              controls
              autoPlay
              src={urlData.url}
              className="max-h-[70vh] max-w-full rounded-lg border border-[var(--ds-border-subtle)]"
            />
          ) : isAudio ? (
            <div className="flex flex-col items-center gap-4 p-6 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl shadow-xs w-full max-w-md">
              <p className="text-xs font-semibold text-[var(--ds-fg)] truncate max-w-full">
                {file.name}
              </p>
              <audio controls src={urlData.url} className="w-full" />
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center p-8 text-center max-w-md bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl shadow-xs">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--ds-surface-muted)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg-muted)] mb-4">
                <FileQuestion className="h-7 w-7" aria-hidden="true" />
              </div>
              <h4 className="text-sm font-semibold text-[var(--ds-fg)]">
                Pratinjau Langsung Tidak Didukung
              </h4>
              <p className="text-xs text-[var(--ds-fg-muted)] mt-1 mb-5">
                Tipe berkas ini tidak dapat ditampilkan langsung di browser.
                Silakan unduh berkas untuk membukanya di komputer Anda.
              </p>
              <Button
                onClick={handleDownload}
                className="min-h-10 px-4 bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] font-semibold text-xs rounded-xl"
              >
                <Download className="w-4 h-4 mr-2" aria-hidden="true" />
                Unduh Berkas Sekarang
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
