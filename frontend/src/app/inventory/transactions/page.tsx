"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import {
  Loader2,
  ArrowDownToLine,
  ArrowUpFromLine,
  Filter,
  Download,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/page-header";

interface ITransaction {
  id: string;
  type: "in" | "out";
  quantity: number;
  remaining_stock: number;
  keterangan?: string;
  created_at: string;
  item?: { nama_barang: string; satuan: string };
  office?: { nama_kantor: string };
  user?: { name: string };
  employee?: { nama_lengkap: string };
}

interface ITransactionResponse {
  data: ITransaction[];
  current_page: number;
  last_page: number;
}

export default function TransactionsHistoryPage() {
  const [filterType, setFilterType] = useState<string>("");

  const { data: response, isLoading, isFetching } = useQuery<ITransactionResponse>({
    queryKey: ["inventory-transactions", filterType],
    queryFn: async () => {
      const res = await api.get("/inventory/transactions", {
        params: { type: filterType || undefined },
      });
      return res.data;
    },
  });

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <PageHeader
        title="Buku Riwayat Mutasi"
        description="Pencatatan utuh (Audit Trail) keluar-masuknya aset persediaan negara."
        actions={
          <div className="flex flex-wrap items-center gap-1.5 bg-[var(--ds-surface)] p-1 rounded-xl border border-[var(--ds-border-subtle)] shadow-xs">
            <Filter className="w-4 h-4 text-[var(--ds-fg-muted)] ml-2" />
            <button
              type="button"
              aria-pressed={filterType === ""}
              onClick={() => setFilterType("")}
              className={`min-h-9 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                filterType === ""
                  ? "bg-[var(--ds-accent-solid)] text-[var(--ds-accent-on-solid)]"
                  : "text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)] hover:bg-[var(--ds-surface-muted)]"
              }`}
            >
              Semua
            </button>
            <button
              type="button"
              aria-pressed={filterType === "in"}
              onClick={() => setFilterType("in")}
              className={`min-h-9 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                filterType === "in"
                  ? "bg-[var(--ds-status-info-bg)] text-[var(--ds-status-info-fg)] border border-[var(--ds-status-info-border)]"
                  : "text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)] hover:bg-[var(--ds-surface-muted)]"
              }`}
            >
              Stok Masuk
            </button>
            <button
              type="button"
              aria-pressed={filterType === "out"}
              onClick={() => setFilterType("out")}
              className={`min-h-9 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                filterType === "out"
                  ? "bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)] border border-[var(--ds-accent-soft-border)]"
                  : "text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)] hover:bg-[var(--ds-surface-muted)]"
              }`}
            >
              Distribusi Keluar
            </button>

            <div className="w-px h-5 bg-[var(--ds-border-subtle)] mx-1 hidden sm:block" />

            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                window.open(
                  `${process.env.NEXT_PUBLIC_API_URL}/inventory/export/transactions?type=${encodeURIComponent(filterType)}`,
                  "_blank",
                  "noopener,noreferrer"
                )
              }
              className="h-9 text-xs text-[var(--ds-fg-secondary)] hover:text-[var(--ds-fg)] hover:bg-[var(--ds-surface-muted)] gap-1.5 font-semibold px-3 rounded-lg"
            >
              <Download className="w-3.5 h-3.5 text-[var(--ds-accent-fg)]" /> Ekspor
            </Button>
          </div>
        }
      />

      <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl overflow-hidden shadow-xs relative">
        {isFetching && !isLoading && (
          <div className="h-0.5 w-full bg-[var(--ds-accent-solid)]/30">
            <div className="h-full bg-[var(--ds-accent-solid)] animate-pulse w-1/3" />
          </div>
        )}

        <div tabIndex={0} role="region" aria-label="Tabel riwayat mutasi stok" className="overflow-x-auto">
          <table className="w-full text-left border-collapse whitespace-nowrap">
            <thead>
              <tr className="bg-[var(--ds-surface-muted)] border-b border-[var(--ds-border-subtle)]">
                <th className="p-3.5 text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider">
                  Tgl / Waktu
                </th>
                <th className="p-3.5 text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider">
                  Aksi
                </th>
                <th className="p-3.5 text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider">
                  Barang &amp; Lokasi
                </th>
                <th className="p-3.5 text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider text-right">
                  Mutasi (Sisa)
                </th>
                <th className="p-3.5 text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider">
                  Keterlibatan / Aktor
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--ds-border-subtle)]">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="p-10 text-center text-[var(--ds-accent-fg)]">
                    <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />
                    <span className="text-xs font-medium text-[var(--ds-fg-muted)]">
                      Membuka lembaran buku kas...
                    </span>
                  </td>
                </tr>
              ) : response?.data?.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-10 text-center text-xs text-[var(--ds-fg-muted)]">
                    Belum ada satupun riwayat logistik yang tercatat di arsip BKSDA.
                  </td>
                </tr>
              ) : (
                response?.data?.map((tx) => (
                  <tr
                    key={tx.id}
                    className="hover:bg-[var(--ds-surface-muted)]/70 transition-colors"
                  >
                    <td className="p-3.5 font-sans tabular-nums">
                      <p className="text-xs font-semibold text-[var(--ds-fg)]">
                        {new Date(tx.created_at).toLocaleDateString("id-ID", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                      </p>
                      <p className="text-xs text-[var(--ds-fg-muted)] mt-0.5">
                        {new Date(tx.created_at)
                          .toLocaleTimeString("id-ID", {
                            hour: "2-digit",
                            minute: "2-digit",
                            second: "2-digit",
                            hour12: false,
                          })
                          .replace(/\./g, ":")}{" "}
                        WIB
                      </p>
                    </td>
                    <td className="p-3.5">
                      {tx.type === "in" ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[var(--ds-status-info-bg)] text-[var(--ds-status-info-fg)] border border-[var(--ds-status-info-border)] rounded-full text-xs font-semibold">
                          <ArrowDownToLine className="w-3 h-3" /> MASUK
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)] border border-[var(--ds-accent-soft-border)] rounded-full text-xs font-semibold">
                          <ArrowUpFromLine className="w-3 h-3" /> KELUAR
                        </span>
                      )}
                    </td>
                    <td className="p-3.5">
                      <p className="font-semibold text-sm text-[var(--ds-fg)]">
                        {tx.item?.nama_barang || "Barang Dihapus"}
                      </p>
                      <p className="text-xs text-[var(--ds-fg-muted)]">
                        di {tx.office?.nama_kantor || "Kantor Dihapus"}
                      </p>
                    </td>
                    <td className="p-3.5 text-right tabular-nums">
                      <p
                        className={`font-semibold text-base ${
                          tx.type === "in"
                            ? "text-[var(--ds-status-info-fg)]"
                            : "text-[var(--ds-accent-fg)]"
                        }`}
                      >
                        {tx.type === "in" ? "+" : "-"}
                        {tx.quantity}{" "}
                        <span className="text-xs font-normal text-[var(--ds-fg-muted)]">
                          {tx.item?.satuan}
                        </span>
                      </p>
                      <p className="text-xs font-sans text-[var(--ds-fg-muted)]">
                        Sisa: {tx.remaining_stock}
                      </p>
                    </td>
                    <td className="p-3.5">
                      <p className="text-xs font-semibold text-[var(--ds-fg-secondary)]">
                        Admin:{" "}
                        <span className="font-normal text-[var(--ds-fg-muted)]">
                          {tx.user?.name || "Sistem"}
                        </span>
                      </p>
                      {tx.type === "out" && (
                        <p className="text-xs font-semibold text-[var(--ds-fg-secondary)] mt-0.5">
                          Penerima:{" "}
                          <span className="font-normal text-[var(--ds-fg-muted)]">
                            {tx.employee?.nama_lengkap || "-"}
                          </span>
                        </p>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="p-3.5 bg-[var(--ds-surface-muted)] border-t border-[var(--ds-border-subtle)] flex justify-between items-center text-xs text-[var(--ds-fg-muted)] font-medium tabular-nums">
          Halaman {response?.current_page || 1} dari {response?.last_page || 1} Total Arsip
        </div>
      </div>
    </div>
  );
}
