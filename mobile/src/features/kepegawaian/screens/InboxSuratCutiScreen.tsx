import React, { useState, useCallback, useEffect, useMemo, useRef } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Image,
  Modal,
  Platform,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import { NavigationContext, NavigationRouteContext, useFocusEffect } from "@react-navigation/native";
import { apiClient } from "@/lib/api/client";
import { AuthContext } from "@/features/auth/AuthProvider";
import { getSessionVersion } from "@/lib/auth/tokenStorage";
import { sanitizeDocumentFilename } from "@/lib/files/documentSanitize";
import { useForegroundRefresh } from "@/hooks/useForegroundRefresh";
import { useReverbRefresh } from "@/hooks/useReverbRefresh";
import { formatDateIndo } from "@/features/dashboard/portalHelpers";
import { resolveMobilePhotoUrl } from "@/features/dashboard/portalAssetHelpers";
import { PortalLeaveScanModal } from "@/features/dashboard/PortalLeaveModals";
import { createPortalStyles } from "@/features/dashboard/portalStyles";
import { usePortalLeaveActions } from "@/features/dashboard/usePortalLeaveActions";
import { calcLeaveDurationDays } from "@/features/dashboard/FormulirCutiModal";
import {
  FormulirCutiPrintModal,
  type LeaveRequestPrintData,
} from "@/components/FormulirCutiPrintModal";
import { EditCutiModal } from "../components/EditCutiModal";
import { PortalSegmentedControl } from "@/features/dashboard/PortalSegmentedControl";
import {
  KEPEGAWAIAN_FONT_FAMILY,
  KepegawaianShell,
  KepegawaianTransitionView,
  canWriteKepegawaian,
  resolveEmployeeCategory,
  splitEmployeePlacement,
  useKepegawaianTheme,
} from "../KepegawaianShell";

interface ConfirmTarget {
  id: number | string;
  action: "DITOLAK" | "PENGAJUAN" | "DELETE";
  employeeName: string;
}

interface SummaryCounts {
  all: number;
  PENGAJUAN: number;
  DISETUJUI: number;
  DITOLAK: number;
}

interface LeaveTypeOption {
  id: number;
  nama: string;
  kode: string | null;
  hitung_hari: "hari_kerja" | "hari_kalender";
  potong_kuota_tahunan: boolean;
  maks_hari: number | null;
}

const DEFAULT_JENIS_CUTI = [
  "Cuti Tahunan",
  "Cuti Sakit",
  "Cuti Alasan Penting",
  "Cuti Melahirkan",
  "Cuti Besar",
  "Cuti Bersama",
  "Cuti di Luar Tanggungan Negara",
];

const YEAR_OPTIONS = [
  { key: "all", label: "Semua Tahun" },
  { key: "2026", label: "Tahun 2026" },
  { key: "2025", label: "Tahun 2025" },
  { key: "2024", label: "Tahun 2024" },
];

function getTodayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function getEmployeeInitials(name?: string | null): string {
  const words = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] || ""}${words[1][0] || ""}`.toUpperCase();
}

function assembleNomorSuratIzin(noUrut: string, unit: string, klas: string, bulanTahun: string): string {
  const cleanNomor = (noUrut || "").trim().replace(/^SI\.?\s*/i, "");
  const siPart = cleanNomor ? `SI.${cleanNomor}` : "SI.      ";
  let unitPart = (unit || "").trim();
  if (unitPart && !unitPart.startsWith("/")) unitPart = `/${unitPart}`;
  if (unitPart && !unitPart.endsWith("/")) unitPart = `${unitPart}/`;
  if (!unitPart) unitPart = "/K.18/TU/";
  const klasPart = (klas || "").trim().replace(/^\/+|\/+$/g, "") || "PEG.11.01";
  let btPart = (bulanTahun || "").trim();
  if (btPart && !btPart.startsWith("/")) btPart = `/${btPart}`;
  if (!btPart) {
    const d = new Date();
    btPart = `/B/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
  }
  return `${siPart}${unitPart}${klasPart}${btPart}`;
}

function parseNomorSuratIzin(fullNomor: string) {
  const d = new Date();
  const fallback = {
    nomorUrut: "1",
    kodeUnit: "/K.18/TU/",
    klasifikasi: "PEG.11.01",
    bulanTahun: `/B/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`,
  };
  if (!fullNomor) return fallback;

  const strict = fullNomor.match(/^SI\.?\s*(\d*)\s*(\/[^/]+\/[^/]+\/)\s*([A-Za-z0-9.]+)\s*(\/B\/[^/]+\/[^/]+)/i);
  if (strict) {
    return {
      nomorUrut: strict[1].trim(),
      kodeUnit: strict[2].trim(),
      klasifikasi: strict[3].trim(),
      bulanTahun: strict[4].trim(),
    };
  }
  const loose = fullNomor.match(/^SI\.?\s*([^/\s]+)?\s*(\/[^/]+\/[^/]+\/)?\s*([A-Za-z0-9.]+)?\s*(\/B\/.+)?/i);
  if (loose) {
    return {
      nomorUrut: (loose[1] || "").trim(),
      kodeUnit: (loose[2] || fallback.kodeUnit).trim(),
      klasifikasi: (loose[3] || fallback.klasifikasi).trim(),
      bulanTahun: (loose[4] || fallback.bulanTahun).trim(),
    };
  }
  return fallback;
}

async function pickScanAsset(): Promise<DocumentPicker.DocumentPickerAsset | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ["application/pdf", "image/jpeg", "image/png"],
    copyToCacheDirectory: true,
  });
  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];
  if (!/\.(pdf|jpe?g|png)$/i.test(asset.name || "")) {
    Alert.alert("Format Tidak Didukung", "Pilih berkas PDF, JPG, JPEG, atau PNG.");
    return null;
  }
  if ((asset.size || 0) > 10 * 1024 * 1024) {
    Alert.alert("Ukuran Terlalu Besar", "Ukuran berkas maksimal 10 MB.");
    return null;
  }
  return asset;
}

async function appendUploadAsset(
  formData: FormData,
  field: string,
  asset: DocumentPicker.DocumentPickerAsset
) {
  const safeName = sanitizeDocumentFilename(asset.name, `${field}.pdf`);
  if (Platform.OS === "web") {
    let fileObj = (asset as { file?: Blob }).file;
    if (!fileObj) {
      const uri = String(asset.uri || "");
      if (!/^(?:blob:|data:)/i.test(uri)) {
        throw new Error("Sumber berkas lokal tidak valid.");
      }
      const res = await fetch(uri);
      if (!res.ok) {
        throw new Error("Gagal membaca berkas lokal.");
      }
      fileObj = await res.blob();
    }
    formData.append(field, fileObj, safeName);
    return;
  }
  formData.append(field, {
    uri: asset.uri,
    name: safeName,
    type: asset.mimeType || "application/pdf",
  } as any);
}

