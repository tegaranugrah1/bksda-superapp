"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  CheckSquare,
  Clock,
  Download,
  Eye,
  FileText,
  Loader2,
  Plus,
  Search,
  Trash2,
  Users,
} from "lucide-react";
import { motion } from "framer-motion";
import { useDebounce } from "@/hooks/use-debounce";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/page-header";
import InternalUploadDrawer from "./_components/InternalUploadDrawer";
import InternalReportPreviewModal from "./_components/InternalReportPreviewModal";
import InternalReportReviewModal from "./_components/InternalReportReviewModal";

interface RecipientSummary {
  type: "user" | "urusan";
  label: string;
  read_at?: string | null;
}

interface ReportData {
  id: string;
  judul_laporan: string;
  keterangan?: string;
  target_scope: "all" | "restricted";
  review_status: "terkirim" | "sesuai" | "perlu_revisi";
  review_notes?: string | null;
  created_at: string;
  bidang?: { id: string; nama: string };
  tahun?: { id: string; tahun: number };
  uploader?: { id: number; name?: string; username?: string };
  is_mine: boolean;
  is_read_by_me: boolean;
  read_at?: string | null;
  recipients_summary: RecipientSummary[];
  actions_allowed: {
    can_preview: boolean;
    can_download: boolean;
    can_review: boolean;
    can_delete: boolean;
  };
}

interface ApiResponse {
  data: ReportData[];
  total?: number;
  current_page?: number;
  next_page_url?: string;
}

type TabKey = "all_relevant" | "personal" | "urusan" | "my_uploads" | "balai";

