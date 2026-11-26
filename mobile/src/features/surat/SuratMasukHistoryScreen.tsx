import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { NavigationContext, useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import {
  SURAT_FONT_FAMILY,
  SuratShell,
  resolveSuratCapabilities,
  useSuratTheme,
  type SuratThemeColors,
} from "./SuratShell";
import { PortalSegmentedControl } from "../dashboard/PortalSegmentedControl";
import { formatDateIndo } from "../dashboard/portalHelpers";
import { GlassCard } from "../../components/ui/GlassCard";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import {
  SURAT_DITERUSKAN_DEFAULTS,
  SuratDisposisiPrintPreviewModal,
  type SuratDisposisiItem,
} from "./SuratDisposisiPrintPreviewModal";
import { usePermissions } from "../../lib/permissions";
import { apiClient } from "../../lib/api/client";
import { normalizeError } from "../../lib/api/errors";
import { getSessionVersion } from "../../lib/auth/tokenStorage";
import { useForegroundRefresh } from "../../hooks/useForegroundRefresh";

export interface SuratDisposisiRecord {
  diteruskan_json?: string[] | null;
  instruksi_json?: string[] | null;
  catatan?: string | null;
  ka_subbag_tu_id?: number | null;
  kepala_balai_id?: number | null;
}

export interface SuratMasukRecord {
  id: number | string;
  no_agenda: string;
  tanggal_agenda?: string | null;
  indeks?: string | null;
  kode?: string | null;
  no_surat: string;
  referensi?: string | null;
  tanggal_penyelesaian?: string | null;
  tanggal_surat?: string | null;
  asal_surat?: string | null;
  isi_ringkas?: string | null;
  lampiran?: string | null;
  sifat_json?: string[] | string | null;
  sifat?: string | null;
  catatan?: string | null;
  disposisi?: SuratDisposisiRecord | null;
}

interface SuratMasukHistoryScreenProps {
  navigation?: any;
  onBack?: () => void;
  onNavigateToCreate?: () => void;
}

interface RecipientLocationOption {
  id: string | number;
  name: string;
  unit_kerja?: string | null;
}

interface RecipientEmployeeOption {
  id: number | string;
  nama_lengkap: string;
  jabatan?: string | null;
  satuan_kerja?: string | null;
}

const FALLBACK_NAV_CONTEXT = React.createContext<any>(null);

export const SURAT_MASUK_SIFAT_FILTERS = [
  "Semua",
  "Biasa",
  "Penting",
  "Sangat Penting",
  "Rahasia",
] as const;

type SifatFilterKey = (typeof SURAT_MASUK_SIFAT_FILTERS)[number];

const DEFAULT_BALAI_ROOMS: RecipientLocationOption[] = [
  { id: "def-1", name: "Ka Sub Bag TU", unit_kerja: "Kantor Balai KSDA Kalimantan Timur" },
  { id: "def-2", name: "Urusan Umum dan Perlengkapan", unit_kerja: "Kantor Balai KSDA Kalimantan Timur" },
  { id: "def-3", name: "Urusan Kepegawaian", unit_kerja: "Kantor Balai KSDA Kalimantan Timur" },
  { id: "def-4", name: "Urusan Program dan Perencanaan", unit_kerja: "Kantor Balai KSDA Kalimantan Timur" },
  { id: "def-5", name: "Urusan Keuangan", unit_kerja: "Kantor Balai KSDA Kalimantan Timur" },
  { id: "def-6", name: "Urusan Evlab dan Humas", unit_kerja: "Kantor Balai KSDA Kalimantan Timur" },
  { id: "def-7", name: "Urusan Teknis", unit_kerja: "Kantor Balai KSDA Kalimantan Timur" },
  { id: "def-8", name: "Urusan Perlindungan", unit_kerja: "Kantor Balai KSDA Kalimantan Timur" },
  { id: "def-9", name: "Urusan IKN", unit_kerja: "Kantor Balai KSDA Kalimantan Timur" },
  { id: "def-10", name: "PPK FOLU NC 2030", unit_kerja: "Kantor Balai KSDA Kalimantan Timur" },
];

/**
 * Normalizes `sifat_json` (array or JSON string) / `sifat` without overwriting
 * valid unrecognized values (e.g. "Segera", "Kilat") with "Biasa".
 * Falls back to ["Biasa"] only when both fields are absent/empty.
 */
export function normalizeSifatList(item: SuratMasukRecord): string[] {
  let rawList: unknown[] = [];

  if (Array.isArray(item.sifat_json)) {
    rawList = item.sifat_json;
  } else if (typeof item.sifat_json === "string" && item.sifat_json.trim()) {
    const raw = item.sifat_json.trim();
    if (raw.startsWith("[")) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) rawList = parsed;
      } catch {
        rawList = [raw];
      }
    } else {
      rawList = [raw];
    }
  }

  const normalized = rawList
    .map((entry) => String(entry ?? "").trim())
    .filter(Boolean);
  if (normalized.length > 0) {
    return normalized;
  }

  if (typeof item.sifat === "string" && item.sifat.trim()) {
    return [item.sifat.trim()];
  }

  return ["Biasa"];
}

export function resolveSifatBadgeTokens(sifat: string, colors: SuratThemeColors) {
  const lower = sifat.trim().toLowerCase();
  if (lower.includes("sangat penting") || lower.includes("kilat")) {
    return { bg: colors.dangerBg, fg: colors.dangerFg, border: colors.dangerBorder };
  }
  if (lower.includes("rahasia")) {
    return { bg: colors.infoBg, fg: colors.infoFg, border: colors.infoBorder };
  }
  if (lower.includes("penting") || lower.includes("segera")) {
    return { bg: colors.warningBg, fg: colors.warningFg, border: colors.warningBorder };
  }
  return { bg: colors.softAccent, fg: colors.accentFg, border: colors.accentSoftBorder };
}

const ITEMS_PER_PAGE = 10;

/** Extracts selected disposition forwarding recipients (ignoring numbered print-template rows). */
export function extractForwardingRecipients(list?: string[] | null): string[] {
  if (!Array.isArray(list)) return [];
  return list
    .map((row) => String(row ?? "").trim())
    .filter((row) => row.length > 0 && !/^\d+\.\s+/.test(row));
}

function normalizeIsoDateForPatch(value?: string | null): string | null {
  if (!value) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  return trimmed.includes("T") ? trimmed.split("T")[0] : trimmed.split(" ")[0];
}

/**
 * Builds PUT /surat-masuk/{id} payload matching Desktop quick-patch and `SuratMasukRequest`,
 * preserving existing letter fields and leaving `sifat_json` untouched when not explicitly modified.
 */
export function buildSuratMasukQuickPatchPayload(
  item: SuratMasukRecord,
  selectedRecipients: string[]
) {
  const rawExisting = Array.isArray(item.disposisi?.diteruskan_json)
    ? item.disposisi!.diteruskan_json!
    : [];
  const numberedTemplateRows = rawExisting
    .map((row) => String(row ?? "").trim())
    .filter((row) => /^\d+\.\s+/.test(row));

  return {
    no_agenda: String(item.no_agenda || item.id).trim(),
    tanggal_agenda:
      normalizeIsoDateForPatch(item.tanggal_agenda) ||
      new Date().toISOString().split("T")[0],
    no_surat: String(item.no_surat || "-").trim(),
    tanggal_surat: normalizeIsoDateForPatch(item.tanggal_surat),
    tanggal_penyelesaian: normalizeIsoDateForPatch(item.tanggal_penyelesaian),
    indeks: item.indeks ?? null,
    kode: item.kode ?? null,
    referensi: item.referensi ?? null,
    asal_surat: item.asal_surat ?? null,
    isi_ringkas: item.isi_ringkas ?? null,
    lampiran: item.lampiran ?? null,
    catatan: item.catatan ?? null,
    ...(Array.isArray(item.sifat_json) ? { sifat_json: item.sifat_json } : {}),
    disposisi: {
      ...(item.disposisi || {}),
      diteruskan_json: [...numberedTemplateRows, ...selectedRecipients],
      instruksi_json: item.disposisi?.instruksi_json || [],
      catatan: item.disposisi?.catatan || "",
      ka_subbag_tu_id: item.disposisi?.ka_subbag_tu_id ?? null,
      kepala_balai_id: item.disposisi?.kepala_balai_id ?? null,
    },
  };
}

