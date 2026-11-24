"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { AlertCircle, CheckCircle2, Loader2, X } from "lucide-react";
import { toast } from "sonner";

interface ReviewModalProps {
  reportId: string | null;
  judulLaporan: string;
  currentStatus?: string;
  currentNotes?: string | null;
  onClose: () => void;
  onSuccess: () => void;
}

export default function InternalReportReviewModal({
  reportId,
  judulLaporan,
  currentStatus = "terkirim",
  currentNotes = "",
  onClose,
  onSuccess,
}: ReviewModalProps) {
  const [status, setStatus] = useState<"sesuai" | "perlu_revisi">(
    currentStatus === "perlu_revisi" ? "perlu_revisi" : "sesuai"
  );
  const [notes, setNotes] = useState(currentNotes || "");
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!reportId) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      await api.put(`/dereporting/internals/${reportId}/review`, {
        review_status: status,
        review_notes: notes.trim() || null,
      });
      toast.success("Tinjauan laporan berhasil disimpan.");
      onSuccess();
      onClose();
    } catch {
      toast.error("Gagal memperbarui status tinjauan.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      data-module="dereporting"
      role="dialog"
      aria-modal="true"
      aria-label="Tinjau Laporan Internal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-md bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl shadow-lg p-5 overflow-hidden">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--ds-border-subtle)] mb-4">
          <h3 className="font-semibold text-base text-[var(--ds-fg)]">
            Tinjau Laporan Internal
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog tinjauan"
            className="inline-flex items-center justify-center min-h-9 min-w-9 rounded-lg text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)] hover:bg-[var(--ds-surface-muted)]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <p className="text-xs text-[var(--ds-fg-muted)] mb-3">
          Laporan:{" "}
          <span className="font-semibold text-[var(--ds-fg)]">{judulLaporan}</span>
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[var(--ds-fg)] mb-2">
              Hasil Tinjauan / Konfirmasi
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setStatus("sesuai")}
                className={`flex items-center justify-center gap-2 min-h-10 p-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                  status === "sesuai"
                    ? "bg-[var(--ds-status-success-bg)] border-[var(--ds-status-success-border)] text-[var(--ds-status-success-fg)]"
                    : "border-[var(--ds-border-subtle)] text-[var(--ds-fg-muted)] hover:bg-[var(--ds-surface-muted)]"
                }`}
              >
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                Sesuai / Diterima
              </button>
              <button
                type="button"
                onClick={() => setStatus("perlu_revisi")}
                className={`flex items-center justify-center gap-2 min-h-10 p-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                  status === "perlu_revisi"
                    ? "bg-[var(--ds-status-warning-bg)] border-[var(--ds-status-warning-border)] text-[var(--ds-status-warning-fg)]"
                    : "border-[var(--ds-border-subtle)] text-[var(--ds-fg-muted)] hover:bg-[var(--ds-surface-muted)]"
                }`}
              >
                <AlertCircle className="w-4 h-4" aria-hidden="true" />
                Perlu Revisi
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--ds-fg)] mb-1.5">
              Catatan / Tindak Lanjut (Opsional)
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Berkas dan fisik data terkonfirmasi lengkap..."
              rows={3}
              className="w-full bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-xl p-3 text-xs text-[var(--ds-fg)] placeholder:text-[var(--ds-fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--ds-border-subtle)]">
            <button
              type="button"
              onClick={onClose}
              className="min-h-9 px-3.5 text-xs font-semibold rounded-xl text-[var(--ds-fg-secondary)] hover:bg-[var(--ds-surface-muted)]"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 min-h-9 px-4 text-xs font-semibold rounded-xl bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] disabled:opacity-50 transition-colors"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Simpan Tinjauan
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
