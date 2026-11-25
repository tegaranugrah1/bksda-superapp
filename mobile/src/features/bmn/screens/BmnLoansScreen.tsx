import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  Alert,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { apiClient } from "../../../lib/api/client";
import { normalizeError } from "../../../lib/api/errors";
import { getSessionVersion } from "../../../lib/auth/tokenStorage";
import { usePermissions } from "../../../lib/permissions";
import { BmnPhotoImage } from "../../../components/BmnPhotoImage";
import { ConfirmModal } from "../../../components/ui/ConfirmModal";
import { useForegroundRefresh } from "../../../hooks/useForegroundRefresh";
import { formatDateIndo } from "../../dashboard/portalHelpers";
import { formatAssetMerkTipe, getPrimaryAssetPhoto } from "../../dashboard/portalAssetHelpers";
import {
  PortalSegmentedControl,
  type PortalSegmentItem,
} from "../../dashboard/PortalSegmentedControl";
import {
  BMN_FONT_FAMILY,
  BmnShell,
  BmnTransitionView,
  type BmnPermissionUser,
  useBmnTheme,
} from "../BmnShell";

export interface LoanRecord {
  id: string;
  loan_date?: string | null;
  due_date?: string | null;
  return_date?: string | null;
  status?: string | null;
  purpose?: string | null;
  late_days?: number | null;
  asset?: {
    id?: string | number | null;
    nama_barang?: string | null;
    kode_barang?: string | null;
    nup?: string | number | null;
    nup_lama?: string | number | null;
    merk_tipe?: string | null;
    merk?: string | null;
    tipe?: string | null;
    jenis_bmn?: string | null;
    no_polisi?: string | null;
    lokasi_ruang?: string | null;
    foto_geotag_url?: string | null;
    foto_geotag_path?: string | null;
    foto_depan_url?: string | null;
    foto_belakang_url?: string | null;
    foto_kiri_url?: string | null;
    foto_kanan_url?: string | null;
    foto_lokasi_url?: string | null;
    foto_url?: string | null;
    photo_availability?: Record<string, boolean> | null;
  };
  borrower?: { name?: string | null; nip?: string | null };
}

export type LoanFilterKey = "all" | "dipinjam" | "terlambat" | "dikembalikan";

const STATUS_LABEL: Record<string, string> = {
  dipinjam: "Dipinjam",
  terlambat: "Terlambat",
  dikembalikan: "Dikembalikan",
};

/**
 * Matches backend DELETE /api/bmn/loans/{loan} (`permission:bmn.asset.update`),
 * failing closed for view-only or inactive users.
 */
export function resolveCanDeleteBmnLoan(perms: {
  isSuperAdmin?: () => boolean;
  isModuleAdmin?: (module: string) => boolean;
  can?: (permission: string) => boolean;
  user?: BmnPermissionUser | null;
}): boolean {
  const u = perms?.user;
  if (u?.is_active === false) return false;
  if (perms?.isSuperAdmin?.() || u?.role === "superadmin" || u?.role === "super_admin") {
    return true;
  }
  if (perms?.can?.("bmn.asset.update")) {
    return true;
  }
  if (Array.isArray(u?.permissions)) {
    return u.permissions.includes("bmn.asset.update");
  }
  if (u?.module_roles && typeof u.module_roles === "object" && "bmn" in u.module_roles) {
    return u.module_roles.bmn === "admin";
  }
  if (typeof perms?.isModuleAdmin === "function") {
    return perms.isModuleAdmin("bmn");
  }
  return u?.role === "admin";
}