function toDisposisiPreviewItem(item: SuratMasukRecord): SuratDisposisiItem {
  const sifatList = normalizeSifatList(item);
  const rawForward = Array.isArray(item.disposisi?.diteruskan_json)
    ? item.disposisi!.diteruskan_json!.filter(Boolean)
    : [];
  const numberedRows = rawForward.filter((row) => /^\d+\.\s+/.test(row));
  const selectedTargets = rawForward.filter((row) => !/^\d+\.\s+/.test(row));

  return {
    id: item.id,
    noAgenda: item.no_agenda || String(item.id),
    noSurat: item.no_surat || "-",
    tanggalSurat: item.tanggal_surat || "-",
    terimaAgenda: item.tanggal_agenda || "-",
    asalSurat: item.asal_surat || "-",
    lampiran: item.lampiran || "-",
    perihal: item.isi_ringkas || "-",
    sifatList,
    sifat: sifatList.join(", "),
    catatan: item.disposisi?.catatan || item.catatan || "",
    diteruskanList:
      numberedRows.length > 0 ? numberedRows : [...SURAT_DITERUSKAN_DEFAULTS],
    selectedDiteruskan: selectedTargets,
    instruksiList: Array.isArray(item.disposisi?.instruksi_json)
      ? item.disposisi!.instruksi_json!
      : [],
  };
}

