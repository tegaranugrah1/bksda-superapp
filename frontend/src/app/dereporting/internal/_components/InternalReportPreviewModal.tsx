"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Download, ExternalLink, FileText, Loader2, X } from "lucide-react";
import { toast } from "sonner";

interface PreviewModalProps {
  reportId: string | null;
  judulLaporan: string;
  onClose: () => void;
  onReadConfirmed?: () => void;
}

export default function InternalReportPreviewModal({
  reportId,
  judulLaporan,
  onClose,
  onReadConfirmed,
}: PreviewModalProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!reportId) return;

    let activeUrl: string | null = null;
    let isMounted = true;

    const loadPreview = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await api.get(`/dereporting/internals/${reportId}/preview`, {
          responseType: "blob",
        });
        if (isMounted) {
          const url = window.URL.createObjectURL(
            new Blob([res.data], { type: "application/pdf" })
          );
          activeUrl = url;
          setBlobUrl(url);
          if (onReadConfirmed) {
            onReadConfirmed();
          }
        }
      } catch (err: unknown) {
        if (isMounted) {
          const status = (err as { response?: { status?: number } })?.response
            ?.status;
          if (status === 403) {
            setError(
              "Anda tidak memiliki hak otorisasi untuk membuka berkas ini."
            );
          } else {
            setError("Gagal memuat pratinjau dokumen dari brankas server.");
          }
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    loadPreview();

    return () => {
      isMounted = false;
      if (activeUrl) {
        window.URL.revokeObjectURL(activeUrl);
      }
    };
  }, [reportId, onReadConfirmed]);

  if (!reportId) return null;

  const handleDownload = async () => {
    try {
      const res = await api.get(`/dereporting/internals/${reportId}/download`, {
        responseType: "blob",
      });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `${judulLaporan || "Laporan_Internal"}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.parentNode?.removeChild(link);
      window.URL.revokeObjectURL(url);
      toast.success("Dokumen berhasil diunduh.");
    } catch {
      toast.error("Gagal mengunduh dokumen.");
    }
  };

  return (
    <div
      data-module="dereporting"
      role="dialog"
      aria-modal="true"
      aria-label={`Pratinjau ${judulLaporan}`}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/65 animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-5xl h-[90vh] bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl shadow-lg flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--ds-border-subtle)] bg-[var(--ds-surface)]">
          <div className="flex items-center gap-2.5 min-w-0 pr-4">
            <div className="w-9 h-9 rounded-lg bg-[var(--ds-accent-soft)] border border-[var(--ds-accent-soft-border)] text-[var(--ds-accent-fg)] flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 className="font-semibold text-sm text-[var(--ds-fg)] truncate">
                {judulLaporan}
              </h3>
              <p className="text-xs text-[var(--ds-fg-muted)]">
                Pratinjau Dokumen Kedinasan (Brankas Privat)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {blobUrl && (
              <>
                <a
                  href={blobUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="hidden sm:inline-flex items-center gap-1.5 min-h-9 px-3 text-xs font-medium rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] text-[var(--ds-fg)] hover:bg-[var(--ds-surface-muted)] transition-colors"
                  title="Buka di Tab Baru"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  Tab Baru
                </a>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1.5 min-h-9 px-3.5 text-xs font-semibold rounded-xl bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] transition-colors"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Unduh
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center justify-center min-h-10 min-w-10 rounded-xl hover:bg-[var(--ds-surface-muted)] text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)] transition-colors"
              aria-label="Tutup pratinjau"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex-1 bg-[var(--ds-surface-muted)] relative flex items-center justify-center overflow-hidden">
          {isLoading && (
            <div className="flex flex-col items-center gap-2 text-[var(--ds-fg)]">
              <Loader2 className="w-8 h-8 animate-spin text-[var(--ds-accent-fg)]" />
              <p className="text-xs font-medium text-[var(--ds-fg-muted)]">
                Membuka berkas dari brankas...
              </p>
            </div>
          )}

          {error && (
            <div className="p-6 text-center max-w-md bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl shadow-sm m-4">
              <p className="text-sm font-semibold text-[var(--ds-status-danger-fg)] mb-2">
                Akses Berkas Ditolak / Gagal
              </p>
              <p className="text-xs text-[var(--ds-fg-muted)] mb-4">{error}</p>
              <button
                type="button"
                onClick={onClose}
                className="min-h-9 px-4 text-xs font-semibold rounded-xl bg-[var(--ds-surface-muted)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] hover:bg-[var(--ds-secondary-hover)]"
              >
                Kembali
              </button>
            </div>
          )}

          {!isLoading && !error && blobUrl && (
            <iframe
              src={blobUrl}
              className="w-full h-full border-0"
              title={`Pratinjau ${judulLaporan}`}
            />
          )}
        </div>
      </div>
    </div>
  );
}
