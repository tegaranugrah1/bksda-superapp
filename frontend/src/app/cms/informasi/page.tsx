"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import {
  Eye,
  EyeOff,
  Loader2,
  Newspaper,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { useDebounce } from "@/hooks/use-debounce";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";

interface Category {
  id: number;
  nama: string;
}

interface BeritaItem {
  id: number;
  judul: string;
  thumbnail_path: string | null;
  published_at: string | null;
  category: Category | null;
  is_published: boolean;
  views_count: number;
}

interface ApiResponse {
  data: BeritaItem[];
  last_page: number;
  next_page_url: string | null;
}

export default function CMSInformasiPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearch = useDebounce(searchTerm, 500);

  const { data: response, isLoading } = useQuery({
    queryKey: ["cms-informasi", debouncedSearch, page],
    queryFn: async () => {
      const res = await api.get<ApiResponse>("/cms/admin/informasi", {
        params: { search: debouncedSearch || undefined, page },
      });
      return res.data;
    },
    placeholderData: (previousData) => previousData,
  });

  const toggleMutation = useMutation({
    mutationFn: (id: number) =>
      api.patch(`/cms/admin/informasi/${id}/toggle-publish`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cms-informasi"] });
      toast.success("Status publikasi berita berhasil diubah.");
    },
    onError: () => toast.error("Gagal mengubah status."),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/cms/admin/informasi/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cms-informasi"] });
      toast.success("Berita berhasil dihapus.");
    },
    onError: () => toast.error("Gagal menghapus berita."),
  });

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <PageHeader
        title="Kelola Berita"
        description="Tulis, terbitkan, dan kelola seluruh konten berita website BKSDA."
        actions={
          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-56">
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--ds-fg-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Cari judul berita"
                placeholder="Cari judul berita..."
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setPage(1);
                }}
                className="w-full h-10 pl-9 pr-3.5 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-xl text-xs text-[var(--ds-fg)] placeholder:text-[var(--ds-fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)] transition-colors"
              />
            </div>

            <Link
              href="/cms/informasi/create"
              className="inline-flex items-center justify-center gap-2 min-h-10 px-4 rounded-xl bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] text-xs font-semibold transition-colors shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Tulis Berita
            </Link>
          </div>
        }
      />

      <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl overflow-hidden shadow-xs">
        <div
          tabIndex={0}
          role="region"
          aria-label="Tabel Daftar Berita"
          className="overflow-x-auto focus:outline-none"
        >
          <table className="w-full text-left border-collapse whitespace-nowrap">
            <thead>
              <tr className="bg-[var(--ds-surface-muted)]/60 border-b border-[var(--ds-border-subtle)] text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider">
                <th className="p-4">Berita</th>
                <th className="p-4">Kategori</th>
                <th className="p-4">Status</th>
                <th className="p-4">Views</th>
                <th className="p-4 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--ds-border-subtle)] text-sm">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="p-12 text-center text-[var(--ds-accent-fg)]">
                    <Loader2 className="w-7 h-7 animate-spin mx-auto mb-2.5" />
                    <span className="text-xs font-medium text-[var(--ds-fg-muted)]">
                      Memuat arsip berita...
                    </span>
                  </td>
                </tr>
              ) : !response?.data || response.data.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-12 text-center text-[var(--ds-fg-muted)]">
                    Belum ada berita.
                  </td>
                </tr>
              ) : (
                response.data.map((berita: BeritaItem) => (
                  <tr
                    key={berita.id}
                    className="hover:bg-[var(--ds-surface-muted)]/50 transition-colors"
                  >
                    <td className="p-4">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-lg bg-[var(--ds-surface-muted)] border border-[var(--ds-border-subtle)] overflow-hidden shrink-0">
                          {berita.thumbnail_path ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={`${process.env.NEXT_PUBLIC_STORAGE_URL}/${berita.thumbnail_path}`}
                              alt=""
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center">
                              <Newspaper
                                className="w-5 h-5 text-[var(--ds-fg-muted)]"
                                aria-hidden="true"
                              />
                            </div>
                          )}
                        </div>
                        <div>
                          <p className="font-semibold text-[var(--ds-fg)] text-sm max-w-[260px] truncate">
                            {berita.judul}
                          </p>
                          <p className="text-xs text-[var(--ds-fg-muted)] mt-0.5 tabular-nums">
                            {berita.published_at
                              ? new Date(berita.published_at).toLocaleDateString(
                                  "id-ID",
                                  {
                                    day: "numeric",
                                    month: "long",
                                    year: "numeric",
                                  }
                                )
                              : "Belum diterbitkan"}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="p-4">
                      <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-semibold bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)] border border-[var(--ds-accent-soft-border)]">
                        {berita.category?.nama || "Tanpa Kategori"}
                      </span>
                    </td>
                    <td className="p-4">
                      {berita.is_published ? (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-semibold bg-[var(--ds-status-success-bg)] text-[var(--ds-status-success-fg)] border border-[var(--ds-status-success-border)]">
                          Terbit
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-semibold bg-[var(--ds-status-warning-bg)] text-[var(--ds-status-warning-fg)] border border-[var(--ds-status-warning-border)]">
                          Draft
                        </span>
                      )}
                    </td>
                    <td className="p-4 text-sm text-[var(--ds-fg-secondary)] tabular-nums">
                      {berita.views_count || 0}
                    </td>
                    <td className="p-4 text-center">
                      <div className="inline-flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => toggleMutation.mutate(berita.id)}
                          aria-label={
                            berita.is_published
                              ? `Tarik ${berita.judul} ke Draft`
                              : `Terbitkan ${berita.judul}`
                          }
                          title={
                            berita.is_published ? "Tarik ke Draft" : "Terbitkan"
                          }
                          className="inline-flex items-center justify-center min-h-9 min-w-9 rounded-lg border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-accent-soft)] text-[var(--ds-fg-secondary)] hover:text-[var(--ds-accent-fg)] transition-colors"
                        >
                          {berita.is_published ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>

                        <Link
                          href={`/cms/informasi/${berita.id}`}
                          aria-label={`Edit ${berita.judul}`}
                          title="Edit"
                          className="inline-flex items-center justify-center min-h-9 min-w-9 rounded-lg border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-accent-soft)] text-[var(--ds-fg-secondary)] hover:text-[var(--ds-accent-fg)] transition-colors"
                        >
                          <Pencil className="w-4 h-4" aria-hidden="true" />
                        </Link>

                        <button
                          type="button"
                          onClick={() => {
                            toast("Yakin hapus berita ini?", {
                              action: {
                                label: "Hapus",
                                onClick: () => deleteMutation.mutate(berita.id),
                              },
                            });
                          }}
                          aria-label={`Hapus ${berita.judul}`}
                          title="Hapus"
                          className="inline-flex items-center justify-center min-h-9 min-w-9 rounded-lg border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-status-danger-bg)] text-[var(--ds-fg-secondary)] hover:text-[var(--ds-status-danger-fg)] transition-colors"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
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
            Hal. {page} dari {response?.last_page || 1}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page === 1}
              onClick={() => setPage((p) => p - 1)}
              className="min-h-9 px-3 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-lg hover:bg-[var(--ds-surface-muted)] disabled:opacity-45 font-medium transition-colors"
            >
              Prev
            </button>
            <button
              type="button"
              disabled={!response?.next_page_url}
              onClick={() => setPage((p) => p + 1)}
              className="min-h-9 px-3 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-lg hover:bg-[var(--ds-surface-muted)] disabled:opacity-45 font-medium transition-colors"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
