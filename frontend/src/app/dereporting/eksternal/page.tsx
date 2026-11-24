"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Globe,
  Loader2,
  Search,
  XCircle,
} from "lucide-react";
import { useDebounce } from "@/hooks/use-debounce";
import { PageHeader } from "@/components/layout/page-header";
import { EksternalStatusBadge } from "../_components/EksternalStatusBadge";

interface EksternalReport {
  id: string;
  nama_pelapor: string;
  instansi: string | null;
  email: string | null;
  no_hp: string | null;
  judul_laporan: string;
  deskripsi: string | null;
  status: "Menunggu Tinjauan" | "Diterima" | "Ditolak" | string;
  created_at: string;
}

interface ApiResponse {
  data: EksternalReport[];
  current_page: number;
  last_page: number;
  total: number;
  next_page_url?: string;
  prev_page_url?: string;
}

const STATUS_FILTERS = [
  { id: "", label: "Semua" },
  { id: "Menunggu Tinjauan", label: "Menunggu Tinjauan", icon: Clock },
  { id: "Diterima", label: "Diterima", icon: CheckCircle2 },
  { id: "Ditolak", label: "Ditolak", icon: XCircle },
];

export default function DeReportingEksternalPage() {
  const [page, setPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const debouncedSearch = useDebounce(searchTerm, 400);

  const { data: response, isLoading } = useQuery<ApiResponse>({
    queryKey: ["dr-eksternals", debouncedSearch, statusFilter, page],
    queryFn: async () => {
      const params: Record<string, string | number> = { page };
      if (debouncedSearch) params.search = debouncedSearch;
      if (statusFilter) params.status = statusFilter;

      const res = await api.get("/dereporting/eksternals", { params });
      return res.data;
    },
  });

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <PageHeader
        title="Laporan Publik"
        description="Arsip laporan dan pengaduan lapangan yang dikirimkan oleh masyarakat atau pihak eksternal."
        actions={
          <div className="relative w-full sm:w-64">
            <Search
              className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--ds-fg-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Cari laporan publik"
              placeholder="Cari judul, pelapor, instansi..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 pl-9 pr-3.5 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-xl text-xs text-[var(--ds-fg)] placeholder:text-[var(--ds-fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)] transition-colors"
            />
          </div>
        }
      />

      <div
        role="group"
        aria-label="Filter status laporan"
        className="flex items-center gap-2 overflow-x-auto pb-1"
      >
        {STATUS_FILTERS.map((f) => {
          const active = statusFilter === f.id;
          const Icon = f.icon;
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setStatusFilter(f.id);
                setPage(1);
              }}
              className={`inline-flex items-center gap-1.5 min-h-9 px-3.5 rounded-xl text-xs font-semibold transition-colors shrink-0 border ${
                active
                  ? "bg-[var(--ds-accent-solid)] border-[var(--ds-accent-solid)] text-[var(--ds-accent-on-solid)]"
                  : "bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg-secondary)] hover:bg-[var(--ds-surface-muted)] hover:text-[var(--ds-fg)]"
              }`}
            >
              {Icon && <Icon className="w-3.5 h-3.5" aria-hidden="true" />}
              {f.label}
            </button>
          );
        })}
      </div>

      <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl overflow-hidden shadow-xs">
        <div
          tabIndex={0}
          role="region"
          aria-label="Tabel Laporan Publik"
          className="overflow-x-auto focus:outline-none"
        >
          <table className="w-full text-left border-collapse whitespace-nowrap">
            <thead>
              <tr className="bg-[var(--ds-surface-muted)]/60 border-b border-[var(--ds-border-subtle)] text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider">
                <th className="p-4">Tanggal Masuk</th>
                <th className="p-4">Judul & Kronologi</th>
                <th className="p-4">Pelapor</th>
                <th className="p-4">Status</th>
                <th className="p-4 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--ds-border-subtle)] text-xs">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="p-12 text-center text-[var(--ds-accent-fg)]">
                    <Loader2 className="w-7 h-7 animate-spin mx-auto mb-2.5" />
                    <span className="text-xs font-medium text-[var(--ds-fg-muted)]">
                      Memuat laporan publik...
                    </span>
                  </td>
                </tr>
              ) : !response?.data || response.data.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-12 text-center text-[var(--ds-fg-muted)]">
                    <Globe
                      className="w-8 h-8 mx-auto mb-2.5 opacity-40"
                      aria-hidden="true"
                    />
                    <p className="text-sm font-medium">
                      Tidak ada laporan publik ditemukan.
                    </p>
                  </td>
                </tr>
              ) : (
                response.data.map((report) => (
                  <tr
                    key={report.id}
                    className="hover:bg-[var(--ds-surface-muted)]/50 transition-colors"
                  >
                    <td className="p-4 tabular-nums">
                      <p className="font-semibold text-[var(--ds-fg)] text-xs">
                        {new Date(report.created_at).toLocaleDateString("id-ID", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </p>
                      <p className="text-[11px] text-[var(--ds-fg-muted)] mt-0.5">
                        {new Date(report.created_at).toLocaleTimeString("id-ID", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}{" "}
                        WITA
                      </p>
                    </td>
                    <td className="p-4 max-w-sm">
                      <p className="font-semibold text-[var(--ds-fg)] text-sm truncate">
                        {report.judul_laporan}
                      </p>
                      <p className="text-xs text-[var(--ds-fg-muted)] truncate mt-0.5">
                        {report.deskripsi || "Tanpa rincian deskripsi."}
                      </p>
                    </td>
                    <td className="p-4">
                      <p className="text-sm font-semibold text-[var(--ds-fg)]">
                        {report.nama_pelapor}
                      </p>
                      <p className="text-xs text-[var(--ds-fg-muted)]">
                        {report.instansi || "Masyarakat Umum"}
                      </p>
                    </td>
                    <td className="p-4">
                      <EksternalStatusBadge status={report.status} />
                    </td>
                    <td className="p-4 text-center">
                      <Link
                        href={`/dereporting/eksternal/${report.id}`}
                        className="inline-flex items-center gap-1.5 min-h-9 px-3 rounded-xl text-xs font-semibold bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] transition-colors"
                      >
                        Tinjau
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {response && response.total > 20 && (
          <div className="px-4 py-3 bg-[var(--ds-surface-muted)]/40 border-t border-[var(--ds-border-subtle)] flex items-center justify-between text-xs text-[var(--ds-fg-muted)]">
            <p className="tabular-nums">Total {response.total} laporan masuk</p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!response.prev_page_url}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="min-h-9 px-3 rounded-lg bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] disabled:opacity-45 hover:bg-[var(--ds-surface-muted)] font-medium transition-colors"
              >
                Sebelumnya
              </button>
              <span className="px-2 tabular-nums font-medium">
                Hal {response.current_page} dari {response.last_page}
              </span>
              <button
                type="button"
                disabled={!response.next_page_url}
                onClick={() => setPage((p) => p + 1)}
                className="min-h-9 px-3 rounded-lg bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] disabled:opacity-45 hover:bg-[var(--ds-surface-muted)] font-medium transition-colors"
              >
                Selanjutnya
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