export default function DeReportingInternalPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const isAdmin = user?.role === "admin" || user?.role === "super_admin";

  const [page, setPage] = useState(1);
  const [activeTab, setActiveTab] = useState<TabKey>("all_relevant");
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearch = useDebounce(searchTerm, 400);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [previewReport, setPreviewReport] = useState<{ id: string; judul: string } | null>(null);
  const [reviewReport, setReviewReport] = useState<ReportData | null>(null);

  const { data: response, isLoading } = useQuery<ApiResponse>({
    queryKey: ["dr-internals", debouncedSearch, page, activeTab],
    queryFn: async () => {
      const res = await api.get("/dereporting/internals", {
        params: {
          search: debouncedSearch || undefined,
          page,
          tab: activeTab,
        },
      });
      return res.data;
    },
  });

  const handleDownload = async (id: string, judul: string) => {
    try {
      const res = await api.get(`/dereporting/internals/${id}/download`, {
        responseType: "blob",
      });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `${judul || "Laporan_Internal"}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.parentNode?.removeChild(link);
      window.URL.revokeObjectURL(url);
      toast.success("Berkas berhasil diunduh.");
    } catch {
      toast.error("Gagal mengunduh berkas. Pastikan Anda memiliki hak otorisasi.");
    }
  };

  const handleDelete = async (id: string, judul: string) => {
    if (!confirm(`Tarik laporan "${judul}" dari peredaran internal?`)) return;
    try {
      await api.delete(`/dereporting/internals/${id}`);
      toast.success("Laporan berhasil diarsipkan.");
      queryClient.invalidateQueries({ queryKey: ["dr-internals"] });
    } catch {
      toast.error("Gagal menghapus laporan.");
    }
  };

  const tabs: { key: TabKey; label: string; icon: typeof FileText }[] = [
    { key: "all_relevant", label: "Semua Relevan", icon: FileText },
    { key: "personal", label: "Untuk Saya", icon: Users },
    { key: "urusan", label: "Urusan Saya", icon: Building2 },
    { key: "my_uploads", label: "Unggahan Saya", icon: CheckSquare },
    ...(isAdmin ? [{ key: "balai" as TabKey, label: "Seluruh Balai", icon: Building2 }] : []),
  ];

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <PageHeader
        title="Laporan Internal BKSDA"
        description="Tata kelola arsip laporan dinas berdasarkan urusan kerja dan penugasan personal."
        actions={
          <Button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="min-h-10 px-4 rounded-[var(--radius-md)] bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] text-xs font-semibold gap-1.5"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Unggah Laporan Baru
          </Button>
        }
      />

      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Filter laporan internal"
          className="flex items-center p-1 rounded-xl bg-[var(--ds-surface-muted)] border border-[var(--ds-border-subtle)] overflow-x-auto"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.key;
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setActiveTab(tab.key);
                  setPage(1);
                }}
                className={`relative flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  isActive
                    ? "text-[var(--ds-accent-fg)]"
                    : "text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)]"
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="dr-internal-tabs"
                    className="absolute inset-0 rounded-lg bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] shadow-2xs"
                    transition={{ type: "spring", stiffness: 450, damping: 35 }}
                  />
                )}
                <span className="relative z-10 flex items-center gap-1.5">
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-64">
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--ds-fg-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Cari judul laporan internal"
            placeholder="Cari judul laporan..."
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setPage(1);
            }}
            className="w-full h-10 pl-9 pr-3.5 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-xl text-xs text-[var(--ds-fg)] placeholder:text-[var(--ds-fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)] transition-colors"
          />
        </div>
      </div>

      <div className="rounded-2xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] overflow-hidden shadow-xs">
        <div
          tabIndex={0}
          role="region"
          aria-label="Tabel Laporan Internal BKSDA"
          className="overflow-x-auto focus:outline-none"
        >
          <table className="w-full text-left border-collapse whitespace-nowrap">
            <thead>
              <tr className="border-b border-[var(--ds-border-subtle)] bg-[var(--ds-surface-muted)]/60 text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider">
                <th className="p-4">Tanggal & Judul</th>
                <th className="p-4">Sasaran / Distribusi</th>
                <th className="p-4 text-center">Status Baca</th>
                <th className="p-4">Pengunggah</th>
                <th className="p-4 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--ds-border-subtle)] text-xs">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="p-12 text-center text-[var(--ds-accent-fg)]">
                    <Loader2 className="w-7 h-7 animate-spin mx-auto mb-2.5" />
                    <span className="font-medium text-xs text-[var(--ds-fg-muted)]">
                      Memuat arsip laporan...
                    </span>
                  </td>
                </tr>
              ) : !response?.data || response.data.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-12 text-center text-[var(--ds-fg-muted)]">
                    <FileText
                      className="w-8 h-8 mx-auto mb-2.5 opacity-40"
                      aria-hidden="true"
                    />
                    <p className="font-medium text-sm">
                      Tidak ada laporan internal yang cocok.
                    </p>
                  </td>
                </tr>
              ) : (
                response.data.map((report) => (
                  <tr
                    key={report.id}
                    className="hover:bg-[var(--ds-surface-muted)]/50 transition-colors"
                  >
                    <td className="p-4 max-w-sm">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-semibold text-sm text-[var(--ds-fg)] truncate max-w-[260px]">
                          {report.judul_laporan}
                        </p>
                        {report.review_status === "sesuai" && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--ds-status-success-bg)] text-[var(--ds-status-success-fg)] border border-[var(--ds-status-success-border)]">
                            <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                            Sesuai
                          </span>
                        )}
                        {report.review_status === "perlu_revisi" && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--ds-status-warning-bg)] text-[var(--ds-status-warning-fg)] border border-[var(--ds-status-warning-border)]">
                            <AlertCircle className="w-3 h-3" aria-hidden="true" />
                            Perlu Revisi
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-xs text-[var(--ds-fg-muted)] mt-1 tabular-nums flex-wrap">
                        <span>
                          {new Date(report.created_at).toLocaleDateString("id-ID", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })}
                        </span>
                        {report.bidang && (
                          <>
                            <span aria-hidden="true">•</span>
                            <span className="font-medium text-[var(--ds-accent-fg)]">
                              {report.bidang.nama}
                            </span>
                          </>
                        )}
                        {report.is_mine && (
                          <>
                            <span aria-hidden="true">•</span>
                            <span className="px-2 py-0.5 rounded-md bg-[var(--ds-surface-muted)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg-secondary)] text-[11px] font-medium">
                              Unggahan Saya
                            </span>
                          </>
                        )}
                      </div>
                      {report.review_notes && (
                        <p className="text-xs text-[var(--ds-status-warning-fg)] mt-1 italic whitespace-normal">
                          Catatan: &ldquo;{report.review_notes}&rdquo;
                        </p>
                      )}
                    </td>

                    <td className="p-4">
                      {report.target_scope === "all" ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[var(--ds-surface-muted)] text-[var(--ds-fg-secondary)] border border-[var(--ds-border-subtle)]">
                          <Users className="w-3 h-3" aria-hidden="true" />
                          Semua Pegawai
                        </span>
                      ) : (
                        <div className="flex flex-wrap gap-1 max-w-xs">
                          {report.recipients_summary?.map((r, idx) => (
                            <span
                              key={idx}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border ${
                                r.type === "urusan"
                                  ? "bg-[var(--ds-accent-soft)] border-[var(--ds-accent-soft-border)] text-[var(--ds-accent-fg)]"
                                  : "bg-[var(--ds-status-info-bg)] border-[var(--ds-status-info-border)] text-[var(--ds-status-info-fg)]"
                              }`}
                            >
                              {r.type === "urusan" ? (
                                <Building2 className="w-3 h-3" aria-hidden="true" />
                              ) : (
                                <Users className="w-3 h-3" aria-hidden="true" />
                              )}
                              {r.label}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>

                    <td className="p-4 text-center">
                      {report.is_read_by_me ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--ds-status-neutral-bg)] text-[var(--ds-status-neutral-fg)] border border-[var(--ds-status-neutral-border)]">
                          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                          Sudah Dilihat
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--ds-status-info-bg)] text-[var(--ds-status-info-fg)] border border-[var(--ds-status-info-border)]">
                          <Clock className="w-3 h-3" aria-hidden="true" />
                          Belum Dibaca
                        </span>
                      )}
                    </td>

                    <td className="p-4">
                      <p className="font-semibold text-[var(--ds-fg)] text-sm">
                        {report.uploader?.name || "Sistem"}
                      </p>
                      <p className="text-xs text-[var(--ds-fg-muted)] tabular-nums">
                        {report.uploader?.username}
                      </p>
                    </td>

                    <td className="p-4 text-center">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewReport({
                              id: report.id,
                              judul: report.judul_laporan,
                            })
                          }
                          aria-label={`Pratinjau ${report.judul_laporan}`}
                          title="Pratinjau Dokumen Cepat"
                          className="inline-flex items-center justify-center min-h-9 min-w-9 rounded-lg border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-accent-soft)] text-[var(--ds-fg-secondary)] hover:text-[var(--ds-accent-fg)] transition-colors"
                        >
                          <Eye className="w-4 h-4" aria-hidden="true" />
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            handleDownload(report.id, report.judul_laporan)
                          }
                          aria-label={`Unduh ${report.judul_laporan}`}
                          title="Unduh Berkas"
                          className="inline-flex items-center justify-center min-h-9 min-w-9 rounded-lg border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-muted)] text-[var(--ds-fg-secondary)] hover:text-[var(--ds-fg)] transition-colors"
                        >
                          <Download className="w-4 h-4" aria-hidden="true" />
                        </button>

                        {report.actions_allowed.can_review && (
                          <button
                            type="button"
                            onClick={() => setReviewReport(report)}
                            aria-label={`Tinjau ${report.judul_laporan}`}
                            title="Konfirmasi / Tinjau Laporan"
                            className="inline-flex items-center justify-center min-h-9 min-w-9 rounded-lg border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-status-success-bg)] text-[var(--ds-fg-secondary)] hover:text-[var(--ds-status-success-fg)] transition-colors"
                          >
                            <CheckSquare className="w-4 h-4" aria-hidden="true" />
                          </button>
                        )}

                        {report.actions_allowed.can_delete && (
                          <button
                            type="button"
                            onClick={() =>
                              handleDelete(report.id, report.judul_laporan)
                            }
                            aria-label={`Tarik ${report.judul_laporan}`}
                            title="Tarik Laporan"
                            className="inline-flex items-center justify-center min-h-9 min-w-9 rounded-lg border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-status-danger-bg)] text-[var(--ds-fg-secondary)] hover:text-[var(--ds-status-danger-fg)] transition-colors"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 bg-[var(--ds-surface-muted)]/40 border-t border-[var(--ds-border-subtle)] flex items-center justify-between text-xs">
          <span className="text-[var(--ds-fg-muted)] font-medium tabular-nums">
            Halaman {page}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page === 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-h-9 px-3 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-lg text-[var(--ds-fg)] hover:bg-[var(--ds-surface-muted)] disabled:opacity-45 font-medium transition-colors"
            >
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={!response?.next_page_url}
              onClick={() => setPage((p) => p + 1)}
              className="min-h-9 px-3 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-lg text-[var(--ds-fg)] hover:bg-[var(--ds-surface-muted)] disabled:opacity-45 font-medium transition-colors"
            >
              Berikutnya
            </button>
          </div>
        </div>
      </div>

      <InternalReportPreviewModal
        reportId={previewReport?.id || null}
        judulLaporan={previewReport?.judul || ""}
        onClose={() => setPreviewReport(null)}
        onReadConfirmed={() => {
          queryClient.invalidateQueries({ queryKey: ["dr-internals"] });
        }}
      />

      <InternalReportReviewModal
        reportId={reviewReport?.id || null}
        judulLaporan={reviewReport?.judul_laporan || ""}
        currentStatus={reviewReport?.review_status}
        currentNotes={reviewReport?.review_notes}
        onClose={() => setReviewReport(null)}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ["dr-internals"] });
        }}
      />

      <InternalUploadDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
      />
    </div>
  );
}
