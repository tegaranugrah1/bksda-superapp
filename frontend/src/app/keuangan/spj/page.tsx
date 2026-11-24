"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  CalendarDays,
  Eye,
  FileSpreadsheet,
  Filter,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/layout/page-header";
import { useRole } from "@/hooks/useRole";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { toast } from "sonner";
import api from "@/lib/api";
import {
  SpjStatus,
  formatRupiah,
  statusClass,
} from "@/app/keuangan/_components/finance-data";
import { formatPeriod } from "@/app/keuangan/_components/templates/shared";

export interface BackendSpjRecord {
  id: number | string;
  nomor_spj: string;
  tipe_anggaran: "FOLU" | "DIPA";
  nama_kegiatan: string;
  nomor_spt?: string;
  sumber_dana?: string;
  asal?: string;
  tujuan?: string;
  tanggal_mulai?: string;
  tanggal_selesai?: string;
  employee_count: number;
  total_anggaran: number;
  status: SpjStatus;
  creator_name?: string;
  created_at: string;
  updated_at: string;
}

const STATUS_FILTERS: Array<SpjStatus | "Semua"> = [
  "Semua",
  "Draft",
  "Diajukan",
  "Diproses",
  "Disetujui",
  "Selesai",
];

const BUDGET_FILTERS = [
  { key: "Semua", label: "Semua Anggaran" },
  { key: "FOLU", label: "FOLU Net Sink" },
  { key: "DIPA", label: "DIPA" },
] as const;