export const SuratMasukHistoryScreen: React.FC<SuratMasukHistoryScreenProps> = ({
  navigation,
  onBack,
}) => {
  const { colors, r, shadowXs, bottomInset, insets } = useSuratTheme();
  const contextNav = React.useContext(NavigationContext ?? FALLBACK_NAV_CONTEXT);
  const nav = navigation ?? contextNav;
  const { isSuperAdmin, isAdmin, isModuleAdmin, can, user } = usePermissions();

  const capabilities = useMemo(
    () =>
      resolveSuratCapabilities({
        isSuperAdmin,
        isAdmin,
        isModuleAdmin,
        can,
        user,
      }),
    [isSuperAdmin, isAdmin, isModuleAdmin, can, user]
  );
  const { canViewSuratMasuk, canUpdateSuratMasuk, canDeleteSuratMasuk } = capabilities;

  const [records, setRecords] = useState<SuratMasukRecord[]>([]);
  const [overallTotal, setOverallTotal] = useState<number | null>(null);
  const [activeTotal, setActiveTotal] = useState<number | null>(null);
  const [serverLastPage, setServerLastPage] = useState<number | null>(null);
  const [sifatCounts, setSifatCounts] = useState<Record<string, number> | null>(null);
  const [loading, setLoading] = useState(canViewSuratMasuk);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedSifat, setSelectedSifat] = useState<SifatFilterKey>("Semua");
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedMap, setSelectedMap] = useState<Record<string, SuratMasukRecord>>({});
  const [previewModalVisible, setPreviewModalVisible] = useState(false);

  const scrollRef = useRef<ScrollView>(null);
  const requestSeqRef = useRef(0);
  const prevDebouncedSearchRef = useRef("");

  const [activeMenuItem, setActiveMenuItem] = useState<SuratMasukRecord | null>(null);
  const [pendingMenuAction, setPendingMenuAction] = useState<{
    type: "edit" | "delete";
    item: SuratMasukRecord;
  } | null>(null);
  const [deletingItem, setDeletingItem] = useState<SuratMasukRecord | null>(null);

  const [penerusTarget, setPenerusTarget] = useState<SuratMasukRecord | null>(null);
  const [penerusSelected, setPenerusSelected] = useState<string[]>([]);
  const [penerusTab, setPenerusTab] = useState<"ruang" | "pegawai">("ruang");
  const [penerusSearch, setPenerusSearch] = useState("");
  const [penerusLocations, setPenerusLocations] = useState<RecipientLocationOption[]>([]);
  const [penerusEmployees, setPenerusEmployees] = useState<RecipientEmployeeOption[]>([]);
  const [penerusLoading, setPenerusLoading] = useState(false);
  const [penerusSaving, setPenerusSaving] = useState(false);
  const [penerusError, setPenerusError] = useState<string | null>(null);
  const [masterLoaded, setMasterLoaded] = useState(false);

  useEffect(() => {
    const trimmed = searchQuery.trim().slice(0, 200);
    if (trimmed === prevDebouncedSearchRef.current) return;
    const delay = trimmed.length === 0 ? 0 : 300;
    const timer = setTimeout(() => {
      prevDebouncedSearchRef.current = trimmed;
      setDebouncedSearch(trimmed);
      setCurrentPage(1);
    }, delay);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const fetchSuratMasuk = useCallback(
    async (isRefresh = false) => {
      if (!canViewSuratMasuk) {
        setLoading(false);
        setRefreshing(false);
        setHasLoadedOnce(true);
        return;
      }
      const reqSeq = ++requestSeqRef.current;
      const version = getSessionVersion();
      const isStale = () => reqSeq !== requestSeqRef.current || version !== getSessionVersion();

      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const res = await apiClient.get<any>("/surat-masuk", {
          params: {
            page: currentPage,
            per_page: ITEMS_PER_PAGE,
            ...(debouncedSearch ? { search: debouncedSearch } : {}),
            ...(selectedSifat !== "Semua" ? { sifat: selectedSifat } : {}),
          },
        });
        if (isStale()) return;

        const rows = Array.isArray(res.data?.data)
          ? (res.data.data as SuratMasukRecord[])
          : Array.isArray(res.data)
          ? (res.data as SuratMasukRecord[])
          : [];
        const meta = res.data?.meta;
        const nextLastPage =
          typeof meta?.last_page === "number" ? Math.max(1, meta.last_page) : null;
        const rawTotal = meta?.total ?? res.data?.total ?? rows.length;
        const numericTotal = Number(rawTotal);
        const safeTotal = Number.isFinite(numericTotal) ? numericTotal : rows.length;

        setRecords(rows);
        setServerLastPage(nextLastPage);
        setActiveTotal(safeTotal);
        if (!debouncedSearch && selectedSifat === "Semua") {
          setOverallTotal(safeTotal);
        }
        const serverCounts = meta?.sifat_counts ?? meta?.counts;
        if (serverCounts && typeof serverCounts === "object") {
          setSifatCounts(serverCounts as Record<string, number>);
        }
        if (nextLastPage !== null && currentPage > nextLastPage) {
          setCurrentPage(nextLastPage);
        }
        setHasLoadedOnce(true);
      } catch (err) {
        if (isStale()) return;
        setError(normalizeError(err).message || "Gagal memuat agenda surat masuk.");
      } finally {
        if (!isStale()) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [canViewSuratMasuk, currentPage, debouncedSearch, selectedSifat]
  );

  useFocusEffect(
    useCallback(() => {
      void fetchSuratMasuk();
    }, [fetchSuratMasuk])
  );

  useForegroundRefresh(
    useCallback(() => {
      void fetchSuratMasuk(true);
    }, [fetchSuratMasuk])
  );

  useEffect(() => {
    if (Platform.OS !== "web" || activeMenuItem || !pendingMenuAction) return;
    const action = pendingMenuAction;
    const timer = setTimeout(() => {
      setPendingMenuAction(null);
      if (typeof document !== "undefined") {
        (document.activeElement as HTMLElement | null)?.blur?.();
      }
      if (action.type === "edit") {
        nav?.navigate?.("SuratMasukForm", { item: action.item });
      } else {
        setDeletingItem(action.item);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [activeMenuItem, pendingMenuAction, nav]);

  // Fallback to local filtering/slicing when backend pagination meta.last_page is omitted (e.g., bare mock arrays).
  const localFilteredList = useMemo(() => {
    if (serverLastPage !== null) return records;
    const q = searchQuery.trim().toLowerCase();
    return records.filter((item) => {
      const sifatList = normalizeSifatList(item);
      if (
        selectedSifat !== "Semua" &&
        !sifatList.some((s) => s.toLowerCase() === selectedSifat.toLowerCase())
      ) {
        return false;
      }
      if (!q) return true;
      const recipients = extractForwardingRecipients(item.disposisi?.diteruskan_json);
      const haystack = [
        item.no_agenda,
        item.no_surat,
        item.asal_surat,
        item.isi_ringkas,
        item.kode,
        item.lampiran,
        ...recipients,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [serverLastPage, records, searchQuery, selectedSifat]);

  const totalPages =
    serverLastPage ?? Math.max(1, Math.ceil(localFilteredList.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);

  const displayedList = useMemo(
    () =>
      serverLastPage !== null
        ? records
        : localFilteredList.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE),
    [serverLastPage, records, localFilteredList, safePage]
  );

  const handleFilterChange = (nextKey: string) => {
    const nextFilter = nextKey as SifatFilterKey;
    if (nextFilter === selectedSifat) return;
    setSelectedSifat(nextFilter);
    setCurrentPage(1);
  };

  const handleGoToPage = (nextPage: number) => {
    const clamped = Math.max(1, Math.min(totalPages, nextPage));
    if (clamped === safePage) return;
    setCurrentPage(clamped);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  const toggleSelectRecord = (item: SuratMasukRecord) => {
    const key = String(item.id);
    setSelectedMap((prev) => {
      const next = { ...prev };
      if (next[key]) delete next[key];
      else next[key] = item;
      return next;
    });
  };

  const selectedVisibleCount = useMemo(
    () => displayedList.filter((item) => Boolean(selectedMap[String(item.id)])).length,
    [displayedList, selectedMap]
  );

  const allFilteredSelected =
    displayedList.length > 0 && selectedVisibleCount === displayedList.length;

  const isPartialSelection =
    selectedVisibleCount > 0 && selectedVisibleCount < displayedList.length;

  const handleToggleSelectAll = () => {
    setSelectedMap((prev) => {
      const next = { ...prev };
      if (allFilteredSelected) {
        displayedList.forEach((item) => delete next[String(item.id)]);
      } else {
        displayedList.forEach((item) => {
          next[String(item.id)] = item;
        });
      }
      return next;
    });
  };

  const selectedSuratList = useMemo(
    () => Object.values(selectedMap).map(toDisposisiPreviewItem),
    [selectedMap]
  );

  const handleTriggerMenuAction = (type: "edit" | "delete", item: SuratMasukRecord) => {
    if (Platform.OS === "web") {
      setPendingMenuAction({ type, item });
      setActiveMenuItem(null);
      return;
    }
    setActiveMenuItem(null);
    if (type === "edit") {
      nav?.navigate?.("SuratMasukForm", { item });
    } else {
      setDeletingItem(item);
    }
  };

  const confirmDelete = async () => {
    if (!deletingItem || !canDeleteSuratMasuk) return;
    const target = deletingItem;
    setDeletingItem(null);
    try {
      await apiClient.delete(`/surat-masuk/${encodeURIComponent(String(target.id))}`);
      setSelectedMap((prev) => {
        if (!prev[String(target.id)]) return prev;
        const next = { ...prev };
        delete next[String(target.id)];
        return next;
      });
      await fetchSuratMasuk(true);
    } catch (err) {
      const message = normalizeError(err).message || "Gagal menghapus surat masuk.";
      setError(message);
      Alert.alert("Gagal Menghapus", message);
    }
  };

  const handleOpenPenerusModal = async (item: SuratMasukRecord) => {
    if (!canUpdateSuratMasuk) return;
    setPenerusTarget(item);
    setPenerusSelected(extractForwardingRecipients(item.disposisi?.diteruskan_json));
    setPenerusTab("ruang");
    setPenerusSearch("");
    setPenerusError(null);

    if (masterLoaded && penerusLocations.length > 0) return;

    setPenerusLoading(true);
    try {
      const [locRes, empRes] = await Promise.all([
        apiClient
          .get<any>("/surat-masuk/locations")
          .catch(() => ({ data: { data: DEFAULT_BALAI_ROOMS } })),
        apiClient
          .get<any>("/kepegawaian/employees/select", { params: { limit: 200 } })
          .catch(() => ({ data: { data: [] } })),
      ]);

      const rawLocs = Array.isArray(locRes?.data?.data)
        ? locRes.data.data
        : Array.isArray(locRes?.data)
        ? locRes.data
        : [];
      const locsSource: RecipientLocationOption[] =
        rawLocs.length > 0 ? rawLocs : DEFAULT_BALAI_ROOMS;
      const balaiLocs = locsSource.filter((loc) =>
        (loc.unit_kerja || "").toLowerCase().includes("balai")
      );
      setPenerusLocations(balaiLocs.length > 0 ? balaiLocs : locsSource);

      const rawEmps = Array.isArray(empRes?.data?.data)
        ? (empRes.data.data as RecipientEmployeeOption[])
        : Array.isArray(empRes?.data)
        ? (empRes.data as RecipientEmployeeOption[])
        : [];
      const balaiEmps = rawEmps.filter((emp) =>
        (emp.satuan_kerja || "").toLowerCase().includes("balai")
      );
      setPenerusEmployees(balaiEmps.length > 0 ? balaiEmps : rawEmps);
      setMasterLoaded(true);
    } catch (err) {
      setPenerusError(normalizeError(err).message || "Gagal memuat daftar penerus.");
      if (penerusLocations.length === 0) setPenerusLocations(DEFAULT_BALAI_ROOMS);
    } finally {
      setPenerusLoading(false);
    }
  };

  const toggleRecipientOption = (name: string) => {
    setPenerusSelected((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]
    );
  };

  const handleSavePenerus = async () => {
    if (!penerusTarget || !canUpdateSuratMasuk || penerusSaving) return;
    setPenerusSaving(true);
    setPenerusError(null);
    const target = penerusTarget;
    const payload = buildSuratMasukQuickPatchPayload(target, penerusSelected);

    try {
      const res = await apiClient.put<any>(
        `/surat-masuk/${encodeURIComponent(String(target.id))}`,
        payload
      );
      const serverUpdated = res?.data?.data as SuratMasukRecord | undefined;
      const updatedItem: SuratMasukRecord = serverUpdated
        ? {
            ...serverUpdated,
            disposisi: serverUpdated.disposisi ?? payload.disposisi,
          }
        : {
            ...target,
            disposisi: payload.disposisi,
          };

      setRecords((prev) =>
        prev.map((row) => (String(row.id) === String(target.id) ? updatedItem : row))
      );
      setSelectedMap((prev) =>
        prev[String(target.id)] ? { ...prev, [String(target.id)]: updatedItem } : prev
      );
      setPenerusTarget(null);
    } catch (err) {
      setPenerusError(
        normalizeError(err).message || "Gagal menyimpan penerus disposisi."
      );
    } finally {
      setPenerusSaving(false);
    }
  };

  const filteredModalLocations = useMemo(() => {
    const q = penerusSearch.trim().toLowerCase();
    if (!q) return penerusLocations;
    return penerusLocations.filter((loc) =>
      `${loc.name || ""} ${loc.unit_kerja || ""}`.toLowerCase().includes(q)
    );
  }, [penerusLocations, penerusSearch]);

  const filteredModalEmployees = useMemo(() => {
    const q = penerusSearch.trim().toLowerCase();
    if (!q) return penerusEmployees;
    return penerusEmployees.filter((emp) =>
      `${emp.nama_lengkap || ""} ${emp.jabatan || ""}`.toLowerCase().includes(q)
    );
  }, [penerusEmployees, penerusSearch]);

  const hasActiveFilter = Boolean(searchQuery.trim()) || selectedSifat !== "Semua";
  const displayedHeaderCount =
    serverLastPage !== null
      ? activeTotal ?? overallTotal ?? records.length
      : hasActiveFilter
      ? localFilteredList.length
      : overallTotal ?? records.length;
  const headerSubtitle = !canViewSuratMasuk
    ? "Akses terbatas"
    : loading && !hasLoadedOnce
    ? "Memuat agenda..."
    : `${displayedHeaderCount.toLocaleString("id-ID")} surat masuk`;

  const catCount = (key: Exclude<SifatFilterKey, "Semua">): number | string =>
    typeof sifatCounts?.[key] === "number" ? sifatCounts[key] : "—";

  const semuaCount: number | string = hasLoadedOnce
    ? overallTotal ?? records.length
    : "—";

  const canShowRowMenu = canUpdateSuratMasuk || canDeleteSuratMasuk;
  const maxWidth = r.size.maxContentWidth;

  if (!canViewSuratMasuk) {
    return (
      <SuratShell
        title="Agenda Surat Masuk"
        subtitle="Akses terbatas"
        onBackPress={onBack}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: bottomInset, maxWidth, alignSelf: "center", width: "100%" },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <GlassCard
            testID="surat-masuk-restricted-card"
            style={[
              styles.restrictedCard,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              shadowXs,
            ]}
          >
            <View
              style={[
                styles.restrictedIconBox,
                { backgroundColor: colors.softAccent, borderColor: colors.accentSoftBorder },
              ]}
            >
              <Ionicons name="lock-closed-outline" size={26} color={colors.accentFg} />
            </View>
            <Text style={[styles.restrictedTitle, { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY }]}>
              Akses Khusus Admin Persuratan
            </Text>
            <Text style={[styles.restrictedDesc, { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY }]}>
              Agenda &amp; Disposisi Surat Masuk dikelola oleh Admin Persuratan / Tata Usaha. Anda
              tetap dapat mengelola Agenda Surat Keluar dan membuat Tata Naskah Dinas.
            </Text>
            <TouchableOpacity
              testID="surat-masuk-go-keluar-btn"
              onPress={() => nav?.navigate?.("Keluar")}
              style={[styles.restrictedCta, { backgroundColor: colors.accentSolid }]}
              accessibilityRole="button"
              accessibilityLabel="Buka Agenda Surat Keluar"
              activeOpacity={0.85}
            >
              <Ionicons name="paper-plane-outline" size={16} color={colors.accentOnSolid} />
              <Text style={[styles.restrictedCtaText, { color: colors.accentOnSolid, fontFamily: SURAT_FONT_FAMILY }]}>
                Buka Agenda Surat Keluar
              </Text>
            </TouchableOpacity>
          </GlassCard>
        </ScrollView>
      </SuratShell>
    );
  }

  return (
    <SuratShell
      title="Agenda Surat Masuk"
      subtitle={headerSubtitle}
      onBackPress={onBack}
    >
      <ScrollView
        ref={scrollRef}
        testID="surat-masuk-scroll"
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: bottomInset, maxWidth, alignSelf: "center", width: "100%" },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void fetchSuratMasuk(true)}
            tintColor={colors.accentFg}
            colors={[colors.accentSolid]}
          />
        }
      >
        {/* 1. FAB-first Search & Refresh Toolbar */}
        <View style={styles.toolbarRow}>
          <View
            style={[
              styles.searchBox,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              shadowXs,
            ]}
          >
            <Ionicons name="search-outline" size={17} color={colors.textSecondary} />
            <TextInput
              testID="surat-masuk-search-input"
              style={[styles.searchInput, { color: colors.textDark, fontFamily: SURAT_FONT_FAMILY }]}
              placeholder="Cari agenda atau surat..."
              placeholderTextColor={colors.textSecondary}
              value={searchQuery}
              onChangeText={setSearchQuery}
              returnKeyType="search"
              accessibilityLabel="Cari agenda atau surat"
            />
            {searchQuery ? (
              <TouchableOpacity
                testID="surat-masuk-search-clear-btn"
                onPress={() => setSearchQuery("")}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Hapus pencarian"
              >
                <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            ) : null}
          </View>

          <TouchableOpacity
            testID="surat-masuk-refresh-btn"
            onPress={() => void fetchSuratMasuk(true)}
            style={[
              styles.refreshBtn,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              shadowXs,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Muat ulang agenda surat masuk"
            activeOpacity={0.8}
          >
            <Ionicons name="refresh-outline" size={19} color={colors.accentFg} />
          </TouchableOpacity>
        </View>

        {/* 2. Priority Metric Filters 3 + 2 (Semua, Biasa, Penting / Sangat Penting, Rahasia) */}
        <View testID="surat-masuk-filter-chips">
          <PortalSegmentedControl
            testID="surat-masuk-filter-primary"
            variant="primary"
            value={selectedSifat}
            onChange={handleFilterChange}
            colors={colors}
            fontFamily={SURAT_FONT_FAMILY}
            style={{ marginBottom: 6 }}
            items={[
              {
                key: "Semua",
                label: "Semua",
                count: typeof semuaCount === "number" ? semuaCount.toLocaleString("id-ID") : semuaCount,
                tone: "primary",
                testID: "surat-masuk-filter-Semua",
              },
              {
                key: "Biasa",
                label: "Biasa",
                count: catCount("Biasa"),
                tone: "primary",
                testID: "surat-masuk-filter-Biasa",
              },
              {
                key: "Penting",
                label: "Penting",
                count: catCount("Penting"),
                tone: "warning",
                testID: "surat-masuk-filter-Penting",
              },
            ]}
          />
          <PortalSegmentedControl
            testID="surat-masuk-filter-secondary"
            variant="secondary"
            value={selectedSifat}
            onChange={handleFilterChange}
            colors={colors}
            fontFamily={SURAT_FONT_FAMILY}
            style={{ marginBottom: 2 }}
            items={[
              {
                key: "Sangat Penting",
                label: "Sangat Penting",
                icon: "alert-circle-outline",
                count: catCount("Sangat Penting"),
                tone: "danger",
                testID: "surat-masuk-filter-Sangat Penting",
              },
              {
                key: "Rahasia",
                label: "Rahasia",
                icon: "lock-closed-outline",
                count: catCount("Rahasia"),
                tone: "info",
                testID: "surat-masuk-filter-Rahasia",
              },
            ]}
          />
        </View>

        {/* 3. Compact Bulk Selection Toolbar */}
        {displayedList.length > 0 ? (
          <View
            testID="surat-masuk-selection-bar"
            style={[
              styles.selectionBar,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              shadowXs,
            ]}
          >
            <TouchableOpacity
              testID="surat-masuk-select-all-btn"
              onPress={handleToggleSelectAll}
              style={styles.selectAllBtn}
              accessibilityRole="checkbox"
              accessibilityState={{
                checked: allFilteredSelected ? true : isPartialSelection ? "mixed" : false,
              }}
              accessibilityLabel={
                allFilteredSelected ? "Batalkan pilihan semua surat" : "Pilih semua surat"
              }
              activeOpacity={0.78}
            >
              <Ionicons
                name={
                  allFilteredSelected
                    ? "checkmark-circle"
                    : isPartialSelection
                    ? "remove-circle-outline"
                    : "ellipse-outline"
                }
                size={21}
                color={
                  allFilteredSelected || isPartialSelection
                    ? colors.accentFg
                    : colors.textSecondary
                }
              />
              <Text
                style={[
                  styles.selectAllText,
                  { color: colors.textDark, fontFamily: SURAT_FONT_FAMILY },
                ]}
              >
                {selectedSuratList.length > 0
                  ? `${selectedSuratList.length} surat dipilih`
                  : "Pilih semua"}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              testID="surat-masuk-batch-print-btn"
              onPress={() => setPreviewModalVisible(true)}
              disabled={selectedSuratList.length === 0}
              style={[
                styles.batchPrintBtn,
                {
                  backgroundColor:
                    selectedSuratList.length > 0 ? colors.accentSolid : colors.surfaceMuted,
                  borderColor:
                    selectedSuratList.length > 0 ? colors.accentSolid : colors.glassBorder,
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Cetak disposisi ${selectedSuratList.length} surat`}
              activeOpacity={0.85}
            >
              <Ionicons
                name="print-outline"
                size={15}
                color={selectedSuratList.length > 0 ? colors.accentOnSolid : colors.textSecondary}
              />
              <Text
                style={[
                  styles.batchPrintText,
                  {
                    color: selectedSuratList.length > 0 ? colors.accentOnSolid : colors.textSecondary,
                    fontFamily: SURAT_FONT_FAMILY,
                  },
                ]}
              >
                {`Cetak disposisi (${selectedSuratList.length})`}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Error banner (preserving distinction from empty state) */}
        {error ? (
          <View
            testID="surat-masuk-error"
            style={[
              styles.errorBanner,
              { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={18} color={colors.dangerFg} />
            <Text style={[styles.errorText, { color: colors.dangerFg, fontFamily: SURAT_FONT_FAMILY }]}>
              {error}
            </Text>
            <TouchableOpacity
              testID="surat-masuk-retry-btn"
              onPress={() => void fetchSuratMasuk(true)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Coba muat ulang agenda surat masuk"
            >
              <Text style={[styles.retryText, { color: colors.dangerFg, fontFamily: SURAT_FONT_FAMILY }]}>
                Coba lagi
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* 4. List Content: Skeletons / Error / Contextual Empty / Compact Correspondence Cards */}
        {loading && !hasLoadedOnce ? (
          <View style={styles.cardList}>
            {[0, 1, 2].map((idx) => (
              <View
                key={`masuk-skel-${idx}`}
                testID="surat-masuk-skeleton"
                style={[
                  styles.itemCard,
                  { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                ]}
              >
                <View style={styles.identityRow}>
                  <View style={[styles.skelPill, { width: 112, height: 18, backgroundColor: colors.activeSurface }]} />
                  <View style={[styles.skelPill, { width: 64, height: 22, backgroundColor: colors.activeSurface }]} />
                </View>
                <View style={[styles.skelPill, { width: "86%", height: 15, backgroundColor: colors.activeSurface }]} />
                <View style={[styles.skelPill, { width: "62%", height: 12, backgroundColor: colors.activeSurface }]} />
                <View style={[styles.skelPill, { width: "74%", height: 12, backgroundColor: colors.activeSurface }]} />
                <View style={[styles.datePanel, { backgroundColor: colors.bgDark }]}>
                  <View style={styles.dateCol}>
                    <View style={[styles.skelPill, { width: "60%", height: 11, backgroundColor: colors.activeSurface }]} />
                    <View style={[styles.skelPill, { width: "72%", height: 13, backgroundColor: colors.activeSurface }]} />
                  </View>
                  <View style={[styles.dateDivider, { backgroundColor: colors.divider }]} />
                  <View style={styles.dateCol}>
                    <View style={[styles.skelPill, { width: "60%", height: 11, backgroundColor: colors.activeSurface }]} />
                    <View style={[styles.skelPill, { width: "72%", height: 13, backgroundColor: colors.activeSurface }]} />
                  </View>
                </View>
                <View style={styles.footerRow}>
                  <View style={[styles.skelPill, { width: "44%", height: 24, backgroundColor: colors.activeSurface }]} />
                  <View style={[styles.skelPill, { width: 108, height: 34, backgroundColor: colors.activeSurface }]} />
                </View>
              </View>
            ))}
          </View>
        ) : error && records.length === 0 ? null : displayedList.length === 0 ? (
          <GlassCard
            testID="surat-masuk-empty"
            style={[styles.emptyCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
          >
            <Ionicons name="mail-open-outline" size={30} color={colors.textSecondary} />
            <Text style={[styles.emptyTitle, { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY }]}>
              {searchQuery.trim()
                ? "Tidak ada surat sesuai pencarian"
                : selectedSifat !== "Semua"
                ? `Tidak ada surat sifat ${selectedSifat}`
                : "Belum ada surat masuk"}
            </Text>
            <Text style={[styles.emptySub, { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY }]}>
              {hasActiveFilter
                ? "Coba ubah kata kunci pencarian atau pilih kategori sifat surat lainnya."
                : "Ketuk tombol (+) pada navigasi bawah untuk mencatat agenda surat masuk baru."}
            </Text>
          </GlassCard>
        ) : (
          <View style={[styles.cardList, loading && styles.cardListLoading]}>
            {displayedList.map((item) => {
              const sifatList = normalizeSifatList(item);
              const primarySifat = sifatList[0] || "Biasa";
              const badgeTokens = resolveSifatBadgeTokens(primarySifat, colors);
              const isSelected = Boolean(selectedMap[String(item.id)]);
              const recipients = extractForwardingRecipients(item.disposisi?.diteruskan_json);
              const agendaText = `Agenda #${item.no_agenda || item.id}`;
              const hasLampiran = Boolean(item.lampiran?.trim());

              return (
                <View
                  key={String(item.id)}
                  testID={`surat-masuk-card-${item.id}`}
                  style={[
                    styles.itemCard,
                    {
                      backgroundColor: colors.cardBg,
                      borderColor: isSelected ? colors.accentSolid : colors.glassBorder,
                    },
                    shadowXs,
                  ]}
                >
                  {/* 1. Agenda identity row (NO tanggal agenda here!) */}
                  <View style={styles.identityRow}>
                    <TouchableOpacity
                      testID={`surat-masuk-check-${item.id}`}
                      onPress={() => toggleSelectRecord(item)}
                      style={styles.checkHit}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: isSelected }}
                      accessibilityLabel={`Pilih ${agendaText}`}
                      activeOpacity={0.75}
                    >
                      <Ionicons
                        name={isSelected ? "checkmark-circle" : "ellipse-outline"}
                        size={21}
                        color={isSelected ? colors.accentFg : colors.textSecondary}
                      />
                    </TouchableOpacity>

                    <Text
                      testID={`surat-masuk-agenda-${item.id}`}
                      style={[
                        styles.agendaLabel,
                        { color: colors.accentFg, fontFamily: SURAT_FONT_FAMILY },
                      ]}
                    >
                      {agendaText}
                    </Text>

                    <View style={styles.identityRight}>
                      <View
                        testID={`surat-masuk-sifat-${item.id}`}
                        style={[
                          styles.sifatBadge,
                          { backgroundColor: badgeTokens.bg },
                        ]}
                      >
                        <Text
                          style={[
                            styles.sifatBadgeText,
                            { color: badgeTokens.fg, fontFamily: SURAT_FONT_FAMILY },
                          ]}
                        >
                          {primarySifat}
                        </Text>
                      </View>

                      {canShowRowMenu ? (
                        <TouchableOpacity
                          testID={`surat-masuk-menu-btn-${item.id}`}
                          onPress={() => setActiveMenuItem(item)}
                          style={styles.menuTrigger}
                          accessibilityRole="button"
                          accessibilityLabel="Menu tindakan surat masuk"
                          activeOpacity={0.75}
                        >
                          <Ionicons name="ellipsis-vertical" size={18} color={colors.textSecondary} />
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>

                  {/* 2. Perihal & Nomor surat (terpisah penuh, natural wrap tanpa elipsis) */}
                  <View style={styles.subjectBlock}>
                    <Text
                      testID={`surat-masuk-perihal-${item.id}`}
                      style={[
                        styles.perihalText,
                        { color: colors.textDark, fontFamily: SURAT_FONT_FAMILY },
                      ]}
                    >
                      {item.isi_ringkas?.trim() || "-"}
                    </Text>
                    <Text
                      testID={`surat-masuk-nosurat-${item.id}`}
                      style={[
                        styles.noSuratText,
                        { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY },
                      ]}
                    >
                      {item.no_surat?.trim() || "-"}
                    </Text>
                  </View>

                  {/* 3. Pengirim dan Lampiran */}
                  <View style={styles.senderAttachmentRow}>
                    <View style={styles.senderItem}>
                      <Text
                        testID={`surat-masuk-asal-${item.id}`}
                        style={[
                          styles.metaText,
                          { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY },
                        ]}
                      >
                        {`Dari: ${item.asal_surat?.trim() || "—"}`}
                      </Text>
                    </View>

                    <View style={styles.attachmentItem}>
                      <Ionicons name="attach-outline" size={14} color={colors.textSecondary} />
                      <Text
                        testID={`surat-masuk-lampiran-${item.id}`}
                        style={[
                          styles.metaText,
                          { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY },
                        ]}
                      >
                        {hasLampiran ? item.lampiran!.trim() : "—"}
                      </Text>
                    </View>
                  </View>

                  {/* 4. Grouped Date Panel (satu-satunya lokasi Tanggal surat & Tanggal agenda) */}
                  <View
                    testID={`surat-masuk-date-panel-${item.id}`}
                    style={[styles.datePanel, { backgroundColor: colors.bgDark }]}
                  >
                    <View style={styles.dateCol}>
                      <Text
                        style={[
                          styles.dateLabel,
                          { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY },
                        ]}
                      >
                        Tanggal surat
                      </Text>
                      <Text
                        testID={`surat-masuk-tgl-surat-${item.id}`}
                        style={[
                          styles.dateValue,
                          { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY },
                        ]}
                      >
                        {formatDateIndo(item.tanggal_surat)}
                      </Text>
                    </View>

                    <View style={[styles.dateDivider, { backgroundColor: colors.divider }]} />

                    <View style={styles.dateCol}>
                      <Text
                        style={[
                          styles.dateLabel,
                          { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY },
                        ]}
                      >
                        Tanggal agenda
                      </Text>
                      <Text
                        testID={`surat-masuk-tgl-agenda-${item.id}`}
                        style={[
                          styles.dateValue,
                          { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY },
                        ]}
                      >
                        {formatDateIndo(item.tanggal_agenda)}
                      </Text>
                    </View>
                  </View>

                  {/* 5. Disposition Forwarding Footer */}
                  <View style={styles.footerRow}>
                    <View style={styles.footerLeft}>
                      <Text
                        style={[
                          styles.footerLabel,
                          { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY },
                        ]}
                      >
                        Diteruskan ke
                      </Text>
                      <Text
                        testID={`surat-masuk-diteruskan-${item.id}`}
                        style={[
                          styles.footerValue,
                          {
                            color: recipients.length > 0 ? colors.headingText : colors.textSecondary,
                            fontFamily: SURAT_FONT_FAMILY,
                          },
                        ]}
                      >
                        {recipients.length > 0 ? recipients.join(", ") : "Belum dipilih"}
                      </Text>
                    </View>

                    {canUpdateSuratMasuk ? (
                      <TouchableOpacity
                        testID={`surat-masuk-penerus-btn-${item.id}`}
                        onPress={() => void handleOpenPenerusModal(item)}
                        style={styles.penerusBtnHit}
                        accessibilityRole="button"
                        accessibilityLabel={
                          recipients.length > 0
                            ? `Ubah penerus disposisi ${agendaText}`
                            : `Pilih penerus disposisi ${agendaText}`
                        }
                        activeOpacity={0.82}
                      >
                        <View
                          style={[
                            styles.penerusBtnVisual,
                            {
                              backgroundColor: colors.softAccent,
                              borderColor: colors.accentSoftBorder,
                            },
                          ]}
                        >
                          <Ionicons name="person-add-outline" size={14} color={colors.accentFg} />
                          <Text
                            style={[
                              styles.penerusBtnText,
                              { color: colors.accentFg, fontFamily: SURAT_FONT_FAMILY },
                            ]}
                          >
                            {recipients.length > 0 ? "Ubah penerus" : "Pilih penerus"}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              );
            })}

            {/* 5. Mobile Pagination Control Card */}
            <View
              testID="surat-masuk-pagination"
              style={[
                styles.paginationCard,
                { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                shadowXs,
              ]}
            >
              <TouchableOpacity
                testID="surat-masuk-prev-page"
                disabled={safePage <= 1 || loading}
                onPress={() => handleGoToPage(safePage - 1)}
                style={[
                  styles.pageNavBtn,
                  {
                    backgroundColor: safePage <= 1 ? colors.surfaceMuted : colors.softAccent,
                    borderColor: safePage <= 1 ? colors.glassBorder : colors.accentSoftBorder,
                  },
                  safePage <= 1 && styles.pageNavBtnDisabled,
                ]}
                accessibilityRole="button"
                accessibilityState={{ disabled: safePage <= 1 || loading }}
                accessibilityLabel="Halaman sebelumnya"
                activeOpacity={0.8}
              >
                <Ionicons
                  name="chevron-back"
                  size={15}
                  color={safePage <= 1 ? colors.textSecondary : colors.accentFg}
                />
                <Text
                  style={[
                    styles.pageNavText,
                    {
                      color: safePage <= 1 ? colors.textSecondary : colors.accentFg,
                      fontFamily: SURAT_FONT_FAMILY,
                    },
                  ]}
                >
                  Sebelumnya
                </Text>
              </TouchableOpacity>

              <Text
                testID="surat-masuk-page-info"
                style={[
                  styles.pageIndicatorText,
                  { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY },
                ]}
              >
                {`Hal ${safePage} / ${totalPages}`}
              </Text>

              <TouchableOpacity
                testID="surat-masuk-next-page"
                disabled={safePage >= totalPages || loading}
                onPress={() => handleGoToPage(safePage + 1)}
                style={[
                  styles.pageNavBtn,
                  {
                    backgroundColor: safePage >= totalPages ? colors.surfaceMuted : colors.softAccent,
                    borderColor: safePage >= totalPages ? colors.glassBorder : colors.accentSoftBorder,
                  },
                  safePage >= totalPages && styles.pageNavBtnDisabled,
                ]}
                accessibilityRole="button"
                accessibilityState={{ disabled: safePage >= totalPages || loading }}
                accessibilityLabel="Halaman berikutnya"
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.pageNavText,
                    {
                      color: safePage >= totalPages ? colors.textSecondary : colors.accentFg,
                      fontFamily: SURAT_FONT_FAMILY,
                    },
                  ]}
                >
                  Berikutnya
                </Text>
                <Ionicons
                  name="chevron-forward"
                  size={15}
                  color={safePage >= totalPages ? colors.textSecondary : colors.accentFg}
                />
              </TouchableOpacity>
            </View>
          </View>
        )}
      </ScrollView>

      {/* Print Preview Disposisi (untouched official 2-Up formatting) */}
      <SuratDisposisiPrintPreviewModal
        visible={previewModalVisible}
        onClose={() => setPreviewModalVisible(false)}
        suratList={selectedSuratList}
      />

      {/* Contextual Action Menu Sheet (Edit & Hapus via Confirmation) */}
      <Modal
        visible={Boolean(activeMenuItem && canShowRowMenu)}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setActiveMenuItem(null)}
      >
        <View style={styles.sheetOverlay} accessibilityViewIsModal>
          <Pressable
            testID="surat-masuk-menu-backdrop"
            style={[styles.sheetBackdrop, { backgroundColor: colors.fabBackdrop }]}
            accessible={false}
            onPress={() => setActiveMenuItem(null)}
          />
          {activeMenuItem ? (
            <View
              testID="surat-masuk-action-menu-modal"
              style={[
                styles.sheetSurface,
                {
                  backgroundColor: colors.cardBg,
                  borderColor: colors.glassBorder,
                  paddingBottom: Math.max(20, insets.bottom + 16),
                },
              ]}
            >
              <View style={[styles.sheetHandle, { backgroundColor: colors.fabHandle }]} />
              <View style={styles.sheetHeaderRow}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.sheetTitle, { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY }]}>
                    {`Agenda #${activeMenuItem.no_agenda || activeMenuItem.id}`}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[styles.sheetSub, { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY }]}
                  >
                    {activeMenuItem.no_surat?.trim() || activeMenuItem.isi_ringkas || "Surat masuk"}
                  </Text>
                </View>
                <TouchableOpacity
                  testID="surat-masuk-menu-close"
                  onPress={() => setActiveMenuItem(null)}
                  style={[styles.sheetCloseBtn, { backgroundColor: colors.bgDark, borderColor: colors.glassBorder }]}
                  accessibilityRole="button"
                  accessibilityLabel="Tutup menu tindakan"
                  activeOpacity={0.75}
                >
                  <Ionicons name="close" size={19} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <View style={styles.menuOptionsList}>
                {canUpdateSuratMasuk ? (
                  <TouchableOpacity
                    testID="surat-masuk-menu-edit"
                    onPress={() => handleTriggerMenuAction("edit", activeMenuItem)}
                    style={[
                      styles.menuOptionBtn,
                      { backgroundColor: colors.bgDark, borderColor: colors.glassBorder },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Edit surat"
                    activeOpacity={0.82}
                  >
                    <Ionicons name="create-outline" size={18} color={colors.accentFg} />
                    <Text style={[styles.menuOptionText, { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY }]}>
                      Edit surat
                    </Text>
                    <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
                  </TouchableOpacity>
                ) : null}

                {canDeleteSuratMasuk ? (
                  <TouchableOpacity
                    testID="surat-masuk-menu-delete"
                    onPress={() => handleTriggerMenuAction("delete", activeMenuItem)}
                    style={[
                      styles.menuOptionBtn,
                      { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Hapus surat"
                    activeOpacity={0.82}
                  >
                    <Ionicons name="trash-outline" size={18} color={colors.dangerFg} />
                    <Text style={[styles.menuOptionText, { color: colors.dangerFg, fontFamily: SURAT_FONT_FAMILY }]}>
                      Hapus surat
                    </Text>
                    <Ionicons name="chevron-forward" size={16} color={colors.dangerFg} />
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          ) : null}
        </View>
      </Modal>

      {/* Pilih Penerus Disposisi Bottom Sheet (Desktop parity: Ruang Balai / Pegawai Balai) */}
      <Modal
        visible={Boolean(penerusTarget)}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setPenerusTarget(null)}
      >
        <View style={styles.sheetOverlay} accessibilityViewIsModal>
          <Pressable
            testID="surat-masuk-penerus-backdrop"
            style={[styles.sheetBackdrop, { backgroundColor: colors.fabBackdrop }]}
            accessible={false}
            onPress={() => setPenerusTarget(null)}
          />
          {penerusTarget ? (
            <View
              testID="surat-masuk-penerus-modal"
              style={[
                styles.sheetSurface,
                styles.penerusSheetMaxH,
                {
                  backgroundColor: colors.cardBg,
                  borderColor: colors.glassBorder,
                  paddingBottom: Math.max(20, insets.bottom + 14),
                },
              ]}
            >
              <View style={[styles.sheetHandle, { backgroundColor: colors.fabHandle }]} />
              <View style={styles.sheetHeaderRow}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.sheetTitle, { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY }]}>
                    Pilih Penerus Disposisi
                  </Text>
                  <Text style={[styles.sheetSub, { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY }]}>
                    {`Agenda #${penerusTarget.no_agenda || penerusTarget.id} • ${penerusSelected.length} dipilih`}
                  </Text>
                </View>
                <TouchableOpacity
                  testID="surat-masuk-penerus-close"
                  onPress={() => setPenerusTarget(null)}
                  style={[styles.sheetCloseBtn, { backgroundColor: colors.bgDark, borderColor: colors.glassBorder }]}
                  accessibilityRole="button"
                  accessibilityLabel="Tutup pemilih penerus disposisi"
                  activeOpacity={0.75}
                >
                  <Ionicons name="close" size={19} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <View
                style={[
                  styles.modalSearchBox,
                  { backgroundColor: colors.bgDark, borderColor: colors.glassBorder },
                ]}
              >
                <Ionicons name="search-outline" size={16} color={colors.textSecondary} />
                <TextInput
                  testID="surat-masuk-penerus-search"
                  style={[styles.searchInput, { color: colors.textDark, fontFamily: SURAT_FONT_FAMILY }]}
                  placeholder="Cari ruangan atau pegawai balai..."
                  placeholderTextColor={colors.textSecondary}
                  value={penerusSearch}
                  onChangeText={setPenerusSearch}
                />
              </View>

              <View style={[styles.penerusTabsRow, { backgroundColor: colors.bgDark }]}>
                {(["ruang", "pegawai"] as const).map((tabKey) => {
                  const active = penerusTab === tabKey;
                  const count =
                    tabKey === "ruang"
                      ? filteredModalLocations.length
                      : filteredModalEmployees.length;
                  return (
                    <TouchableOpacity
                      key={tabKey}
                      testID={`surat-masuk-penerus-tab-${tabKey}`}
                      onPress={() => setPenerusTab(tabKey)}
                      style={[
                        styles.penerusTabBtn,
                        active && { backgroundColor: colors.cardBg, borderColor: colors.glassBorder, borderWidth: 1 },
                      ]}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.penerusTabText,
                          {
                            color: active ? colors.accentFg : colors.textSecondary,
                            fontFamily: SURAT_FONT_FAMILY,
                          },
                        ]}
                      >
                        {`${tabKey === "ruang" ? "Ruangan Balai" : "Pegawai Balai"} (${count})`}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {penerusError ? (
                <View
                  style={[
                    styles.errorBanner,
                    { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
                  ]}
                >
                  <Ionicons name="alert-circle-outline" size={16} color={colors.dangerFg} />
                  <Text style={[styles.errorText, { color: colors.dangerFg, fontFamily: SURAT_FONT_FAMILY }]}>
                    {penerusError}
                  </Text>
                </View>
              ) : null}

              {penerusLoading ? (
                <View style={styles.penerusLoadingBox}>
                  <ActivityIndicator size="small" color={colors.accentFg} />
                  <Text style={[styles.metaText, { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY }]}>
                    Memuat data balai...
                  </Text>
                </View>
              ) : (
                <ScrollView
                  style={styles.penerusScroll}
                  contentContainerStyle={styles.penerusListContent}
                  showsVerticalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                >
                  {(penerusTab === "ruang" ? filteredModalLocations : filteredModalEmployees).length === 0 ? (
                    <Text style={[styles.penerusEmptyText, { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY }]}>
                      Tidak ada opsi penerus yang cocok.
                    </Text>
                  ) : penerusTab === "ruang" ? (
                    filteredModalLocations.map((loc) => {
                      const checked = penerusSelected.includes(loc.name);
                      return (
                        <TouchableOpacity
                          key={String(loc.id)}
                          testID={`surat-masuk-penerus-option-loc-${loc.id}`}
                          onPress={() => toggleRecipientOption(loc.name)}
                          style={[
                            styles.penerusOptionRow,
                            {
                              backgroundColor: checked ? colors.softAccent : colors.bgDark,
                              borderColor: checked ? colors.accentSoftBorder : colors.glassBorder,
                            },
                          ]}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked }}
                          activeOpacity={0.8}
                        >
                          <Ionicons
                            name="business-outline"
                            size={16}
                            color={checked ? colors.accentFg : colors.textSecondary}
                          />
                          <Text
                            style={[
                              styles.penerusOptionTitle,
                              {
                                color: checked ? colors.headingText : colors.textDark,
                                fontFamily: SURAT_FONT_FAMILY,
                              },
                            ]}
                          >
                            {loc.name}
                          </Text>
                          <Ionicons
                            name={checked ? "checkmark-circle" : "ellipse-outline"}
                            size={20}
                            color={checked ? colors.accentFg : colors.textSecondary}
                          />
                        </TouchableOpacity>
                      );
                    })
                  ) : (
                    filteredModalEmployees.map((emp) => {
                      const checked = penerusSelected.includes(emp.nama_lengkap);
                      return (
                        <TouchableOpacity
                          key={String(emp.id)}
                          testID={`surat-masuk-penerus-option-emp-${emp.id}`}
                          onPress={() => toggleRecipientOption(emp.nama_lengkap)}
                          style={[
                            styles.penerusOptionRow,
                            {
                              backgroundColor: checked ? colors.softAccent : colors.bgDark,
                              borderColor: checked ? colors.accentSoftBorder : colors.glassBorder,
                            },
                          ]}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked }}
                          activeOpacity={0.8}
                        >
                          <Ionicons
                            name="person-outline"
                            size={16}
                            color={checked ? colors.accentFg : colors.textSecondary}
                          />
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text
                              style={[
                                styles.penerusOptionTitle,
                                {
                                  color: checked ? colors.headingText : colors.textDark,
                                  fontFamily: SURAT_FONT_FAMILY,
                                },
                              ]}
                            >
                              {emp.nama_lengkap}
                            </Text>
                            {emp.jabatan ? (
                              <Text
                                style={[
                                  styles.penerusOptionSub,
                                  { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY },
                                ]}
                              >
                                {emp.jabatan}
                              </Text>
                            ) : null}
                          </View>
                          <Ionicons
                            name={checked ? "checkmark-circle" : "ellipse-outline"}
                            size={20}
                            color={checked ? colors.accentFg : colors.textSecondary}
                          />
                        </TouchableOpacity>
                      );
                    })
                  )}
                </ScrollView>
              )}

              <View style={styles.penerusFooterBtns}>
                <TouchableOpacity
                  testID="surat-masuk-penerus-cancel-btn"
                  onPress={() => setPenerusTarget(null)}
                  style={[
                    styles.modalSecondaryBtn,
                    { backgroundColor: colors.bgDark, borderColor: colors.glassBorder },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Batal memilih penerus"
                  activeOpacity={0.8}
                >
                  <Text style={[styles.modalBtnText, { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY }]}>
                    Batal
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  testID="surat-masuk-penerus-save-btn"
                  onPress={() => void handleSavePenerus()}
                  disabled={penerusSaving}
                  style={[styles.modalPrimaryBtn, { backgroundColor: colors.accentSolid }]}
                  accessibilityRole="button"
                  accessibilityLabel="Simpan penerus disposisi"
                  activeOpacity={0.85}
                >
                  {penerusSaving ? (
                    <ActivityIndicator size="small" color={colors.accentOnSolid} />
                  ) : (
                    <Text style={[styles.modalBtnText, { color: colors.accentOnSolid, fontFamily: SURAT_FONT_FAMILY }]}>
                      Simpan
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          ) : null}
        </View>
      </Modal>

      <ConfirmModal
        visible={Boolean(deletingItem)}
        title="Hapus Surat Masuk?"
        message={`Agenda #${deletingItem?.no_agenda || deletingItem?.id} (${deletingItem?.no_surat || ""}) akan dihapus dari daftar surat masuk.`}
        confirmText="Ya, Hapus"
        cancelText="Batal"
        iconName="trash-outline"
        variant="danger"
        customColors={colors}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeletingItem(null)}
      />
    </SuratShell>
  );
};

const styles = StyleSheet.create({
  scrollContent: {
    padding: 16,
    gap: 10,
  },
  toolbarRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchBox: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    paddingVertical: 8,
  },
  refreshBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  selectionBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
  },
  selectAllBtn: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingRight: 8,
    flexShrink: 1,
  },
  selectAllText: {
    fontSize: 12,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  batchPrintBtn: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  batchPrintText: {
    fontSize: 12,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  errorText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: "500",
  },
  retryText: {
    fontSize: 12,
    fontWeight: "600",
  },
  cardList: {
    gap: 11,
  },
  cardListLoading: {
    opacity: 0.65,
  },
  paginationCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    gap: 6,
  },
  pageNavBtn: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    paddingHorizontal: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  pageNavBtnDisabled: {
    opacity: 0.7,
  },
  pageNavText: {
    fontSize: 12,
    fontWeight: "600",
  },
  pageIndicatorText: {
    fontSize: 12,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
    textAlign: "center",
  },
  itemCard: {
    borderRadius: 15,
    borderWidth: 1,
    padding: 13,
    gap: 9,
  },
  identityRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 6,
    rowGap: 4,
    minHeight: 36,
  },
  checkHit: {
    width: 44,
    height: 44,
    marginLeft: -10,
    marginVertical: -6,
    alignItems: "center",
    justifyContent: "center",
  },
  agendaLabel: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 0,
    fontSize: 13.5,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  identityRight: {
    flexDirection: "row",
    alignItems: "center",
    marginLeft: "auto",
    gap: 2,
    flexShrink: 0,
  },
  sifatBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 7,
  },
  sifatBadgeText: {
    fontSize: 11.5,
    fontWeight: "500",
  },
  menuTrigger: {
    width: 44,
    height: 44,
    marginRight: -10,
    marginVertical: -6,
    alignItems: "center",
    justifyContent: "center",
  },
  subjectBlock: {
    gap: 3,
  },
  perihalText: {
    fontSize: 14,
    fontWeight: "600",
    lineHeight: 20,
  },
  noSuratText: {
    fontSize: 12,
    fontWeight: "400",
    lineHeight: 17,
    fontVariant: ["tabular-nums"],
  },
  senderAttachmentRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: 12,
    rowGap: 4,
  },
  senderItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 1,
    minWidth: 0,
  },
  attachmentItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    flexShrink: 1,
  },
  metaText: {
    fontSize: 12,
    fontWeight: "400",
    lineHeight: 17,
    flexShrink: 1,
  },
  datePanel: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  dateCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  dateDivider: {
    width: 1,
    alignSelf: "stretch",
  },
  dateLabel: {
    fontSize: 11.5,
    fontWeight: "400",
  },
  dateValue: {
    fontSize: 12.5,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  footerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  footerLeft: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  footerLabel: {
    fontSize: 11.5,
    fontWeight: "400",
  },
  footerValue: {
    fontSize: 12,
    fontWeight: "500",
    lineHeight: 17,
  },
  penerusBtnHit: {
    minHeight: 44,
    justifyContent: "center",
  },
  penerusBtnVisual: {
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 11,
    borderRadius: 9,
    borderWidth: 1,
  },
  penerusBtnText: {
    fontSize: 12,
    fontWeight: "500",
  },
  skelPill: {
    borderRadius: 6,
  },
  emptyCard: {
    padding: 26,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    gap: 8,
  },
  emptyTitle: {
    fontSize: 14.5,
    fontWeight: "600",
    textAlign: "center",
  },
  emptySub: {
    fontSize: 12,
    textAlign: "center",
    lineHeight: 18,
  },
  restrictedCard: {
    padding: 24,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    gap: 10,
    marginTop: 6,
  },
  restrictedIconBox: {
    width: 54,
    height: 54,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  restrictedTitle: {
    fontSize: 16,
    fontWeight: "600",
    textAlign: "center",
  },
  restrictedDesc: {
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
  },
  restrictedCta: {
    marginTop: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 18,
    minHeight: 44,
    borderRadius: 12,
  },
  restrictedCtaText: {
    fontSize: 13,
    fontWeight: "600",
  },
  sheetOverlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  sheetBackdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  sheetSurface: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: 18,
    paddingTop: 10,
    gap: 12,
  },
  penerusSheetMaxH: {
    maxHeight: "82%",
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 999,
    alignSelf: "center",
    marginBottom: 2,
  },
  sheetHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: "600",
  },
  sheetSub: {
    fontSize: 12,
    fontWeight: "400",
    marginTop: 2,
  },
  sheetCloseBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  menuOptionsList: {
    gap: 8,
  },
  menuOptionBtn: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  menuOptionText: {
    flex: 1,
    fontSize: 14,
    fontWeight: "500",
  },
  modalSearchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  penerusTabsRow: {
    flexDirection: "row",
    padding: 4,
    borderRadius: 11,
    gap: 4,
  },
  penerusTabBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  penerusTabText: {
    fontSize: 12,
    fontWeight: "600",
  },
  penerusLoadingBox: {
    paddingVertical: 28,
    alignItems: "center",
    gap: 8,
  },
  penerusScroll: {
    maxHeight: 280,
  },
  penerusListContent: {
    gap: 7,
    paddingVertical: 2,
  },
  penerusEmptyText: {
    textAlign: "center",
    paddingVertical: 20,
    fontSize: 12.5,
  },
  penerusOptionRow: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
  },
  penerusOptionTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: "500",
  },
  penerusOptionSub: {
    fontSize: 11.5,
    fontWeight: "400",
    marginTop: 1,
  },
  penerusFooterBtns: {
    flexDirection: "row",
    gap: 10,
    paddingTop: 4,
  },
  modalSecondaryBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  modalPrimaryBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  modalBtnText: {
    fontSize: 13.5,
    fontWeight: "600",
  },
});
