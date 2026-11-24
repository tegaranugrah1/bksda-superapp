"use client";

import { KepegawaianTabContent } from "../_components/KepegawaianTabContent";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { useQuery, useMutation, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { api, clearGetCache } from "@/lib/api";
import { toast } from "sonner";
import {
  Inbox, Search, Eye, Edit2, Trash2, FileText, FileUp, FileCheck,
  ChevronDown, MoreHorizontal, CheckCircle2, Clock, Plus, RefreshCw, FileBadge, XCircle, RotateCcw
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "framer-motion";
import { useRole } from "@/hooks/useRole";
import { useAdminInboxLive } from "@/hooks/useAdminInboxLive";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { calculateMasaKerja } from "../_lib/employee-helpers";
import {
  LeaveRequestItem,
  EditLeaveModal,
  PrintLeaveModal,
  ApproveLeaveModal,
  UploadScanModal,
  ScanViewerModal,
  DigitalSuratIzinModal,
  useUploadProgress,
  deleteLeaveScan,
  type ScanSlot,
} from "./_components/CutiModals";
import { CatatSuratIzinModal } from "./_components/CatatSuratIzinModal";

const SHORT_MONTHS_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agt", "Sep", "Okt", "Nov", "Des"];

function formatDateIndo(dateStr?: string | null): string {
  if (!dateStr) return "-";
  const parts = String(dateStr).split("T")[0].trim().split("-");
  if (parts.length === 3) {
    const year = parseInt(parts[0], 10);
    const monthIdx = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    if (!isNaN(year) && !isNaN(monthIdx) && !isNaN(day) && monthIdx >= 0 && monthIdx < 12) {
      return `${day} ${SHORT_MONTHS_ID[monthIdx]} ${year}`;
    }
  }
  return dateStr;
}

function notifyLeaveSync(status?: string, id?: number) {
  try {
    if (typeof window !== "undefined" && typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel("bksda_leave_sync");
      channel.postMessage({ type: "LEAVE_STATUS_CHANGED", id, status });
      channel.close();
    }
  } catch {}
}

export default function InboxSuratCutiPage() {
  const queryClient = useQueryClient();
  const { canWrite } = useRole();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [selectedYear, setSelectedYear] = useState<string>("all");
  const [selectedStatus, setSelectedStatus] = useState<string>("all");

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 400);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, selectedYear, selectedStatus, perPage]);

  const confirm = useConfirm();

  // Modals state
  const [printItem, setPrintItem] = useState<LeaveRequestItem | null>(null);
  const [editItem, setEditItem] = useState<LeaveRequestItem | null>(null);
  const [approveItem, setApproveItem] = useState<LeaveRequestItem | null>(null);
  const [approveMode, setApproveMode] = useState<"approve" | "regenerate">("approve");
  const [digitalSuratItem, setDigitalSuratItem] = useState<LeaveRequestItem | null>(null);
  const [uploadScanItem, setUploadScanItem] = useState<LeaveRequestItem | null>(null);
  const approveUpload = useUploadProgress();
  const scanUpload = useUploadProgress();
  const viewerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [viewerModal, setViewerModal] = useState<{ url: string; fileName?: string | null; title?: string } | null>(null);
  const [isCatatModalOpen, setIsCatatModalOpen] = useState(false);

  // Edit form state
  const [editForm, setEditForm] = useState({
    nomor_pengajuan: "",
    jenis_cuti: "Cuti Tahunan",
    alasan_cuti: "",
    tanggal_mulai: "",
    tanggal_selesai: "",
    alamat_menjalankan_cuti: "",
    telepon: "",
    masa_kerja: "",
  });

  const { data: responseData, isLoading, isError, isPlaceholderData, refetch } = useQuery({
    queryKey: ["inboxLeaveRequests", debouncedSearch, page, perPage, selectedYear, selectedStatus],
    queryFn: async () => {
      const { data } = await api.get(`/kepegawaian/leave-requests`, {
        params: {
          search: debouncedSearch || undefined,
          page,
          per_page: perPage,
          year: selectedYear !== "all" ? selectedYear : undefined,
          status: selectedStatus !== "all" ? selectedStatus : undefined,
        },
      });
      return data;
    },
    placeholderData: keepPreviousData,
    staleTime: 10000,
    refetchInterval: 10000,
    refetchOnWindowFocus: true,
  });

  // Real-time inbox update via WebSocket
  useAdminInboxLive("kepegawaian", () => {
    clearGetCache();
    queryClient.invalidateQueries({ queryKey: ["inboxLeaveRequests"] });
  });

  const list: LeaveRequestItem[] = isPlaceholderData ? [] : responseData?.data || (Array.isArray(responseData) ? responseData : []);
  const totalRecords: number = responseData?.total ?? list.length;
  const lastPage: number = responseData?.last_page ?? 1;
  const fromRecord: number = responseData?.from ?? (list.length > 0 ? (page - 1) * perPage + 1 : 0);
  const toRecord: number = responseData?.to ?? (fromRecord + list.length - (list.length > 0 ? 1 : 0));
  const summaryCounts = responseData?.summary_counts ?? {
    all: totalRecords,
    DISETUJUI: list.filter((x) => (x.status || "").toUpperCase() === "DISETUJUI").length,
    PENGAJUAN: list.filter((x) => !x.status || (x.status || "").toUpperCase() === "PENGAJUAN").length,
    DITOLAK: list.filter((x) => (x.status || "").toUpperCase() === "DITOLAK").length,
  };

  const closeViewer = useCallback(() => setViewerModal(null), []);

  // Toggle Status (PENGAJUAN <-> DISETUJUI / DITOLAK)
  const toggleStatusMutation = useMutation({
    mutationFn: async ({ id, newStatus }: { id: number; newStatus: string }) => {
      await api.put(`/kepegawaian/leave-requests/${id}/status`, { status: newStatus });
    },
    onSuccess: (_, variables) => {
      if (variables.newStatus === "DISETUJUI") {
        toast.success("Pengajuan cuti berhasil disetujui. Kuota otomatis terpotong.");
      } else if (variables.newStatus === "DITOLAK") {
        toast.info("Status pengajuan cuti diubah menjadi Ditolak.");
      } else {
        toast.info("Status pengajuan cuti dikembalikan ke Pengajuan.");
      }
      queryClient.invalidateQueries({ queryKey: ["inboxLeaveRequests"] });
      notifyLeaveSync(variables.newStatus, variables.id);
    },
    onError: () => {
      toast.error("Gagal mengubah status pengajuan.");
    },
  });

  // Approve Mutation with 1-Click Surat Izin Generation & Optional Scan Upload
  const approveMutation = useMutation({
    mutationFn: async ({
      id,
      nomorSurat,
      fileFormulir,
      fileSuratIzin,
      catatan,
      tanggalSurat,
    }: {
      id: number;
      nomorSurat: string;
      fileFormulir: File | null;
      fileSuratIzin: File | null;
      catatan: string;
      tanggalSurat?: string;
    }) => {
      approveUpload.startSaving(fileFormulir || fileSuratIzin ? 5 : 15);
      await api.post(`/kepegawaian/leave-requests/${id}/generate-surat-izin`, {
        nomor_surat: nomorSurat,
        catatan_atasan: catatan,
        tanggal_surat: tanggalSurat,
      });

      if (fileFormulir || fileSuratIzin) {
        const formData = new FormData();
        if (fileFormulir) {
          formData.append("file_scan_formulir", fileFormulir);
        }
        if (fileSuratIzin) {
          formData.append("file_scan_surat_izin", fileSuratIzin);
        }
        await api.post(
          `/kepegawaian/leave-requests/${id}/upload-scan`,
          formData,
          approveUpload.getConfig(true)
        );
      }
      approveUpload.finish();
    },
    onSuccess: () => {
      toast.success("Surat Izin Cuti Resmi berhasil diterbitkan & disetujui! Kuota cuti terpotong.");
      queryClient.invalidateQueries({ queryKey: ["inboxLeaveRequests"] });
      setApproveItem(null);
      notifyLeaveSync("DISETUJUI");
    },
    onError: (err: unknown) => {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message || "Gagal memproses permohonan cuti.";
      toast.error(msg);
    },
    onSettled: () => approveUpload.reset(),
  });

  // Upload or Replace Scan File Mutation
  const uploadScanMutation = useMutation({
    mutationFn: async ({
      id,
      fileFormulir,
      fileSuratIzin,
    }: {
      id: number;
      fileFormulir: File | null;
      fileSuratIzin: File | null;
    }) => {
      const formData = new FormData();
      if (fileFormulir) {
        formData.append("file_scan_formulir", fileFormulir);
      }
      if (fileSuratIzin) {
        formData.append("file_scan_surat_izin", fileSuratIzin);
      }
      await api.post(
        `/kepegawaian/leave-requests/${id}/upload-scan`,
        formData,
        scanUpload.getConfig(true)
      );
      scanUpload.finish();
    },
    onSuccess: () => {
      toast.success("Berkas cuti resmi berhasil disimpan!");
      queryClient.invalidateQueries({ queryKey: ["inboxLeaveRequests"] });
      setUploadScanItem(null);
      notifyLeaveSync();
    },
    onError: (err: unknown) => {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message || "Gagal mengunggah berkas scan.";
      toast.error(msg);
    },
    onSettled: () => scanUpload.reset(),
  });

  const deleteScanMutation = useMutation({
    mutationFn: async ({ id, type }: { id: number; type: ScanSlot }) => deleteLeaveScan(id, type),
    onSuccess: (updated, { id }) => {
      toast.success("Berkas scan cuti berhasil dihapus.");
      if (updated) {
        setUploadScanItem((prev) => (prev && prev.id === id ? { ...prev, ...updated } : prev));
      }
      queryClient.invalidateQueries({ queryKey: ["inboxLeaveRequests"] });
      notifyLeaveSync();
    },
    onError: (err: unknown) => {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message || "Gagal menghapus berkas scan.";
      toast.error(msg);
    },
  });

  // Edit Mutation
  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!editItem) return;
      await api.put(`/kepegawaian/leave-requests/${editItem.id}`, editForm);
    },
    onSuccess: () => {
      toast.success("Pengajuan Cuti berhasil diperbarui!");
      queryClient.invalidateQueries({ queryKey: ["inboxLeaveRequests"] });
      setEditItem(null);
      notifyLeaveSync();
    },
    onError: () => {
      toast.error("Gagal memperbarui pengajuan cuti.");
    },
  });

  const handleDeleteLeave = async (item: LeaveRequestItem) => {
    const ok = await confirm({
      contentModule: "kepegawaian",
      contentClassName: "kpg-ui",
      title: "Hapus Pengajuan Cuti?",
      description: `Hapus pengajuan cuti milik "${item.employee?.nama_lengkap}"? Pengajuan pada portal pegawai juga akan dihapus.`,
      confirmText: "Hapus Pengajuan",
      variant: "danger",
    });
    if (!ok) return;

    try {
      await api.delete(`/kepegawaian/leave-requests/${item.id}`);
      toast.success("Pengajuan cuti berhasil dihapus.");
      queryClient.invalidateQueries({ queryKey: ["inboxLeaveRequests"] });
      notifyLeaveSync();
    } catch {
      toast.error("Gagal menghapus pengajuan cuti.");
    }
  };

  const handleRevertStatus = async (item: LeaveRequestItem) => {
    const ok = await confirm({
      contentModule: "kepegawaian",
      contentClassName: "kpg-ui",
      title: "Kembalikan Status Pengajuan?",
      description: `Kembalikan pengajuan cuti milik "${item.employee?.nama_lengkap}" ke status PENGAJUAN? Kuota cuti tahunan yang terpotong akan dikembalikan ke saldo pegawai.`,
      confirmText: "Kembalikan Status",
      variant: "warning",
    });
    if (!ok) return;
    toggleStatusMutation.mutate({ id: item.id, newStatus: "PENGAJUAN" });
  };

  const handleRejectLeave = async (item: LeaveRequestItem) => {
    const ok = await confirm({
      contentModule: "kepegawaian",
      contentClassName: "kpg-ui",
      title: "Tolak Pengajuan Cuti?",
      description: `Tolak pengajuan cuti milik "${item.employee?.nama_lengkap}"?`,
      confirmText: "Tolak Pengajuan",
      variant: "warning",
    });
    if (!ok) return;
    toggleStatusMutation.mutate({ id: item.id, newStatus: "DITOLAK" });
  };

  const openEditModal = (item: LeaveRequestItem) => {
    setEditItem(item);
    const defaultMasaKerja = calculateMasaKerja(item.employee?.nip, item.employee?.nama_lengkap);
    setEditForm({
      nomor_pengajuan: item.nomor_pengajuan || "",
      jenis_cuti: item.jenis_cuti || "Cuti Tahunan",
      alasan_cuti: item.alasan_cuti || "",
      tanggal_mulai: item.tanggal_mulai || "",
      tanggal_selesai: item.tanggal_selesai || "",
      alamat_menjalankan_cuti: item.alamat_menjalankan_cuti || "",
      telepon: item.telepon || "",
      masa_kerja: item.masa_kerja || defaultMasaKerja,
    });
  };

  return (
    <div data-module="kepegawaian" className="kpg-ui p-4 md:p-6 space-y-6">
      {/* Header Bar - Clean Enterprise Pro Max */}
      <div className="bg-[var(--ds-surface)] border border-slate-200/80 dark:border-zinc-800 rounded-2xl p-4 md:px-6 md:py-4 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[var(--ds-accent-soft)] border border-[var(--ds-accent-soft-border)] flex items-center justify-center text-[var(--ds-accent-fg)] shrink-0">
            <Inbox className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl md:text-2xl font-bold text-[var(--ds-fg)] tracking-tight">
              Inbox &amp; Riwayat Surat Cuti Pegawai
            </h1>
            <p className="text-xs text-[var(--ds-fg-muted)] mt-1">
              Kelola pengajuan cuti mandiri, penerbitan Surat Izin (SI) resmi, dan arsip berkas scan pegawai.
            </p>
          </div>
        </div>

        {canWrite && (
          <Button
            type="button"
            onClick={() => setIsCatatModalOpen(true)}
            className="bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] text-xs font-bold rounded-lg gap-2 h-9 px-4 shadow-xs shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Catat Surat Izin
          </Button>
        )}
      </div>

      {/* Quick Filter Summary Cards */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        {[
          {
            key: "all",
            label: "Total Data Cuti",
            count: summaryCounts.all,
            icon: Inbox,
            activeClass: "border-[var(--ds-accent-soft-border)] bg-[var(--ds-accent-soft)] ring-1 ring-[var(--ds-accent-soft-border)]",
            iconClass: "bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)]",
          },
          {
            key: "PENGAJUAN",
            label: "Menunggu Persetujuan",
            count: summaryCounts.PENGAJUAN,
            icon: Clock,
            activeClass: "border-[var(--ds-status-warning-border)] bg-[var(--ds-status-warning-bg)] ring-1 ring-[var(--ds-status-warning-border)]",
            iconClass: "bg-[var(--ds-status-warning-bg)] text-[var(--ds-status-warning-fg)]",
          },
          {
            key: "DISETUJUI",
            label: "Disetujui (Resmi)",
            count: summaryCounts.DISETUJUI,
            icon: CheckCircle2,
            activeClass: "border-[var(--ds-status-success-border)] bg-[var(--ds-status-success-bg)] ring-1 ring-[var(--ds-status-success-border)]",
            iconClass: "bg-[var(--ds-status-success-bg)] text-[var(--ds-status-success-fg)]",
          },
          {
            key: "DITOLAK",
            label: "Ditolak / Batal",
            count: summaryCounts.DITOLAK,
            icon: XCircle,
            activeClass: "border-[var(--ds-status-danger-border)] bg-[var(--ds-status-danger-bg)] ring-1 ring-[var(--ds-status-danger-border)]",
            iconClass: "bg-[var(--ds-status-danger-bg)] text-[var(--ds-status-danger-fg)]",
          },
        ].map((card) => {
          const Icon = card.icon;
          const isActive = selectedStatus === card.key;
          return (
            <button
              key={card.key}
              aria-pressed={isActive}
              type="button"
              onClick={() => setSelectedStatus(card.key)}
              className={cn(
                "flex items-center justify-between p-4 rounded-2xl border shadow-xs text-left transition-colors cursor-pointer",
                isActive
                  ? card.activeClass
                  : "bg-[var(--ds-surface)] border-slate-200/80 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700"
              )}
            >
              <div>
                <p className="text-xs font-semibold text-[var(--ds-fg-muted)] flex items-center gap-2">
                  {card.key === "PENGAJUAN" && card.count > 0 && (
                    <span className="relative flex h-2 w-2">
                      <span className="absolute inline-flex h-full w-full rounded-full bg-[var(--ds-status-warning-fg)] opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-[var(--ds-status-warning-fg)]" />
                    </span>
                  )}
                  {card.label}
                </p>
                <p className="text-xl font-extrabold text-[var(--ds-fg)] mt-1 tabular-nums">
                  {card.count}
                </p>
              </div>
              <div className={cn("w-8 h-8 rounded-lg flex items-center justify-center shrink-0", card.iconClass)}>
                <Icon className="w-4 h-4" />
              </div>
            </button>
          );
        })}
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 bg-[var(--ds-surface)] border border-slate-200/80 dark:border-zinc-800 rounded-2xl p-4 shadow-xs">
        <div className="flex flex-1 flex-col sm:flex-row items-center gap-3">
          <div className="relative flex-1 w-full max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--ds-fg-muted)]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama pegawai, NIP, no. surat, jenis cuti..."
              className="pl-9 h-9 text-xs rounded-lg border-slate-200/80 dark:border-zinc-800 focus-visible:ring-[var(--ds-accent-soft-border)]"
            />
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            {/* Filter Tahun */}
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="min-h-11 px-3 rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface)] text-xs font-semibold text-[var(--ds-fg)] outline-none focus-visible:border-[var(--ds-accent-fg)]" aria-label="Tahun"
            >
              <option value="all">Semua Tahun</option>
              <option value="2026">Tahun 2026</option>
              <option value="2025">Tahun 2025</option>
              <option value="2024">Tahun 2024</option>
            </select>

            {/* Filter Status */}
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="min-h-11 px-3 rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface)] text-xs font-semibold text-[var(--ds-fg)] outline-none focus-visible:border-[var(--ds-accent-fg)]" aria-label="Status cuti"
            >
              <option value="all">Semua Status</option>
              <option value="DISETUJUI">Disetujui (Resmi)</option>
              <option value="PENGAJUAN">Pengajuan (Pending)</option>
              <option value="DITOLAK">Ditolak</option>
            </select>

            {/* Per Page */}
            <select
              value={perPage}
              onChange={(e) => setPerPage(Number(e.target.value))}
              className="min-h-11 px-3 rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface)] text-xs font-semibold text-[var(--ds-fg)] outline-none focus-visible:border-[var(--ds-accent-fg)]"
              title="Jumlah baris per halaman" aria-label="Jumlah per halaman"
            >
              <option value={15}>15 / hal</option>
              <option value={25}>25 / hal</option>
              <option value={50}>50 / hal</option>
              <option value={100}>100 / hal</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-3 self-stretch sm:self-auto justify-between sm:justify-end px-1">
          <span className="text-xs font-semibold text-[var(--ds-fg-muted)] shrink-0">
            Menampilkan <span className="font-bold text-[var(--ds-fg)]">{totalRecords}</span> Data Cuti
          </span>
        </div>
      </div>

      {/* Data Table Container with Motion Glide Transition */}
      <AnimatePresence mode="wait" initial={false}>
        <KepegawaianTabContent
          key={`${selectedStatus}-${selectedYear}-${page}`}
          className="bg-[var(--ds-surface)] border border-slate-200/80 dark:border-zinc-800 rounded-2xl overflow-hidden shadow-xs min-h-[460px] flex flex-col justify-between"
        >
        {isLoading || isPlaceholderData ? (
          <div className="flex-1 flex flex-col items-center justify-center p-12 text-center text-xs text-[var(--ds-fg-muted)]">
            <div className="w-6 h-6 border-2 border-[var(--ds-accent-soft-border)] border-t-transparent rounded-full animate-spin mx-auto mb-2" />
            Memuat riwayat surat cuti...
          </div>
        ) : isError ? (
          <div role="alert" className="p-12 text-center text-sm text-[var(--ds-status-danger-fg)]">
            Gagal memuat daftar cuti.
            <button type="button" className="kpg-secondary ml-3 rounded-lg px-3 py-2" onClick={() => refetch()}>Coba lagi</button>
          </div>
        ) : list.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-16 text-center space-y-3">
            <Inbox className="w-10 h-10 text-[var(--ds-fg-muted)] mx-auto" />
            <h2 className="text-sm font-bold text-[var(--ds-fg)]">Belum Ada Data Cuti</h2>
            <p className="text-xs text-[var(--ds-fg-muted)]">Tidak ada data cuti yang sesuai dengan filter pencarian ini.</p>
          </div>
        ) : (
          <div className="flex-1 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/70 dark:bg-zinc-800/30 border-b border-slate-200/70 dark:border-zinc-800 text-[var(--ds-fg-muted)] font-semibold uppercase tracking-wider text-xs">
                <tr>
                  <th className="py-3 px-2">Pegawai Pemohon</th>
                  <th className="py-3 px-2 min-w-[170px]">Surat &amp; Jenis Cuti</th>
                  <th className="py-3 px-2 w-[1%] whitespace-nowrap">Masa Pelaksanaan</th>
                  <th className="py-3 px-2">Alasan &amp; Alamat Cuti</th>
                  <th className="py-3 px-2 w-[1%] text-center whitespace-nowrap">Status</th>
                  <th className="py-3 px-2 w-[1%] text-center whitespace-nowrap">Aksi &amp; Verifikasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-zinc-800">
                {list.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/60 dark:hover:bg-zinc-800/30 transition-colors">
                    {/* Pegawai Pemohon */}
                    <td className="py-3 px-2 align-top max-w-[155px]">
                      <div className="font-bold text-[var(--ds-fg)] leading-tight truncate" title={item.employee?.nama_lengkap || "Pegawai"}>
                        {item.employee?.nama_lengkap || "Pegawai"}
                      </div>
                      <div className="text-xs tabular-nums text-[var(--ds-fg-muted)] mt-1 leading-tight truncate">
                        {item.employee?.nip}
                      </div>
                      {item.employee?.satuan_kerja && (
                        <div
                          className="text-xs text-[var(--ds-fg-muted)] line-clamp-2 mt-1 leading-tight break-words"
                          title={item.employee?.satuan_kerja}
                        >
                          {item.employee?.satuan_kerja}
                        </div>
                      )}
                    </td>

                    {/* Surat & Jenis Cuti */}
                    <td className="py-3 px-2 align-top min-w-[170px] max-w-[215px]">
                      <div className="font-bold text-[var(--ds-accent-fg)] leading-tight truncate" title={item.jenis_cuti}>
                        {item.jenis_cuti}
                      </div>
                      {item.nomor_pengajuan ? (
                        <div
                          className="tabular-nums text-xs text-[var(--ds-fg-muted)] mt-1 font-medium truncate leading-tight"
                          title={item.nomor_pengajuan}
                        >
                          {item.nomor_pengajuan}
                        </div>
                      ) : (
                        <div className="text-xs text-[var(--ds-status-warning-fg)] mt-1 font-medium leading-tight">
                          Belum Ada Nomor
                        </div>
                      )}
                    </td>

                    {/* Masa Pelaksanaan */}
                    <td className="py-3 px-2 align-top w-[1%] whitespace-nowrap">
                      <div className="font-bold text-[var(--ds-fg)] leading-tight">
                        {formatDateIndo(item.tanggal_mulai)} s/d {formatDateIndo(item.tanggal_selesai)}
                      </div>
                      <div className="text-xs font-semibold text-[var(--ds-fg-muted)] mt-1 leading-tight">
                        {item.jumlah_hari} Hari
                      </div>
                    </td>

                    {/* Alasan & Alamat Cuti */}
                    <td className="py-3 px-2 max-w-[115px] align-top">
                      {!item.alasan_cuti || item.alasan_cuti.toLowerCase().includes("sisa cuti") ? (
                        <div className="text-[var(--ds-fg-muted)] italic text-xs leading-tight">-</div>
                      ) : (
                        <div className="text-xs font-medium text-[var(--ds-fg)] truncate leading-tight" title={item.alasan_cuti}>
                          {item.alasan_cuti}
                        </div>
                      )}
                      <div className="text-xs text-[var(--ds-fg-muted)] truncate mt-1 leading-tight" title={item.alamat_menjalankan_cuti || "-"}>
                        {item.alamat_menjalankan_cuti || "-"}
                      </div>
                      {item.catatan_atasan && (
                        <div className="mt-1 text-xs text-[var(--ds-status-success-fg)] truncate leading-tight" title={`Catatan Atasan: ${item.catatan_atasan}`}>
                          <span className="font-semibold">Catatan:</span> {item.catatan_atasan}
                        </div>
                      )}
                    </td>

                    {/* Status Badge */}
                    <td className="py-3 px-2 w-[1%] align-top text-center whitespace-nowrap">
                      {(() => {
                        const st = (item.status || "PENGAJUAN").toUpperCase();
                        const isApproved = st === "DISETUJUI" || st === "APPROVED";
                        const isRejected = st === "DITOLAK" || st === "REJECTED";
                        const hasDigitalSurat = !!(item.surat_keluar_id || item.surat_keluar);

                        return (
                          <button
                            type="button"
                            onClick={() => {
                              if (!canWrite) return;
                              if (isApproved) {
                                if (hasDigitalSurat) {
                                  setDigitalSuratItem(item);
                                } else {
                                  setApproveMode("regenerate");
                                  setApproveItem(item);
                                }
                              } else {
                                setApproveMode("approve");
                                setApproveItem(item);
                              }
                            }}
                            disabled={!canWrite || toggleStatusMutation.isPending || approveMutation.isPending}
                            className={cn(
                              "inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wide transition-colors border",
                              canWrite && "cursor-pointer",
                              isApproved
                                ? "bg-[var(--ds-status-success-bg)] text-[var(--ds-status-success-fg)] border-[var(--ds-status-success-border)]"
                                : isRejected
                                ? "bg-[var(--ds-status-danger-bg)] text-[var(--ds-status-danger-fg)] border-[var(--ds-status-danger-border)]"
                                : "bg-[var(--ds-status-warning-bg)] text-[var(--ds-status-warning-fg)] border-[var(--ds-status-warning-border)]"
                            )}
                            title={
                              isApproved
                                ? "Disetujui resmi: klik untuk melihat Surat Izin Cuti"
                                : isRejected
                                ? "Ditolak: klik untuk memproses ulang persetujuan"
                                : "Menunggu persetujuan: klik untuk menyetujui & terbitkan Surat Izin"
                            }
                            aria-label={
                              isApproved
                                ? "Disetujui resmi: klik untuk melihat Surat Izin Cuti"
                                : isRejected
                                ? "Ditolak: klik untuk memproses ulang persetujuan"
                                : "Menunggu persetujuan: klik untuk menyetujui & terbitkan Surat Izin"
                            }
                          >
                            {st === "PENGAJUAN" ? (
                              <span className="relative flex h-2 w-2 shrink-0">
                                <span className="absolute inline-flex h-full w-full rounded-full bg-[var(--ds-status-warning-fg)] opacity-75" />
                                <span className="relative inline-flex rounded-full h-2 w-2 bg-[var(--ds-status-warning-fg)]" />
                              </span>
                            ) : (
                              <span
                                className={cn(
                                  "w-2 h-2 rounded-full shrink-0",
                                  isApproved ? "bg-[var(--ds-status-success-fg)]" : "bg-[var(--ds-danger-solid)]"
                                )}
                              />
                            )}
                            {isApproved ? "Disetujui" : isRejected ? "Ditolak" : "Pengajuan"}
                          </button>
                        );
                      })()}
                    </td>

                    {/* Aksi & Verifikasi */}
                    <td className="py-3 px-2 w-[1%] text-right whitespace-nowrap align-top">
                      {(() => {
                        const st = (item.status || "PENGAJUAN").toUpperCase();
                        const isApproved = st === "DISETUJUI" || st === "APPROVED";
                        const isRejected = st === "DITOLAK" || st === "REJECTED";
                        const isPending = st === "PENGAJUAN" || st === "PENDING";
                        const hasDigitalSurat = !!(item.surat_keluar_id || item.surat_keluar);
                        const hasSuratIzin = !!(item.scan_surat_izin_path || item.scan_surat_path);
                        const hasFormulir = !!item.scan_formulir_path;
                        const uploadedCount = (hasDigitalSurat ? 1 : 0) + (hasSuratIzin ? 1 : 0) + (hasFormulir ? 1 : 0);

                        return (
                          <div data-module="kepegawaian" className="kpg-ui inline-flex items-center justify-end gap-1">
                            {/* 0. Approve & Reject explicit buttons when still PENGAJUAN */}
                            {isPending && canWrite && (
                              <>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={toggleStatusMutation.isPending || approveMutation.isPending}
                                  onClick={() => {
                                    setApproveMode("approve");
                                    setApproveItem(item);
                                  }}
                                  className="min-h-11 px-2.5 text-xs font-semibold rounded-lg gap-1 shadow-xs transition-colors cursor-pointer bg-[var(--ds-status-success-bg)] text-[var(--ds-status-success-fg)] border-[var(--ds-status-success-border)]"
                                  title="Setujui & Terbitkan Surat Izin Cuti"
                                >
                                  <CheckCircle2 className="w-4 h-4 text-[var(--ds-status-success-fg)]" />
                                  Setujui
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={toggleStatusMutation.isPending || approveMutation.isPending}
                                  onClick={() => handleRejectLeave(item)}
                                  className="min-h-11 px-2.5 text-xs font-semibold rounded-lg gap-1 shadow-xs transition-colors cursor-pointer bg-[var(--ds-status-danger-bg)] text-[var(--ds-status-danger-fg)] border-[var(--ds-status-danger-border)]"
                                  title="Tolak Pengajuan Cuti"
                                >
                                  <XCircle className="w-4 h-4 text-[var(--ds-status-danger-fg)]" />
                                  Tolak
                                </Button>
                              </>
                            )}

                            {/* 1. Berkas Dropdown Menu (only after DISETUJUI) */}
                            {isApproved && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild
                                      onPointerDownCapture={(event) => { viewerTriggerRef.current = event.currentTarget; }}
                                      onKeyDownCapture={(event) => { viewerTriggerRef.current = event.currentTarget; }}
                                    >
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className={cn(
                                    "min-h-11 px-2.5 text-xs font-semibold rounded-lg gap-1 shadow-xs transition-colors cursor-pointer",
                                    hasDigitalSurat
                                      ? "text-[var(--ds-status-success-fg)] border-[var(--ds-status-success-border)] bg-[var(--ds-status-success-bg)]"
                                      : uploadedCount > 0
                                      ? "text-[var(--ds-status-warning-fg)] border-[var(--ds-status-warning-border)] bg-[var(--ds-status-warning-bg)]"
                                      : "text-[var(--ds-accent-fg)] border-[var(--ds-accent-soft-border)] bg-[var(--ds-accent-soft)]"
                                  )}
                                  title="Kelola & Lihat Berkas Cuti (Digital & Fisik)"
                                >
                                  {hasDigitalSurat ? (
                                    <FileBadge className="w-4 h-4 text-[var(--ds-status-success-fg)]" />
                                  ) : uploadedCount > 0 ? (
                                    <Clock className="w-4 h-4 text-[var(--ds-status-warning-fg)]" />
                                  ) : (
                                    <FileUp className="w-4 h-4 text-[var(--ds-accent-fg)]" />
                                  )}
                                  <span>{hasDigitalSurat ? "Surat Izin (TTE)" : uploadedCount > 0 ? `Berkas (${uploadedCount})` : "+ Berkas"}</span>
                                  <ChevronDown className="w-3 h-3 opacity-60 ml-1" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent data-module="kepegawaian" align="end" className="kpg-ui w-64 p-2 rounded-lg shadow-lg bg-[var(--ds-surface)] border border-slate-200/80 dark:border-zinc-800">
                                <DropdownMenuLabel className="text-xs font-bold uppercase tracking-wider text-[var(--ds-fg-muted)] px-3 py-2">
                                  Naskah &amp; Berkas Cuti
                                </DropdownMenuLabel>

                                {/* Digital Surat Izin Cuti */}
                                <DropdownMenuItem
                                  disabled={!hasDigitalSurat && !canWrite}
                                  onClick={() => {
                                    if (hasDigitalSurat) {
                                      setDigitalSuratItem(item);
                                    } else if (canWrite) {
                                      setApproveMode("approve");
                                      setApproveItem(item);
                                    }
                                  }}
                                  className="flex items-center justify-between text-xs py-2 px-3 rounded-lg cursor-pointer"
                                >
                                  <div className="flex items-center gap-2">
                                    <FileBadge className={cn("w-4 h-4", hasDigitalSurat ? "text-[var(--ds-status-success-fg)]" : "text-[var(--ds-status-warning-fg)]")} />
                                    <span className="font-semibold text-[var(--ds-fg)]">Surat Izin (Digital TTE)</span>
                                  </div>
                                  {hasDigitalSurat ? (
                                    <span className="text-xs font-bold px-2 py-1 rounded-lg bg-[var(--ds-status-success-bg)] text-[var(--ds-status-success-fg)]">
                                      Lihat
                                    </span>
                                  ) : (
                                    <span className="text-xs font-bold px-2 py-1 rounded-lg bg-[var(--ds-status-warning-bg)] text-[var(--ds-status-warning-fg)]">
                                      Generate
                                    </span>
                                  )}
                                </DropdownMenuItem>

                                {/* Tombol Generate Ulang Surat Izin */}
                                {canWrite && (
                                  <DropdownMenuItem
                                    onClick={() => {
                                      setApproveMode("regenerate");
                                      setApproveItem(item);
                                    }}
                                    className="flex items-center gap-2 text-xs py-2 px-3 rounded-lg cursor-pointer text-[var(--ds-status-success-fg)] hover:bg-[var(--ds-status-success-bg)] font-medium"
                                  >
                                    <RefreshCw className="w-4 h-4 text-[var(--ds-status-success-fg)]" />
                                    <span>Generate Ulang Surat Izin</span>
                                  </DropdownMenuItem>
                                )}

                                <DropdownMenuSeparator className="my-1 border-slate-200/70 dark:border-zinc-800" />

                                <DropdownMenuItem
                                  disabled={!hasFormulir}
                                  onClick={() => setViewerModal({
                                      url: `/kepegawaian/leave-requests/${item.id}/scan-formulir`,
                                      fileName: item.scan_formulir_nama,
                                      title: "Scan Formulir Permohonan Cuti (TTD Manual & Cap Balai)",
                                    })}
                                  className="flex items-center justify-between text-xs py-2 px-3 rounded-lg cursor-pointer"
                                >
                                  <div className="flex items-center gap-2">
                                    <FileText className={cn("w-4 h-4", hasFormulir ? "text-[var(--ds-accent-fg)]" : "text-[var(--ds-fg-muted)]")} />
                                    <span className={cn("font-medium", !hasFormulir && "text-[var(--ds-fg-muted)]")}>Formulir (Scan Basah)</span>
                                  </div>
                                  {hasFormulir ? (
                                    <span className="text-xs font-bold px-2 py-1 rounded-lg bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)]">
                                      Lihat
                                    </span>
                                  ) : (
                                    <span className="text-xs text-[var(--ds-fg-muted)] italic">Belum ada</span>
                                  )}
                                </DropdownMenuItem>

                                <DropdownMenuItem
                                  disabled={!hasSuratIzin}
                                  onClick={() => setViewerModal({
                                      url: `/kepegawaian/leave-requests/${item.id}/scan-surat-izin`,
                                      fileName: item.scan_surat_izin_nama || item.scan_surat_nama,
                                      title: "Scan Surat Izin Fisik (TTD Basah)",
                                    })}
                                  className="flex items-center justify-between text-xs py-2 px-3 rounded-lg cursor-pointer"
                                >
                                  <div className="flex items-center gap-2">
                                    <FileCheck className={cn("w-4 h-4", hasSuratIzin ? "text-[var(--ds-status-success-fg)]" : "text-[var(--ds-fg-muted)]")} />
                                    <span className={cn("font-medium", !hasSuratIzin && "text-[var(--ds-fg-muted)]")}>Surat Izin (Scan Fisik)</span>
                                  </div>
                                  {hasSuratIzin ? (
                                    <span className="text-xs font-bold px-2 py-1 rounded-lg bg-[var(--ds-status-success-bg)] text-[var(--ds-status-success-fg)]">
                                      Lihat
                                    </span>
                                  ) : (
                                    <span className="text-xs text-[var(--ds-fg-muted)] italic">Belum ada</span>
                                  )}
                                </DropdownMenuItem>

                                {canWrite && (
                                  <>
                                    <DropdownMenuSeparator className="my-1 border-slate-200/70 dark:border-zinc-800" />
                                    <DropdownMenuItem
                                      onClick={() => setUploadScanItem(item)}
                                      className="flex items-center gap-2 text-xs py-2 px-3 rounded-lg text-[var(--ds-accent-fg)] hover:bg-[var(--ds-accent-soft)] cursor-pointer font-semibold"
                                    >
                                      <FileUp className="w-4 h-4 text-[var(--ds-accent-fg)]" />
                                      <span>Unggah / Kelola Berkas Fisik</span>
                                    </DropdownMenuItem>
                                  </>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                            )}

                            {/* 2. View/Print Form */}
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setPrintItem(item)}
                              className="min-h-11 px-2.5 text-xs font-semibold text-[var(--ds-accent-fg)] border-[var(--ds-accent-soft-border)] bg-[var(--ds-accent-soft)] rounded-lg gap-1 shadow-xs cursor-pointer"
                              title="Lihat / Cetak Hasil Formulir Cuti"
                            >
                              <Eye className="w-4 h-4 text-[var(--ds-accent-fg)]" />
                              Form Cuti
                            </Button>

                            {/* 3. More Actions Dropdown Menu (...) */}
                            {canWrite && (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild
                                      onPointerDownCapture={(event) => { viewerTriggerRef.current = event.currentTarget; }}
                                      onKeyDownCapture={(event) => { viewerTriggerRef.current = event.currentTarget; }}
                                    >
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="min-h-11 min-w-11 p-0 text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)] hover:bg-[var(--ds-surface-muted)] rounded-lg cursor-pointer"
                                    title="Aksi Lainnya"
                                    aria-label="Aksi Lainnya"
                                  >
                                    <MoreHorizontal className="w-4 h-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent data-module="kepegawaian" align="end" className="kpg-ui w-52 p-1 rounded-lg shadow-lg bg-[var(--ds-surface)] border border-slate-200/80 dark:border-zinc-800">
                                  <DropdownMenuItem
                                    onClick={() => {
                                      setApproveMode(isApproved ? "regenerate" : "approve");
                                      setApproveItem(item);
                                    }}
                                    className="flex items-center gap-2 text-xs py-2 px-3 rounded-lg cursor-pointer text-[var(--ds-status-success-fg)] hover:bg-[var(--ds-status-success-bg)] font-medium"
                                  >
                                    <RefreshCw className="w-4 h-4" />
                                    <span>{isApproved ? "Generate Ulang Surat" : "Setujui & Terbitkan Surat"}</span>
                                  </DropdownMenuItem>

                                  {isApproved && (
                                    <DropdownMenuItem
                                      onClick={() => handleRevertStatus(item)}
                                      className="flex items-center gap-2 text-xs py-2 px-3 rounded-lg cursor-pointer text-[var(--ds-fg-muted)] hover:bg-[var(--ds-surface-muted)] font-medium"
                                    >
                                      <RotateCcw className="w-4 h-4" />
                                      <span>Kembalikan ke Pengajuan</span>
                                    </DropdownMenuItem>
                                  )}

                                  {!isRejected && (
                                    <DropdownMenuItem
                                      onClick={() => handleRejectLeave(item)}
                                      className="flex items-center gap-2 text-xs py-2 px-3 rounded-lg cursor-pointer text-[var(--ds-status-danger-fg)] hover:bg-[var(--ds-status-danger-bg)] font-medium"
                                    >
                                      <XCircle className="w-4 h-4" />
                                      <span>Tolak Pengajuan</span>
                                    </DropdownMenuItem>
                                  )}

                                  <DropdownMenuSeparator className="my-1 border-slate-200/70 dark:border-zinc-800" />
                                  <DropdownMenuItem
                                    onClick={() => openEditModal(item)}
                                    className="flex items-center gap-2 text-xs py-2 px-3 rounded-lg cursor-pointer text-[var(--ds-status-warning-fg)] hover:bg-[var(--ds-status-warning-bg)] font-medium"
                                  >
                                    <Edit2 className="w-4 h-4" />
                                    <span>Edit Pengajuan</span>
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator className="my-1 border-slate-200/70 dark:border-zinc-800" />
                                  <DropdownMenuItem
                                    onClick={() => handleDeleteLeave(item)}
                                    className="flex items-center gap-2 text-xs py-2 px-3 rounded-lg cursor-pointer text-[var(--ds-status-danger-fg)] hover:bg-[var(--ds-status-danger-bg)] font-medium"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                    <span>Hapus Pengajuan</span>
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Pagination Footer */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-4 border-t border-slate-200/70 dark:border-zinc-800 bg-[var(--ds-surface)] text-xs">
              <span className="text-[var(--ds-fg-muted)] text-xs">
                Menampilkan <span className="font-bold text-[var(--ds-fg)]">{fromRecord}</span> - <span className="font-bold text-[var(--ds-fg)]">{toRecord}</span> dari <span className="font-bold text-[var(--ds-fg)]">{totalRecords}</span> riwayat &amp; surat cuti
              </span>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page <= 1 || isLoading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-8 px-3 text-xs font-semibold rounded-lg"
                >
                  Sebelumnya
                </Button>
                <span className="text-xs font-medium text-[var(--ds-fg-muted)] px-2">
                  Halaman <b className="text-[var(--ds-fg)]">{page}</b> dari <b className="text-[var(--ds-fg)]">{lastPage}</b>
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page >= lastPage || isLoading}
                  onClick={() => setPage((p) => Math.min(lastPage, p + 1))}
                  className="h-8 px-3 text-xs font-semibold rounded-lg"
                >
                  Selanjutnya
                </Button>
              </div>
            </div>
          </div>
        )}
        </KepegawaianTabContent>
      </AnimatePresence>

      {/* Modals Cuti */}
      <EditLeaveModal
        item={editItem}
        editForm={editForm}
        setEditForm={setEditForm}
        isPending={updateMutation.isPending}
        onClose={() => setEditItem(null)}
        onSubmit={() => updateMutation.mutate()}
      />

      <PrintLeaveModal
        item={printItem}
        onClose={() => setPrintItem(null)}
      />

      {/* Persetujuan & Generate Surat Izin Cuti Modal */}
      <ApproveLeaveModal
        item={approveItem}
        mode={approveMode}
        isPending={approveMutation.isPending}
        uploadProgress={approveUpload.progress}
        onClose={() => setApproveItem(null)}
        onApprove={(nomorSurat, fileFormulir, fileSuratIzin, catatan, tanggalSurat) => {
          if (approveItem) {
            approveMutation.mutate({
              id: approveItem.id,
              nomorSurat,
              fileFormulir,
              fileSuratIzin,
              catatan,
              tanggalSurat,
            });
          }
        }}
      />

      {/* Digital Surat Izin Cuti Viewer Modal */}
      <DigitalSuratIzinModal
        isOpen={!!digitalSuratItem}
        item={digitalSuratItem}
        onClose={() => setDigitalSuratItem(null)}
        onRegenerate={
          canWrite
            ? (it) => {
                setApproveMode("regenerate");
                setApproveItem(it);
              }
            : undefined
        }
      />

      {/* Upload / Ganti Berkas Scan Cuti Modal */}
      <UploadScanModal
        item={uploadScanItem}
        isPending={uploadScanMutation.isPending}
        uploadProgress={scanUpload.progress}
        deletingSlot={deleteScanMutation.isPending ? deleteScanMutation.variables?.type ?? null : null}
        onClose={() => setUploadScanItem(null)}
        onUpload={({ fileFormulir, fileSuratIzin }) => {
          if (uploadScanItem) {
            uploadScanMutation.mutate({
              id: uploadScanItem.id,
              fileFormulir,
              fileSuratIzin,
            });
          }
        }}
        onDeleteScan={(type) => {
          if (uploadScanItem) {
            return deleteScanMutation.mutateAsync({ id: uploadScanItem.id, type });
          }
        }}
      />

      {/* Pratinjau Berkas Scan Cuti Modal */}
      <ScanViewerModal
        isOpen={!!viewerModal}
        scanUrl={viewerModal?.url || null}
        fileName={viewerModal?.fileName}
        title={viewerModal?.title}
        onClose={closeViewer}
        contentModule="kepegawaian"
        returnFocusRef={viewerTriggerRef}
      />

      {/* Catat Surat Izin Penetapan Cuti Modal */}
      <CatatSuratIzinModal
        isOpen={isCatatModalOpen}
        onClose={() => setIsCatatModalOpen(false)}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ["inboxLeaveRequests"] });
          notifyLeaveSync("DISETUJUI");
        }}
      />
    </div>
  );
}