/** Category-aware Ionicons fallback when asset documentation photo is unavailable. */
export function resolveLoanAssetCategoryIcon(
  asset?: LoanRecord["asset"]
): keyof typeof Ionicons.glyphMap {
  const plate = asset?.no_polisi?.trim();
  const combined = [
    asset?.nama_barang,
    asset?.jenis_bmn,
    asset?.merk_tipe,
    asset?.merk,
    asset?.tipe,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (
    /\b(gps|navigasi|garmin|kompas|compass)\b/.test(combined) ||
    combined.includes("global positioning")
  ) {
    return "location-outline";
  }
  if (
    /\b(laptop|notebook|komputer|pc|desktop|monitor|macbook|zenbook|thinkpad|chromebook|imac)\b/.test(
      combined
    ) ||
    combined.includes("lap top")
  ) {
    return "laptop-outline";
  }
  if (
    (plate && plate !== "-") ||
    /\b(mobil|motor|kendaraan|angkutan|truk|hilux|klx|avanza|innova|pajero|speedboat|perahu)\b/.test(
      combined
    )
  ) {
    return "car-outline";
  }
  if (/\b(kamera|camera|drone|dslr|handycam|gopro|mavic|trap)\b/.test(combined)) {
    return "camera-outline";
  }
  if (/\b(printer|scanner|fotokopi|plotter|cetak)\b/.test(combined)) {
    return "print-outline";
  }
  if (/\b(mesin|genset|chainsaw|peralatan|alat|bor|pompa|radio|handy talky)\b/.test(combined)) {
    return "construct-outline";
  }
  return "cube-outline";
}

function getEmptyStateCopy(filter: LoanFilterKey, searchQuery: string, totalRecords: number) {
  const trimmedSearch = searchQuery.trim();
  if (trimmedSearch) {
    return {
      icon: "search-outline" as keyof typeof Ionicons.glyphMap,
      iconTone: "neutral" as const,
      title: "Tidak ada hasil pencarian",
      message: `Tidak ada data peminjaman yang cocok dengan "${trimmedSearch}".`,
      canResetSearch: true,
    };
  }
  if (totalRecords === 0) {
    return {
      icon: "file-tray-outline" as keyof typeof Ionicons.glyphMap,
      iconTone: "neutral" as const,
      title: "Belum ada data peminjaman",
      message: "Transaksi peminjaman aset BMN yang tercatat akan ditampilkan pada halaman ini.",
      canResetSearch: false,
    };
  }
  if (filter === "dipinjam") {
    return {
      icon: "swap-horizontal-outline" as keyof typeof Ionicons.glyphMap,
      iconTone: "info" as const,
      title: "Tidak ada aset yang sedang dipinjam",
      message: "Saat ini belum ada transaksi peminjaman aktif pada kategori Dipinjam.",
      canResetSearch: false,
    };
  }
  if (filter === "terlambat") {
    return {
      icon: "checkmark-circle-outline" as keyof typeof Ionicons.glyphMap,
      iconTone: "success" as const,
      title: "Tidak ada peminjaman terlambat",
      message: "Seluruh aset yang sedang dipinjam masih berada dalam batas jatuh tempo.",
      canResetSearch: false,
    };
  }
  if (filter === "dikembalikan") {
    return {
      icon: "archive-outline" as keyof typeof Ionicons.glyphMap,
      iconTone: "neutral" as const,
      title: "Tidak ada aset yang telah dikembalikan",
      message: "Belum terdapat transaksi pengembalian aset BMN pada daftar saat ini.",
      canResetSearch: false,
    };
  }
  return {
    icon: "file-tray-outline" as keyof typeof Ionicons.glyphMap,
    iconTone: "neutral" as const,
    title: "Belum ada data peminjaman",
    message: "Transaksi peminjaman aset BMN akan tampil pada halaman ini.",
    canResetSearch: false,
  };
}

export default function BmnLoansScreen({ route }: any = {}) {
  const { colors, r, insets, shadowXs, bottomInset } = useBmnTheme();
  const perms = usePermissions();
  const canDeleteLoan = resolveCanDeleteBmnLoan(perms);

  const incomingFilter = route?.params?.initialFilter as LoanFilterKey | undefined;
  const incomingNonce = route?.params?.filterNonce as number | undefined;

  const [records, setRecords] = useState<LoanRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFilter, setSelectedFilter] = useState<LoanFilterKey>(incomingFilter || "all");
  const [loading, setLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedPhotoUrls, setFailedPhotoUrls] = useState<string[]>([]);
  const [activeMenuLoan, setActiveMenuLoan] = useState<LoanRecord | null>(null);
  const [deletingLoan, setDeletingLoan] = useState<LoanRecord | null>(null);
  const fetchSeqRef = useRef(0);

  const filterSyncKey = incomingFilter ? `${incomingFilter}:${incomingNonce ?? ""}` : null;
  const [lastSyncedFilterKey, setLastSyncedFilterKey] = useState<string | null>(filterSyncKey);
  if (filterSyncKey !== null && filterSyncKey !== lastSyncedFilterKey && incomingFilter) {
    setLastSyncedFilterKey(filterSyncKey);
    setSelectedFilter(incomingFilter);
  }

  const fetchLoans = useCallback(async (pullRefresh = false) => {
    const seq = ++fetchSeqRef.current;
    const sessionVersion = getSessionVersion();
    const isStale = () => seq !== fetchSeqRef.current || sessionVersion !== getSessionVersion();

    if (pullRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const response = await apiClient.get("/bmn/loans", { params: { page: 1, per_page: 50 } });
      if (isStale()) return;
      setRecords((response.data?.data || []) as LoanRecord[]);
      setHasLoadedOnce(true);
    } catch (err) {
      if (isStale()) return;
      setError(normalizeError(err).message || "Gagal memuat daftar peminjaman.");
    } finally {
      if (!isStale()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void fetchLoans();
    }, [fetchLoans])
  );

  useForegroundRefresh(
    useCallback(() => {
      void fetchLoans(true);
    }, [fetchLoans])
  );

  const markPhotoFailed = useCallback((url: string) => {
    setFailedPhotoUrls((prev) => (prev.includes(url) ? prev : [...prev, url]));
  }, []);

  const confirmDelete = async () => {
    if (!deletingLoan || !canDeleteLoan) return;
    const loan = deletingLoan;
    setDeletingLoan(null);
    try {
      await apiClient.delete(`/bmn/loans/${encodeURIComponent(String(loan.id))}`);
      await fetchLoans(true);
    } catch (err) {
      Alert.alert("Gagal Menghapus", normalizeError(err).message || "Riwayat peminjaman gagal dihapus.");
    }
  };

  const counts = useMemo(
    () => ({
      all: records.length,
      dipinjam: records.filter((item) => (item.status || "dipinjam").toLowerCase() === "dipinjam").length,
      terlambat: records.filter((item) => (item.status || "").toLowerCase() === "terlambat").length,
      dikembalikan: records.filter((item) => (item.status || "").toLowerCase() === "dikembalikan").length,
    }),
    [records]
  );

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((loan) => {
      const status = (loan.status || "dipinjam").toLowerCase();
      if (selectedFilter !== "all" && status !== selectedFilter) return false;
      if (!q) return true;
      const formattedMerk = formatAssetMerkTipe(loan.asset);
      const haystack = [
        loan.asset?.nama_barang,
        loan.asset?.kode_barang,
        loan.asset?.nup !== undefined && loan.asset?.nup !== null ? String(loan.asset.nup) : null,
        loan.asset?.nup_lama !== undefined && loan.asset?.nup_lama !== null
          ? String(loan.asset.nup_lama)
          : null,
        formattedMerk !== "-" ? formattedMerk : null,
        loan.asset?.merk_tipe,
        loan.asset?.merk,
        loan.asset?.tipe,
        loan.asset?.no_polisi,
        loan.asset?.lokasi_ruang,
        loan.borrower?.name,
        loan.borrower?.nip,
        loan.purpose,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [records, searchQuery, selectedFilter]);

  const showSegmentCounts = hasLoadedOnce || (!loading && !error);
  const filterSegments: PortalSegmentItem[] = [
    {
      key: "all",
      label: "Semua",
      count: showSegmentCounts ? counts.all : "—",
      tone: "primary",
      testID: "bmn-loan-filter-all",
    },
    {
      key: "dipinjam",
      label: "Dipinjam",
      count: showSegmentCounts ? counts.dipinjam : "—",
      tone: "info",
      testID: "bmn-loan-filter-dipinjam",
    },
    {
      key: "terlambat",
      label: "Terlambat",
      count: showSegmentCounts ? counts.terlambat : "—",
      tone: "danger",
      testID: "bmn-loan-filter-terlambat",
    },
    {
      key: "dikembalikan",
      label: "Dikembalikan",
      count: showSegmentCounts ? counts.dikembalikan : "—",
      tone: "success",
      testID: "bmn-loan-filter-dikembalikan",
    },
  ];

  const isNarrowViewport = r.width < 348;
  const searchPlaceholder = r.width < 350 ? "Cari peminjaman..." : "Cari aset atau peminjam...";
  const headerSubtitle =
    loading && !hasLoadedOnce ? "Memuat peminjaman aset..." : `Total ${counts.all} peminjaman aset`;
  const emptyCopy = getEmptyStateCopy(selectedFilter, searchQuery, records.length);

  const renderSegmentFallbackGrid = () => (
    <View
      testID="bmn-loan-filter-strip"
      accessibilityRole="tablist"
      style={styles.narrowSegmentGrid}
    >
      {filterSegments.map((item) => {
        const isActive = selectedFilter === item.key;
        const inactiveToneColor =
          item.tone === "info"
            ? colors.infoFg
            : item.tone === "danger"
            ? colors.dangerFg
            : item.tone === "success"
            ? colors.successFg
            : colors.accentFg;
        return (
          <TouchableOpacity
            key={item.key}
            testID={item.testID}
            activeOpacity={0.82}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            accessibilityLabel={`${item.label}, ${item.count}`}
            onPress={() => setSelectedFilter(item.key as LoanFilterKey)}
            style={[
              styles.narrowSegmentCard,
              {
                backgroundColor: isActive ? colors.accentSolid : colors.cardBg,
                borderColor: isActive ? colors.accentSolid : colors.glassBorder,
              },
            ]}
          >
            <Text
              style={[
                styles.narrowSegmentLabel,
                {
                  color: isActive ? colors.accentOnSolid : colors.textDark,
                  fontWeight: isActive ? "600" : "500",
                  fontFamily: BMN_FONT_FAMILY,
                },
              ]}
            >
              {item.label}
            </Text>
            <Text
              style={[
                styles.narrowSegmentCount,
                {
                  color: isActive ? colors.accentOnSolid : inactiveToneColor,
                  fontFamily: BMN_FONT_FAMILY,
                },
              ]}
            >
              {String(item.count)}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  const renderSkeletonCards = () => (
    <View testID="bmn-loans-skeleton" accessibilityLabel="Memuat daftar peminjaman">
      {[0, 1, 2].map((idx) => (
        <View
          key={idx}
          style={[
            styles.loanCard,
            { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
            shadowXs,
          ]}
        >
          <View style={styles.identityRow}>
            <View style={[styles.thumbBox, { backgroundColor: colors.softAccent }]} />
            <View style={styles.identityContent}>
              <View style={[styles.skeletonLine, { width: "62%", height: 14, backgroundColor: colors.activeSurface }]} />
              <View style={[styles.skeletonLine, { width: "48%", height: 12, backgroundColor: colors.activeSurface }]} />
              <View style={[styles.skeletonLine, { width: "54%", height: 11, backgroundColor: colors.activeSurface }]} />
            </View>
            <View style={styles.identityRight}>
              <View style={[styles.skeletonLine, { width: 70, height: 22, borderRadius: 8, backgroundColor: colors.activeSurface }]} />
            </View>
          </View>
          <View style={[styles.skeletonLine, { width: "42%", height: 12, backgroundColor: colors.activeSurface }]} />
          <View style={[styles.divider, { backgroundColor: colors.divider }]} />
          <View style={[styles.skeletonLine, { width: "58%", height: 13, backgroundColor: colors.activeSurface }]} />
          <View style={[styles.datePanel, { backgroundColor: colors.bgDark }]}>
            <View style={styles.dateCol}>
              <View style={[styles.skeletonLine, { width: "58%", height: 11, backgroundColor: colors.activeSurface }]} />
              <View style={[styles.skeletonLine, { width: "68%", height: 13, marginTop: 6, backgroundColor: colors.activeSurface }]} />
            </View>
            <View style={[styles.dateDivider, { backgroundColor: colors.divider }]} />
            <View style={styles.dateCol}>
              <View style={[styles.skeletonLine, { width: "54%", height: 11, backgroundColor: colors.activeSurface }]} />
              <View style={[styles.skeletonLine, { width: "68%", height: 13, marginTop: 6, backgroundColor: colors.activeSurface }]} />
            </View>
          </View>
          <View style={[styles.skeletonLine, { width: "74%", height: 12, backgroundColor: colors.activeSurface }]} />
        </View>
      ))}
    </View>
  );

  return (
    <BmnShell title="Peminjaman BMN" subtitle={headerSubtitle}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void fetchLoans(true)}
            tintColor={colors.accentFg}
            colors={[colors.accentSolid]}
          />
        }
        contentContainerStyle={[
          styles.content,
          { maxWidth: r.size.maxContentWidth, width: "100%", alignSelf: "center", paddingBottom: bottomInset },
        ]}
      >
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
              testID="bmn-loans-search-input"
              style={[styles.searchInput, { color: colors.textDark, fontFamily: BMN_FONT_FAMILY }]}
              placeholder={searchPlaceholder}
              placeholderTextColor={colors.textSecondary}
              value={searchQuery}
              onChangeText={setSearchQuery}
              underlineColorAndroid="transparent"
              returnKeyType="search"
              accessibilityLabel="Cari peminjaman aset atau nama peminjam"
            />
            {searchQuery.length > 0 ? (
              <TouchableOpacity
                testID="bmn-loans-search-clear"
                onPress={() => setSearchQuery("")}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel="Bersihkan pencarian"
              >
                <Ionicons name="close-circle" size={17} color={colors.textSecondary} />
              </TouchableOpacity>
            ) : null}
          </View>

          <TouchableOpacity
            testID="bmn-loans-refresh-btn"
            style={[
              styles.refreshBtn,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              shadowXs,
            ]}
            onPress={() => void fetchLoans(true)}
            accessibilityRole="button"
            accessibilityLabel="Muat ulang peminjaman BMN"
            activeOpacity={0.8}
          >
            <Ionicons name="refresh" size={18} color={colors.accentFg} />
          </TouchableOpacity>
        </View>

        {isNarrowViewport ? (
          renderSegmentFallbackGrid()
        ) : (
          <PortalSegmentedControl
            testID="bmn-loan-filter-strip"
            items={filterSegments}
            value={selectedFilter}
            onChange={(key) => setSelectedFilter(key as LoanFilterKey)}
            colors={colors}
            variant="primary"
            fontFamily={BMN_FONT_FAMILY}
            style={styles.segmentStrip}
          />
        )}

        <BmnTransitionView
          testID="bmn-loans-list-transition"
          transitionKey={selectedFilter}
          variant="tab"
        >
          {error && records.length > 0 ? (
            <View
              testID="bmn-loans-inline-error"
              style={[
                styles.inlineErrorBanner,
                { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
              ]}
            >
              <Ionicons name="alert-circle-outline" size={18} color={colors.dangerFg} />
              <Text style={[styles.inlineErrorText, { color: colors.dangerFg, fontFamily: BMN_FONT_FAMILY }]}>
                {error}
              </Text>
              <TouchableOpacity
                testID="bmn-loans-inline-retry"
                onPress={() => void fetchLoans(true)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Coba muat ulang daftar peminjaman"
              >
                <Text style={[styles.inlineRetryText, { color: colors.dangerFg, fontFamily: BMN_FONT_FAMILY }]}>
                  Coba Lagi
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {loading && !hasLoadedOnce && records.length === 0 ? (
            renderSkeletonCards()
          ) : error && records.length === 0 ? (
            <View
              testID="bmn-loans-error"
              style={[
                styles.emptyCard,
                { backgroundColor: colors.cardBg, borderColor: colors.dangerBorder },
                shadowXs,
              ]}
            >
              <Ionicons name="alert-circle-outline" size={34} color={colors.dangerFg} />
              <Text style={[styles.emptyTitle, { color: colors.headingText, fontFamily: BMN_FONT_FAMILY }]}>
                Gagal Memuat Data
              </Text>
              <Text style={[styles.helper, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}>
                {error}
              </Text>
              <TouchableOpacity
                testID="bmn-loans-retry-btn"
                onPress={() => void fetchLoans()}
                style={[styles.retryButton, { backgroundColor: colors.accentSolid }]}
                accessibilityRole="button"
                accessibilityLabel="Coba muat ulang peminjaman BMN"
                activeOpacity={0.85}
              >
                <Text style={[styles.retryButtonText, { color: colors.accentOnSolid, fontFamily: BMN_FONT_FAMILY }]}>
                  Coba Lagi
                </Text>
              </TouchableOpacity>
            </View>
          ) : filteredRecords.length === 0 ? (
            <View
              testID="bmn-loans-empty"
              style={[
                styles.emptyCard,
                { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                shadowXs,
              ]}
            >
              <Ionicons
                name={emptyCopy.icon}
                size={36}
                color={
                  emptyCopy.iconTone === "success"
                    ? colors.successFg
                    : emptyCopy.iconTone === "info"
                    ? colors.infoFg
                    : colors.textSecondary
                }
              />
              <Text style={[styles.emptyTitle, { color: colors.headingText, fontFamily: BMN_FONT_FAMILY }]}>
                {emptyCopy.title}
              </Text>
              <Text style={[styles.helper, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}>
                {emptyCopy.message}
              </Text>
              {emptyCopy.canResetSearch ? (
                <TouchableOpacity
                  testID="bmn-loans-reset-search-btn"
                  onPress={() => setSearchQuery("")}
                  style={[
                    styles.retryButton,
                    { backgroundColor: colors.softAccent, borderColor: colors.glassBorder, borderWidth: 1 },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Bersihkan kata kunci pencarian"
                  activeOpacity={0.85}
                >
                  <Text style={[styles.retryButtonText, { color: colors.accentFg, fontFamily: BMN_FONT_FAMILY }]}>
                    Reset pencarian
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : (
            filteredRecords.map((loan) => {
              const status = (loan.status || "dipinjam").toLowerCase();
              const badgeColors =
                status === "terlambat"
                  ? { bg: colors.dangerBg, fg: colors.dangerFg }
                  : status === "dikembalikan"
                  ? { bg: colors.successBg, fg: colors.successFg }
                  : { bg: colors.infoBg, fg: colors.infoFg };
              const asset = loan.asset;
              const photo = getPrimaryAssetPhoto(asset, failedPhotoUrls);
              const merkDisplay = formatAssetMerkTipe(asset);
              const plate = asset?.no_polisi?.trim();
              const codeAndNupParts = [
                asset?.kode_barang || "-",
                `NUP ${asset?.nup ?? "-"}`,
                plate && plate !== "-" ? plate : null,
              ].filter(Boolean);
              const codeAndNupText = codeAndNupParts.join(" · ");
              const hasLokasi = Boolean(asset?.lokasi_ruang?.trim());
              const isReturned = status === "dikembalikan";
              const isOverdue = status === "terlambat";
              const showReturnDate = isReturned && !loan.due_date && Boolean(loan.return_date);
              const rightDateLabel = showReturnDate ? "Tanggal kembali" : "Jatuh tempo";
              const rightDateValue = formatDateIndo(showReturnDate ? loan.return_date : loan.due_date);

              return (
                <View
                  key={loan.id}
                  testID={`bmn-loan-card-${loan.id}`}
                  style={[
                    styles.loanCard,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                    shadowXs,
                  ]}
                >
                  {/* 1. Asset identity row: Thumbnail/Fallback + Info + Status Badge & Contextual Menu */}
                  <View style={styles.identityRow}>
                    <View
                      style={[
                        styles.thumbBox,
                        {
                          backgroundColor: colors.softAccent,
                          borderWidth: photo ? 1 : 0,
                          borderColor: photo ? colors.glassBorder : "transparent",
                        },
                      ]}
                    >
                      {photo ? (
                        <BmnPhotoImage
                          key={photo.url}
                          testID={`bmn-loan-thumb-img-${loan.id}`}
                          source={{ uri: photo.url }}
                          style={styles.thumbImage}
                          resizeMode="cover"
                          accessibilityLabel={`Foto ${asset?.nama_barang || "aset BMN"}`}
                          onError={() => markPhotoFailed(photo.url)}
                        />
                      ) : (
                        <View
                          testID={`bmn-loan-thumb-fallback-${loan.id}`}
                          accessible
                          accessibilityLabel={`Ikon kategori ${asset?.nama_barang || "aset BMN"}`}
                          style={styles.thumbFallback}
                        >
                          <Ionicons
                            name={resolveLoanAssetCategoryIcon(asset)}
                            size={23}
                            color={colors.accentFg}
                          />
                        </View>
                      )}
                    </View>

                    <View style={styles.identityContent}>
                      <Text style={[styles.assetName, { color: colors.headingText, fontFamily: BMN_FONT_FAMILY }]}>
                        {asset?.nama_barang || "Aset BMN"}
                      </Text>
                      {merkDisplay !== "-" ? (
                        <Text
                          style={[styles.assetBrand, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}
                        >
                          {merkDisplay}
                        </Text>
                      ) : null}
                      <Text style={[styles.assetMeta, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}>
                        {codeAndNupText}
                      </Text>
                    </View>

                    <View style={styles.identityRight}>
                      <View style={[styles.statusBadge, { backgroundColor: badgeColors.bg }]}>
                        <Text style={[styles.statusText, { color: badgeColors.fg, fontFamily: BMN_FONT_FAMILY }]}>
                          {STATUS_LABEL[status] || status}
                        </Text>
                      </View>
                      {canDeleteLoan ? (
                        <TouchableOpacity
                          testID={`bmn-loan-menu-btn-${loan.id}`}
                          onPress={() => setActiveMenuLoan(loan)}
                          style={styles.menuTrigger}
                          accessibilityRole="button"
                          accessibilityLabel={`Menu tindakan peminjaman ${asset?.nama_barang || "aset"}`}
                          activeOpacity={0.7}
                        >
                          <Ionicons name="ellipsis-horizontal" size={18} color={colors.textSecondary} />
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>

                  {/* 2. Asset location row */}
                  {hasLokasi ? (
                    <View style={styles.locationRow}>
                      <Ionicons
                        name="location-outline"
                        size={14}
                        color={colors.textSecondary}
                        style={styles.leadingIcon}
                      />
                      <Text
                        style={[styles.locationText, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}
                      >
                        {asset?.lokasi_ruang}
                      </Text>
                    </View>
                  ) : null}

                  <View style={[styles.divider, { backgroundColor: colors.divider }]} />

                  {/* 3. Borrower identity row */}
                  <View style={styles.borrowerRow}>
                    <Ionicons
                      name="person-outline"
                      size={15}
                      color={colors.accentFg}
                      style={styles.leadingIcon}
                    />
                    <Text style={[styles.borrowerText, { color: colors.textDark, fontFamily: BMN_FONT_FAMILY }]}>
                      {loan.borrower?.name || "Peminjam belum tersedia"}
                    </Text>
                  </View>

                  {/* 4. Two-column transaction date panel */}
                  <View
                    testID={`bmn-loan-date-panel-${loan.id}`}
                    style={[styles.datePanel, { backgroundColor: colors.bgDark }]}
                  >
                    <View style={styles.dateCol}>
                      <Text style={[styles.dateLabel, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}>
                        Tanggal pinjam
                      </Text>
                      <Text
                        testID={`bmn-loan-pinjam-value-${loan.id}`}
                        style={[styles.dateValue, { color: colors.textDark, fontFamily: BMN_FONT_FAMILY }]}
                      >
                        {formatDateIndo(loan.loan_date)}
                      </Text>
                    </View>
                    <View style={[styles.dateDivider, { backgroundColor: colors.divider }]} />
                    <View style={styles.dateCol}>
                      <Text style={[styles.dateLabel, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}>
                        {rightDateLabel}
                      </Text>
                      <Text
                        testID={`bmn-loan-due-value-${loan.id}`}
                        style={[
                          styles.dateValue,
                          {
                            color: isOverdue ? colors.dangerFg : colors.textDark,
                            fontFamily: BMN_FONT_FAMILY,
                          },
                        ]}
                      >
                        {rightDateValue}
                      </Text>
                    </View>
                  </View>

                  {/* 5. Loan purpose */}
                  {loan.purpose?.trim() ? (
                    <Text style={[styles.purposeText, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}>
                      Keperluan: <Text style={{ color: colors.textDark }}>{loan.purpose.trim()}</Text>
                    </Text>
                  ) : null}
                </View>
              );
            })
          )}
        </BmnTransitionView>
      </ScrollView>

      {/* Contextual Action Menu (shown only for actions authorized to the user) */}
      <Modal
        visible={Boolean(activeMenuLoan)}
        transparent
        animationType="fade"
        statusBarTranslucent={Platform.OS === "android"}
        onRequestClose={() => setActiveMenuLoan(null)}
      >
        <View style={styles.menuOverlay}>
          <TouchableOpacity
            testID="bmn-loan-menu-backdrop"
            style={[styles.menuBackdrop, { backgroundColor: colors.overlayBg }]}
            activeOpacity={1}
            accessibilityLabel="Tutup menu tindakan peminjaman"
            onPress={() => setActiveMenuLoan(null)}
          />
          <View
            testID="bmn-loan-action-menu"
            accessibilityViewIsModal
            style={[
              styles.menuSheet,
              {
                backgroundColor: colors.modalSurface,
                borderColor: colors.glassBorder,
                paddingBottom: Math.max(insets.bottom + 14, 22),
              },
            ]}
          >
            <View style={[styles.menuDragHandle, { backgroundColor: colors.divider }]} />
            <View style={styles.menuHeader}>
              <View style={styles.menuHeaderText}>
                <Text style={[styles.menuTitle, { color: colors.headingText, fontFamily: BMN_FONT_FAMILY }]}>
                  Tindakan Peminjaman
                </Text>
                <Text style={[styles.menuSubtitle, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}>
                  {[
                    activeMenuLoan?.asset?.nama_barang || "Aset BMN",
                    activeMenuLoan?.borrower?.name,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </View>
              <TouchableOpacity
                testID="bmn-loan-menu-close"
                onPress={() => setActiveMenuLoan(null)}
                style={styles.menuCloseHit}
                accessibilityRole="button"
                accessibilityLabel="Tutup menu tindakan"
                activeOpacity={0.75}
              >
                <View style={[styles.menuCloseVisual, { backgroundColor: colors.softAccent }]}>
                  <Ionicons name="close" size={18} color={colors.accentFg} />
                </View>
              </TouchableOpacity>
            </View>

            <View style={[styles.menuDivider, { backgroundColor: colors.divider }]} />

            {canDeleteLoan && activeMenuLoan ? (
              <TouchableOpacity
                testID="bmn-loan-menu-delete"
                onPress={() => {
                  const target = activeMenuLoan;
                  setActiveMenuLoan(null);
                  setDeletingLoan(target);
                }}
                style={[styles.menuItem, { backgroundColor: colors.dangerBg }]}
                accessibilityRole="button"
                accessibilityLabel="Hapus data peminjaman"
                activeOpacity={0.8}
              >
                <View style={[styles.menuItemIconBox, { backgroundColor: colors.cardBg }]}>
                  <Ionicons name="trash-outline" size={18} color={colors.dangerFg} />
                </View>
                <View style={styles.menuItemBody}>
                  <Text style={[styles.menuItemTitle, { color: colors.dangerFg, fontFamily: BMN_FONT_FAMILY }]}>
                    Hapus data
                  </Text>
                  <Text
                    style={[styles.menuItemDesc, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}
                  >
                    Hapus catatan riwayat peminjaman aset ini
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.dangerFg} />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </Modal>

      <ConfirmModal
        visible={!!deletingLoan}
        title="Hapus Riwayat Peminjaman?"
        message={`Riwayat peminjaman ${deletingLoan?.asset?.nama_barang || "aset ini"} akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.`}
        iconName="trash-outline"
        variant="danger"
        confirmText="Ya, Hapus"
        cancelText="Batal"
        customColors={colors}
        onConfirm={confirmDelete}
        onCancel={() => setDeletingLoan(null)}
      />
    </BmnShell>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  toolbarRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 10,
  },
  searchBox: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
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
    flexShrink: 0,
  },
  segmentStrip: {
    marginBottom: 12,
  },
  narrowSegmentGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 12,
  },
  narrowSegmentCard: {
    flexGrow: 1,
    flexBasis: "47%",
    minWidth: 0,
    minHeight: 50,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 8,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  narrowSegmentLabel: {
    fontSize: 11.5,
    lineHeight: 15,
    textAlign: "center",
  },
  narrowSegmentCount: {
    fontSize: 16,
    lineHeight: 20,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
    textAlign: "center",
  },
  inlineErrorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10,
  },
  inlineErrorText: {
    flex: 1,
    minWidth: 0,
    fontSize: 12,
    lineHeight: 17,
  },
  inlineRetryText: {
    fontSize: 12,
    fontWeight: "600",
  },
  loanCard: {
    borderRadius: 15,
    borderWidth: 1,
    padding: 12,
    marginBottom: 10,
    gap: 6,
  },
  identityRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  thumbBox: {
    width: 48,
    height: 48,
    borderRadius: 10,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  thumbImage: {
    width: "100%",
    height: "100%",
  },
  thumbFallback: {
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  identityContent: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  assetName: {
    fontSize: 14,
    fontWeight: "600",
    lineHeight: 19,
  },
  assetBrand: {
    fontSize: 12,
    fontWeight: "400",
    lineHeight: 16,
  },
  assetMeta: {
    fontSize: 11.5,
    fontWeight: "400",
    lineHeight: 16,
    fontVariant: ["tabular-nums"],
  },
  identityRight: {
    alignItems: "flex-end",
    flexShrink: 0,
  },
  statusBadge: {
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  statusText: {
    fontSize: 11.5,
    fontWeight: "500",
    lineHeight: 15,
  },
  menuTrigger: {
    width: 44,
    height: 44,
    alignItems: "flex-end",
    justifyContent: "center",
    paddingRight: 2,
    marginTop: -2,
    marginBottom: -8,
    marginRight: -2,
  },
  locationRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
  },
  locationText: {
    flex: 1,
    minWidth: 0,
    fontSize: 12,
    fontWeight: "400",
    lineHeight: 16,
  },
  divider: {
    height: 1,
  },
  borrowerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 7,
  },
  borrowerText: {
    flex: 1,
    minWidth: 0,
    fontSize: 13.5,
    fontWeight: "500",
    lineHeight: 18,
  },
  leadingIcon: {
    marginTop: 2,
    flexShrink: 0,
  },
  datePanel: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "stretch",
  },
  dateCol: {
    flex: 1,
    minWidth: 0,
  },
  dateDivider: {
    width: 1,
    marginHorizontal: 10,
  },
  dateLabel: {
    fontSize: 11.5,
    fontWeight: "400",
    lineHeight: 15,
  },
  dateValue: {
    fontSize: 12.5,
    fontWeight: "500",
    lineHeight: 17,
    fontVariant: ["tabular-nums"],
    marginTop: 2,
  },
  purposeText: {
    fontSize: 12,
    fontWeight: "400",
    lineHeight: 17,
  },
  skeletonLine: {
    borderRadius: 6,
  },
  helper: {
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 6,
  },
  emptyCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 24,
    alignItems: "center",
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: "600",
    marginTop: 10,
    textAlign: "center",
  },
  retryButton: {
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 18,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 14,
  },
  retryButtonText: {
    fontSize: 13,
    fontWeight: "600",
  },
  menuOverlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  menuBackdrop: {
    ...StyleSheet.absoluteFill,
  },
  menuSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  menuDragHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 10,
  },
  menuHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  menuHeaderText: {
    flex: 1,
    minWidth: 0,
  },
  menuTitle: {
    fontSize: 15,
    fontWeight: "600",
    lineHeight: 20,
  },
  menuSubtitle: {
    fontSize: 12,
    fontWeight: "400",
    lineHeight: 17,
    marginTop: 2,
  },
  menuCloseHit: {
    width: 44,
    height: 44,
    alignItems: "flex-end",
    justifyContent: "center",
  },
  menuCloseVisual: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  menuDivider: {
    height: 1,
    marginVertical: 12,
  },
  menuItem: {
    minHeight: 52,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  menuItemIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  menuItemBody: {
    flex: 1,
    minWidth: 0,
  },
  menuItemTitle: {
    fontSize: 14,
    fontWeight: "500",
    lineHeight: 19,
  },
  menuItemDesc: {
    fontSize: 12,
    fontWeight: "400",
    lineHeight: 16,
    marginTop: 1,
  },
});