export default function SpjListPage() {
  const [records, setRecords] = useState<BackendSpjRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<SpjStatus | "Semua">("Semua");
  const [budgetType, setBudgetType] = useState<"Semua" | "FOLU" | "DIPA">("Semua");
  const { canWrite } = useRole();
  const confirm = useConfirm();

  const fetchSpjList = useCallback(async () => {
    setIsLoading(true);
    try {
      const params: Record<string, string> = {};
      if (search.trim()) params.search = search.trim();
      if (status !== "Semua") params.status = status;
      if (budgetType !== "Semua") params.tipe_anggaran = budgetType;

      const res = await api.get("/api/keuangan/spj", { params });
      setRecords(res.data?.data || []);
    } catch (err) {
      console.error("Gagal memuat daftar SPJ:", err);
      toast.error("Gagal memuat daftar SPJ dari server.");
    } finally {
      setIsLoading(false);
    }
  }, [search, status, budgetType]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchSpjList();
    }, 300);
    return () => clearTimeout(timer);
  }, [fetchSpjList]);

  const handleDelete = async (id: number | string, number: string) => {
    const confirmed = await confirm({
      title: "Hapus SPJ?",
      description: `Data SPJ ${number || ""} akan dihapus dari sistem.`,
      confirmText: "Ya, hapus",
      variant: "danger",
      contentModule: "keuangan",
    });
    if (!confirmed) return;

    try {
      await api.delete(`/api/keuangan/spj/${id}`);
      setRecords((items) => items.filter((item) => item.id !== id));
      toast.success("SPJ berhasil dihapus.");
    } catch (err: unknown) {
      const error = err as { response?: { data?: { message?: string } } };
      toast.error(error.response?.data?.message || "Gagal menghapus SPJ.");
    }
  };

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <PageHeader
        title="Daftar SPJ"
        description="Daftar Surat Pertanggungjawaban Belanja (FOLU Net Sink 2030 & DIPA) yang telah dibuat oleh pegawai."
        actions={
          <>
            <Button
              variant="outline"
              size="icon"
              onClick={fetchSpjList}
              title="Segarkan data"
              aria-label="Segarkan daftar SPJ"
              className="h-10 w-10 rounded-lg border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-muted)]"
            >
              <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin text-[var(--ds-accent-fg)]" : ""}`} />
            </Button>

            {canWrite && (
              <Button
                asChild
                className="h-10 rounded-lg bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] px-4 text-xs font-semibold gap-1.5"
              >
                <Link href="/keuangan/spj/create">
                  <Plus className="h-4 w-4" /> Buat SPJ Baru
                </Link>
              </Button>
            )}
          </>
        }
      />

      {/* FILTER & SEARCH BAR */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] p-4 shadow-xs lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ds-fg-muted)]" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Cari nomor SPJ, nama kegiatan, atau pembuat..."
            aria-label="Cari SPJ"
            className="h-10 rounded-lg pl-9 text-xs border-[var(--ds-border-subtle)] bg-[var(--ds-surface)]"
          />
        </div>

        {/* Budget Type Selector Filter */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0 lg:border-r lg:border-[var(--ds-border-subtle)] lg:pr-3">
          {BUDGET_FILTERS.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-pressed={budgetType === item.key}
              onClick={() => setBudgetType(item.key as "Semua" | "FOLU" | "DIPA")}
              className={`rounded-lg px-2.5 py-1.5 min-h-9 text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                budgetType === item.key
                  ? "bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)] border border-[var(--ds-accent-soft-border)]"
                  : "text-[var(--ds-fg-muted)] hover:bg-[var(--ds-surface-muted)] hover:text-[var(--ds-fg)] border border-transparent"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Status Selector Filter */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
          <Filter className="h-4 w-4 shrink-0 text-[var(--ds-fg-muted)]" />
          {STATUS_FILTERS.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={status === item}
              onClick={() => setStatus(item)}
              className={`rounded-lg px-2.5 py-1.5 min-h-9 text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                status === item
                  ? "bg-[var(--ds-accent-solid)] text-[var(--ds-accent-on-solid)]"
                  : "text-[var(--ds-fg-muted)] hover:bg-[var(--ds-surface-muted)] hover:text-[var(--ds-fg)]"
              }`}
            >
              {item}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between">
        <p className="text-sm text-[var(--ds-fg-muted)]">
          <span className="font-semibold text-[var(--ds-fg)] tabular-nums">
            {records.length}
          </span>{" "}
          SPJ tersimpan di sistem
        </p>
      </div>

      {/* RECORD LIST */}
      {isLoading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-40 rounded-2xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] p-5 shadow-xs animate-pulse"
            />
          ))}
        </div>
      ) : records.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--ds-border-control)] bg-[var(--ds-surface)] py-14 px-6 text-center">
          <FileSpreadsheet className="mx-auto h-10 w-10 text-[var(--ds-fg-muted)]" />
          <p className="mt-3 font-semibold text-sm text-[var(--ds-fg)]">Belum ada data SPJ</p>
          <p className="mt-1 text-xs text-[var(--ds-fg-muted)]">
            SPJ yang dibuat melalui form akan otomatis muncul di daftar ini.
          </p>
          {canWrite && (
            <Button
              asChild
              className="mt-4 h-10 px-4 rounded-lg bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] text-xs font-semibold gap-1.5"
            >
              <Link href="/keuangan/spj/create">
                <Plus className="h-4 w-4" /> Buat SPJ Sekarang
              </Link>
            </Button>
          )}
        </div>
      ) : (
        <div className="grid gap-4">
          {records.map((record) => (
            <article
              key={record.id}
              className="rounded-2xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] p-5 shadow-xs transition-colors hover:border-[var(--ds-accent-soft-border)]"
            >
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className={statusClass[record.status]}>
                      {record.status}
                    </Badge>
                    <Badge
                      variant="outline"
                      className={
                        record.tipe_anggaran === "FOLU"
                          ? "bg-[var(--ds-status-success-bg)] text-[var(--ds-status-success-fg)] border-[var(--ds-status-success-border)] text-xs"
                          : "bg-[var(--ds-status-info-bg)] text-[var(--ds-status-info-fg)] border-[var(--ds-status-info-border)] text-xs"
                      }
                    >
                      {record.tipe_anggaran === "FOLU" ? "FOLU Net Sink" : "DIPA"}
                    </Badge>
                    <span className="text-xs text-[var(--ds-fg-muted)] tabular-nums">
                      ID #{record.id} · Diperbarui {record.updated_at ? new Date(record.updated_at).toLocaleDateString("id-ID") : "-"}
                    </span>
                  </div>

                  <h2 className="text-base font-semibold leading-snug text-[var(--ds-fg)]">
                    {record.nama_kegiatan}
                  </h2>
                  <div className="flex flex-wrap items-center gap-x-3 text-xs text-[var(--ds-fg-muted)] tabular-nums">
                    {record.nomor_spj ? (
                      <span className="font-sans font-semibold text-[var(--ds-accent-fg)]">
                        {record.nomor_spj}
                      </span>
                    ) : null}
                    {record.nomor_spt && (
                      <span>
                        SPT: <span className="font-sans font-medium">{record.nomor_spt}</span>
                      </span>
                    )}
                  </div>
                </div>

                <div className="text-left lg:text-right shrink-0">
                  <p className="text-xs text-[var(--ds-fg-muted)]">Total Anggaran SPJ</p>
                  <p className="mt-0.5 text-lg font-semibold text-[var(--ds-accent-fg)] tabular-nums">
                    {formatRupiah(record.total_anggaran)}
                  </p>
                </div>
              </div>

              <div className="mt-4 grid gap-3 border-t border-[var(--ds-border-subtle)] pt-3 sm:grid-cols-3">
                <div className="flex items-center gap-2 text-xs text-[var(--ds-fg-muted)]">
                  <Users className="h-4 w-4 text-[var(--ds-fg-muted)] shrink-0" />
                  <span>
                    <strong className="text-[var(--ds-fg)] tabular-nums">
                      {record.employee_count} Penerima
                    </strong>
                    <br />
                    rincian dalam rekap
                  </span>
                </div>

                <div className="flex items-center gap-2 text-xs text-[var(--ds-fg-muted)]">
                  <CalendarDays className="h-4 w-4 text-[var(--ds-fg-muted)] shrink-0" />
                  <span>
                    <strong className="text-[var(--ds-fg)] tabular-nums">
                      {formatPeriod(record.tanggal_mulai, record.tanggal_selesai)}
                    </strong>
                    <br />
                    {record.asal || "Samarinda"} → {record.tujuan || "Kab. Kutai Barat"}
                  </span>
                </div>

                <div className="text-xs text-[var(--ds-fg-muted)]">
                  <span>Dibuat Oleh:</span>
                  <br />
                  <strong className="text-[var(--ds-fg)]">
                    {record.creator_name || "Admin"}
                  </strong>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--ds-border-subtle)] pt-3">
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="h-9 rounded-lg border-[var(--ds-accent-soft-border)] bg-[var(--ds-accent-soft)] hover:opacity-90 text-[var(--module-heading)] font-semibold text-xs gap-1.5"
                >
                  <Link href={`/keuangan/spj/${record.id}`}>
                    <Eye className="h-3.5 w-3.5 text-[var(--ds-accent-fg)]" /> Buka &amp; Cetak Dokumen
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>

                {canWrite && record.status === "Draft" && (
                  <Button
                    asChild
                    variant="outline"
                    size="sm"
                    className="h-9 rounded-lg border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-muted)] text-[var(--ds-fg)] font-medium text-xs gap-1.5"
                  >
                    <Link href={`/keuangan/spj/${record.id}/edit`}>
                      <Pencil className="h-3.5 w-3.5 text-[var(--ds-fg-muted)]" /> Edit Draft
                    </Link>
                  </Button>
                )}

                {canWrite && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-9 rounded-lg text-[var(--ds-status-danger-fg)] hover:bg-[var(--ds-status-danger-bg)] text-xs gap-1.5"
                    onClick={() => handleDelete(record.id, record.nomor_spj)}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Hapus
                  </Button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