export const InboxSuratCutiScreen: React.FC<{ onBack?: () => void }> = ({ onBack }) => {
  const nav = React.useContext(NavigationContext);
  const route = React.useContext(NavigationRouteContext);
  const auth = React.useContext(AuthContext);
  const user = auth?.user;
  const canWrite = auth === undefined || canWriteKepegawaian(user);
  const isPersonalSelfView = Boolean(auth && user && !canWrite);

  const { colors, r, shadowXs, shadowLg, bottomInset } = useKepegawaianTheme();
  const portalStyles = useMemo(() => createPortalStyles(r), [r]);
  const showBack = Boolean(onBack || route?.name === "InboxSuratCuti");
  const { leaveScanModal, closeLeaveScanModal, handleOpenLeaveScan } = usePortalLeaveActions({
    scanBasePath: isPersonalSelfView ? "/me/leave-requests" : "/kepegawaian/leave-requests",
  });

  const [requests, setRequests] = useState<LeaveRequestPrintData[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFilter, setSelectedFilter] = useState("Semua");
  const [selectedYear, setSelectedYear] = useState("all");
  const [processingId, setProcessingId] = useState<number | string | null>(null);

  // Pagination State
  const flatListRef = useRef<FlatList<LeaveRequestPrintData>>(null);
  const [page, setPage] = useState(1);
  const [lastPage, setLastPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [summaryCounts, setSummaryCounts] = useState<SummaryCounts>({
    all: 0,
    PENGAJUAN: 0,
    DISETUJUI: 0,
    DITOLAK: 0,
  });

  // Preview / Print Modal (Formulir & Digital Surat Izin TTE)
  const [previewItem, setPreviewItem] = useState<LeaveRequestPrintData | null>(null);
  const [previewMode, setPreviewMode] = useState<"formulir" | "surat_izin">("formulir");
  const [previewVisible, setPreviewVisible] = useState(false);

  // Edit Modal
  const [editItem, setEditItem] = useState<LeaveRequestPrintData | null>(null);
  const [editVisible, setEditVisible] = useState(false);

  // Status Reject/Revert/Delete Confirmation Dialog
  const [confirmTarget, setConfirmTarget] = useState<ConfirmTarget | null>(null);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [yearMenuVisible, setYearMenuVisible] = useState(false);
  const [moreItem, setMoreItem] = useState<LeaveRequestPrintData | null>(null);

  // Approve & Generate Surat Izin Modal State
  const [approveItem, setApproveItem] = useState<LeaveRequestPrintData | null>(null);
  const [approveMode, setApproveMode] = useState<"approve" | "regenerate">("approve");
  const [approveNoUrut, setApproveNoUrut] = useState("1");
  const [approveKodeUnit, setApproveKodeUnit] = useState("/K.18/TU/");
  const [approveKlasifikasi, setApproveKlasifikasi] = useState("PEG.11.01");
  const [approveBulanTahun, setApproveBulanTahun] = useState("");
  const [approveDefaultComps, setApproveDefaultComps] = useState({
    nomorUrut: "1",
    kodeUnit: "/K.18/TU/",
    klasifikasi: "PEG.11.01",
    bulanTahun: "",
  });
  const [approveTanggalSurat, setApproveTanggalSurat] = useState(getTodayIso);
  const [approveCatatan, setApproveCatatan] = useState("");
  const [approveShowScans, setApproveShowScans] = useState(false);
  const [approveFileFormulir, setApproveFileFormulir] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [approveFileSuratIzin, setApproveFileSuratIzin] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [approvePreviewLoading, setApprovePreviewLoading] = useState(false);
  const [approveSubmitting, setApproveSubmitting] = useState(false);
  const [approveError, setApproveError] = useState<string | null>(null);
  const approveSeqRef = useRef(0);

  // Berkas & Upload/Delete Scan Modal State
  const [berkasItem, setBerkasItem] = useState<LeaveRequestPrintData | null>(null);
  const [berkasFileFormulir, setBerkasFileFormulir] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [berkasFileSuratIzin, setBerkasFileSuratIzin] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [berkasUploading, setBerkasUploading] = useState(false);
  const [berkasDeletingSlot, setBerkasDeletingSlot] = useState<"formulir" | "surat_izin" | null>(null);
  const [berkasError, setBerkasError] = useState<string | null>(null);

  // Catat Surat Izin Modal State
  const [catatVisible, setCatatVisible] = useState(false);
  const [catatStep, setCatatStep] = useState<"select" | "form">("select");
  const [catatEmpSearch, setCatatEmpSearch] = useState("");
  const [catatEmployees, setCatatEmployees] = useState<any[]>([]);
  const [catatEmpLoading, setCatatEmpLoading] = useState(false);
  const [catatSelectedEmp, setCatatSelectedEmp] = useState<any | null>(null);
  const [catatFailedPhotos, setCatatFailedPhotos] = useState<Record<string, boolean>>({});
  const [catatLeaveTypes, setCatatLeaveTypes] = useState<LeaveTypeOption[]>([]);
  const [catatHolidays, setCatatHolidays] = useState<Set<string>>(() => new Set());
  const [catatBalance, setCatatBalance] = useState<any | null>(null);
  const [catatBalanceLoading, setCatatBalanceLoading] = useState(false);
  const [catatNomor, setCatatNomor] = useState("");
  const [catatTanggalPengajuan, setCatatTanggalPengajuan] = useState(getTodayIso);
  const [catatJenis, setCatatJenis] = useState("Cuti Tahunan");
  const [catatAlasan, setCatatAlasan] = useState("");
  const [catatMulai, setCatatMulai] = useState(getTodayIso);
  const [catatSelesai, setCatatSelesai] = useState(getTodayIso);
  const [catatJumlahHari, setCatatJumlahHari] = useState("1");
  const [catatAlamat, setCatatAlamat] = useState("");
  const [catatTelepon, setCatatTelepon] = useState("");
  const [catatCatatan, setCatatCatatan] = useState("");
  const [catatFileFormulir, setCatatFileFormulir] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [catatFileSuratIzin, setCatatFileSuratIzin] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [catatSubmitting, setCatatSubmitting] = useState(false);
  const [catatError, setCatatError] = useState<string | null>(null);
  const catatManualDaysRef = useRef(false);
  const fetchSeqRef = useRef(0);

  const goToPage = useCallback((nextPage: number) => {
    setPage(nextPage);
    flatListRef.current?.scrollToOffset?.({ offset: 0, animated: true });
  }, []);

  const fetchLeaveRequests = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    const sessionVersion = getSessionVersion();
    const isStale = () => seq !== fetchSeqRef.current || sessionVersion !== getSessionVersion();
    const statusParam =
      selectedFilter === "Pengajuan"
        ? "PENGAJUAN"
        : selectedFilter === "Disetujui"
        ? "DISETUJUI"
        : selectedFilter === "Ditolak"
        ? "DITOLAK"
        : undefined;
    try {
      if (isPersonalSelfView) {
        const response = await apiClient.get("/me/leave-requests", {
          params: {
            ...(selectedYear !== "all" ? { year: selectedYear } : {}),
          },
        });
        if (isStale()) return;
        setLoadError(null);
        const payload = response.data;
        const rawList: LeaveRequestPrintData[] = Array.isArray(payload?.data)
          ? payload.data
          : Array.isArray(payload)
          ? payload
          : [];
        const q = searchQuery.trim().toLowerCase();
        const searchFiltered = q
          ? rawList.filter((item) => {
              const empName = (item.employee?.nama_lengkap || "").toLowerCase();
              const jenis = (item.jenis_cuti || "").toLowerCase();
              const nomor = (item.nomor_pengajuan || item.surat_keluar?.no_surat || "").toLowerCase();
              const alasan = (item.alasan_cuti || "").toLowerCase();
              return (
                empName.includes(q) ||
                jenis.includes(q) ||
                nomor.includes(q) ||
                alasan.includes(q)
              );
            })
          : rawList;

        const counts: SummaryCounts = {
          all: searchFiltered.length,
          PENGAJUAN: searchFiltered.filter(
            (x) => (x.status || "PENGAJUAN").toUpperCase() === "PENGAJUAN"
          ).length,
          DISETUJUI: searchFiltered.filter(
            (x) => (x.status || "").toUpperCase() === "DISETUJUI"
          ).length,
          DITOLAK: searchFiltered.filter(
            (x) => (x.status || "").toUpperCase() === "DITOLAK"
          ).length,
        };
        setRequests(searchFiltered);
        setLastPage(1);
        setTotal(searchFiltered.length);
        setSummaryCounts(counts);
        return;
      }

      const response = await apiClient.get("/kepegawaian/leave-requests", {
        params: {
          page,
          per_page: 10,
          search: searchQuery.trim() || undefined,
          ...(statusParam ? { status: statusParam } : {}),
          ...(selectedYear !== "all" ? { year: selectedYear } : {}),
        },
      });
      if (isStale()) return;
      setLoadError(null);

      const payload = response.data;
      const meta = payload?.meta;
      const list = Array.isArray(payload?.data)
        ? payload.data
        : Array.isArray(payload)
        ? payload
        : [];
      const rawTotal = meta?.total ?? payload?.total ?? payload?.summary_counts?.all;
      const parsedTotal = rawTotal !== undefined && rawTotal !== null ? Number(rawTotal) : NaN;
      const nextTotal = Number.isFinite(parsedTotal) ? parsedTotal : list.length;
      const rawLastPage = meta?.last_page ?? payload?.last_page;
      const parsedLastPage =
        rawLastPage !== undefined && rawLastPage !== null ? Number(rawLastPage) : NaN;
      const nextLastPage = Math.max(
        1,
        Number.isFinite(parsedLastPage) && parsedLastPage > 0
          ? parsedLastPage
          : Math.ceil(nextTotal / 10) || 1
      );

      setRequests(list);
      setLastPage(nextLastPage);
      setTotal(nextTotal);
      const sc = payload?.summary_counts;
      if (sc && typeof sc === "object") {
        setSummaryCounts({
          all: Number(sc.all ?? nextTotal) || 0,
          PENGAJUAN: Number(sc.PENGAJUAN ?? 0) || 0,
          DISETUJUI: Number(sc.DISETUJUI ?? 0) || 0,
          DITOLAK: Number(sc.DITOLAK ?? 0) || 0,
        });
      } else {
        setSummaryCounts({
          all: nextTotal,
          PENGAJUAN: list.filter(
            (x: LeaveRequestPrintData) => (x.status || "PENGAJUAN").toUpperCase() === "PENGAJUAN"
          ).length,
          DISETUJUI: list.filter(
            (x: LeaveRequestPrintData) => (x.status || "").toUpperCase() === "DISETUJUI"
          ).length,
          DITOLAK: list.filter(
            (x: LeaveRequestPrintData) => (x.status || "").toUpperCase() === "DITOLAK"
          ).length,
        });
      }
      if (page > nextLastPage) {
        setPage(nextLastPage);
      }
    } catch {
      if (isStale()) return;
      setLoadError("Gagal memuat daftar permohonan cuti.");
    } finally {
      if (!isStale()) {
        setLoading(false);
        setHasLoadedOnce(true);
        setRefreshing(false);
      }
    }
  }, [isPersonalSelfView, page, searchQuery, selectedFilter, selectedYear]);

  const refreshLeaveAt = (route?.params as { refreshLeaveAt?: number } | undefined)?.refreshLeaveAt;
  const lastHandledRefreshAtRef = useRef<number | null>(null);
  useEffect(() => {
    if (!refreshLeaveAt || refreshLeaveAt === lastHandledRefreshAtRef.current) return;
    lastHandledRefreshAtRef.current = refreshLeaveAt;
    fetchLeaveRequests();
  }, [refreshLeaveAt, fetchLeaveRequests]);

  useFocusEffect(
    useCallback(() => {
      fetchLeaveRequests();
    }, [fetchLeaveRequests])
  );

  useForegroundRefresh(fetchLeaveRequests);
  useReverbRefresh([canWrite ? "admin:kepegawaian" : "user"], fetchLeaveRequests);

  const onRefresh = () => {
    setRefreshing(true);
    fetchLeaveRequests();
  };

  const openConfirmDialog = (
    id: number | string,
    action: "DITOLAK" | "PENGAJUAN" | "DELETE",
    employeeName: string
  ) => {
    setConfirmTarget({ id, action, employeeName });
    setConfirmVisible(true);
  };

  const handleExecuteConfirmAction = async () => {
    if (!confirmTarget) return;
    const { id, action } = confirmTarget;
    setIsUpdatingStatus(true);
    setProcessingId(id);
    try {
      const encodedId = encodeURIComponent(String(id));
      if (action === "DELETE") {
        await apiClient.delete(`/kepegawaian/leave-requests/${encodedId}`);
      } else {
        await apiClient.put(`/kepegawaian/leave-requests/${encodedId}/status`, { status: action });
      }
      setConfirmVisible(false);
      setConfirmTarget(null);
      fetchLeaveRequests();
    } catch (err: any) {
      const msg =
        err.response?.data?.message ||
        err.response?.data?.error ||
        err.message ||
        (action === "DELETE" ? "Gagal menghapus pengajuan cuti." : "Gagal memperbarui status pengajuan cuti.");
      Alert.alert("Gagal Memproses", msg);
    } finally {
      setIsUpdatingStatus(false);
      setProcessingId(null);
    }
  };

  const openPreview = (item: LeaveRequestPrintData, mode: "formulir" | "surat_izin" = "formulir") => {
    setPreviewItem(item);
    setPreviewMode(mode);
    setPreviewVisible(true);
  };

  const openEdit = (item: LeaveRequestPrintData) => {
    setEditItem(item);
    setEditVisible(true);
  };

  const openBerkasModal = (item: LeaveRequestPrintData) => {
    setBerkasItem(item);
    setBerkasFileFormulir(null);
    setBerkasFileSuratIzin(null);
    setBerkasError(null);
  };

  const openApproveModal = (item: LeaveRequestPrintData, mode: "approve" | "regenerate") => {
    const seq = ++approveSeqRef.current;
    const initial = parseNomorSuratIzin(item.nomor_pengajuan || item.surat_keluar?.no_surat || "");
    const totalSisa = (item.sisa_n0 || 0) + (item.sisa_n1 || 0) + (item.sisa_n2 || 0);
    const isTahunan = (item.jenis_cuti || "").toLowerCase().includes("tahunan");
    const isApproved = (item.status || "").toUpperCase() === "DISETUJUI";
    const sisaAwal = isTahunan && !isApproved ? Math.max(0, totalSisa - (item.jumlah_hari || 0)) : totalSisa;

    setApproveItem(item);
    setApproveMode(mode);
    setApproveNoUrut(initial.nomorUrut);
    setApproveKodeUnit(initial.kodeUnit);
    setApproveKlasifikasi(initial.klasifikasi);
    setApproveBulanTahun(initial.bulanTahun);
    setApproveDefaultComps(initial);
    setApproveTanggalSurat(getTodayIso());
    setApproveCatatan(item.catatan_atasan || `Sisa Cuti = ${sisaAwal} Hari`);
    setApproveShowScans(false);
    setApproveFileFormulir(null);
    setApproveFileSuratIzin(null);
    setApproveError(null);
    setApprovePreviewLoading(true);

    void apiClient
      .get<any>(`/kepegawaian/leave-requests/${encodeURIComponent(String(item.id))}/preview-surat-izin`)
      .then((res) => {
        if (seq !== approveSeqRef.current) return;
        const payload = res.data?.data?.components ? res.data.data : res.data;
        const comps = payload?.components;
        const defComps = payload?.default_components || comps;
        if (comps) {
          setApproveNoUrut(comps.nomor_urut ?? initial.nomorUrut);
          setApproveKodeUnit(comps.kode_unit || initial.kodeUnit);
          setApproveKlasifikasi(comps.klasifikasi || initial.klasifikasi);
          setApproveBulanTahun(comps.bulan_tahun || initial.bulanTahun);
        }
        if (defComps) {
          setApproveDefaultComps({
            nomorUrut: defComps.nomor_urut || "1",
            kodeUnit: defComps.kode_unit || "/K.18/TU/",
            klasifikasi: defComps.klasifikasi || "PEG.11.01",
            bulanTahun: defComps.bulan_tahun || initial.bulanTahun,
          });
        }
        if (payload?.suggested_tanggal_surat) {
          setApproveTanggalSurat(payload.suggested_tanggal_surat);
        }
        if (payload?.default_catatan && !item.catatan_atasan) {
          setApproveCatatan(payload.default_catatan);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (seq === approveSeqRef.current) setApprovePreviewLoading(false);
      });
  };

  const assembledApproveNomor = useMemo(
    () => assembleNomorSuratIzin(approveNoUrut, approveKodeUnit, approveKlasifikasi, approveBulanTahun),
    [approveNoUrut, approveKodeUnit, approveKlasifikasi, approveBulanTahun]
  );

  const approveDefaultCatatan = useMemo(() => {
    if (!approveItem) return "Sisa Cuti = 12 Hari";
    const totalSisa = (approveItem.sisa_n0 || 0) + (approveItem.sisa_n1 || 0) + (approveItem.sisa_n2 || 0);
    const isTahunan = (approveItem.jenis_cuti || "").toLowerCase().includes("tahunan");
    const isApproved = (approveItem.status || "").toUpperCase() === "DISETUJUI";
    const sisa = isTahunan && !isApproved ? Math.max(0, totalSisa - (approveItem.jumlah_hari || 0)) : totalSisa;
    return `Sisa Cuti = ${sisa} Hari`;
  }, [approveItem]);

  const handleApproveDateChange = (dateStr: string) => {
    setApproveTanggalSurat(dateStr);
    const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (match) setApproveBulanTahun(`/B/${match[2]}/${match[1]}`);
  };

  const handleSubmitApprove = async () => {
    if (!approveItem?.id) return;
    setApproveError(null);
    setApproveSubmitting(true);
    setProcessingId(approveItem.id);
    const encodedApproveId = encodeURIComponent(String(approveItem.id));
    try {
      const finalCatatan = approveCatatan.trim() || approveDefaultCatatan;
      await apiClient.post(`/kepegawaian/leave-requests/${encodedApproveId}/generate-surat-izin`, {
        nomor_surat: assembledApproveNomor,
        catatan_atasan: finalCatatan,
        tanggal_surat: approveTanggalSurat || undefined,
      });

      if (approveFileFormulir || approveFileSuratIzin) {
        const fd = new FormData();
        if (approveFileFormulir) await appendUploadAsset(fd, "file_scan_formulir", approveFileFormulir);
        if (approveFileSuratIzin) await appendUploadAsset(fd, "file_scan_surat_izin", approveFileSuratIzin);
        await apiClient.post(`/kepegawaian/leave-requests/${encodedApproveId}/upload-scan`, fd, {
          headers: { "Content-Type": "multipart/form-data" },
        });
      }

      setApproveItem(null);
      fetchLeaveRequests();
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || "Gagal menerbitkan Surat Izin Cuti.";
      setApproveError(msg);
      Alert.alert("Gagal Memproses", msg);
    } finally {
      setApproveSubmitting(false);
      setProcessingId(null);
    }
  };

  const handleUploadBerkasScans = async () => {
    if (!berkasItem?.id || (!berkasFileFormulir && !berkasFileSuratIzin)) return;
    setBerkasError(null);
    setBerkasUploading(true);
    try {
      const fd = new FormData();
      if (berkasFileFormulir) await appendUploadAsset(fd, "file_scan_formulir", berkasFileFormulir);
      if (berkasFileSuratIzin) await appendUploadAsset(fd, "file_scan_surat_izin", berkasFileSuratIzin);
      const res = await apiClient.post<any>(
        `/kepegawaian/leave-requests/${encodeURIComponent(String(berkasItem.id))}/upload-scan`,
        fd,
        { headers: { "Content-Type": "multipart/form-data" } }
      );
      const updated = res.data?.data;
      if (updated && typeof updated === "object") {
        setBerkasItem((prev) => (prev ? { ...prev, ...updated } : prev));
      }
      setBerkasFileFormulir(null);
      setBerkasFileSuratIzin(null);
      fetchLeaveRequests();
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || "Gagal mengunggah berkas scan.";
      setBerkasError(msg);
    } finally {
      setBerkasUploading(false);
    }
  };

  const handleDeleteBerkasScan = async (slot: "formulir" | "surat_izin") => {
    if (!berkasItem?.id) return;
    setBerkasError(null);
    setBerkasDeletingSlot(slot);
    try {
      const res = await apiClient.delete<any>(
        `/kepegawaian/leave-requests/${encodeURIComponent(String(berkasItem.id))}/scan`,
        { params: { type: slot } }
      );
      const updated = res.data?.data;
      if (updated && typeof updated === "object") {
        setBerkasItem((prev) => (prev ? { ...prev, ...updated } : prev));
      } else {
        setBerkasItem((prev) =>
          prev
            ? slot === "formulir"
              ? { ...prev, scan_formulir_path: null, scan_formulir_nama: null }
              : {
                  ...prev,
                  scan_surat_izin_path: null,
                  scan_surat_izin_nama: null,
                  scan_surat_path: null,
                  scan_surat_nama: null,
                }
            : prev
        );
      }
      fetchLeaveRequests();
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || "Gagal menghapus berkas scan.";
      setBerkasError(msg);
    } finally {
      setBerkasDeletingSlot(null);
    }
  };

  const openCatatModal = useCallback(() => {
    const today = getTodayIso();
    catatManualDaysRef.current = false;
    setCatatStep("select");
    setCatatEmpSearch("");
    setCatatSelectedEmp(null);
    setCatatFailedPhotos({});
    setCatatBalance(null);
    setCatatNomor("");
    setCatatTanggalPengajuan(today);
    setCatatJenis("Cuti Tahunan");
    setCatatAlasan("");
    setCatatMulai(today);
    setCatatSelesai(today);
    setCatatJumlahHari("1");
    setCatatAlamat("");
    setCatatTelepon("");
    setCatatCatatan("");
    setCatatFileFormulir(null);
    setCatatFileSuratIzin(null);
    setCatatError(null);
    setCatatVisible(true);
  }, []);

  const getCatatEmpIneligibilityReason = useCallback(
    (emp: any): string | null => {
      if (!emp) return "Pilih pegawai terlebih dahulu.";
      if (resolveEmployeeCategory(emp) === "MMP") {
        return "MMP • Tidak berhak cuti";
      }
      if (emp.is_active === false || emp.effective_is_active === false) {
        return "Pegawai nonaktif";
      }
      const actorNip = String(user?.username || "").trim();
      const empNip = String(emp.nip || "").trim();
      const isSuper = user?.role === "super_admin" || user?.role === "superadmin";
      if (!isSuper && actorNip && empNip && empNip === actorNip) {
        return "Gunakan Pengajuan Cuti Online";
      }
      return null;
    },
    [user?.role, user?.username]
  );

  const openCatatSiAt = (route?.params as { openCatatSiAt?: number } | undefined)?.openCatatSiAt;
  const lastHandledCatatAtRef = useRef<number | null>(null);
  useEffect(() => {
    if (!openCatatSiAt || openCatatSiAt === lastHandledCatatAtRef.current) return;
    if (!canWrite) return;
    const timer = setTimeout(() => {
      lastHandledCatatAtRef.current = openCatatSiAt;
      openCatatModal();
    }, 0);
    return () => clearTimeout(timer);
  }, [openCatatSiAt, canWrite, openCatatModal]);

  const catatLeaveYear = useMemo(() => {
    const y = parseInt(catatMulai.slice(0, 4), 10);
    return y >= 2000 && y <= 2100 ? y : new Date().getFullYear();
  }, [catatMulai]);

  useEffect(() => {
    if (!catatVisible || !canWrite || catatStep !== "select") return;
    let active = true;
    const timer = setTimeout(() => {
      setCatatEmpLoading(true);
      void apiClient
        .get<any>("/kepegawaian/employees", {
          params: {
            page: 1,
            per_page: 20,
            status: "active",
            search: catatEmpSearch.trim() || undefined,
          },
        })
        .then((res) => {
          if (!active) return;
          const rows = Array.isArray(res.data?.data) ? res.data.data : [];
          setCatatEmployees(
            rows.filter(
              (emp: any) =>
                !String(emp?.nama_lengkap || emp?.name || "")
                  .toLowerCase()
                  .includes("administrator")
            )
          );
        })
        .catch(() => {
          if (active) setCatatEmployees([]);
        })
        .finally(() => {
          if (active) setCatatEmpLoading(false);
        });
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [catatVisible, canWrite, catatStep, catatEmpSearch]);

  useEffect(() => {
    if (!catatVisible || catatStep !== "form") return;
    let active = true;
    void apiClient
      .get<any>("/kepegawaian/leave-types", { params: { year: catatLeaveYear } })
      .then((res) => {
        if (!active) return;
        const types: LeaveTypeOption[] = Array.isArray(res.data?.data) ? res.data.data : [];
        const holidays = Array.isArray(res.data?.holiday_dates)
          ? new Set<string>(res.data.holiday_dates.map((d: unknown) => String(d).slice(0, 10)))
          : new Set<string>();
        setCatatLeaveTypes(types);
        setCatatHolidays(holidays);
        if (!catatManualDaysRef.current) {
          const matched = types.find((t) => t.nama.toLowerCase() === catatJenis.toLowerCase());
          const isHK = matched ? matched.hitung_hari === "hari_kerja" : catatJenis.toLowerCase().includes("tahunan");
          const days = calcLeaveDurationDays(catatMulai, catatSelesai, isHK, holidays);
          if (days > 0) setCatatJumlahHari(String(days));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [catatVisible, catatStep, catatLeaveYear, catatJenis, catatMulai, catatSelesai]);

  const catatEmpCategory = catatSelectedEmp ? resolveEmployeeCategory(catatSelectedEmp) : null;
  const catatIsMmp = catatEmpCategory === "MMP";
  const catatIsPppk = catatEmpCategory === "PPPK";
  const catatSelectedIneligibleReason = catatSelectedEmp
    ? getCatatEmpIneligibilityReason(catatSelectedEmp)
    : null;

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (
        !catatVisible ||
        catatStep !== "form" ||
        !catatSelectedEmp?.id ||
        catatIsMmp ||
        Boolean(catatSelectedIneligibleReason)
      ) {
        if (active) {
          setCatatBalance(null);
          setCatatBalanceLoading(false);
        }
        return;
      }
      setCatatBalanceLoading(true);
      void apiClient
        .get<any>(`/kepegawaian/employees/${encodeURIComponent(String(catatSelectedEmp.id))}/leaves`, {
          params: { year: catatLeaveYear },
        })
        .then((res) => {
          if (active) setCatatBalance(res.data?.data || null);
        })
        .catch(() => {
          if (active) setCatatBalance(null);
        })
        .finally(() => {
          if (active) setCatatBalanceLoading(false);
        });
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    catatVisible,
    catatStep,
    catatSelectedEmp?.id,
    catatIsMmp,
    catatSelectedIneligibleReason,
    catatLeaveYear,
  ]);

  const catatJenisOptions = useMemo(() => {
    const raw = catatLeaveTypes.length > 0 ? catatLeaveTypes.map((t) => t.nama) : DEFAULT_JENIS_CUTI;
    return catatIsPppk ? raw.filter((n) => !n.toLowerCase().includes("alasan penting")) : raw;
  }, [catatLeaveTypes, catatIsPppk]);

  const updateCatatDates = (start: string, end: string, jenis: string) => {
    catatManualDaysRef.current = false;
    setCatatMulai(start);
    setCatatSelesai(end);
    setCatatJenis(jenis);
    const matched = catatLeaveTypes.find((t) => t.nama.toLowerCase() === jenis.toLowerCase());
    const isHK = matched
      ? matched.hitung_hari === "hari_kerja"
      : jenis.toLowerCase().includes("tahunan") || jenis.toLowerCase().includes("bersama");
    const days = calcLeaveDurationDays(start, end, isHK, catatHolidays);
    if (days > 0) setCatatJumlahHari(String(days));
  };

  const handleSubmitCatat = async () => {
    if (!catatSelectedEmp?.id) {
      setCatatError("Pilih pegawai terlebih dahulu.");
      return;
    }
    if (catatIsMmp) {
      setCatatError("Personil MMP tidak memiliki fasilitas cuti kepegawaian.");
      return;
    }
    if (catatSelectedIneligibleReason) {
      setCatatError(catatSelectedIneligibleReason);
      return;
    }
    if (!catatNomor.trim()) {
      setCatatError("Nomor surat persetujuan (SI / ST) wajib diisi.");
      return;
    }
    if (!catatMulai || !catatSelesai) {
      setCatatError("Rentang tanggal cuti wajib diisi.");
      return;
    }
    if (catatMulai.slice(0, 4) !== catatSelesai.slice(0, 4)) {
      setCatatError("Pengajuan cuti tidak boleh lintas tahun kalender (PerBKN 24/2017).");
      return;
    }

    setCatatError(null);
    setCatatSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("nomor_pengajuan", catatNomor.trim());
      fd.append("tanggal_pengajuan", catatTanggalPengajuan || getTodayIso());
      fd.append("jenis_cuti", catatJenis);
      fd.append("alasan_cuti", catatAlasan.trim() || catatJenis);
      fd.append("jumlah_hari", String(Math.max(1, parseInt(catatJumlahHari, 10) || 1)));
      fd.append("tanggal_mulai", catatMulai);
      fd.append("tanggal_selesai", catatSelesai);
      fd.append("alamat_menjalankan_cuti", catatAlamat.trim() || catatSelectedEmp.satuan_kerja || "Balikpapan");
      fd.append("telepon", catatTelepon.trim() || "-");
      fd.append("catatan_atasan", catatCatatan.trim() || catatAlasan.trim());
      fd.append("status", "DISETUJUI");
      if (catatFileFormulir) await appendUploadAsset(fd, "file_scan_formulir", catatFileFormulir);
      if (catatFileSuratIzin) await appendUploadAsset(fd, "file_scan_surat_izin", catatFileSuratIzin);

      await apiClient.post(`/kepegawaian/employees/${encodeURIComponent(String(catatSelectedEmp.id))}/leave-records`, fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setCatatVisible(false);
      fetchLeaveRequests();
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || "Gagal mencatat surat izin cuti.";
      setCatatError(msg);
    } finally {
      setCatatSubmitting(false);
    }
  };

  const filteredRequests = requests.filter((item) => {
    const status = (item.status || "PENGAJUAN").toUpperCase();
    if (selectedFilter === "Pengajuan") return status === "PENGAJUAN";
    if (selectedFilter === "Disetujui") return status === "DISETUJUI";
    if (selectedFilter === "Ditolak") return status === "DITOLAK";
    return true;
  });

  const renderItem = ({ item }: { item: LeaveRequestPrintData }) => {
    const status = (item.status || "PENGAJUAN").toUpperCase();
    const isSetuju = status === "DISETUJUI" || status === "APPROVED";
    const isTolak = status === "DITOLAK" || status === "REJECTED";
    const isPengajuan = status === "PENGAJUAN" || status === "PENDING";
    const emp = item.employee || {};
    const empName = emp.nama_lengkap || "-";
    const empNip = emp.nip ? `NIP. ${emp.nip}` : "-";
    const nomorSuratIzin = (item.surat_keluar?.no_surat || item.nomor_pengajuan || "").trim();
    const hasDigitalSurat = Boolean(item.surat_keluar_id || item.surat_keluar);
    const hasSuratIzin = Boolean(item.scan_surat_izin_path || item.scan_surat_path);
    const hasFormulir = Boolean(item.scan_formulir_path);
    const uploadedCount = (hasDigitalSurat ? 1 : 0) + (hasSuratIzin ? 1 : 0) + (hasFormulir ? 1 : 0);
    const durationUnit = item.hitung_hari === "hari_kalender" ? "Hari Kalender" : "Hari Kerja";
    const isProcessing = processingId === item.id;

    const statusBadgeBg = isSetuju ? colors.successBg : isTolak ? colors.dangerBg : colors.warningBg;
    const statusBadgeFg = isSetuju ? colors.successFg : isTolak ? colors.dangerFg : colors.warningFg;
    const statusBadgeBorder = isSetuju ? colors.successBorder : isTolak ? colors.dangerBorder : colors.warningBorder;
    const berkasBtnBg = hasDigitalSurat ? colors.successBg : uploadedCount > 0 ? colors.warningBg : colors.accentSoft;
    const berkasBtnFg = hasDigitalSurat ? colors.successFg : uploadedCount > 0 ? colors.warningFg : colors.accentFg;
    const berkasBtnBorder = hasDigitalSurat
      ? colors.successBorder
      : uploadedCount > 0
      ? colors.warningBorder
      : colors.accentSoftBorder;
    const berkasBtnLabel = hasDigitalSurat
      ? "Surat Izin (TTE)"
      : uploadedCount > 0
      ? `Berkas (${uploadedCount})`
      : "+ Berkas";

    return (
      <View
        testID={item.id != null ? `inbox-cuti-card-${item.id}` : undefined}
        style={[styles.card, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
      >
        <View style={styles.cardHeaderRow}>
          <View style={[styles.badgeContainer, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}>
            <Text style={[styles.badgeJenisText, { color: colors.accentFg }]}>{item.jenis_cuti}</Text>
          </View>

          <TouchableOpacity
            testID={item.id != null ? `inbox-cuti-status-badge-${item.id}` : undefined}
            disabled={!canWrite || isProcessing}
            onPress={() => {
              if (isSetuju && hasDigitalSurat) {
                openPreview(item, "surat_izin");
              } else {
                openApproveModal(item, isSetuju ? "regenerate" : "approve");
              }
            }}
            activeOpacity={0.8}
            style={[styles.statusBadge, { backgroundColor: statusBadgeBg, borderColor: statusBadgeBorder }]}
          >
            <Text style={[styles.statusText, { color: statusBadgeFg }]}>{status}</Text>
          </TouchableOpacity>
        </View>

        <Text style={[styles.empNameText, { color: colors.textDark }]}>{empName}</Text>
        <Text style={[styles.empNipText, { color: colors.textMuted }]}>{empNip}</Text>

        <View style={[styles.divider, { backgroundColor: colors.glassBorder }]} />

        <View style={styles.nomorRow}>
          <Ionicons
            name="document-text-outline"
            size={15}
            color={nomorSuratIzin ? colors.accentFg : colors.warningFg}
            style={styles.infoIcon}
          />
          <Text
            style={[
              styles.nomorText,
              { color: nomorSuratIzin ? colors.textDark : colors.warningFg },
            ]}
            numberOfLines={1}
          >
            {nomorSuratIzin || "Belum Ada Nomor Surat Izin"}
          </Text>
        </View>

        <View style={styles.dateRow}>
          <View style={styles.dateLeft}>
            <Ionicons name="calendar-outline" size={15} color={colors.textMuted} style={styles.infoIcon} />
            <Text style={[styles.dateText, { color: colors.textSecondary }]} numberOfLines={1}>
              {formatDateIndo(item.tanggal_mulai)} s/d {formatDateIndo(item.tanggal_selesai)}
            </Text>
          </View>
          <View style={[styles.durationBadge, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}>
            <Text style={[styles.durationBadgeText, { color: colors.accentFg }]}>
              {item.jumlah_hari} {durationUnit}
            </Text>
          </View>
        </View>

        <View style={styles.reasonRow}>
          <Ionicons name="chatbox-ellipses-outline" size={15} color={colors.textMuted} style={styles.reasonIcon} />
          <Text style={[styles.reasonText, { color: colors.textMuted }]} numberOfLines={2}>
            Alasan: <Text style={[styles.reasonValueText, { color: colors.textDark }]}>{item.alasan_cuti || "-"}</Text>
          </Text>
        </View>

        {Boolean(item.catatan_atasan) && (
          <Text style={[styles.noteText, { color: colors.successFg }]} numberOfLines={1}>
            Catatan: {item.catatan_atasan}
          </Text>
        )}

        {/* Single-Row Card Actions:
            - PENGAJUAN: [Setujui] | [Tolak] | [Form Cuti] | [...]
            - DISETUJUI: [Surat Izin (TTE) / Berkas v] | [Form Cuti] | [...]
            - DITOLAK:   [Form Cuti] | [...] */}
        <View style={[styles.actionRow, { borderTopColor: colors.glassBorder }]}>
          {canWrite && isPengajuan && (
            <>
              <TouchableOpacity
                testID={item.id != null ? `inbox-cuti-approve-btn-${item.id}` : undefined}
                style={[styles.approveBtn, { backgroundColor: colors.successFg }, isProcessing && styles.btnDisabled]}
                onPress={() => openApproveModal(item, "approve")}
                disabled={isProcessing}
                activeOpacity={0.8}
              >
                <Ionicons name="checkmark-circle-outline" size={14} color={colors.accentOnSolid} />
                <Text style={[styles.secondaryActionText, { color: colors.accentOnSolid }]} numberOfLines={1}>Setujui</Text>
              </TouchableOpacity>

              <TouchableOpacity
                testID={item.id != null ? `inbox-cuti-reject-btn-${item.id}` : undefined}
                style={[styles.rejectBtn, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }, isProcessing && styles.btnDisabled]}
                onPress={() => item.id && openConfirmDialog(item.id, "DITOLAK", empName)}
                disabled={isProcessing}
                activeOpacity={0.8}
              >
                <Ionicons name="close-circle-outline" size={14} color={colors.dangerFg} />
                <Text style={[styles.secondaryActionText, { color: colors.dangerFg }]} numberOfLines={1}>Tolak</Text>
              </TouchableOpacity>
            </>
          )}

          {isSetuju && (
            <TouchableOpacity
              testID={item.id != null ? `inbox-cuti-berkas-btn-${item.id}` : undefined}
              style={[styles.primaryActionBtn, { backgroundColor: berkasBtnBg, borderColor: berkasBtnBorder }]}
              onPress={() => openBerkasModal(item)}
              activeOpacity={0.8}
            >
              <Ionicons
                name={hasDigitalSurat ? "ribbon-outline" : uploadedCount > 0 ? "folder-open-outline" : "cloud-upload-outline"}
                size={14}
                color={berkasBtnFg}
              />
              <Text style={[styles.secondaryActionText, { color: berkasBtnFg }]} numberOfLines={1}>
                {berkasBtnLabel}
              </Text>
              <Ionicons name="chevron-down" size={12} color={berkasBtnFg} />
            </TouchableOpacity>
          )}

          <TouchableOpacity
            testID={item.id != null ? `inbox-cuti-form-btn-${item.id}` : undefined}
            style={[styles.primaryActionBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
            onPress={() => openPreview(item, "formulir")}
            activeOpacity={0.8}
          >
            <Ionicons name="eye-outline" size={14} color={colors.accentFg} />
            <Text style={[styles.secondaryActionText, { color: colors.accentFg }]} numberOfLines={1}>Form Cuti</Text>
          </TouchableOpacity>

          {canWrite && (
            <TouchableOpacity
              testID={item.id != null ? `inbox-cuti-more-btn-${item.id}` : undefined}
              style={[styles.moreActionBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
              onPress={() => setMoreItem(item)}
              disabled={isProcessing}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`Aksi lainnya untuk ${empName}`}
            >
              <Ionicons name="ellipsis-horizontal" size={16} color={colors.textSecondary} />
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  const berkasDigitalSurat = Boolean(berkasItem?.surat_keluar_id || berkasItem?.surat_keluar);
  const berkasHasFormulir = Boolean(berkasItem?.scan_formulir_path);
  const berkasHasSuratIzin = Boolean(berkasItem?.scan_surat_izin_path || berkasItem?.scan_surat_path);
  const berkasSuratName = berkasItem?.scan_surat_izin_nama || berkasItem?.scan_surat_nama;

  const moreStatus = (moreItem?.status || "PENGAJUAN").toUpperCase();
  const moreIsSetuju = moreStatus === "DISETUJUI" || moreStatus === "APPROVED";
  const moreIsTolak = moreStatus === "DITOLAK" || moreStatus === "REJECTED";
  const moreIsPengajuan = moreStatus === "PENGAJUAN" || moreStatus === "PENDING";
  const moreEmpName = moreItem?.employee?.nama_lengkap || "-";

  return (
    <KepegawaianShell
      title="Pengajuan Cuti"
      subtitle={`Total ${total} permohonan cuti`}
      onBackPress={
        showBack
          ? () => {
              if (onBack) onBack();
              else nav?.goBack();
            }
          : undefined
      }
    >
      <View style={[styles.widthContainer, { maxWidth: r.size.maxContentWidth }]}>
        {/* Alternatif C FAB-First Toolbar: Row 1 Search + Refresh; Row 2 Filter permohonan + Year selector */}
        <View style={styles.searchToolbarRow}>
          <View style={[styles.searchContainer, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
            <Ionicons name="search-outline" size={18} color={colors.textSecondary} style={styles.searchIcon} />
            <TextInput
              testID="inbox-cuti-search-input"
              style={[styles.searchInput, { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}
              placeholder="Cari pengajuan cuti..."
              placeholderTextColor={colors.textSecondary}
              value={searchQuery}
              onChangeText={(text) => {
                setSearchQuery(text);
                setPage(1);
              }}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity
                testID="inbox-cuti-search-clear"
                onPress={() => {
                  setSearchQuery("");
                  setPage(1);
                }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Bersihkan pencarian"
              >
                <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            testID="inbox-cuti-refresh-btn"
            style={[styles.refreshBtn, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
            onPress={onRefresh}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Muat ulang daftar cuti"
          >
            <Ionicons name="refresh-outline" size={18} color={colors.accentFg} />
          </TouchableOpacity>
        </View>

        <View style={styles.yearFilterRow}>
          <Text
            testID="inbox-cuti-filter-label"
            style={[
              styles.filterPermohonanLabel,
              { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
            ]}
          >
            Filter permohonan
          </Text>
          <TouchableOpacity
            testID="inbox-cuti-year-trigger"
            style={[styles.yearDropdownBtn, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
            onPress={() => setYearMenuVisible(true)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Filter tahun pengajuan cuti"
          >
            <Ionicons name="calendar-outline" size={15} color={colors.accentFg} />
            <Text style={[styles.yearDropdownText, { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]} numberOfLines={1}>
              {YEAR_OPTIONS.find((y) => y.key === selectedYear)?.label || "Semua Tahun"}
            </Text>
            <Ionicons name="chevron-down" size={14} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>

        {/* Primary Metric Segments 4 x 1 (Semua, Pengajuan, Disetujui, Ditolak) */}
        <View style={styles.filterWrap}>
          <PortalSegmentedControl
            testID="inbox-cuti-segments"
            variant="primary"
            value={selectedFilter}
            onChange={(nextKey) => {
              setSelectedFilter(nextKey);
              setPage(1);
            }}
            colors={colors}
            fontFamily={KEPEGAWAIAN_FONT_FAMILY}
            style={{ marginBottom: 0 }}
            items={[
              {
                key: "Semua",
                label: "Semua",
                count: hasLoadedOnce || !loading ? summaryCounts.all : "—",
                tone: "primary",
                testID: "inbox-cuti-filter-Semua",
              },
              {
                key: "Pengajuan",
                label: "Pengajuan",
                count: hasLoadedOnce || !loading ? summaryCounts.PENGAJUAN : "—",
                tone: "warning",
                testID: "inbox-cuti-filter-Pengajuan",
              },
              {
                key: "Disetujui",
                label: "Disetujui",
                count: hasLoadedOnce || !loading ? summaryCounts.DISETUJUI : "—",
                tone: "success",
                testID: "inbox-cuti-filter-Disetujui",
              },
              {
                key: "Ditolak",
                label: "Ditolak",
                count: hasLoadedOnce || !loading ? summaryCounts.DITOLAK : "—",
                tone: "danger",
                testID: "inbox-cuti-filter-Ditolak",
              },
            ]}
          />
        </View>

        {loadError ? (
          <View style={[styles.errorBanner, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}>
            <Text style={[styles.errorText, { color: colors.dangerFg }]}>{loadError}</Text>
          </View>
        ) : null}

        {/* Content List */}
        <KepegawaianTransitionView
          testID="inbox-cuti-list-transition"
          transitionKey={`${selectedFilter}:${selectedYear}:${page}`}
          variant="tab"
          style={{ flex: 1, minHeight: 0 }}
        >
        {loading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={colors.accentFg} />
            <Text style={[styles.loadingText, { color: colors.textMuted }]}>Memuat inbox permohonan cuti...</Text>
          </View>
        ) : (
          <FlatList
            ref={flatListRef}
            data={filteredRequests}
            keyExtractor={(item, index) => item.id?.toString() || index.toString()}
            renderItem={renderItem}
            contentContainerStyle={[styles.listContent, { paddingBottom: showBack ? 32 : bottomInset }]}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={colors.accentFg}
                colors={[colors.accentSolid]}
              />
            }
            ListFooterComponent={
              filteredRequests.length > 0 || lastPage > 1 ? (
                <View
                  testID="inbox-cuti-pagination"
                  style={[
                    styles.paginationRow,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                    shadowXs,
                  ]}
                >
                  <TouchableOpacity
                    testID="inbox-cuti-prev-page"
                    style={[
                      styles.pageBtn,
                      { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                      page <= 1 && styles.pageBtnDisabled,
                    ]}
                    disabled={page <= 1}
                    onPress={() => goToPage(Math.max(1, page - 1))}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="chevron-back" size={16} color={page <= 1 ? colors.textMuted : colors.textDark} />
                    <Text style={[styles.pageBtnText, { color: page <= 1 ? colors.textMuted : colors.textDark }]}>Sebelumnya</Text>
                  </TouchableOpacity>

                  <Text style={[styles.pageInfoText, { color: colors.textMuted }]}>
                    Hal {page} dari {lastPage}
                  </Text>

                  <TouchableOpacity
                    testID="inbox-cuti-next-page"
                    style={[
                      styles.pageBtn,
                      { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                      page >= lastPage && styles.pageBtnDisabled,
                    ]}
                    disabled={page >= lastPage}
                    onPress={() => goToPage(Math.min(lastPage, page + 1))}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.pageBtnText, { color: page >= lastPage ? colors.textMuted : colors.textDark }]}>Berikutnya</Text>
                    <Ionicons name="chevron-forward" size={16} color={page >= lastPage ? colors.textMuted : colors.textDark} />
                  </TouchableOpacity>
                </View>
              ) : null
            }
            ListEmptyComponent={
              <View style={styles.emptyContainer}>
                <Ionicons name="calendar-outline" size={48} color={colors.textMuted} />
                <Text style={[styles.emptyTitle, { color: colors.textDark }]}>
                  {selectedFilter === "Ditolak"
                    ? "Tidak ada permohonan cuti ditolak."
                    : selectedFilter === "Pengajuan"
                    ? "Tidak Ada Pengajuan Baru"
                    : selectedFilter === "Disetujui"
                    ? "Belum Ada Cuti Disetujui"
                    : "Tidak Ada Permohonan Cuti"}
                </Text>
                <Text style={[styles.emptySubtitle, { color: colors.textMuted }]}>
                  {selectedFilter === "Ditolak"
                    ? "Belum ada permohonan cuti pegawai yang ditolak pada periode ini."
                    : selectedFilter === "Pengajuan"
                    ? "Seluruh permohonan cuti yang masuk sudah diproses."
                    : "Belum ada pengajuan cuti pegawai dengan kriteria ini."}
                </Text>
              </View>
            }
          />
        )}
        </KepegawaianTransitionView>
      </View>

      {/* Reject / Revert / Delete Confirmation Modal */}
      {confirmVisible && confirmTarget && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setConfirmVisible(false)}>
          <View style={styles.modalOverlay}>
            <View style={[styles.confirmBox, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder, borderWidth: 1 }]}>
              <View
                style={[
                  styles.confirmIconContainer,
                  {
                    backgroundColor:
                      confirmTarget.action === "PENGAJUAN" ? colors.warningBg : colors.dangerBg,
                  },
                ]}
              >
                <Ionicons
                  name={
                    confirmTarget.action === "DELETE"
                      ? "trash"
                      : confirmTarget.action === "DITOLAK"
                      ? "close-circle"
                      : "refresh-circle"
                  }
                  size={42}
                  color={confirmTarget.action === "PENGAJUAN" ? colors.warningFg : colors.dangerFg}
                />
              </View>

              <Text style={[styles.confirmTitle, { color: colors.textDark }]}>
                {confirmTarget.action === "DELETE"
                  ? "Konfirmasi Hapus Pengajuan Cuti"
                  : confirmTarget.action === "DITOLAK"
                  ? "Konfirmasi Penolakan Cuti"
                  : "Kembalikan Status ke Pengajuan"}
              </Text>

              <Text style={[styles.confirmMessage, { color: colors.textSecondary }]}>
                {confirmTarget.action === "DELETE" ? (
                  <>
                    Apakah Anda yakin ingin menghapus permohonan cuti milik{" "}
                    <Text style={{ fontWeight: "700", color: colors.textDark }}>{confirmTarget.employeeName}</Text> secara permanen?
                  </>
                ) : (
                  <>
                    Apakah Anda yakin ingin memperbarui status pengajuan cuti pegawai{" "}
                    <Text style={{ fontWeight: "700", color: colors.textDark }}>{confirmTarget.employeeName}</Text>{" "}
                    menjadi <Text style={{ fontWeight: "700", color: colors.textDark }}>{confirmTarget.action}</Text>?
                  </>
                )}
              </Text>

              <View style={styles.confirmBtnRow}>
                <TouchableOpacity
                  style={[styles.confirmCancelBtn, { backgroundColor: colors.surfaceMuted }]}
                  onPress={() => setConfirmVisible(false)}
                  disabled={isUpdatingStatus}
                >
                  <Text style={[styles.confirmCancelBtnText, { color: colors.textSecondary }]}>Batal</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  testID="inbox-cuti-confirm-proceed"
                  style={[
                    styles.confirmProceedBtn,
                    {
                      backgroundColor:
                        confirmTarget.action === "PENGAJUAN" ? colors.warningFg : colors.dangerSolid,
                    },
                  ]}
                  onPress={handleExecuteConfirmAction}
                  disabled={isUpdatingStatus}
                  activeOpacity={0.8}
                >
                  {isUpdatingStatus ? (
                    <ActivityIndicator size="small" color={colors.accentOnSolid} />
                  ) : (
                    <Text style={[styles.confirmProceedBtnText, { color: colors.accentOnSolid }]}>
                      {confirmTarget.action === "DELETE" ? "Ya, Hapus" : "Ya, Lanjutkan"}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* Approve & Generate Surat Izin Cuti Modal */}
      {approveItem && (
        <Modal
          visible
          transparent
          animationType="slide"
          onRequestClose={() => !approveSubmitting && setApproveItem(null)}
        >
          <View style={styles.sheetOverlay}>
            <View style={[styles.sheetBox, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
              <View style={[styles.sheetHeader, { borderBottomColor: colors.glassBorder }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.sheetTitle, { color: colors.textDark }]}>
                    {approveMode === "regenerate"
                      ? "Terbitkan / Generate Ulang Surat Izin"
                      : "Konfirmasi Persetujuan & Generate Surat Izin Cuti"}
                  </Text>
                  <Text style={[styles.sheetSub, { color: colors.textMuted }]}>
                    {approveItem.employee?.nama_lengkap || "-"} • {approveItem.jumlah_hari} Hari ({formatDateIndo(approveItem.tanggal_mulai)} s/d {formatDateIndo(approveItem.tanggal_selesai)})
                  </Text>
                </View>
                <TouchableOpacity
                  style={[styles.sheetCloseBtn, { backgroundColor: colors.surfaceMuted }]}
                  onPress={() => !approveSubmitting && setApproveItem(null)}
                >
                  <Ionicons name="close" size={20} color={colors.textMuted} />
                </TouchableOpacity>
              </View>

              <ScrollView style={styles.sheetScroll} showsVerticalScrollIndicator={false}>
                {approveError ? (
                  <View style={[styles.inlineError, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}>
                    <Text style={[styles.errorText, { color: colors.dangerFg }]}>{approveError}</Text>
                  </View>
                ) : null}

                <View style={styles.fieldHeaderRow}>
                  <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Tanggal Penetapan Surat Izin</Text>
                  <TouchableOpacity onPress={() => handleHandleApproveToday(handleApproveDateChange)}>
                    <Text style={[styles.linkActionText, { color: colors.accentFg }]}>Hari Ini</Text>
                  </TouchableOpacity>
                </View>
                <TextInput
                  testID="approve-tanggal-input"
                  style={[styles.fieldInput, { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                  value={approveTanggalSurat}
                  onChangeText={handleApproveDateChange}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={colors.textMuted}
                />

                <View style={styles.fieldHeaderRow}>
                  <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
                    Nomor Surat Resmi (SI) {approvePreviewLoading ? "…" : ""}
                  </Text>
                  {(approveNoUrut !== approveDefaultComps.nomorUrut ||
                    approveKodeUnit !== approveDefaultComps.kodeUnit ||
                    approveKlasifikasi !== approveDefaultComps.klasifikasi ||
                    approveBulanTahun !== approveDefaultComps.bulanTahun) && (
                    <TouchableOpacity
                      onPress={() => {
                        setApproveNoUrut(approveDefaultComps.nomorUrut);
                        setApproveKodeUnit(approveDefaultComps.kodeUnit);
                        setApproveKlasifikasi(approveDefaultComps.klasifikasi);
                        setApproveBulanTahun(approveDefaultComps.bulanTahun);
                      }}
                    >
                      <Text style={[styles.linkActionText, { color: colors.accentFg }]}>Reset No. Otomatis</Text>
                    </TouchableOpacity>
                  )}
                </View>
                <View style={styles.segmentGrid}>
                  <TextInput
                    testID="approve-no-urut-input"
                    style={[styles.segmentInput, { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                    value={approveNoUrut}
                    onChangeText={(v) => setApproveNoUrut(v.replace(/^SI\.?\s*/i, ""))}
                    placeholder="No. Urut"
                    placeholderTextColor={colors.textMuted}
                  />
                  <TextInput
                    style={[styles.segmentInput, { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                    value={approveKodeUnit}
                    onChangeText={setApproveKodeUnit}
                    placeholder="/K.18/TU/"
                    placeholderTextColor={colors.textMuted}
                  />
                  <TextInput
                    style={[styles.segmentInput, { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                    value={approveKlasifikasi}
                    onChangeText={setApproveKlasifikasi}
                    placeholder="PEG.11.01"
                    placeholderTextColor={colors.textMuted}
                  />
                  <TextInput
                    style={[styles.segmentInput, { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                    value={approveBulanTahun}
                    onChangeText={setApproveBulanTahun}
                    placeholder="/B/11/2026"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>
                <View style={[styles.previewBanner, { backgroundColor: colors.successBg, borderColor: colors.successBorder }]}>
                  <Text style={[styles.previewBannerLabel, { color: colors.successFg }]}>Nomor Terbentuk:</Text>
                  <Text style={[styles.previewBannerVal, { color: colors.successFg }]}>{assembledApproveNomor}</Text>
                </View>

                <View style={styles.fieldHeaderRow}>
                  <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Catatan Persetujuan</Text>
                  <TouchableOpacity onPress={() => setApproveCatatan(approveDefaultCatatan)}>
                    <Text style={[styles.linkActionText, { color: colors.accentFg }]}>Default: {approveDefaultCatatan}</Text>
                  </TouchableOpacity>
                </View>
                <TextInput
                  testID="approve-catatan-input"
                  style={[styles.fieldInput, { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                  value={approveCatatan}
                  onChangeText={setApproveCatatan}
                  placeholder={approveDefaultCatatan}
                  placeholderTextColor={colors.textMuted}
                />

                <TouchableOpacity
                  style={[styles.collapseToggle, { borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted }]}
                  onPress={() => setApproveShowScans((v) => !v)}
                >
                  <Text style={[styles.collapseToggleText, { color: colors.textSecondary }]}>
                    Lampirkan Berkas Scan Manual / Fisik (Opsional)
                  </Text>
                  <Ionicons name={approveShowScans ? "chevron-up" : "chevron-down"} size={16} color={colors.textMuted} />
                </TouchableOpacity>

                {approveShowScans && (
                  <View style={styles.scanSlotsWrap}>
                    <TouchableOpacity
                      style={[styles.filePickBtn, { borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted }]}
                      onPress={async () => {
                        const asset = await pickScanAsset();
                        if (asset) setApproveFileFormulir(asset);
                      }}
                    >
                      <Ionicons name="document-text-outline" size={16} color={colors.accentFg} />
                      <Text style={[styles.filePickText, { color: colors.textDark }]} numberOfLines={1}>
                        {approveFileFormulir ? approveFileFormulir.name : "1. Pilih Scan Formulir Cuti (Opsional)"}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.filePickBtn, { borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted }]}
                      onPress={async () => {
                        const asset = await pickScanAsset();
                        if (asset) setApproveFileSuratIzin(asset);
                      }}
                    >
                      <Ionicons name="document-attach-outline" size={16} color={colors.successFg} />
                      <Text style={[styles.filePickText, { color: colors.textDark }]} numberOfLines={1}>
                        {approveFileSuratIzin ? approveFileSuratIzin.name : "2. Pilih Scan Surat Izin Basah (Opsional)"}
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}

                <View style={{ height: 14 }} />
              </ScrollView>

              <View style={[styles.sheetFooter, { borderTopColor: colors.glassBorder }]}>
                <TouchableOpacity
                  style={[styles.confirmCancelBtn, { backgroundColor: colors.surfaceMuted }]}
                  onPress={() => setApproveItem(null)}
                  disabled={approveSubmitting}
                >
                  <Text style={[styles.confirmCancelBtnText, { color: colors.textSecondary }]}>Batal</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID="inbox-cuti-approve-submit"
                  style={[styles.confirmProceedBtn, { backgroundColor: colors.successFg }, approveSubmitting && styles.btnDisabled]}
                  onPress={handleSubmitApprove}
                  disabled={approveSubmitting || approvePreviewLoading}
                >
                  {approveSubmitting ? (
                    <ActivityIndicator size="small" color={colors.accentOnSolid} />
                  ) : (
                    <Text style={[styles.confirmProceedBtnText, { color: colors.accentOnSolid }]}>
                      {approveMode === "regenerate" ? "Terbitkan Ulang Surat Izin" : "Ya, Lanjutkan & Terbitkan SI"}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* Berkas & Scan Management Modal */}
      {berkasItem && (
        <Modal
          visible
          transparent
          animationType="slide"
          onRequestClose={() => !berkasUploading && !berkasDeletingSlot && setBerkasItem(null)}
        >
          <View style={styles.sheetOverlay}>
            <View style={[styles.sheetBox, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
              <View style={[styles.sheetHeader, { borderBottomColor: colors.glassBorder }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.sheetTitle, { color: colors.textDark }]}>Naskah &amp; Berkas Cuti</Text>
                  <Text style={[styles.sheetSub, { color: colors.textMuted }]}>
                    {berkasItem.employee?.nama_lengkap || "-"}
                  </Text>
                </View>
                <TouchableOpacity
                  style={[styles.sheetCloseBtn, { backgroundColor: colors.surfaceMuted }]}
                  onPress={() => setBerkasItem(null)}
                >
                  <Ionicons name="close" size={20} color={colors.textMuted} />
                </TouchableOpacity>
              </View>

              <ScrollView style={styles.sheetScroll} showsVerticalScrollIndicator={false}>
                {berkasError ? (
                  <View style={[styles.inlineError, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}>
                    <Text style={[styles.errorText, { color: colors.dangerFg }]}>{berkasError}</Text>
                  </View>
                ) : null}

                <TouchableOpacity
                  testID="berkas-action-digital-tte"
                  disabled={!berkasDigitalSurat && !canWrite}
                  style={[styles.berkasMenuRow, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                  onPress={() => {
                    const target = berkasItem;
                    setBerkasItem(null);
                    if (berkasDigitalSurat) {
                      openPreview(target, "surat_izin");
                    } else if (canWrite) {
                      openApproveModal(target, "approve");
                    }
                  }}
                >
                  <Ionicons name="ribbon-outline" size={18} color={berkasDigitalSurat ? colors.successFg : colors.warningFg} />
                  <Text style={[styles.berkasMenuLabel, { color: colors.textDark }]}>Surat Izin (Digital TTE)</Text>
                  <Text style={[styles.berkasBadgeText, { color: berkasDigitalSurat ? colors.successFg : colors.warningFg }]}>
                    {berkasDigitalSurat ? "Lihat" : "Generate"}
                  </Text>
                </TouchableOpacity>

                {canWrite && (
                  <TouchableOpacity
                    testID="berkas-action-regenerate"
                    style={[styles.berkasMenuRow, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                    onPress={() => {
                      const target = berkasItem;
                      setBerkasItem(null);
                      openApproveModal(target, "regenerate");
                    }}
                  >
                    <Ionicons name="refresh-outline" size={18} color={colors.successFg} />
                    <Text style={[styles.berkasMenuLabel, { color: colors.textDark }]}>Generate Ulang Surat Izin</Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  testID="berkas-action-scan-formulir"
                  disabled={!berkasHasFormulir}
                  style={[styles.berkasMenuRow, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }, !berkasHasFormulir && styles.btnDisabled]}
                  onPress={() => {
                    const target = berkasItem;
                    setBerkasItem(null);
                    void handleOpenLeaveScan(target, "formulir");
                  }}
                >
                  <Ionicons name="document-text-outline" size={18} color={berkasHasFormulir ? colors.accentFg : colors.textMuted} />
                  <Text style={[styles.berkasMenuLabel, { color: colors.textDark }]}>Formulir (Scan Basah)</Text>
                  <Text style={[styles.berkasBadgeText, { color: berkasHasFormulir ? colors.accentFg : colors.textMuted }]}>
                    {berkasHasFormulir ? "Lihat" : "Belum ada"}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  testID="berkas-action-scan-surat-izin"
                  disabled={!berkasHasSuratIzin}
                  style={[styles.berkasMenuRow, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }, !berkasHasSuratIzin && styles.btnDisabled]}
                  onPress={() => {
                    const target = berkasItem;
                    setBerkasItem(null);
                    void handleOpenLeaveScan(target, "surat_izin");
                  }}
                >
                  <Ionicons name="checkmark-done-outline" size={18} color={berkasHasSuratIzin ? colors.successFg : colors.textMuted} />
                  <Text style={[styles.berkasMenuLabel, { color: colors.textDark }]}>Surat Izin (Scan Fisik)</Text>
                  <Text style={[styles.berkasBadgeText, { color: berkasHasSuratIzin ? colors.successFg : colors.textMuted }]}>
                    {berkasHasSuratIzin ? "Lihat" : "Belum ada"}
                  </Text>
                </TouchableOpacity>

                {canWrite && (
                  <View style={styles.scanManageSection}>
                    <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Unggah / Kelola Berkas Fisik</Text>

                    {berkasItem.scan_formulir_nama ? (
                      <View style={[styles.activeFileRow, { borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted }]}>
                        <Text style={[styles.activeFileName, { color: colors.textDark }]} numberOfLines={1}>
                          Formulir: {berkasItem.scan_formulir_nama}
                        </Text>
                        <TouchableOpacity
                          testID="berkas-delete-formulir"
                          disabled={berkasDeletingSlot === "formulir" || berkasUploading}
                          onPress={() => void handleDeleteBerkasScan("formulir")}
                        >
                          <Text style={[styles.deleteLinkText, { color: colors.dangerFg }]}>
                            {berkasDeletingSlot === "formulir" ? "Menghapus..." : "Hapus"}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ) : null}

                    <TouchableOpacity
                      testID="berkas-pick-formulir"
                      style={[styles.filePickBtn, { borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted }]}
                      onPress={async () => {
                        const asset = await pickScanAsset();
                        if (asset) setBerkasFileFormulir(asset);
                      }}
                    >
                      <Ionicons name="cloud-upload-outline" size={16} color={colors.accentFg} />
                      <Text style={[styles.filePickText, { color: colors.textDark }]} numberOfLines={1}>
                        {berkasFileFormulir ? berkasFileFormulir.name : "Pilih Scan Formulir (PDF/JPG/PNG)"}
                      </Text>
                    </TouchableOpacity>

                    {berkasSuratName ? (
                      <View style={[styles.activeFileRow, { borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted }]}>
                        <Text style={[styles.activeFileName, { color: colors.textDark }]} numberOfLines={1}>
                          Surat Izin: {berkasSuratName}
                        </Text>
                        <TouchableOpacity
                          testID="berkas-delete-surat_izin"
                          disabled={berkasDeletingSlot === "surat_izin" || berkasUploading}
                          onPress={() => void handleDeleteBerkasScan("surat_izin")}
                        >
                          <Text style={[styles.deleteLinkText, { color: colors.dangerFg }]}>
                            {berkasDeletingSlot === "surat_izin" ? "Menghapus..." : "Hapus"}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ) : null}

                    <TouchableOpacity
                      testID="berkas-pick-surat_izin"
                      style={[styles.filePickBtn, { borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted }]}
                      onPress={async () => {
                        const asset = await pickScanAsset();
                        if (asset) setBerkasFileSuratIzin(asset);
                      }}
                    >
                      <Ionicons name="cloud-upload-outline" size={16} color={colors.successFg} />
                      <Text style={[styles.filePickText, { color: colors.textDark }]} numberOfLines={1}>
                        {berkasFileSuratIzin ? berkasFileSuratIzin.name : "Pilih Scan Surat Izin Resmi (PDF/JPG/PNG)"}
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}
              </ScrollView>

              {canWrite && (
                <View style={[styles.sheetFooter, { borderTopColor: colors.glassBorder }]}>
                  <TouchableOpacity
                    style={[styles.confirmCancelBtn, { backgroundColor: colors.surfaceMuted }]}
                    onPress={() => setBerkasItem(null)}
                  >
                    <Text style={[styles.confirmCancelBtnText, { color: colors.textSecondary }]}>Tutup</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="berkas-upload-submit"
                    disabled={berkasUploading || (!berkasFileFormulir && !berkasFileSuratIzin)}
                    style={[
                      styles.confirmProceedBtn,
                      { backgroundColor: colors.accentSolid },
                      (berkasUploading || (!berkasFileFormulir && !berkasFileSuratIzin)) && styles.btnDisabled,
                    ]}
                    onPress={handleUploadBerkasScans}
                  >
                    {berkasUploading ? (
                      <ActivityIndicator size="small" color={colors.accentOnSolid} />
                    ) : (
                      <Text style={[styles.confirmProceedBtnText, { color: colors.accentOnSolid }]}>Simpan Berkas</Text>
                    )}
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>
        </Modal>
      )}

      {/* Catat Surat Izin Modal (2-Step: 1. Pilih Pegawai -> 2. Formulir Penetapan) */}
      {catatVisible && canWrite && (
        <Modal
          visible
          transparent
          animationType="slide"
          onRequestClose={() => !catatSubmitting && setCatatVisible(false)}
        >
          <View style={styles.sheetOverlay}>
            <View
              testID="catat-si-modal"
              style={[styles.sheetBox, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
            >
              <View style={[styles.sheetHeader, { borderBottomColor: colors.glassBorder }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.sheetTitle, { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                    {catatStep === "select" ? "Tambah Cuti / Catat SI" : "Catat Surat Izin Penetapan Cuti"}
                  </Text>
                  <Text style={[styles.sheetSub, { color: colors.textMuted, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                    {catatStep === "select"
                      ? "Langkah 1 dari 2 • Pilih pegawai penerima surat izin cuti."
                      : "Langkah 2 dari 2 • Lengkapi data penetapan surat izin resmi."}
                  </Text>
                </View>
                <TouchableOpacity
                  testID="catat-si-close-btn"
                  style={[styles.sheetCloseBtn, { backgroundColor: colors.surfaceMuted }]}
                  onPress={() => !catatSubmitting && setCatatVisible(false)}
                  accessibilityRole="button"
                  accessibilityLabel="Tutup Catat Surat Izin"
                >
                  <Ionicons name="close" size={20} color={colors.textMuted} />
                </TouchableOpacity>
              </View>

              <ScrollView style={styles.sheetScroll} showsVerticalScrollIndicator={false}>
                {catatError ? (
                  <View style={[styles.inlineError, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}>
                    <Text style={[styles.errorText, { color: colors.dangerFg }]}>{catatError}</Text>
                  </View>
                ) : null}

                {catatStep === "select" ? (
                  <>
                    <Text style={[styles.fieldLabel, { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                      Cari &amp; Pilih Pegawai *
                    </Text>
                    <View
                      style={[
                        styles.catatSearchWrap,
                        { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                      ]}
                    >
                      <Ionicons name="search-outline" size={16} color={colors.textSecondary} />
                      <TextInput
                        testID="catat-emp-search"
                        style={[
                          styles.catatSearchInput,
                          { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                        ]}
                        value={catatEmpSearch}
                        onChangeText={setCatatEmpSearch}
                        placeholder="Cari nama atau NIP pegawai..."
                        placeholderTextColor={colors.textMuted}
                      />
                      {catatEmpSearch.length > 0 ? (
                        <TouchableOpacity
                          onPress={() => setCatatEmpSearch("")}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          accessibilityRole="button"
                          accessibilityLabel="Bersihkan pencarian pegawai"
                        >
                          <Ionicons name="close-circle" size={16} color={colors.textSecondary} />
                        </TouchableOpacity>
                      ) : null}
                    </View>

                    {catatEmpLoading ? (
                      <ActivityIndicator size="small" color={colors.accentFg} style={{ marginVertical: 14 }} />
                    ) : catatEmployees.length === 0 ? (
                      <View
                        style={[
                          styles.emptySelectorBox,
                          { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                        ]}
                      >
                        <Text style={[styles.empPickMeta, { color: colors.textSecondary }]}>
                          Pegawai aktif tidak ditemukan.
                        </Text>
                      </View>
                    ) : (
                      <View style={styles.empPickList}>
                        {catatEmployees.map((emp) => {
                          const empKey = String(emp.id);
                          const empName = emp.nama_lengkap || emp.name || "-";
                          const empNip = emp.nip ? `NIP. ${emp.nip}` : "Tanpa NIP";
                          const empPosition = emp.jabatan || emp.position || "-";
                          const placement = splitEmployeePlacement(emp);
                          const empUnit = placement.resorName
                            ? `${placement.unitName} • ${placement.resorName}`
                            : placement.unitName;
                          const photoUrl = resolveMobilePhotoUrl(
                            emp.photo_url || emp.foto_url || emp.photo || null
                          );
                          const showPhoto = Boolean(photoUrl && !catatFailedPhotos[empKey]);
                          const ineligibleReason = getCatatEmpIneligibilityReason(emp);
                          const isSelected = String(catatSelectedEmp?.id || "") === empKey;

                          return (
                            <TouchableOpacity
                              key={empKey}
                              testID={`catat-emp-item-${emp.id}`}
                              disabled={Boolean(ineligibleReason)}
                              activeOpacity={0.82}
                              accessibilityRole="button"
                              accessibilityState={{ selected: isSelected, disabled: Boolean(ineligibleReason) }}
                              style={[
                                styles.empPickRow,
                                {
                                  backgroundColor: isSelected ? colors.activeSurface : colors.surfaceMuted,
                                  borderColor: isSelected ? colors.accentSolid : colors.glassBorder,
                                  borderWidth: isSelected ? 1.5 : 1,
                                },
                                Boolean(ineligibleReason) && styles.btnDisabled,
                              ]}
                              onPress={() => {
                                setCatatError(null);
                                setCatatSelectedEmp(emp);
                              }}
                            >
                              {showPhoto ? (
                                <Image
                                  source={{ uri: photoUrl! }}
                                  style={[styles.empAvatarPhoto, { borderColor: colors.glassBorder }]}
                                  onError={() =>
                                    setCatatFailedPhotos((prev) => ({ ...prev, [empKey]: true }))
                                  }
                                />
                              ) : (
                                <View
                                  style={[
                                    styles.empAvatarFallback,
                                    {
                                      backgroundColor: isSelected ? colors.accentSolid : colors.activeSurface,
                                      borderColor: colors.glassBorder,
                                    },
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.empAvatarInitials,
                                      {
                                        color: isSelected ? colors.accentOnSolid : colors.accentFg,
                                        fontFamily: KEPEGAWAIAN_FONT_FAMILY,
                                      },
                                    ]}
                                  >
                                    {getEmployeeInitials(empName)}
                                  </Text>
                                </View>
                              )}

                              <View style={styles.empPickBody}>
                                <Text
                                  style={[
                                    styles.empPickName,
                                    { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                                  ]}
                                  numberOfLines={1}
                                >
                                  {empName}
                                </Text>
                                <Text
                                  style={[
                                    styles.empPickNip,
                                    { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                                  ]}
                                  numberOfLines={1}
                                >
                                  {empNip}
                                </Text>
                                <Text
                                  style={[
                                    styles.empPickMeta,
                                    { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                                  ]}
                                  numberOfLines={1}
                                >
                                  {empPosition}
                                </Text>
                                {Boolean(empUnit) && (
                                  <Text
                                    style={[
                                      styles.empPickUnit,
                                      { color: colors.textMuted, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                                    ]}
                                    numberOfLines={1}
                                  >
                                    {empUnit}
                                  </Text>
                                )}
                                {ineligibleReason ? (
                                  <Text
                                    style={[
                                      styles.empIneligibleText,
                                      { color: colors.dangerFg, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                                    ]}
                                    numberOfLines={1}
                                  >
                                    {ineligibleReason}
                                  </Text>
                                ) : null}
                              </View>

                              {isSelected ? (
                                <Ionicons name="checkmark-circle" size={20} color={colors.accentFg} />
                              ) : null}
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    )}
                  </>
                ) : catatSelectedEmp ? (
                  <>
                    {(() => {
                      const emp = catatSelectedEmp;
                      const empKey = String(emp.id);
                      const empName = emp.nama_lengkap || emp.name || "-";
                      const empPosition = emp.jabatan || emp.position || "-";
                      const placement = splitEmployeePlacement(emp);
                      const empUnit = placement.resorName
                        ? `${placement.unitName} • ${placement.resorName}`
                        : placement.unitName;
                      const photoUrl = resolveMobilePhotoUrl(
                        emp.photo_url || emp.foto_url || emp.photo || null
                      );
                      const showPhoto = Boolean(photoUrl && !catatFailedPhotos[empKey]);

                      return (
                        <View
                          testID="catat-selected-emp-card"
                          style={[
                            styles.selectedEmpBox,
                            { backgroundColor: colors.activeSurface, borderColor: colors.accentSoftBorder },
                          ]}
                        >
                          {showPhoto ? (
                            <Image
                              source={{ uri: photoUrl! }}
                              style={[styles.empAvatarPhoto, { borderColor: colors.glassBorder }]}
                              onError={() =>
                                setCatatFailedPhotos((prev) => ({ ...prev, [empKey]: true }))
                              }
                            />
                          ) : (
                            <View
                              style={[
                                styles.empAvatarFallback,
                                { backgroundColor: colors.accentSolid, borderColor: colors.glassBorder },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.empAvatarInitials,
                                  { color: colors.accentOnSolid, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                                ]}
                              >
                                {getEmployeeInitials(empName)}
                              </Text>
                            </View>
                          )}

                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text
                              style={[
                                styles.selectedEmpName,
                                { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                              ]}
                              numberOfLines={1}
                            >
                              {empName}
                            </Text>
                            <Text
                              style={[styles.empPickNip, { color: colors.textSecondary }]}
                              numberOfLines={1}
                            >
                              {emp.nip ? `NIP. ${emp.nip}` : "-"}
                            </Text>
                            <Text
                              style={[styles.empPickMeta, { color: colors.textSecondary }]}
                              numberOfLines={1}
                            >
                              {[empPosition, empUnit].filter(Boolean).join(" • ")}
                            </Text>
                          </View>

                          <TouchableOpacity
                            testID="catat-change-emp-btn"
                            disabled={catatSubmitting}
                            onPress={() => {
                              setCatatError(null);
                              setCatatStep("select");
                            }}
                          >
                            <Text style={[styles.linkActionText, { color: colors.accentFg }]}>Ganti</Text>
                          </TouchableOpacity>
                        </View>
                      );
                    })()}

                    {catatBalanceLoading ? (
                      <ActivityIndicator size="small" color={colors.accentFg} style={{ marginVertical: 6 }} />
                    ) : catatBalance ? (
                      <View
                        testID="catat-balance-banner"
                        style={[
                          styles.previewBanner,
                          { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                        ]}
                      >
                        <Text style={[styles.previewBannerLabel, { color: colors.accentFg }]}>
                          Sisa Kuota ({catatLeaveYear}):
                        </Text>
                        <Text style={[styles.previewBannerVal, { color: colors.accentFg }]}>
                          {catatBalance.sisa_cuti_tersedia ?? 0} Hari
                        </Text>
                      </View>
                    ) : null}

                    <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Nomor Surat Persetujuan (SI / ST) *</Text>
                    <TextInput
                      testID="catat-nomor-input"
                      style={[styles.fieldInput, { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                      value={catatNomor}
                      onChangeText={setCatatNomor}
                      placeholder="SI.123/K.18/TU/PEG.11.01/B/11/2026"
                      placeholderTextColor={colors.textMuted}
                    />

                    <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Tanggal Terbit Surat</Text>
                    <TextInput
                      style={[styles.fieldInput, { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                      value={catatTanggalPengajuan}
                      onChangeText={setCatatTanggalPengajuan}
                      placeholder="YYYY-MM-DD"
                      placeholderTextColor={colors.textMuted}
                    />

                    <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Jenis Cuti</Text>
                    <View style={styles.jenisChipRow}>
                      {catatJenisOptions.map((opt) => {
                        const selected = catatJenis === opt;
                        return (
                          <TouchableOpacity
                            key={opt}
                            style={[
                              styles.yearChip,
                              {
                                backgroundColor: selected ? colors.accentSoft : colors.surfaceMuted,
                                borderColor: selected ? colors.accentSoftBorder : colors.glassBorder,
                              },
                            ]}
                            onPress={() => updateCatatDates(catatMulai, catatSelesai, opt)}
                          >
                            <Text style={[styles.yearChipText, { color: selected ? colors.accentFg : colors.textSecondary }]}>
                              {opt}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    <View style={styles.twoColRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Tanggal Mulai</Text>
                        <TextInput
                          testID="catat-mulai-input"
                          style={[styles.fieldInput, { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                          value={catatMulai}
                          onChangeText={(v) => updateCatatDates(v, catatSelesai, catatJenis)}
                          placeholder="YYYY-MM-DD"
                          placeholderTextColor={colors.textMuted}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Tanggal Selesai</Text>
                        <TextInput
                          testID="catat-selesai-input"
                          style={[styles.fieldInput, { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                          value={catatSelesai}
                          onChangeText={(v) => updateCatatDates(catatMulai, v, catatJenis)}
                          placeholder="YYYY-MM-DD"
                          placeholderTextColor={colors.textMuted}
                        />
                      </View>
                    </View>

                    <View style={styles.twoColRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Lama Cuti (Hari)</Text>
                        <TextInput
                          testID="catat-days-input"
                          style={[styles.fieldInput, { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                          keyboardType="numeric"
                          value={catatJumlahHari}
                          onChangeText={(v) => {
                            catatManualDaysRef.current = true;
                            setCatatJumlahHari(v.replace(/[^0-9]/g, ""));
                          }}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Telepon</Text>
                        <TextInput
                          style={[styles.fieldInput, { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                          value={catatTelepon}
                          onChangeText={setCatatTelepon}
                          placeholder="0812..."
                          placeholderTextColor={colors.textMuted}
                        />
                      </View>
                    </View>

                    <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Alasan Cuti</Text>
                    <TextInput
                      style={[styles.fieldInput, { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                      value={catatAlasan}
                      onChangeText={setCatatAlasan}
                      placeholder="Opsional (otomatis sesuai jenis cuti)"
                      placeholderTextColor={colors.textMuted}
                    />

                    <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Alamat Menjalankan Cuti</Text>
                    <TextInput
                      style={[styles.fieldInput, { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                      value={catatAlamat}
                      onChangeText={setCatatAlamat}
                      placeholder="Opsional"
                      placeholderTextColor={colors.textMuted}
                    />

                    <View style={styles.scanSlotsWrap}>
                      <TouchableOpacity
                        style={[styles.filePickBtn, { borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted }]}
                        onPress={async () => {
                          const asset = await pickScanAsset();
                          if (asset) setCatatFileFormulir(asset);
                        }}
                      >
                        <Ionicons name="document-text-outline" size={16} color={colors.accentFg} />
                        <Text style={[styles.filePickText, { color: colors.textDark }]} numberOfLines={1}>
                          {catatFileFormulir ? catatFileFormulir.name : "1. Scan Formulir (Opsional)"}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.filePickBtn, { borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted }]}
                        onPress={async () => {
                          const asset = await pickScanAsset();
                          if (asset) setCatatFileSuratIzin(asset);
                        }}
                      >
                        <Ionicons name="document-attach-outline" size={16} color={colors.successFg} />
                        <Text style={[styles.filePickText, { color: colors.textDark }]} numberOfLines={1}>
                          {catatFileSuratIzin ? catatFileSuratIzin.name : "2. Scan Surat Izin Resmi (Opsional)"}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </>
                ) : null}

                <View style={{ height: 14 }} />
              </ScrollView>

              <View style={[styles.sheetFooter, { borderTopColor: colors.glassBorder }]}>
                {catatStep === "select" ? (
                  <>
                    <TouchableOpacity
                      testID="catat-emp-cancel-btn"
                      style={[styles.confirmCancelBtn, { backgroundColor: colors.surfaceMuted }]}
                      onPress={() => setCatatVisible(false)}
                    >
                      <Text style={[styles.confirmCancelBtnText, { color: colors.textSecondary }]}>Batal</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      testID="catat-emp-continue-btn"
                      disabled={!catatSelectedEmp || catatIsMmp || Boolean(catatSelectedIneligibleReason)}
                      style={[
                        styles.confirmProceedBtn,
                        { backgroundColor: colors.accentSolid },
                        (!catatSelectedEmp || catatIsMmp || Boolean(catatSelectedIneligibleReason)) &&
                          styles.btnDisabled,
                      ]}
                      onPress={() => {
                        setCatatError(null);
                        setCatatStep("form");
                      }}
                    >
                      <Text style={[styles.confirmProceedBtnText, { color: colors.accentOnSolid }]}>
                        Lanjutkan
                      </Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <>
                    <TouchableOpacity
                      testID="catat-back-select-btn"
                      style={[styles.confirmCancelBtn, { backgroundColor: colors.surfaceMuted }]}
                      onPress={() => {
                        setCatatError(null);
                        setCatatStep("select");
                      }}
                      disabled={catatSubmitting}
                    >
                      <Text style={[styles.confirmCancelBtnText, { color: colors.textSecondary }]}>Kembali</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      testID="inbox-cuti-catat-submit"
                      disabled={
                        catatSubmitting ||
                        !catatSelectedEmp ||
                        catatIsMmp ||
                        Boolean(catatSelectedIneligibleReason)
                      }
                      style={[
                        styles.confirmProceedBtn,
                        { backgroundColor: colors.accentSolid },
                        (catatSubmitting ||
                          !catatSelectedEmp ||
                          catatIsMmp ||
                          Boolean(catatSelectedIneligibleReason)) &&
                          styles.btnDisabled,
                      ]}
                      onPress={handleSubmitCatat}
                    >
                      {catatSubmitting ? (
                        <ActivityIndicator size="small" color={colors.accentOnSolid} />
                      ) : (
                        <Text style={[styles.confirmProceedBtnText, { color: colors.accentOnSolid }]}>
                          Simpan Surat Izin
                        </Text>
                      )}
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* Year Filter Dropdown Modal */}
      {yearMenuVisible && (
        <Modal
          visible
          transparent
          animationType="fade"
          onRequestClose={() => setYearMenuVisible(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={[styles.yearMenuBox, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
              <View style={[styles.sheetHeader, { borderBottomColor: colors.glassBorder }]}>
                <Text style={[styles.sheetTitle, { color: colors.textDark }]}>Filter Tahun Cuti</Text>
                <TouchableOpacity
                  style={[styles.sheetCloseBtn, { backgroundColor: colors.surfaceMuted }]}
                  onPress={() => setYearMenuVisible(false)}
                >
                  <Ionicons name="close" size={18} color={colors.textMuted} />
                </TouchableOpacity>
              </View>
              <View style={styles.yearMenuList}>
                {YEAR_OPTIONS.map((yr) => {
                  const active = selectedYear === yr.key;
                  return (
                    <TouchableOpacity
                      key={yr.key}
                      testID={`inbox-cuti-year-${yr.key}`}
                      style={[
                        styles.berkasMenuRow,
                        {
                          backgroundColor: active ? colors.accentSoft : colors.surfaceMuted,
                          borderColor: active ? colors.accentSoftBorder : colors.glassBorder,
                        },
                      ]}
                      onPress={() => {
                        setSelectedYear(yr.key);
                        setPage(1);
                        setYearMenuVisible(false);
                      }}
                    >
                      <Ionicons
                        name="calendar-outline"
                        size={16}
                        color={active ? colors.accentFg : colors.textMuted}
                      />
                      <Text
                        style={[
                          styles.berkasMenuLabel,
                          { color: active ? colors.accentFg : colors.textDark },
                        ]}
                      >
                        {yr.label}
                      </Text>
                      {active ? (
                        <Ionicons name="checkmark-circle" size={18} color={colors.accentFg} />
                      ) : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* More Actions (...) Sheet Modal */}
      {moreItem && (
        <Modal
          visible
          transparent
          animationType="slide"
          onRequestClose={() => setMoreItem(null)}
        >
          <View testID="inbox-cuti-more-modal" style={styles.sheetOverlay}>
            <View style={[styles.sheetBox, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
              <View style={[styles.sheetHeader, { borderBottomColor: colors.glassBorder }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.sheetTitle, { color: colors.textDark }]}>Aksi Lainnya</Text>
                  <Text style={[styles.sheetSub, { color: colors.textMuted }]} numberOfLines={1}>
                    {moreEmpName} • {moreStatus}
                  </Text>
                </View>
                <TouchableOpacity
                  style={[styles.sheetCloseBtn, { backgroundColor: colors.surfaceMuted }]}
                  onPress={() => setMoreItem(null)}
                >
                  <Ionicons name="close" size={20} color={colors.textMuted} />
                </TouchableOpacity>
              </View>

              <View style={styles.moreMenuBody}>
                <TouchableOpacity
                  testID="more-action-approve"
                  style={[styles.berkasMenuRow, { backgroundColor: colors.successBg, borderColor: colors.successBorder }]}
                  onPress={() => {
                    const target = moreItem;
                    setMoreItem(null);
                    openApproveModal(target, moreIsSetuju ? "regenerate" : "approve");
                  }}
                >
                  <Ionicons
                    name={moreIsSetuju ? "refresh-outline" : "checkmark-circle-outline"}
                    size={18}
                    color={colors.successFg}
                  />
                  <Text style={[styles.berkasMenuLabel, { color: colors.successFg }]}>
                    {moreIsSetuju ? "Generate Ulang Surat" : "Setujui & Terbitkan Surat"}
                  </Text>
                </TouchableOpacity>

                {!moreIsPengajuan && (
                  <TouchableOpacity
                    testID="more-action-revert"
                    style={[styles.berkasMenuRow, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                    onPress={() => {
                      const targetId = moreItem.id;
                      setMoreItem(null);
                      if (targetId) openConfirmDialog(targetId, "PENGAJUAN", moreEmpName);
                    }}
                  >
                    <Ionicons name="arrow-undo-outline" size={18} color={colors.warningFg} />
                    <Text style={[styles.berkasMenuLabel, { color: colors.textDark }]}>Kembalikan ke Pengajuan</Text>
                  </TouchableOpacity>
                )}

                {!moreIsTolak && (
                  <TouchableOpacity
                    testID="more-action-reject"
                    style={[styles.berkasMenuRow, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}
                    onPress={() => {
                      const targetId = moreItem.id;
                      setMoreItem(null);
                      if (targetId) openConfirmDialog(targetId, "DITOLAK", moreEmpName);
                    }}
                  >
                    <Ionicons name="close-circle-outline" size={18} color={colors.dangerFg} />
                    <Text style={[styles.berkasMenuLabel, { color: colors.dangerFg }]}>Tolak Pengajuan</Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  testID="more-action-edit"
                  style={[styles.berkasMenuRow, { backgroundColor: colors.warningBg, borderColor: colors.warningBorder }]}
                  onPress={() => {
                    const target = moreItem;
                    setMoreItem(null);
                    openEdit(target);
                  }}
                >
                  <Ionicons name="create-outline" size={18} color={colors.warningFg} />
                  <Text style={[styles.berkasMenuLabel, { color: colors.warningFg }]}>Edit Pengajuan</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  testID="more-action-delete"
                  style={[styles.berkasMenuRow, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}
                  onPress={() => {
                    const targetId = moreItem.id;
                    setMoreItem(null);
                    if (targetId) openConfirmDialog(targetId, "DELETE", moreEmpName);
                  }}
                >
                  <Ionicons name="trash-outline" size={18} color={colors.dangerFg} />
                  <Text style={[styles.berkasMenuLabel, { color: colors.dangerFg }]}>Hapus Pengajuan</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* Pratinjau Formulir / Surat Izin Digital TTE Modal */}
      <FormulirCutiPrintModal
        visible={previewVisible}
        data={previewItem}
        mode={previewMode}
        onRegenerate={
          canWrite
            ? (target) => {
                setPreviewVisible(false);
                openApproveModal(target, "regenerate");
              }
            : undefined
        }
        onClose={() => setPreviewVisible(false)}
      />

      {/* Scan Viewer Modal */}
      <PortalLeaveScanModal
        styles={portalStyles}
        colors={colors}
        r={r}
        shadowLg={shadowLg}
        leaveScanModal={leaveScanModal}
        closeLeaveScanModal={closeLeaveScanModal}
      />

      {/* Edit Cuti Modal for Admin */}
      <EditCutiModal
        visible={editVisible}
        data={editItem}
        onClose={() => setEditVisible(false)}
        onSuccess={() => fetchLeaveRequests()}
      />
    </KepegawaianShell>
  );
};

function handleHandleApproveToday(onDate: (dateStr: string) => void) {
  onDate(getTodayIso());
}

const styles = StyleSheet.create({
  widthContainer: {
    flex: 1,
    width: "100%",
    alignSelf: "center",
  },
  refreshBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  errorBanner: {
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  inlineError: {
    marginBottom: 10,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  errorText: {
    fontSize: 12.5,
    fontWeight: "600",
  },

  searchToolbarRow: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 16,
    marginTop: 14,
    marginBottom: 8,
    gap: 8,
    flexShrink: 0,
  },
  searchContainer: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: Platform.select({ web: 16, default: 13.5 }),
    padding: 0,
  },
  yearFilterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 10,
    flexShrink: 0,
  },
  filterPermohonanLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
    flexShrink: 1,
  },
  yearDropdownBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    flexShrink: 0,
  },
  yearDropdownText: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  yearMenuBox: {
    width: "100%",
    maxWidth: 340,
    borderRadius: 20,
    borderWidth: 1,
    overflow: "hidden",
  },
  yearMenuList: {
    padding: 14,
  },
  moreMenuBody: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 22,
  },

  filterWrap: {
    paddingHorizontal: 16,
    marginBottom: 12,
    flexShrink: 0,
  },

  yearChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 9999,
    borderWidth: 1,
  },
  yearChipText: {
    fontSize: 11.5,
    fontWeight: "600",
  },

  listContent: {
    paddingHorizontal: 16,
    paddingTop: 2,
    paddingBottom: 24,
  },
  card: {
    borderRadius: 18,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
  },
  cardHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  badgeContainer: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  badgeJenisText: {
    fontSize: 11,
    fontWeight: "600",
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 9999,
    borderWidth: 1,
  },
  statusText: {
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.4,
  },

  empNameText: {
    fontSize: 15,
    fontWeight: "700",
  },
  empNipText: {
    fontSize: 12,
    fontWeight: "500",
    marginTop: 2,
  },
  divider: {
    height: 1,
    marginVertical: 11,
    opacity: 0.65,
  },
  nomorRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 6,
  },
  nomorText: {
    fontSize: 12.5,
    fontWeight: "600",
    flex: 1,
  },
  dateRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 6,
  },
  dateLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    minWidth: 0,
  },
  infoIcon: {
    marginRight: 6,
  },
  dateText: {
    fontSize: 12.5,
    fontWeight: "500",
    flex: 1,
  },
  durationBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 9999,
    borderWidth: 1,
  },
  durationBadgeText: {
    fontSize: 11,
    fontWeight: "700",
  },
  reasonRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 2,
  },
  reasonIcon: {
    marginRight: 6,
    marginTop: 2,
  },
  reasonText: {
    fontSize: 12.5,
    flex: 1,
    lineHeight: 18,
  },
  reasonValueText: {
    fontWeight: "600",
  },
  noteText: {
    fontSize: 11.5,
    fontWeight: "600",
    marginTop: 4,
  },

  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  primaryActionBtn: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    borderWidth: 1,
    height: 36,
    paddingHorizontal: 8,
    borderRadius: 11,
  },
  moreActionBtn: {
    width: 36,
    height: 36,
    borderWidth: 1,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  secondaryActionText: {
    fontSize: 11.5,
    fontWeight: "700",
    flexShrink: 1,
  },

  rejectBtn: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    borderWidth: 1,
    height: 36,
    paddingHorizontal: 8,
    borderRadius: 11,
  },
  approveBtn: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    height: 36,
    paddingHorizontal: 8,
    borderRadius: 11,
  },
  btnDisabled: {
    opacity: 0.55,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.7)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  confirmBox: {
    width: "100%",
    borderRadius: 20,
    padding: 24,
    alignItems: "center",
  },
  confirmIconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  confirmTitle: {
    fontSize: 17,
    fontWeight: "700",
    textAlign: "center",
    marginBottom: 8,
  },
  confirmMessage: {
    fontSize: 13,
    textAlign: "center",
    lineHeight: 19,
    marginBottom: 20,
  },
  confirmBtnRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    width: "100%",
  },
  confirmCancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  confirmCancelBtnText: {
    fontSize: 14,
    fontWeight: "700",
  },
  confirmProceedBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  confirmProceedBtnText: {
    fontSize: 13.5,
    fontWeight: "700",
    textAlign: "center",
  },

  sheetOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.72)",
    justifyContent: "flex-end",
  },
  sheetBox: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    maxHeight: "90%",
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    gap: 10,
  },
  sheetTitle: {
    fontSize: 15.5,
    fontWeight: "700",
  },
  sheetSub: {
    fontSize: 12,
    marginTop: 2,
  },
  sheetCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetScroll: {
    paddingHorizontal: 18,
    paddingTop: 12,
  },
  sheetFooter: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderTopWidth: 1,
  },
  fieldHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 10,
    marginBottom: 6,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: "700",
    marginTop: 8,
    marginBottom: 5,
  },
  linkActionText: {
    fontSize: 12,
    fontWeight: "700",
  },
  fieldInput: {
    borderWidth: 1,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
  },
  segmentGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  segmentInput: {
    flexGrow: 1,
    minWidth: "46%",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12.5,
    fontWeight: "600",
    textAlign: "center",
  },
  previewBanner: {
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  previewBannerLabel: {
    fontSize: 11.5,
    fontWeight: "600",
  },
  previewBannerVal: {
    fontSize: 12,
    fontWeight: "700",
    flexShrink: 1,
  },
  collapseToggle: {
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  collapseToggleText: {
    fontSize: 12,
    fontWeight: "600",
  },
  scanSlotsWrap: {
    marginTop: 10,
    gap: 8,
  },
  filePickBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  filePickText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: "600",
  },
  berkasMenuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 8,
  },
  berkasMenuLabel: {
    flex: 1,
    fontSize: 13,
    fontWeight: "600",
  },
  berkasBadgeText: {
    fontSize: 11.5,
    fontWeight: "700",
  },
  scanManageSection: {
    marginTop: 6,
    gap: 8,
    paddingBottom: 12,
  },
  activeFileRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  activeFileName: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
  },
  deleteLinkText: {
    fontSize: 12,
    fontWeight: "700",
  },
  catatSearchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 44,
  },
  catatSearchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 13.5,
    paddingVertical: 8,
  },
  emptySelectorBox: {
    marginTop: 10,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    alignItems: "center",
  },
  selectedEmpBox: {
    marginTop: 8,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  selectedEmpName: {
    fontSize: 13.5,
    fontWeight: "600",
  },
  empPickList: {
    marginTop: 10,
    gap: 8,
  },
  empPickRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  empAvatarPhoto: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    flexShrink: 0,
  },
  empAvatarFallback: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  empAvatarInitials: {
    fontSize: 13,
    fontWeight: "600",
  },
  empPickBody: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  empPickName: {
    fontSize: 13.5,
    fontWeight: "600",
  },
  empPickNip: {
    fontSize: 12,
  },
  empPickMeta: {
    fontSize: 12,
  },
  empPickUnit: {
    fontSize: 11.5,
  },
  empIneligibleText: {
    fontSize: 11.5,
    fontWeight: "600",
    marginTop: 2,
  },
  jenisChipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  twoColRow: {
    flexDirection: "row",
    gap: 8,
  },

  paginationRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginTop: 4,
    borderRadius: 16,
    borderWidth: 1,
  },
  pageBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    borderWidth: 1,
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 10,
  },
  pageBtnDisabled: {
    opacity: 0.45,
  },
  pageBtnText: {
    fontSize: 12,
    fontWeight: "700",
  },
  pageInfoText: {
    fontSize: 12,
    fontWeight: "700",
  },

  loadingContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 40,
  },
  loadingText: {
    fontSize: 13,
    marginTop: 10,
  },
  emptyContainer: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 60,
    paddingHorizontal: 20,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "700",
    marginTop: 12,
  },
  emptySubtitle: {
    fontSize: 13,
    textAlign: "center",
    marginTop: 4,
  },
});
