"use client";

import React, { useEffect, useState } from "react";
import { Download, ExternalLink, FileText, Loader2, X } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { toast } from "sonner";

interface ScanViewerModalProps {
  isOpen: boolean;
  title?: string;
  scanUrl: string | null;
  fileName?: string | null;
  onClose: () => void;
  contentModule?: "surat-tugas" | "kepegawaian";
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}

function base64ToBlobUrl(base64DataUrl: string): string {
  try {
    const parts = base64DataUrl.split(",");
    const mimeMatch = parts[0].match(/:(.*?);/);
    const rawMime = (mimeMatch ? mimeMatch[1] : "application/pdf").toLowerCase();
    const mime =
      rawMime === "application/pdf" || /^image\/(jpeg|jpg|png|webp|gif)$/.test(rawMime)
        ? rawMime
        : "application/pdf";
    const byteArray = Uint8Array.from(atob(parts[1]), (c) => c.charCodeAt(0));
    return URL.createObjectURL(new Blob([byteArray], { type: mime }));
  } catch {
    return "";
  }
}

export function ScanViewerModal({
  isOpen,
  title = "Pratinjau Berkas Dokumen",
  scanUrl,
  fileName,
  onClose,
  contentModule,
  returnFocusRef,
}: ScanViewerModalProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [resolvedFileName, setResolvedFileName] = useState<string | null>(fileName || null);
  const [isLoading, setIsLoading] = useState(false);
  const [isPdf, setIsPdf] = useState(true);

  useEffect(() => {
    if (!isOpen || !scanUrl) {
      setPreviewUrl(null);
      setResolvedFileName(fileName || null);
      setIsLoading(false);
      return;
    }

    let active = true;
    let localBlobUrl: string | null = null;
    setPreviewUrl(null);
    setIsLoading(true);
    setResolvedFileName(fileName || null);

    // Minta data pratinjau JSON dengan data_url base64 (identik dengan Surat Masuk)
    // Pendekatan ini mencegah download ganda dan tidak memicu hook interceptor downloader (IDM)
    api
      .get(scanUrl, { params: { preview: 1 } })
      .then((res) => {
        if (!active) return;
        const resDataUrl = res.data?.data_url || res.data?.data?.data_url;
        const serverFileName = res.data?.file_name || res.data?.data?.file_name;
        if (serverFileName) {
          setResolvedFileName(serverFileName);
        }
        const mimeType = String(
          res.data?.mime_type || res.data?.data?.mime_type || "application/pdf"
        );
        const effectiveName = (serverFileName || fileName || "").toLowerCase();
        const detectedIsPdf =
          mimeType.includes("pdf") ||
          (!mimeType.includes("image") && !effectiveName.match(/\.(jpe?g|png|webp)$/i));

        setIsPdf(detectedIsPdf);

        if (resDataUrl && typeof resDataUrl === "string" && resDataUrl.startsWith("data:")) {
          localBlobUrl = base64ToBlobUrl(resDataUrl);
          setPreviewUrl(localBlobUrl || null);
        } else if (
          resDataUrl &&
          typeof resDataUrl === "string" &&
          (resDataUrl.startsWith("http://") ||
            resDataUrl.startsWith("https://") ||
            (resDataUrl.startsWith("/") && !resDataUrl.startsWith("//")))
        ) {
          setPreviewUrl(resDataUrl);
        } else {
          setPreviewUrl(null);
        }
      })
      .catch((err) => {
        if (!active) return;
        const message =
          err?.response?.data?.message || "Berkas dokumen belum diunggah atau tidak ditemukan.";
        toast.error(message);
        onClose();
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
      if (localBlobUrl && localBlobUrl.startsWith("blob:")) {
        URL.revokeObjectURL(localBlobUrl);
      }
    };
  }, [isOpen, scanUrl, fileName, onClose]);

  const currentDisplayName = resolvedFileName || fileName;

  const handleDownload = () => {
    if (!previewUrl) return;
    const a = document.createElement("a");
    a.href = previewUrl;
    a.download = currentDisplayName || "Dokumen_Resmi.pdf";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleOpenExternal = () => {
    if (previewUrl) window.open(previewUrl, "_blank", "noopener,noreferrer");
  };

  const viewer = (
      <div className="scan-viewer flex w-full max-w-4xl max-h-[92dvh] flex-col overflow-hidden rounded-3xl border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface)] shadow-lg">
        {/* Header */}
        <div className="scan-viewer-header p-4 bg-slate-900 text-white flex flex-wrap gap-2 items-center justify-between border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3">
            <div className="scan-viewer-icon w-8 h-8 rounded-lg bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)] flex items-center justify-center">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              {contentModule ? <DialogTitle className="text-sm font-bold">{title}</DialogTitle> : <h3 className="text-sm font-bold text-slate-100">{title}</h3>}
              {currentDisplayName && (
                <p className="text-xs text-slate-400 tabular-nums truncate max-w-md">
                  {currentDisplayName}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {previewUrl && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleOpenExternal}
                  className="bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700 text-xs min-h-11 gap-2 rounded-lg font-bold cursor-pointer"
                  title="Buka Berkas di Tab Baru"
                >
                  <ExternalLink className="w-4 h-4" />
                  Buka Tab Baru
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleDownload}
                  className="bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] text-xs min-h-11 gap-2 rounded-lg font-bold shadow-xs cursor-pointer"
                  title="Unduh Berkas"
                >
                  <Download className="w-4 h-4" />
                  Unduh
                </Button>
              </>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Tutup pratinjau"
              onClick={onClose}
              className="text-slate-400 hover:text-white hover:bg-slate-800 min-h-11 min-w-11 p-0 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
        </div>

        {/* Content Viewer */}
        <div className="scan-viewer-body flex-1 p-4 bg-slate-100 dark:bg-zinc-950/60 overflow-y-auto flex items-center justify-center min-h-[50vh]">
          {isLoading ? (
            <div className="text-center py-16 space-y-3">
              <Loader2 className="w-8 h-8 text-[var(--ds-accent-fg)] animate-spin mx-auto" />
              <p className="text-xs font-semibold text-slate-500">Memuat berkas pratinjau resmi...</p>
            </div>
          ) : previewUrl ? (
            isPdf ? (
              <iframe
                src={previewUrl}
                title={title}
                className="w-full h-[72vh] rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-white shadow-xs"
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewUrl}
                alt={title}
                className="max-h-[72vh] max-w-full mx-auto object-contain rounded-lg shadow-lg border border-slate-200/80 dark:border-zinc-800"
              />
            )
          ) : (
            <div className="text-center py-12 text-slate-400 text-xs">
              Berkas dokumen tidak tersedia.
            </div>
          )}
        </div>
      </div>
  );

  if (contentModule) {
    return (
      <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
        <DialogContent
          data-module={contentModule}
          showCloseButton={false}
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            if (!returnFocusRef?.current) return;
            event.preventDefault();
            returnFocusRef.current.focus();
          }}
          className={`${contentModule === "kepegawaian" ? "kpg-ui" : "st-ui"} w-[calc(100%-2rem)] max-w-4xl gap-0 border-0 p-0 sm:max-w-4xl bg-transparent shadow-none ring-0 rounded-3xl overflow-hidden`}
        >
          {viewer}
        </DialogContent>
      </Dialog>
    );
  }

  if (!isOpen) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/80 p-4 overflow-y-auto"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      {viewer}
    </div>
  );
}
