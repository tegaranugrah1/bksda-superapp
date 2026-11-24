"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useDebounce } from "@/hooks/use-debounce";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import CrudFormDrawer from "./CrudFormDrawer";
import type { CrudPageConfig } from "./types";

interface Props {
  config: CrudPageConfig;
}

interface CrudRecord {
  id: number;
  [key: string]: unknown;
}

export default function CrudPageFactory({ config }: Props) {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<CrudRecord | null>(null);
  const debouncedSearch = useDebounce(searchTerm, 500);

  const queryKey = [`cms-crud-${config.apiEndpoint}`, debouncedSearch, page];

  const { data: response, isLoading } = useQuery({
    queryKey,
    queryFn: async () => {
      const res = await api.get(config.apiEndpoint, {
        params: { search: debouncedSearch || undefined, page },
      });
      return res.data;
    },
    placeholderData: (previousData) => previousData,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`${config.apiEndpoint}/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
      toast.success("Data berhasil dihapus.");
    },
    onError: () =>
      toast.error("Gagal menghapus. Data mungkin masih terkait data lain."),
  });

  const handleEdit = (record: CrudRecord) => {
    setEditingRecord(record);
    setDrawerOpen(true);
  };

  const handleCreate = () => {
    setEditingRecord(null);
    setDrawerOpen(true);
  };

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <PageHeader
        title={config.title}
        description={config.subtitle}
        actions={
          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-56">
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--ds-fg-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label={config.searchPlaceholder || "Cari data"}
                placeholder={config.searchPlaceholder || "Cari..."}
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setPage(1);
                }}
                className="w-full h-10 pl-9 pr-3.5 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-xl text-xs text-[var(--ds-fg)] placeholder:text-[var(--ds-fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)] transition-colors"
              />
            </div>

            <button
              type="button"
              onClick={handleCreate}
              className="inline-flex items-center justify-center gap-2 min-h-10 px-4 rounded-xl bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] text-xs font-semibold transition-colors shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Tambah
            </button>
          </div>
        }
      />

      <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl overflow-hidden shadow-xs">
        <div
          tabIndex={0}
          role="region"
          aria-label={`Tabel ${config.title}`}
          className="overflow-x-auto focus:outline-none"
        >
          <table className="w-full text-left border-collapse whitespace-nowrap">
            <thead>
              <tr className="bg-[var(--ds-surface-muted)]/60 border-b border-[var(--ds-border-subtle)] text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider">
                {config.columns.map((col) => (
                  <th key={col.key} className="p-4">
                    {col.label}
                  </th>
                ))}
                <th className="p-4 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--ds-border-subtle)] text-sm">
              {isLoading ? (
                <tr>
                  <td
                    colSpan={config.columns.length + 1}
                    className="p-12 text-center text-[var(--ds-accent-fg)]"
                  >
                    <Loader2 className="w-7 h-7 animate-spin mx-auto mb-2.5" />
                    <span className="text-xs font-medium text-[var(--ds-fg-muted)]">
                      Memuat data...
                    </span>
                  </td>
                </tr>
              ) : !response?.data || response.data.length === 0 ? (
                <tr>
                  <td
                    colSpan={config.columns.length + 1}
                    className="p-12 text-center text-[var(--ds-fg-muted)] text-sm"
                  >
                    Belum ada data.
                  </td>
                </tr>
              ) : (
                response.data.map((row: CrudRecord) => (
                  <tr
                    key={row.id}
                    className="hover:bg-[var(--ds-surface-muted)]/50 transition-colors"
                  >
                    {config.columns.map((col) => {
                      const rawValue = row[col.key];
                      const rendered: React.ReactNode = col.render
                        ? col.render(rawValue, row)
                        : rawValue !== undefined &&
                            rawValue !== null &&
                            rawValue !== ""
                          ? String(rawValue)
                          : "-";
                      return (
                        <td key={col.key} className="p-4 text-sm text-[var(--ds-fg)]">
                          {rendered !== undefined &&
                          rendered !== null &&
                          rendered !== ""
                            ? rendered
                            : "-"}
                        </td>
                      );
                    })}
                    <td className="p-4 text-center">
                      <div className="inline-flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleEdit(row)}
                          aria-label={`Edit data ${row.id}`}
                          title="Edit"
                          className="inline-flex items-center justify-center min-h-9 min-w-9 rounded-lg border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-accent-soft)] text-[var(--ds-fg-secondary)] hover:text-[var(--ds-accent-fg)] transition-colors"
                        >
                          <Pencil className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            toast("Yakin hapus data ini?", {
                              action: {
                                label: "Hapus",
                                onClick: () => deleteMutation.mutate(row.id),
                              },
                            });
                          }}
                          aria-label={`Hapus data ${row.id}`}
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
            Halaman {page}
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

      <CrudFormDrawer
        open={drawerOpen}
        onClose={() => {
          setDrawerOpen(false);
          setEditingRecord(null);
        }}
        config={config}
        editingRecord={editingRecord}
      />
    </div>
  );
}
