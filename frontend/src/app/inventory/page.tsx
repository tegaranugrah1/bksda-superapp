"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Package,
} from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";

export default function InventoryDashboard() {
  const {
    data: stats,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["inventory-stats"],
    queryFn: async () => {
      const res = await api.get("/inventory/dashboard/stats");
      return res.data.data;
    },
  });

  if (isLoading) {
    return (
      <div className="w-full h-full min-h-[60vh] flex flex-col items-center justify-center text-[var(--ds-accent-fg)]">
        <Loader2 className="w-8 h-8 animate-spin mb-3" />
        <p className="text-sm text-[var(--ds-fg-muted)] font-medium">
          Menyinkronkan Data Logistik BKSDA...
        </p>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="w-full p-4 sm:p-5 lg:p-6">
        <div
          role="alert"
          className="bg-[var(--ds-status-danger-bg)] border border-[var(--ds-status-danger-border)] rounded-2xl p-5 text-sm text-[var(--ds-status-danger-fg)]"
        >
          Gagal menarik data dari server. Pastikan Anda telah melakukan Login ulang.
        </div>
      </div>
    );
  }

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <PageHeader
        title="Pusat Logistik"
        description="Ringkasan pergerakan aset persediaan dan peringatan keamanan stok."
      />

      {/* Papan Indikator (Stat Cards) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-5 shadow-xs">
          <div className="flex justify-between items-start gap-3">
            <div>
              <p className="text-xs font-medium text-[var(--ds-fg-muted)] mb-1">
                Total Master Katalog
              </p>
              <p className="text-2xl sm:text-3xl font-semibold text-[var(--ds-fg)] tabular-nums">
                {stats?.total_items || 0}
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[var(--ds-status-info-bg)] border border-[var(--ds-status-info-border)] flex items-center justify-center shrink-0">
              <Package className="w-5 h-5 text-[var(--ds-status-info-fg)]" />
            </div>
          </div>
          <Link
            href="/inventory/items"
            className="mt-4 inline-flex items-center gap-1.5 text-xs text-[var(--ds-accent-fg)] font-semibold hover:underline"
          >
            Kelola Katalog <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-5 shadow-xs">
          <div className="flex justify-between items-start gap-3">
            <div>
              <p className="text-xs font-medium text-[var(--ds-fg-muted)] mb-1">
                Mutasi Aktif Bulan Ini
              </p>
              <p className="text-2xl sm:text-3xl font-semibold text-[var(--ds-fg)] tabular-nums">
                {stats?.mutasi_bulan_ini || 0}
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[var(--ds-accent-soft)] border border-[var(--ds-accent-soft-border)] flex items-center justify-center shrink-0">
              <Activity className="w-5 h-5 text-[var(--ds-accent-fg)]" />
            </div>
          </div>
          <Link
            href="/inventory/transactions"
            className="mt-4 inline-flex items-center gap-1.5 text-xs text-[var(--ds-accent-fg)] font-semibold hover:underline"
          >
            Lihat Jejak Rekam <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Panel Peringatan Krisis Stok */}
      <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl overflow-hidden shadow-xs">
        <div className="p-4 sm:p-5 border-b border-[var(--ds-border-subtle)] flex items-center gap-3">
          <div className="p-2 bg-[var(--ds-status-danger-bg)] text-[var(--ds-status-danger-fg)] border border-[var(--ds-status-danger-border)] rounded-xl">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <h2 className="text-base font-semibold text-[var(--ds-fg)] tracking-tight">
            Krisis Stok
          </h2>
        </div>

        <div className="p-5">
          {!stats?.krisis_stok || stats.krisis_stok.length === 0 ? (
            <div className="bg-[var(--ds-status-success-bg)] border border-[var(--ds-status-success-border)] p-6 rounded-xl flex flex-col items-center justify-center text-center">
              <CheckCircle2 className="w-10 h-10 text-[var(--ds-status-success-fg)] mb-2.5" />
              <h3 className="text-[var(--ds-status-success-fg)] font-semibold text-base">
                Semua Stok Aman
              </h3>
              <p className="text-[var(--ds-fg-secondary)] text-xs mt-1 max-w-md leading-relaxed">
                Belum ada barang di jaringan kantor yang jatuh melewati batas kuantitas peringatan minimum.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[var(--ds-border-subtle)]">
              {stats.krisis_stok.map(
                (item: {
                  id: string;
                  nama_barang: string;
                  kode_barang: string;
                  satuan: string;
                  total_fisik?: number;
                  min_stock: number;
                }) => (
                  <li key={item.id} className="py-3.5 flex justify-between items-center gap-4">
                    <div className="flex flex-col min-w-0">
                      <span className="text-[var(--ds-fg)] font-semibold text-sm">
                        {item.nama_barang}
                      </span>
                      <span className="text-[var(--ds-fg-muted)] text-xs font-sans tabular-nums mt-0.5">
                        Kode: {item.kode_barang}
                      </span>
                    </div>
                    <div className="flex flex-col items-end text-right shrink-0">
                      <span className="text-[var(--ds-status-danger-fg)] font-semibold text-lg tabular-nums">
                        {item.total_fisik || 0}{" "}
                        <span className="text-xs font-normal text-[var(--ds-fg-muted)]">
                          {item.satuan}
                        </span>
                      </span>
                      <span className="text-[var(--ds-fg-muted)] text-xs mt-0.5 tabular-nums">
                        Batas Minimum: {item.min_stock}
                      </span>
                    </div>
                  </li>
                )
              )}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
