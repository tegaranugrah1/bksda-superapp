"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
  RefreshCw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/page-header";
import { toast } from "sonner";
import api from "@/lib/api";
import {
  DOCUMENT_LABELS,
  DOCUMENT_LABELS_DIPA,
  formatRupiah,
  statusClass,
  SpjStatus,
} from "@/app/keuangan/_components/finance-data";
import { DocumentTemplates } from "@/app/keuangan/_components/DocumentTemplates";
import { Official, RecipientRow } from "@/app/keuangan/_components/templates/shared";

interface SpjDetailData {
  id: number;
  nomor_spj: string;
  tipe_anggaran: "FOLU" | "DIPA";
  nama_kegiatan: string;
  nomor_spt?: string;
  surat_tugas_id?: string;
  sumber_dana?: string;
  kode_awp?: string;
  satuan_kerja?: string;
  asal?: string;
  tujuan?: string;
  tanggal_mulai?: string;
  tanggal_selesai?: string;
  pejabat_ppk?: Official;
  pejabat_pdo?: Official;
  pejabat_verifikator?: Official;
  pejabat_kasubbag?: Official;
  recipients?: RecipientRow[];
  total_anggaran: number;
  employee_count: number;
  status: SpjStatus;
  creator_name?: string;
  created_at: string;
  updated_at: string;
}

