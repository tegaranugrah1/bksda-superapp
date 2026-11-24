"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, FileText, Loader2, Search, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useDebounce } from "@/hooks/use-debounce";
import { PageHeader } from "@/components/layout/page-header";

interface FilteredReportTableProps {
  title: string;
  subtitle: string;
  icon?: LucideIcon;
  accentColor?: string;
  filterKey: string;
  filterValue: string;
}

interface ReportData {
  id: string;
  judul_laporan: string;
  created_at: string;
  kategori?: { nama?: string };
  jenis?: { nama?: string };
  uploader?: { nama_lengkap?: string };
}

interface ApiResponse {
  data: ReportData[];
  next_page_url?: string;
}

export default function FilteredReportTable({
  title,
  subtitle,
  filterKey,
  filterValue,
}: FilteredReportTableProps) {
  const [page, setPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearch = useDebounce(searchTerm, 500);

  const { data: response, isLoading } = useQuery<ApiResponse>({
    queryKey: ["dr-internals-filtered", filterValue, debouncedSearch, page],
    queryFn: async () => {
      const params: Record<string, string | number | undefined> = {
        [filterKey]: filterValue,
        search: debouncedSearch || undefined,
        page,
      };
      const res = await api.get("/dereporting/internals", { params });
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
      link.setAttribute("download", `${judul}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.parentNode?.removeChild(link);
      window.URL.revokeObjectURL(url);
      toast.success("Berkas berhasil diunduh.");
    } catch {
      toast.error("Gagal mengunduh berkas.");
    }
  };

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <PageHeader
        title={title}
        description={subtitle}
        actions={
          <div className="relative w-full sm:w-64">
            <Search
              className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--ds-fg-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Cari laporan"
              placeholder="Cari laporan..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 pl-9 pr-3.5 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-xl text-sm text-[var(--ds-fg)] placeholder:text-[var(--ds-fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)] transition-colors"
            />
          </div>
        }
      />

      <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl overflow-hidden shadow-xs">
        <div
          tabIndex={0}
          role="region"
          aria-label={`Tabel ${title}`}
          className="overflow-x-auto focus:outline-none"
        >
          <table className="w-full text-left border-collapse whitespace-nowrap">
            <thead>
              <tr className="bg-[var(--ds-surface-muted)]/60 border-b border-[var(--ds-border-subtle)] text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider">
                <th className="p-4">Tanggal & Judul</th>
                <th className="p-4">Kategori</th>
                <th className="p-4">Pengunggah</th>
                <th className="p-4 text-center">Unduh</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--ds-border-subtle)] text-sm">
              {isLoading ? (
                <tr>
                  <td colSpan={4} className="p-12 text-center text-[var(--ds-accent-fg)]">
                    <Loader2 className="w-7 h-7 animate-spin mx-auto mb-2.5" />
                    <span className="text-xs font-medium text-[var(--ds-fg-muted)]">
                      Memuat arsip laporan...
                    </span>
                  </td>
                </tr>
              ) : !response?.data || response.data.length === 0 ? (
                <tr>
                  <td colSpan={4} className="p-12 text-center text-[var(--ds-fg-muted)]">
                    <FileText
                      className="w-8 h-8 mx-auto mb-2.5 opacity-40"
                      aria-hidden="true"
                    />
                    <p className="text-sm font-medium">
                      Belum ada laporan di kategori ini.
                    </p>
                  </td>
                </tr>
              ) : (
                response.data.map((report) => (
                  <tr
                    key={report.id}
                    className="hover:bg-[var(--ds-surface-muted)]/50 transition-colors"
                  >
                    <td className="p-4">
                      <p className="font-semibold text-[var(--ds-fg)] text-sm max-w-[300px] truncate">
                        {report.judul_laporan}
                      </p>
                      <p className="text-xs text-[var(--ds-fg-muted)] mt-0.5 tabular-nums">
                        {new Date(report.created_at).toLocaleDateString("id-ID", {
                          day: "numeric",
                          month: "long",
                          year: "numeric",
                        })}
                      </p>
                    </td>
                    <td className="p-4">
                      <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-semibold bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)] border border-[var(--ds-accent-soft-border)]">
                        {report.kategori?.nama || report.jenis?.nama || "-"}
                      </span>
                    </td>
                    <td className="p-4 text-sm text-[var(--ds-fg-secondary)]">
                      {report.uploader?.nama_lengkap || "Sistem"}
                    </td>
                    <td className="p-4 text-center">
                      <button
                        type="button"
                        onClick={() =>
                          handleDownload(report.id, report.judul_laporan)
                        }
                        aria-label={`Unduh ${report.judul_laporan}`}
                        title="Unduh Berkas"
                        className="inline-flex items-center justify-center min-h-10 min-w-10 rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-accent-soft)] text-[var(--ds-fg-secondary)] hover:text-[var(--ds-accent-fg)] transition-colors"
                      >
                        <Download className="w-4 h-4" aria-hidden="true" />
                      </button>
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
              className="min-h-9 px-3 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-lg hover:bg-[var(--ds-surface-muted)] disabled:opacity-45 font-medium transition-colors"
            >
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={!response?.next_page_url}
              onClick={() => setPage((p) => p + 1)}
              className="min-h-9 px-3 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-lg hover:bg-[var(--ds-surface-muted)] disabled:opacity-45 font-medium transition-colors"
            >
              Berikutnya
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
