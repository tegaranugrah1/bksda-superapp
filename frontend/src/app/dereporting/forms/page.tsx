"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import QRCode from "react-qr-code";
import {
  Check,
  ClipboardList,
  Clock,
  Copy,
  CopyPlus,
  Download,
  Edit3,
  ExternalLink,
  HardDrive,
  Loader2,
  Plus,
  QrCode,
  Search,
  Send,
  Share2,
  TableProperties,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageHeader } from "@/components/layout/page-header";
import { useDebounce } from "@/hooks/use-debounce";

interface DynamicFormItem {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  is_active: boolean;
  responses_count: number;
  created_at: string;
  drive_folder_id?: number | null;
  owning_unit_id?: number | null;
  is_global_form?: boolean;
  drive_folder?: { id: number; unit_id: number | null } | null;
  closed_at?: string | null;
  closed_message?: string | null;
}

export default function DeReportingFormsListPage() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearch = useDebounce(searchTerm, 400);

  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newSlug, setNewSlug] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newClosedAt, setNewClosedAt] = useState("");
  const [newClosedMessage, setNewClosedMessage] = useState("");

  const [duplicateForm, setDuplicateForm] = useState<DynamicFormItem | null>(
    null
  );
  const [duplicateTitle, setDuplicateTitle] = useState("");
  const [shareForm, setShareForm] = useState<DynamicFormItem | null>(null);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);

  const { data: response, isLoading } = useQuery<{ data: DynamicFormItem[] }>({
    queryKey: ["dr-dynamic-forms", debouncedSearch],
    queryFn: async () => {
      const res = await api.get("/dereporting/forms", {
        params: { search: debouncedSearch || undefined, paginate: "false" },
      });
      return res.data;
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post("/dereporting/forms", {
        title: newTitle,
        slug: newSlug || undefined,
        description: newDesc || undefined,
        closed_at: newClosedAt || undefined,
        closed_message: newClosedMessage || undefined,
      });
      return res.data.data;
    },
    onSuccess: (form) => {
      toast.success("Formulir berhasil dibuat!");
      setCreateOpen(false);
      setNewTitle("");
      setNewSlug("");
      setNewDesc("");
      setNewClosedAt("");
      setNewClosedMessage("");
      queryClient.invalidateQueries({ queryKey: ["dr-dynamic-forms"] });
      router.push(`/dereporting/forms/${form.id}/builder`);
    },
    onError: (err: unknown) => {
      const error = err as { response?: { data?: { message?: string } } };
      toast.error(error.response?.data?.message || "Gagal membuat formulir.");
    },
  });

  const duplicateMutation = useMutation({
    mutationFn: async () => {
      if (!duplicateForm) return;
      const res = await api.post(
        `/dereporting/forms/${duplicateForm.id}/duplicate`,
        { title: duplicateTitle }
      );
      return res.data.data;
    },
    onSuccess: (newForm) => {
      const id = newForm.id;
      setDuplicateForm(null);
      queryClient.invalidateQueries({ queryKey: ["dr-dynamic-forms"] });
      toast.success(
        `Formulir "${newForm.title}" berhasil diduplikasi (Status: Non-aktif).`,
        {
          action: {
            label: "Buka Editor",
            onClick: () => router.push(`/dereporting/forms/${id}/builder`),
          },
        }
      );
    },
    onError: (err: unknown) => {
      const error = err as { response?: { data?: { message?: string } } };
      toast.error(
        error.response?.data?.message || "Gagal menduplikasi formulir."
      );
    },
  });

  const toggleActiveMutation = useMutation({
    mutationFn: async ({
      id,
      is_active,
    }: {
      id: string;
      is_active: boolean;
    }) => {
      await api.put(`/dereporting/forms/${id}`, { is_active });
    },
    onSuccess: (_, vars) => {
      toast.success(vars.is_active ? "Formulir diaktifkan." : "Formulir ditutup.");
      queryClient.invalidateQueries({ queryKey: ["dr-dynamic-forms"] });
    },
    onError: () => {
      toast.error("Gagal mengubah status formulir.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/dereporting/forms/${id}`);
    },
    onSuccess: () => {
      toast.success("Formulir berhasil diarsipkan.");
      queryClient.invalidateQueries({ queryKey: ["dr-dynamic-forms"] });
    },
    onError: () => {
      toast.error("Gagal mengarsipkan formulir.");
    },
  });

  const handleCopyLink = (slug: string) => {
    const url = `${window.location.origin}/lapor/${slug}`;
    navigator.clipboard.writeText(url);
    setCopiedSlug(slug);
    toast.success("Tautan formulir disalin ke clipboard!");
    setTimeout(() => setCopiedSlug(null), 2000);
  };

  const handleDownloadQr = () => {
    const svg = document.getElementById("qr-code-svg");
    if (!svg) return;
    const svgData = new XMLSerializer().serializeToString(svg);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const img = new Image();
    img.onload = () => {
      canvas.width = 300;
      canvas.height = 300;
      if (ctx) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, 300, 300);
        ctx.drawImage(img, 10, 10, 280, 280);
        const a = document.createElement("a");
        a.download = `qrcode_${shareForm?.slug || "form"}.png`;
        a.href = canvas.toDataURL("image/png");
        a.click();
        toast.success("Gambar QR Code berhasil diunduh!");
      }
    };
    img.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svgData)))}`;
  };

  const handleShareWhatsApp = (slug: string, title: string) => {
    const url = `${window.location.origin}/lapor/${slug}`;
    const text = encodeURIComponent(
      `Halo, mohon kesediaannya untuk mengisi formulir BKSDA Kalimantan Timur:\n*${title}*\n\nBuka tautan:\n${url}`
    );
    window.open(
      `https://api.whatsapp.com/send?text=${text}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  const forms = response?.data || [];
  const shareUrl =
    shareForm && typeof window !== "undefined"
      ? `${window.location.origin}/lapor/${shareForm.slug}`
      : "";

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <PageHeader
        title="Form Builder"
        description="Rancang dan kelola formulir pelaporan eksternal modular untuk masyarakat dan mitra."
        actions={
          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--ds-fg-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Cari formulir"
                placeholder="Cari formulir..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full h-10 pl-9 pr-3.5 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-xl text-xs text-[var(--ds-fg)] placeholder:text-[var(--ds-fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)] transition-colors"
              />
            </div>

            <Button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="min-h-10 px-4 bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] rounded-xl text-xs font-semibold gap-2 shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Buat Formulir
            </Button>
          </div>
        }
      />

      {isLoading ? (
        <div className="p-16 flex flex-col items-center justify-center bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl shadow-xs">
          <Loader2 className="w-7 h-7 animate-spin text-[var(--ds-accent-fg)] mb-2.5" />
          <p className="text-xs font-medium text-[var(--ds-fg-muted)]">
            Memuat daftar formulir...
          </p>
        </div>
      ) : forms.length === 0 ? (
        <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-12 text-center space-y-4 shadow-xs">
          <ClipboardList
            className="w-11 h-11 text-[var(--ds-fg-muted)] opacity-45 mx-auto"
            aria-hidden="true"
          />
          <div>
            <h2 className="font-semibold text-[var(--ds-fg)] text-base">
              Belum Ada Formulir Dinamis
            </h2>
            <p className="text-xs text-[var(--ds-fg-muted)] mt-1 max-w-sm mx-auto">
              Buat formulir survei publik pertama Anda untuk mengumpulkan
              laporan masyarakat atau kegiatan mitra.
            </p>
          </div>
          <Button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="min-h-10 px-4 bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] rounded-xl text-xs font-semibold gap-2"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Buat Formulir Sekarang
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {forms.map((form) => (
            <div
              key={form.id}
              className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] hover:border-[var(--module-primary)]/45 rounded-2xl p-5 shadow-xs transition-colors flex flex-col justify-between space-y-4"
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-semibold text-base text-[var(--ds-fg)] line-clamp-2 leading-snug">
                    {form.title}
                  </h2>

                  <button
                    type="button"
                    title={
                      form.is_active
                        ? "Klik untuk menutup form"
                        : "Klik untuk mengaktifkan form"
                    }
                    onClick={() =>
                      toggleActiveMutation.mutate({
                        id: form.id,
                        is_active: !form.is_active,
                      })
                    }
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition-colors shrink-0 ${
                      form.is_active
                        ? "bg-[var(--ds-status-success-bg)] text-[var(--ds-status-success-fg)] border-[var(--ds-status-success-border)]"
                        : "bg-[var(--ds-status-neutral-bg)] text-[var(--ds-status-neutral-fg)] border-[var(--ds-status-neutral-border)]"
                    }`}
                  >
                    {form.is_active ? "Aktif" : "Ditutup"}
                  </button>
                </div>

                <p className="text-xs text-[var(--ds-fg-muted)] line-clamp-2">
                  {form.description || "Tanpa deskripsi formulir."}
                </p>

                {form.closed_at && (
                  <div className="flex items-center gap-1.5 text-[11px] bg-[var(--ds-status-warning-bg)] text-[var(--ds-status-warning-fg)] border border-[var(--ds-status-warning-border)] px-2.5 py-1 rounded-lg font-medium tabular-nums">
                    <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      Jadwal Tutup:{" "}
                      {new Date(form.closed_at).toLocaleString("id-ID", {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                    </span>
                  </div>
                )}

                <div className="flex items-center gap-1.5 pt-1 text-xs font-mono text-[var(--ds-fg-secondary)] bg-[var(--ds-surface-muted)]/60 p-2 rounded-xl border border-[var(--ds-border-subtle)]">
                  <span className="truncate flex-1">/lapor/{form.slug}</span>
                  <button
                    type="button"
                    onClick={() => handleCopyLink(form.slug)}
                    aria-label={`Salin tautan publik ${form.title}`}
                    title="Salin Tautan Publik"
                    className="inline-flex items-center justify-center min-h-8 min-w-8 rounded-lg hover:bg-[var(--ds-surface)] hover:text-[var(--ds-accent-fg)] text-[var(--ds-fg-muted)] transition-colors"
                  >
                    {copiedSlug === form.slug ? (
                      <Check
                        className="w-3.5 h-3.5 text-[var(--ds-status-success-fg)]"
                        aria-hidden="true"
                      />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                  <a
                    href={`/lapor/${form.slug}`}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Buka tautan publik ${form.title}`}
                    title="Buka Tautan Publik di Tab Baru"
                    className="inline-flex items-center justify-center min-h-8 min-w-8 rounded-lg hover:bg-[var(--ds-surface)] hover:text-[var(--ds-accent-fg)] text-[var(--ds-fg-muted)] transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                </div>
              </div>

              <div className="pt-3 border-t border-[var(--ds-border-subtle)] flex items-center justify-between gap-2 text-xs">
                <Link
                  href={`/dereporting/forms/${form.id}/responses`}
                  className="font-semibold text-[var(--ds-accent-fg)] hover:underline flex items-center gap-1.5 tabular-nums"
                >
                  <TableProperties className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{form.responses_count} Tanggapan</span>
                </Link>

                <div className="flex items-center gap-1">
                  {(() => {
                    const driveSpaceId = form.drive_folder?.unit_id ?? form.owning_unit_id ?? null;
                    const driveHref = form.drive_folder_id
                      ? (driveSpaceId ? `/drive?space=${driveSpaceId}&folder_id=${form.drive_folder_id}` : `/drive?folder_id=${form.drive_folder_id}`)
                      : (driveSpaceId ? `/drive?space=${driveSpaceId}` : "/drive");
                    return (
                      <Link
                        href={driveHref}
                        target="_blank"
                        aria-label={`Buka folder BKSDA Drive untuk ${form.title}`}
                        title="Buka Folder di BKSDA Drive"
                        className="inline-flex items-center justify-center min-h-9 min-w-9 rounded-lg border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)] transition-colors"
                      >
                        <HardDrive className="w-4 h-4" aria-hidden="true" />
                      </Link>
                    );
                  })()}

                  <button
                    type="button"
                    onClick={() => setShareForm(form)}
                    aria-label={`Bagikan QR Code ${form.title}`}
                    title="Bagikan / QR Code"
                    className="inline-flex items-center justify-center min-h-9 min-w-9 rounded-lg border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-muted)] text-[var(--ds-fg-secondary)] transition-colors"
                  >
                    <QrCode className="w-4 h-4" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setDuplicateForm(form);
                      setDuplicateTitle(`${form.title} (Salinan)`);
                    }}
                    aria-label={`Duplikasi ${form.title}`}
                    title="Duplikasi Formulir"
                    className="inline-flex items-center justify-center min-h-9 min-w-9 rounded-lg border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-muted)] text-[var(--ds-fg-secondary)] transition-colors"
                  >
                    <CopyPlus className="w-4 h-4" aria-hidden="true" />
                  </button>

                  <Link
                    href={`/dereporting/forms/${form.id}/builder`}
                    aria-label={`Desain pertanyaan ${form.title}`}
                    title="Desain Pertanyaan"
                    className="inline-flex items-center justify-center min-h-9 min-w-9 rounded-lg border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-muted)] text-[var(--ds-fg-secondary)] transition-colors"
                  >
                    <Edit3 className="w-4 h-4" aria-hidden="true" />
                  </Link>

                  <button
                    type="button"
                    onClick={() => {
                      if (
                        confirm(
                          `Yakin ingin mengarsipkan formulir "${form.title}"?`
                        )
                      ) {
                        deleteMutation.mutate(form.id);
                      }
                    }}
                    aria-label={`Arsipkan ${form.title}`}
                    title="Arsipkan Formulir"
                    className="inline-flex items-center justify-center min-h-9 min-w-9 rounded-lg border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-status-danger-bg)] text-[var(--ds-fg-muted)] hover:text-[var(--ds-status-danger-fg)] transition-colors"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent
          data-module="dereporting"
          className="sm:max-w-md rounded-2xl p-6 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
        >
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold flex items-center gap-2 text-[var(--ds-fg)]">
              <Plus
                className="w-5 h-5 text-[var(--ds-accent-fg)]"
                aria-hidden="true"
              />
              Buat Formulir Baru
            </DialogTitle>
            <DialogDescription className="text-xs text-[var(--ds-fg-muted)]">
              Tentukan judul formulir. Anda dapat menambahkan pertanyaan modular
              setelah formulir dibuat.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newTitle.trim()) return;
              createMutation.mutate();
            }}
            className="space-y-4 py-2"
          >
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-[var(--ds-fg)]">
                Judul Formulir *
              </Label>
              <Input
                required
                placeholder="Contoh: Laporan Konflik Satwa Liar 2026"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="text-xs rounded-xl bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-[var(--ds-fg)]">
                Kustom Tautan Slug (Opsional)
              </Label>
              <Input
                placeholder="Contoh: konflik-satwa (otomatis jika dikosongkan)"
                value={newSlug}
                onChange={(e) => setNewSlug(e.target.value)}
                className="text-xs rounded-xl font-mono bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-[var(--ds-fg)]">
                Deskripsi / Petunjuk Pengisian
              </Label>
              <Textarea
                placeholder="Tuliskan petunjuk atau keterangan formulir bagi responden..."
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                className="text-xs rounded-xl h-20 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-[var(--ds-fg)]">
                  Batas Waktu Tutup (Opsional)
                </Label>
                <Input
                  type="datetime-local"
                  value={newClosedAt}
                  onChange={(e) => setNewClosedAt(e.target.value)}
                  className="text-xs rounded-xl bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-[var(--ds-fg)]">
                  Pesan Saat Ditutup (Opsional)
                </Label>
                <Input
                  placeholder="Contoh: Formulir sudah ditutup..."
                  value={newClosedMessage}
                  onChange={(e) => setNewClosedMessage(e.target.value)}
                  className="text-xs rounded-xl bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
                />
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
                className="rounded-xl text-xs min-h-9"
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={createMutation.isPending || !newTitle.trim()}
                className="bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] rounded-xl text-xs font-semibold min-h-9"
              >
                {createMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                    Menyimpan...
                  </>
                ) : (
                  "Lanjut ke Desain Pertanyaan"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!duplicateForm}
        onOpenChange={(open) => !open && setDuplicateForm(null)}
      >
        <DialogContent
          data-module="dereporting"
          className="sm:max-w-md rounded-2xl p-6 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
        >
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold flex items-center gap-2 text-[var(--ds-fg)]">
              <CopyPlus
                className="w-5 h-5 text-[var(--ds-accent-fg)]"
                aria-hidden="true"
              />
              Duplikasi Formulir
            </DialogTitle>
            <DialogDescription className="text-xs text-[var(--ds-fg-muted)]">
              Salin seluruh struktur pertanyaan dan opsi ke formulir baru.
              Status awal akan non-aktif sehingga dapat Anda tinjau terlebih
              dahulu.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!duplicateTitle.trim()) return;
              duplicateMutation.mutate();
            }}
            className="space-y-4 py-2"
          >
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-[var(--ds-fg)]">
                Judul Formulir Baru *
              </Label>
              <Input
                required
                value={duplicateTitle}
                onChange={(e) => setDuplicateTitle(e.target.value)}
                placeholder="Judul salinan formulir..."
                className="text-xs rounded-xl bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
              />
              <p className="text-[11px] text-[var(--ds-fg-muted)]">
                Anda dapat mengubah judul ini sekarang atau nanti saat mengedit
                pertanyaan.
              </p>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDuplicateForm(null)}
                className="rounded-xl text-xs min-h-9"
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={
                  duplicateMutation.isPending || !duplicateTitle.trim()
                }
                className="bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] rounded-xl text-xs font-semibold min-h-9"
              >
                {duplicateMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                    Menduplikasi...
                  </>
                ) : (
                  "Duplikat Sekarang"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!shareForm}
        onOpenChange={(open) => !open && setShareForm(null)}
      >
        <DialogContent
          data-module="dereporting"
          className="sm:max-w-md w-full rounded-2xl p-6 overflow-hidden bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
        >
          <DialogHeader className="text-center sm:text-center items-center w-full">
            <DialogTitle className="text-base font-semibold flex items-center justify-center gap-2 text-center w-full text-[var(--ds-fg)]">
              <Share2
                className="w-5 h-5 text-[var(--ds-accent-fg)] shrink-0"
                aria-hidden="true"
              />
              Bagikan Formulir Publik
            </DialogTitle>
            <DialogDescription className="text-xs text-[var(--ds-fg-muted)] line-clamp-2 text-center w-full">
              {shareForm?.title}
            </DialogDescription>
          </DialogHeader>

          {shareForm && (
            <div className="flex flex-col items-center space-y-5 py-2 w-full max-w-full min-w-0">
              <div className="flex items-center justify-center w-full py-1">
                <div className="p-4 bg-white rounded-2xl border border-[var(--ds-border-subtle)] shadow-xs flex items-center justify-center">
                  <QRCode
                    id="qr-code-svg"
                    value={shareUrl}
                    size={180}
                    level="H"
                    className="w-[180px] h-[180px]"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 p-2 bg-[var(--ds-surface-muted)] rounded-xl border border-[var(--ds-border-subtle)] text-xs font-mono text-[var(--ds-fg-secondary)] w-full max-w-full min-w-0 overflow-hidden">
                <span className="truncate flex-1 min-w-0 text-left px-1 select-all">
                  {shareUrl}
                </span>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleCopyLink(shareForm.slug)}
                  className="min-h-8 rounded-lg text-xs font-semibold bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] gap-1.5 shrink-0"
                >
                  {copiedSlug === shareForm.slug ? (
                    <>
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      Disalin
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      Salin
                    </>
                  )}
                </Button>
              </div>

              <div className="grid grid-cols-2 gap-2.5 w-full">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleDownloadQr}
                  className="rounded-xl text-xs font-semibold gap-2 min-h-9"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Unduh QR (.png)
                </Button>

                <Button
                  type="button"
                  onClick={() =>
                    handleShareWhatsApp(shareForm.slug, shareForm.title)
                  }
                  className="bg-[#287A50] hover:bg-[#216643] text-white dark:bg-[#6EE7B7] dark:hover:bg-[#A7F3C4] dark:text-[#0F1411] rounded-xl text-xs font-semibold gap-2 min-h-9"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  Kirim WhatsApp
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
