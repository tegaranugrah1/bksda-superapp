"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { CheckCircle, Inbox, Loader2, Mail, MailOpen, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";

interface PesanItem {
  id: number;
  nama: string;
  email: string | null;
  subjek: string;
  isi: string;
  is_read: boolean;
  created_at: string;
}

export default function PesanMasukPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<"all" | "unread" | "read">("all");

  const { data: response, isLoading } = useQuery({
    queryKey: ["cms-pesan", filter, page],
    queryFn: async () => {
      const params: Record<string, unknown> = { page };
      if (filter === "unread") params.is_read = "false";
      if (filter === "read") params.is_read = "true";
      return (await api.get("/cms/admin/pesan", { params })).data;
    },
  });

  const markReadMutation = useMutation({
    mutationFn: (id: number) => api.patch(`/cms/admin/pesan/${id}/read`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cms-pesan"] });
      toast.success("Pesan ditandai dibaca.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/cms/admin/pesan/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cms-pesan"] });
      toast.success("Pesan dihapus.");
    },
  });

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <PageHeader
        title="Pesan Masuk"
        description="Pesan dari pengunjung website melalui formulir Kontak Kami."
        actions={
          <div
            role="group"
            aria-label="Filter status pesan"
            className="flex gap-1 bg-[var(--ds-surface)] rounded-xl p-1 border border-[var(--ds-border-subtle)]"
          >
            {(["all", "unread", "read"] as const).map((f) => {
              const active = filter === f;
              return (
                <button
                  key={f}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setFilter(f);
                    setPage(1);
                  }}
                  className={`min-h-9 px-3 rounded-lg text-xs font-semibold transition-colors ${
                    active
                      ? "bg-[var(--ds-accent-solid)] text-[var(--ds-accent-on-solid)]"
                      : "text-[var(--ds-fg-secondary)] hover:text-[var(--ds-fg)] hover:bg-[var(--ds-surface-muted)]"
                  }`}
                >
                  {f === "all"
                    ? "Semua"
                    : f === "unread"
                      ? "Belum Dibaca"
                      : "Sudah Dibaca"}
                </button>
              );
            })}
          </div>
        }
      />

      <div className="space-y-3">
        {isLoading ? (
          <div className="py-16 text-center bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl">
            <Loader2 className="w-7 h-7 animate-spin text-[var(--ds-accent-fg)] mx-auto mb-2" />
            <p className="text-xs font-medium text-[var(--ds-fg-muted)]">
              Memuat pesan masuk...
            </p>
          </div>
        ) : !response?.data || response.data.length === 0 ? (
          <div className="py-16 text-center bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl text-[var(--ds-fg-muted)]">
            <Inbox className="w-8 h-8 mx-auto mb-2.5 opacity-40" aria-hidden="true" />
            <p className="text-sm font-medium">Tidak ada pesan.</p>
          </div>
        ) : (
          response.data.map((pesan: PesanItem) => (
            <div
              key={pesan.id}
              className={`border rounded-2xl p-5 transition-colors shadow-xs ${
                pesan.is_read
                  ? "bg-[var(--ds-surface)] border-[var(--ds-border-subtle)]"
                  : "bg-[var(--ds-accent-soft)] border-[var(--ds-accent-soft-border)]"
              }`}
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3 min-w-0">
                  {pesan.is_read ? (
                    <MailOpen
                      className="w-5 h-5 text-[var(--ds-fg-muted)] mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                  ) : (
                    <Mail
                      className="w-5 h-5 text-[var(--ds-accent-fg)] mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0">
                    <p
                      className={`font-semibold text-sm ${
                        pesan.is_read
                          ? "text-[var(--ds-fg-secondary)]"
                          : "text-[var(--ds-fg)]"
                      }`}
                    >
                      {pesan.subjek}
                    </p>
                    <p className="text-xs text-[var(--ds-fg-muted)] mt-0.5">
                      {pesan.nama} {pesan.email ? `• ${pesan.email}` : ""}
                    </p>
                    <p className="text-sm text-[var(--ds-fg-secondary)] mt-2 line-clamp-2">
                      {pesan.isi}
                    </p>
                    <p className="text-xs text-[var(--ds-fg-muted)] mt-2 tabular-nums">
                      {new Date(pesan.created_at).toLocaleString("id-ID")}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {!pesan.is_read && (
                    <button
                      type="button"
                      onClick={() => markReadMutation.mutate(pesan.id)}
                      aria-label={`Tandai dibaca pesan ${pesan.subjek}`}
                      title="Tandai dibaca"
                      className="inline-flex items-center justify-center min-h-9 min-w-9 rounded-lg border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-accent-soft)] text-[var(--ds-fg-secondary)] hover:text-[var(--ds-accent-fg)] transition-colors"
                    >
                      <CheckCircle className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (confirm("Hapus pesan ini?"))
                        deleteMutation.mutate(pesan.id);
                    }}
                    aria-label={`Hapus pesan ${pesan.subjek}`}
                    title="Hapus"
                    className="inline-flex items-center justify-center min-h-9 min-w-9 rounded-lg border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-status-danger-bg)] text-[var(--ds-fg-secondary)] hover:text-[var(--ds-status-danger-fg)] transition-colors"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {response?.last_page > 1 && (
        <div className="flex items-center justify-center gap-2 text-xs">
          <button
            type="button"
            disabled={page === 1}
            onClick={() => setPage((p) => p - 1)}
            className="min-h-9 px-3 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-lg hover:bg-[var(--ds-surface-muted)] disabled:opacity-45 font-medium transition-colors"
          >
            Prev
          </button>
          <span className="px-3 text-[var(--ds-fg-muted)] tabular-nums">
            Hal. {page} / {response.last_page}
          </span>
          <button
            type="button"
            disabled={!response?.next_page_url}
            onClick={() => setPage((p) => p + 1)}
            className="min-h-9 px-3 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-lg hover:bg-[var(--ds-surface-muted)] disabled:opacity-45 font-medium transition-colors"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