export default function SpjDetailPage() {
  const params = useParams();
  const id = params?.id as string;

  const [spj, setSpj] = useState<SpjDetailData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedDocument, setSelectedDocument] = useState("sptjb");

  const fetchDetail = useCallback(async () => {
    if (!id) return;
    setIsLoading(true);
    try {
      const res = await api.get(`/api/keuangan/spj/${id}`);
      const data: SpjDetailData = res.data?.data || null;
      setSpj(data);
      if (data) {
        setSelectedDocument(data.tipe_anggaran === "DIPA" ? "spby-dipa" : "sptjb");
      }
    } catch (err: unknown) {
      console.error("Gagal memuat detail SPJ:", err);
      toast.error("Gagal memuat detail data SPJ dari server.");
    } finally {
      setIsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchDetail();
  }, [fetchDetail]);

  const isDipa = spj?.tipe_anggaran === "DIPA";
  const documentLabels = isDipa ? DOCUMENT_LABELS_DIPA : DOCUMENT_LABELS;

  const previewRecipients = useMemo(() => {
    if (!spj?.recipients) return [];
    return spj.recipients.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      evidence: r.evidenceNo
        ? `${r.evidenceNo}${r.evidenceSuffix || ""}`
        : `          ${r.evidenceSuffix || (isDipa ? "/K.18-TU/KEU/01/2026" : "/K.18/FOLU.NC-23/08/2026")}`,
      amount: r.amount,
      rinba: r.rinba,
      dipa: r.dipa,
      bankName: r.bankName,
      accountNo: r.accountNo,
      accountHolder: r.accountHolder,
      nip: r.nip,
      rank: r.rank,
      position: r.position,
      satuanKerja: r.satuanKerja,
      mengetahui: r.mengetahui
        ? {
            name: r.mengetahui.name,
            nik: r.mengetahui.nik,
            position: r.mengetahui.position || "Pejabat Pengawas",
          }
        : undefined,
    }));
  }, [spj, isDipa]);

  const documentCounts = useMemo(() => {
    const recCount = spj?.recipients?.length || 0;
    return documentLabels.map((document) => ({
      ...document,
      count: ["rinba", "spd", "spb", "kuitansi", "rinba-dipa", "spd-dipa"].includes(document.key) ? recCount : 1,
    }));
  }, [documentLabels, spj?.recipients?.length]);

  const selectedDocumentLabel =
    documentLabels.find((document) => document.key === selectedDocument)?.label || (isDipa ? "SPBy" : "SPTJB / Rekap");

  const printDocument = () => {
    window.print();
  };

  if (isLoading) {
    return (
      <div className="flex h-[70vh] flex-col items-center justify-center p-8 text-center text-[var(--ds-fg-muted)]">
        <Loader2 className="h-8 w-8 animate-spin text-[var(--ds-accent-fg)] mb-3" />
        <p className="font-semibold text-sm">Memuat Dokumen SPJ...</p>
      </div>
    );
  }

  if (!spj) {
    return (
      <div className="p-6">
        <div className="mx-auto max-w-md rounded-2xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] p-8 text-center shadow-xs">
          <FileText className="mx-auto h-12 w-12 text-[var(--ds-fg-muted)]" />
          <h2 className="mt-4 text-lg font-semibold text-[var(--ds-fg)]">SPJ Tidak Ditemukan</h2>
          <p className="mt-1 text-xs text-[var(--ds-fg-muted)] tabular-nums">
            Data SPJ dengan ID #{id} tidak ada atau telah dihapus.
          </p>
          <Button
            asChild
            className="mt-5 h-10 px-4 rounded-lg bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] text-xs font-semibold"
          >
            <Link href="/keuangan/spj">Kembali ke Daftar SPJ</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans print:p-0">
      <PageHeader
        className="print:hidden"
        title={spj.nama_kegiatan}
        description={
          <span className="inline-flex flex-wrap items-center gap-2 tabular-nums">
            {spj.nomor_spj && <span>{spj.nomor_spj}</span>}
            <Badge variant="outline" className={statusClass[spj.status]}>
              {spj.status}
            </Badge>
            <Badge
              variant="outline"
              className={
                spj.tipe_anggaran === "FOLU"
                  ? "bg-[var(--ds-status-success-bg)] text-[var(--ds-status-success-fg)] border-[var(--ds-status-success-border)] text-xs"
                  : "bg-[var(--ds-status-info-bg)] text-[var(--ds-status-info-fg)] border-[var(--ds-status-info-border)] text-xs"
              }
            >
              {spj.tipe_anggaran === "FOLU" ? "FOLU Net Sink" : "DIPA"}
            </Badge>
          </span>
        }
        actions={
          <>
            <Button
              asChild
              variant="outline"
              className="h-10 px-3 rounded-lg border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-muted)] text-xs font-semibold gap-1.5"
            >
              <Link href="/keuangan/spj">
                <ArrowLeft className="h-4 w-4" />
                Kembali
              </Link>
            </Button>
            <Button
              variant="outline"
              size="icon"
              onClick={fetchDetail}
              title="Segarkan data"
              aria-label="Segarkan detail SPJ"
              className="h-10 w-10 rounded-lg border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-muted)]"
            >
              <RefreshCw className="h-4 w-4" />
            </Button>
            <Button
              className="h-10 px-4 rounded-lg bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] font-semibold text-xs gap-1.5"
              onClick={printDocument}
            >
              <Printer className="h-4 w-4" /> Print {selectedDocumentLabel}
            </Button>
          </>
        }
      />

      {/* SUMMARY STATS BANNER */}
      <div className="grid gap-4 rounded-2xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] p-5 shadow-xs sm:grid-cols-2 lg:grid-cols-4 print:hidden">
        <div>
          <p className="text-xs font-semibold text-[var(--ds-fg-muted)]">Total Anggaran</p>
          <p className="mt-1 text-lg font-semibold text-[var(--ds-accent-fg)] tabular-nums">
            {formatRupiah(spj.total_anggaran)}
          </p>
        </div>
        <div>
          <p className="text-xs font-semibold text-[var(--ds-fg-muted)]">Jumlah Penerima</p>
          <p className="mt-1 text-sm font-semibold text-[var(--ds-fg)] tabular-nums">
            {spj.employee_count} Personil / Penerima
          </p>
        </div>
        <div>
          <p className="text-xs font-semibold text-[var(--ds-fg-muted)]">Rute Perjalanan</p>
          <p className="mt-1 text-sm font-semibold text-[var(--ds-fg)]">
            {spj.asal || "Samarinda"} → {spj.tujuan || "Kab. Kutai Barat"}
          </p>
        </div>
        <div>
          <p className="text-xs font-semibold text-[var(--ds-fg-muted)]">SPT Panduan</p>
          <p className="mt-1 font-sans text-xs font-semibold text-[var(--ds-fg)] truncate tabular-nums">
            {spj.nomor_spt || "-"}
          </p>
        </div>
      </div>

      {/* 6 DOKUMEN SELECTOR CARDS */}
      <div className="print:hidden space-y-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--ds-fg)]">Pilih Dokumen untuk Dicetak</h2>
          <p className="text-xs text-[var(--ds-fg-muted)]">
            Klik jenis dokumen untuk melihat pratinjau layout sebelum dicetak ke format A4.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {documentCounts.map((document) => (
            <button
              key={document.key}
              type="button"
              onClick={() => setSelectedDocument(document.key)}
              className={`rounded-2xl border p-4 text-left transition-colors cursor-pointer ${
                selectedDocument === document.key
                  ? "border-[var(--ds-accent-soft-border)] bg-[var(--ds-accent-soft)] shadow-xs"
                  : "border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:border-[var(--ds-accent-soft-border)] hover:bg-[var(--ds-surface-muted)]"
              }`}
            >
              <div className="flex items-center justify-between">
                <FileSpreadsheet
                  className={`h-5 w-5 ${
                    selectedDocument === document.key ? "text-[var(--ds-accent-fg)]" : "text-[var(--ds-fg-muted)]"
                  }`}
                />
                <Badge variant="outline" className="tabular-nums border-[var(--ds-border-subtle)] text-[var(--ds-fg-secondary)]">
                  {document.count} output
                </Badge>
              </div>
              <p className="mt-3 text-sm font-semibold text-[var(--ds-fg)]">{document.label}</p>
              <p className="mt-1 text-xs leading-5 text-[var(--ds-fg-muted)]">{document.description}</p>
            </button>
          ))}
        </div>
      </div>

      {/* LIVE DOCUMENT PREVIEW */}
      <DocumentTemplates
        selectedDocument={selectedDocument}
        recipients={previewRecipients}
        activity={{
          awpCode: spj.kode_awp || (isDipa ? "524111" : "C.1.1.2.01"),
          name: spj.nama_kegiatan,
        }}
        travel={{
          origin: spj.asal || "Samarinda",
          destination: spj.tujuan || "Kabupaten Kutai Barat",
          startDate: spj.tanggal_mulai || "2026-07-10",
          endDate: spj.tanggal_selesai || "2026-07-17",
        }}
        sptNumber={spj.nomor_spt || spj.nomor_spj}
        ppk={spj.pejabat_ppk || { name: isDipa ? "RUSMANTO, S.Hut" : "Ahmad Hidayat, S.PKP., M.Ling", nik: isDipa ? "19810907 200012 1 004" : "19820301 200012 1 001", position: "Pejabat Pembuat Komitmen" }}
        pdo={spj.pejabat_pdo || { name: isDipa ? "SOERENDENG, SE" : "Dilemma Ferti Hidayah, S.E.", nik: isDipa ? "19790721 200701 2 001" : "19870130 201012 2 005", position: isDipa ? "Bendahara Pengeluaran" : "Pemegang Dana Operasional" }}
        verifikator={spj.pejabat_verifikator || { name: "Sukma Mawarni, S.E.", nik: "19930425 202421 2 053", position: "Verifikator Keuangan" }}
        total={spj.total_anggaran}
        tipeAnggaran={spj.tipe_anggaran || "FOLU"}
      />
    </div>
  );
}
