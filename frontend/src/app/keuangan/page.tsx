"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  ClipboardCheck,
  FileCheck2,
  FilePlus2,
  FileSpreadsheet,
  Landmark,
  ReceiptText,
  UsersRound,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/page-header";
import api from "@/lib/api";
import { formatRupiah, statusClass } from "@/app/keuangan/_components/finance-data";
import { BackendSpjRecord } from "@/app/keuangan/spj/page";

const toneClasses: Record<string, string> = {
  bronze:
    "bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)] border border-[var(--ds-accent-soft-border)]",
  neutral:
    "bg-[var(--ds-status-neutral-bg)] text-[var(--ds-status-neutral-fg)] border border-[var(--ds-status-neutral-border)]",
  info:
    "bg-[var(--ds-status-info-bg)] text-[var(--ds-status-info-fg)] border border-[var(--ds-status-info-border)]",
  success:
    "bg-[var(--ds-status-success-bg)] text-[var(--ds-status-success-fg)] border border-[var(--ds-status-success-border)]",
};

export default function KeuanganDashboardPage() {
  const [records, setRecords] = useState<BackendSpjRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    api
      .get("/api/keuangan/spj", { params: { per_page: 5 } })
      .then((res) => setRecords(res.data?.data || []))
      .catch(() => setRecords([]))
      .finally(() => setIsLoading(false));
  }, []);

  const totalCount = records.length;
  const draftCount = records.filter((r) => r.status === "Draft").length;
  const processCount = records.filter((r) => r.status === "Diajukan" || r.status === "Diproses").length;
  const approvedCount = records.filter((r) => r.status === "Disetujui" || r.status === "Selesai").length;

  const stats = [
    { label: "Total SPJ", value: String(totalCount), detail: "Tersimpan di sistem", icon: ReceiptText, tone: "bronze" },
    { label: "Draft", value: String(draftCount), detail: "Perlu dilanjutkan", icon: FilePlus2, tone: "neutral" },
    { label: "Dalam proses", value: String(processCount), detail: "Menunggu persetujuan", icon: ClipboardCheck, tone: "info" },
    { label: "Disetujui", value: String(approvedCount), detail: "Selesai verifikasi", icon: FileCheck2, tone: "success" },
  ];

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <PageHeader
        title="Dashboard Keuangan"
        description="Pantau pengajuan, susun dokumen pembayaran, dan siapkan paket SPJ yang mengikuti format workbook resmi."
        actions={
          <>
            <Button
              asChild
              variant="outline"
              className="h-10 px-4 rounded-lg text-xs font-semibold border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-muted)] text-[var(--ds-fg)] gap-2"
            >
              <Link href="/keuangan/visum">
                <FileSpreadsheet className="h-4 w-4 text-[var(--ds-accent-fg)]" />
                Cetak Lembar Visum
              </Link>
            </Button>
            <Button
              asChild
              variant="outline"
              className="h-10 px-4 rounded-lg text-xs font-semibold border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-muted)] text-[var(--ds-fg)] gap-1.5"
            >
              <Link href="/keuangan/spj">
                Lihat Daftar SPJ
                <ArrowUpRight className="h-4 w-4 text-[var(--ds-fg-muted)]" />
              </Link>
            </Button>
            <Button
              asChild
              className="h-10 px-4 rounded-lg text-xs font-semibold bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] gap-2"
            >
              <Link href="/keuangan/spj/create">
                <FilePlus2 className="h-4 w-4" />
                Buat SPJ
              </Link>
            </Button>
          </>
        }
      />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div
              key={stat.label}
              className="rounded-2xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] p-5 shadow-xs"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-[var(--ds-fg-muted)]">{stat.label}</p>
                  <p className="mt-2 text-2xl font-semibold tracking-tight text-[var(--ds-fg)] tabular-nums">
                    {stat.value}
                  </p>
                </div>
                <div className={`rounded-xl p-2.5 ${toneClasses[stat.tone]}`}>
                  <Icon className="h-5 w-5" />
                </div>
              </div>
              <p className="mt-3 text-xs text-[var(--ds-fg-muted)]">{stat.detail}</p>
            </div>
          );
        })}
      </section>

      <section className="grid gap-5 xl:grid-cols-[1.35fr_0.65fr] items-start">
        <div className="rounded-2xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] shadow-xs overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--ds-border-subtle)] px-5 py-4">
            <div>
              <h2 className="text-base font-semibold text-[var(--ds-fg)]">SPJ Terbaru</h2>
              <p className="mt-0.5 text-xs text-[var(--ds-fg-muted)]">Aktivitas terbaru di modul Keuangan</p>
            </div>
            <Link
              href="/keuangan/spj"
              className="text-xs font-semibold text-[var(--ds-accent-fg)] hover:underline"
            >
              Lihat semua
            </Link>
          </div>
          <div className="divide-y divide-[var(--ds-border-subtle)]">
            {isLoading ? (
              <div className="p-5 text-center text-xs text-[var(--ds-fg-muted)]">Memuat data...</div>
            ) : records.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--ds-fg-muted)]">
                Belum ada SPJ tersimpan di database.
              </div>
            ) : (
              records.map((record) => (
                <Link
                  key={record.id}
                  href={`/keuangan/spj/${record.id}`}
                  className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between hover:bg-[var(--ds-surface-muted)] transition-colors"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[var(--ds-fg)]">{record.nama_kegiatan}</p>
                    <p className="mt-1 truncate text-xs text-[var(--ds-fg-muted)] tabular-nums">
                      {record.nomor_spj || "Draft SPJ"} · {record.creator_name || "Pegawai"}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="text-xs font-sans font-semibold text-[var(--ds-fg-secondary)] tabular-nums">
                      {formatRupiah(record.total_anggaran)}
                    </span>
                    <Badge variant="outline" className={statusClass[record.status]}>
                      {record.status}
                    </Badge>
                  </div>
                </Link>
              ))
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] p-5 shadow-xs">
          <div className="mb-4 flex items-center gap-3">
            <div className="rounded-xl p-2.5 bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)] border border-[var(--ds-accent-soft-border)]">
              <Landmark className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[var(--ds-fg)]">Alur Dokumen</h2>
              <p className="text-xs text-[var(--ds-fg-muted)]">Satu paket sampai akhir</p>
            </div>
          </div>
          <div className="space-y-3.5">
            {[
              ["01", "SPT Panduan", "Pilih dari SPT atau isi nomor manual"],
              ["02", "Pegawai & penerima", "Bisa lebih dari satu pegawai"],
              ["03", "Rincian pembayaran", "Pegawai atau pihak ketiga"],
              ["04", "Paket dokumen", "SPTJB, SPB, Kuitansi, Rinba, SPD"],
            ].map(([number, title, detail]) => (
              <div key={number} className="flex gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--ds-surface-muted)] border border-[var(--ds-border-subtle)] text-xs font-semibold text-[var(--ds-fg-secondary)] tabular-nums">
                  {number}
                </span>
                <div>
                  <p className="text-sm font-semibold text-[var(--ds-fg)]">{title}</p>
                  <p className="mt-0.5 text-xs leading-5 text-[var(--ds-fg-muted)]">{detail}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-5 rounded-xl border border-[var(--ds-accent-soft-border)] bg-[var(--ds-accent-soft)] p-3.5 text-xs leading-5 text-[var(--module-heading)]">
            <UsersRound className="mb-1.5 h-4 w-4 text-[var(--ds-accent-fg)]" />
            Semua pegawai dapat melihat daftar SPJ. Edit dan hapus dibatasi untuk admin dan superadmin.
          </div>
        </div>
      </section>
    </div>
  );
}
