"use client";

import { use } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Mail,
  Phone,
  ShieldCheck,
  User,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/page-header";
import { EksternalStatusBadge } from "../../_components/EksternalStatusBadge";

interface EksternalReport {
  id: string;
  nama_pelapor: string;
  instansi: string | null;
  email: string | null;
  no_hp: string | null;
  judul_laporan: string;
  deskripsi: string | null;
  file_path: string | null;
  status: "Menunggu Tinjauan" | "Diterima" | "Ditolak" | string;
  created_at: string;
  updated_at: string;
}

export default function DeReportingEksternalDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const queryClient = useQueryClient();

  const { data: report, isLoading, isError } = useQuery<EksternalReport>({
    queryKey: ["dr-eksternal-detail", id],
    queryFn: async () => {
      const res = await api.get(`/dereporting/eksternals/${id}`);
      return res.data.data;
    },
  });

  const statusMutation = useMutation({
    mutationFn: async (newStatus: string) => {
      await api.put(`/dereporting/eksternals/${id}/status`, { status: newStatus });
    },
    onSuccess: (_, newStatus) => {
      toast.success(`Status laporan berhasil diubah menjadi: ${newStatus}`);
      queryClient.invalidateQueries({ queryKey: ["dr-eksternal-detail", id] });
      queryClient.invalidateQueries({ queryKey: ["dr-eksternals"] });
      queryClient.invalidateQueries({ queryKey: ["dr-dashboard-stats"] });
    },
    onError: () => {
      toast.error("Gagal mengubah status laporan.");
    },
  });

  const handleDownload = async () => {
    if (!report) return;
    try {
      const res = await api.get(`/dereporting/eksternals/${id}/download`, {
        responseType: "blob",
      });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `${report.judul_laporan}_Bukti_Eksternal`);
      document.body.appendChild(link);
      link.click();
      link.parentNode?.removeChild(link);
      window.URL.revokeObjectURL(url);
      toast.success("Berkas bukti berhasil diunduh.");
    } catch {
      toast.error(
        "Gagal mengunduh berkas. Pastikan file tersedia di storage."
      );
    }
  };

  if (isLoading) {
    return (
      <div className="w-full p-8 flex flex-col items-center justify-center min-h-[400px] font-sans">
        <Loader2 className="w-8 h-8 animate-spin text-[var(--ds-accent-fg)] mb-3" />
        <p className="text-xs font-medium text-[var(--ds-fg-muted)]">
          Memuat rincian laporan...
        </p>
      </div>
    );
  }

  if (isError || !report) {
    return (
      <div className="w-full p-8 text-center space-y-4 font-sans">
        <p className="text-[var(--ds-fg-muted)] text-sm">
          Laporan tidak ditemukan atau telah dihapus.
        </p>
        <Link
          href="/dereporting/eksternal"
          className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--ds-accent-fg)] hover:underline"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Kembali ke Daftar
        </Link>
      </div>
    );
  }

  const receivedLabel = `Diterima pada ${new Date(report.created_at).toLocaleDateString(
    "id-ID",
    { day: "numeric", month: "long", year: "numeric" }
  )} pukul ${new Date(report.created_at).toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  })} WITA`;

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <div>
        <Link
          href="/dereporting/eksternal"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ds-fg-secondary)] hover:text-[var(--ds-accent-fg)] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Kembali ke Daftar Laporan Publik
        </Link>
      </div>

      <PageHeader
        title={report.judul_laporan}
        description={receivedLabel}
        actions={<EksternalStatusBadge status={report.status} />}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="space-y-5 lg:col-span-1">
          <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-5 shadow-xs space-y-4">
            <h2 className="text-xs font-semibold uppercase text-[var(--ds-fg-muted)] tracking-wider flex items-center gap-2">
              <User className="w-4 h-4 text-[var(--ds-accent-fg)]" aria-hidden="true" />
              Identitas Pelapor
            </h2>

            <div className="space-y-3 text-xs">
              <div>
                <span className="text-[var(--ds-fg-muted)] block text-[11px] font-semibold uppercase">
                  Nama
                </span>
                <p className="font-semibold text-[var(--ds-fg)] text-sm mt-0.5">
                  {report.nama_pelapor}
                </p>
              </div>

              <div>
                <span className="text-[var(--ds-fg-muted)] block text-[11px] font-semibold uppercase">
                  Instansi / Lembaga
                </span>
                <p className="font-medium text-[var(--ds-fg-secondary)] mt-0.5 flex items-center gap-1.5">
                  <Building2
                    className="w-3.5 h-3.5 text-[var(--ds-fg-muted)] shrink-0"
                    aria-hidden="true"
                  />
                  {report.instansi || "Masyarakat Umum"}
                </p>
              </div>

              <div>
                <span className="text-[var(--ds-fg-muted)] block text-[11px] font-semibold uppercase">
                  Nomor Telepon / WhatsApp
                </span>
                <p className="font-medium text-[var(--ds-fg-secondary)] mt-0.5 flex items-center gap-1.5 tabular-nums">
                  <Phone
                    className="w-3.5 h-3.5 text-[var(--ds-fg-muted)] shrink-0"
                    aria-hidden="true"
                  />
                  {report.no_hp || "-"}
                </p>
              </div>

              <div>
                <span className="text-[var(--ds-fg-muted)] block text-[11px] font-semibold uppercase">
                  Email
                </span>
                <p className="font-medium text-[var(--ds-fg-secondary)] mt-0.5 flex items-center gap-1.5 break-all">
                  <Mail
                    className="w-3.5 h-3.5 text-[var(--ds-fg-muted)] shrink-0"
                    aria-hidden="true"
                  />
                  {report.email || "-"}
                </p>
              </div>
            </div>
          </div>

          <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-5 shadow-xs space-y-4">
            <h2 className="text-xs font-semibold uppercase text-[var(--ds-fg-muted)] tracking-wider flex items-center gap-2">
              <ShieldCheck
                className="w-4 h-4 text-[var(--ds-accent-fg)]"
                aria-hidden="true"
              />
              Tindakan Verifikasi
            </h2>

            <p className="text-xs text-[var(--ds-fg-muted)]">
              Perbarui status verifikasi pengaduan ini untuk rekapitulasi data.
            </p>

            <div className="space-y-2 pt-1">
              <Button
                type="button"
                disabled={statusMutation.isPending || report.status === "Diterima"}
                onClick={() => statusMutation.mutate("Diterima")}
                className="w-full min-h-10 bg-[#287A50] hover:bg-[#216643] text-white dark:bg-[#6EE7B7] dark:hover:bg-[#A7F3C4] dark:text-[#0F1411] rounded-xl text-xs font-semibold gap-2 justify-center"
              >
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                Tandai Diterima
              </Button>

              <Button
                type="button"
                variant="outline"
                disabled={statusMutation.isPending || report.status === "Ditolak"}
                onClick={() => statusMutation.mutate("Ditolak")}
                className="w-full min-h-10 text-[var(--ds-status-danger-fg)] border-[var(--ds-status-danger-border)] hover:bg-[var(--ds-status-danger-bg)] rounded-xl text-xs font-semibold gap-2 justify-center"
              >
                <XCircle className="w-4 h-4" aria-hidden="true" />
                Tandai Ditolak
              </Button>

              {report.status !== "Menunggu Tinjauan" && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={statusMutation.isPending}
                  onClick={() => statusMutation.mutate("Menunggu Tinjauan")}
                  className="w-full min-h-9 text-[var(--ds-fg-secondary)] hover:text-[var(--ds-fg)] text-xs rounded-xl font-medium"
                >
                  Kembalikan ke Menunggu Tinjauan
                </Button>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-5 lg:col-span-2">
          <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-6 shadow-xs space-y-3">
            <h2 className="text-xs font-semibold uppercase text-[var(--ds-fg-muted)] tracking-wider flex items-center gap-2">
              <FileText
                className="w-4 h-4 text-[var(--ds-accent-fg)]"
                aria-hidden="true"
              />
              Deskripsi & Kronologi Kasus
            </h2>

            <div className="bg-[var(--ds-surface-muted)]/60 border border-[var(--ds-border-subtle)] rounded-xl p-4 text-sm text-[var(--ds-fg)] leading-relaxed whitespace-pre-line">
              {report.deskripsi ||
                "Tidak ada deskripsi rinci yang disertakan oleh pelapor."}
            </div>
          </div>

          <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-6 shadow-xs space-y-4">
            <h2 className="text-xs font-semibold uppercase text-[var(--ds-fg-muted)] tracking-wider flex items-center gap-2">
              <FileSpreadsheet
                className="w-4 h-4 text-[var(--ds-accent-fg)]"
                aria-hidden="true"
              />
              Berkas Bukti Lampiran
            </h2>

            {report.file_path ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-muted)]/60">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-lg bg-[var(--ds-accent-soft)] border border-[var(--ds-accent-soft-border)] text-[var(--ds-accent-fg)] flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--ds-fg)] truncate">
                      {report.judul_laporan}_Bukti
                    </p>
                    <p className="text-[11px] text-[var(--ds-fg-muted)] mt-0.5">
                      Tersimpan aman di brankas privat RustFS
                    </p>
                  </div>
                </div>

                <Button
                  type="button"
                  onClick={handleDownload}
                  className="min-h-10 px-4 bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] rounded-xl text-xs font-semibold gap-2 shrink-0"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                  Unduh Berkas
                </Button>
              </div>
            ) : (
              <p className="text-xs text-[var(--ds-fg-muted)] italic">
                Pelapor tidak menyertakan berkas bukti lampiran.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
