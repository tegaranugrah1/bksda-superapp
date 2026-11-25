import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { NavigationContext, useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useAnimateUiProgress } from "../../../components/motion/AnimateUi";
import { FabMenu } from "../../../components/ui/FabMenu";
import { apiClient } from "../../../lib/api/client";
import { getSessionVersion } from "../../../lib/auth/tokenStorage";
import { useForegroundRefresh } from "../../../hooks/useForegroundRefresh";
import { usePermissions } from "../../../lib/permissions";
import {
  BMN_FONT_FAMILY,
  BmnShell,
  resolveCanManageBmnDisposal,
  useBmnTheme,
} from "../BmnShell";
import {
  ConditionDistributionRing,
  computeAssetConditionSummary,
} from "../components/ConditionDistributionRing";
import type { LoanFilterKey } from "./BmnLoansScreen";

const FALLBACK_NAV_CONTEXT = React.createContext<any>(null);

interface OverdueLoanItem {
  id: string;
  asset_id?: string | number | null;
  asset?: string | null;
  borrower?: string | null;
  due_date?: string | null;
}

interface VehicleAlertItem {
  id?: string | number;
  nama_barang?: string | null;
  merk?: string | null;
  no_polisi?: string | null;
  tanggal_pajak_stnk?: string | null;
  tanggal_ganti_plat?: string | null;
}

interface BmnStatsData {
  total_asset: number | null;
  total_asset_value: number | null;
  active_loans_count: number | null;
  overdue_loans: OverdueLoanItem[];
  asset_by_condition: Record<string, number>;
  asset_by_jenis: {
    jenis_bmn: string;
    total: number;
    total_nilai: number;
  }[];
  asset_by_lokasi: {
    lokasi_ruang: string;
    total: number;
  }[];
  recent_transactions: {
    type: "loan" | "maintenance";
    id: number | string;
    asset?: string | null;
    borrower?: string | null;
    tanggal?: string | null;
    status?: string | null;
    keterangan?: string | null;
  }[];
  stnk_alerts: {
    expired: VehicleAlertItem[];
    expiring_soon: VehicleAlertItem[];
    plat_expired: VehicleAlertItem[];
    plat_expiring_soon: VehicleAlertItem[];
  };
}

const EMPTY_STATS: BmnStatsData = {
  total_asset: null,
  total_asset_value: null,
  active_loans_count: null,
  overdue_loans: [],
  asset_by_condition: {},
  asset_by_jenis: [],
  asset_by_lokasi: [],
  recent_transactions: [],
  stnk_alerts: {
    expired: [],
    expiring_soon: [],
    plat_expired: [],
    plat_expiring_soon: [],
  },
};

const SHORT_MONTHS_ID = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

function formatFullCurrencyIdr(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  const rounded = Math.round(Number(value));
  return `Rp${rounded.toLocaleString("id-ID")}`;
}

function formatCategoryCurrencyShort(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  const num = Number(value);
  if (num >= 1_000_000_000_000) {
    return `Rp${(num / 1_000_000_000_000).toFixed(2).replace(".", ",")} Triliun`;
  }
  if (num >= 1_000_000_000) {
    return `Rp${(num / 1_000_000_000).toFixed(2).replace(".", ",")} Miliar`;
  }
  if (num >= 1_000_000) {
    return `Rp${(num / 1_000_000).toFixed(1).replace(".", ",")} Juta`;
  }
  return formatFullCurrencyIdr(num);
}

function formatIndoShortDate(value?: string | null): string {
  if (!value) return "-";
  const clean = String(value).split("T")[0].trim();
  const parts = clean.split("-");
  if (parts.length !== 3) return clean;
  const year = Number(parts[0]);
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  if (!Number.isFinite(year) || !Number.isFinite(day) || monthIdx < 0 || monthIdx > 11) {
    return clean;
  }
  return `${day} ${SHORT_MONTHS_ID[monthIdx]} ${year}`;
}

function resolveCategoryIcon(name?: string | null): keyof typeof Ionicons.glyphMap {
  const lower = (name || "").toLowerCase();
  if (lower.includes("laptop") || lower.includes("komputer") || lower.includes("pc") || lower.includes("printer")) {
    return "laptop-outline";
  }
  if (lower.includes("gps") || lower.includes("lokasi") || lower.includes("navigasi")) {
    return "location-outline";
  }
  if (lower.includes("mobil") || lower.includes("motor") || lower.includes("truk") || lower.includes("kendaraan")) {
    return "car-outline";
  }
  if (lower.includes("kamera") || lower.includes("drone")) {
    return "camera-outline";
  }
  return "cube-outline";
}

function isUnlocatedLabel(label?: string | null): boolean {
  const clean = (label || "").trim().toLowerCase();
  return (
    !clean ||
    clean === "-" ||
    clean === "belum berlokasi" ||
    clean === "tanpa lokasi" ||
    clean === "lokasi tidak diketahui"
  );
}

interface BmnDashboardScreenProps {
  navigation?: any;
  onBack?: () => void;
  onNavigateToModule?: (moduleKey: string) => void;
  onNavigateToCatalog?: (params?: { initialKondisi?: string; filterNonce?: number }) => void;
  onNavigateToLoans?: (params?: { initialFilter?: LoanFilterKey; filterNonce?: number }) => void;
  showFab?: boolean;
}

export const BmnDashboardScreen: React.FC<BmnDashboardScreenProps> = ({
  navigation,
  onBack,
  onNavigateToModule,
  onNavigateToCatalog,
  onNavigateToLoans,
  showFab = false,
}) => {
  const { isDark, colors, r, shadowXs, bottomInset } = useBmnTheme();
  const contextNav = React.useContext(NavigationContext ?? FALLBACK_NAV_CONTEXT);
  const nav = navigation ?? contextNav;
  const perms = usePermissions();
  const canManageDisposal = resolveCanManageBmnDisposal(perms);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [stats, setStats] = useState<BmnStatsData>(EMPTY_STATS);
  const [jenisExpanded, setJenisExpanded] = useState(false);
  const [lokasiExpanded, setLokasiExpanded] = useState(false);
  const [selectedJenisKey, setSelectedJenisKey] = useState<string | null>(null);
  const fetchSeqRef = useRef(0);
  const chartProgress = useAnimateUiProgress({ duration: 500, enabled: !loading });

  const fetchDashboardStats = useCallback(async (silent = false) => {
    const seq = ++fetchSeqRef.current;
    const sessionVersion = getSessionVersion();
    const isStale = () => seq !== fetchSeqRef.current || sessionVersion !== getSessionVersion();

    try {
      if (!silent) setLoading(true);
      const response = await apiClient.get<any>("/bmn/dashboard/stats");
      if (isStale()) return;
      const d = response.data?.data ?? response.data;
      setLoadError(null);
      if (d && typeof d === "object") {
        setStats({
          total_asset: typeof d.total_asset === "number" ? d.total_asset : Number(d.total_asset ?? 0),
          total_asset_value:
            d.total_asset_value != null && Number.isFinite(Number(d.total_asset_value))
              ? Number(d.total_asset_value)
              : null,
          active_loans_count:
            d.active_loans_count != null && Number.isFinite(Number(d.active_loans_count))
              ? Number(d.active_loans_count)
              : null,
          overdue_loans: Array.isArray(d.overdue_loans) ? d.overdue_loans : [],
          asset_by_condition: d.asset_by_condition || {},
          asset_by_jenis: Array.isArray(d.asset_by_jenis) ? d.asset_by_jenis : [],
          asset_by_lokasi: Array.isArray(d.asset_by_lokasi) ? d.asset_by_lokasi : [],
          recent_transactions: Array.isArray(d.recent_transactions) ? d.recent_transactions : [],
          stnk_alerts: {
            expired: Array.isArray(d.stnk_alerts?.expired) ? d.stnk_alerts.expired : [],
            expiring_soon: Array.isArray(d.stnk_alerts?.expiring_soon) ? d.stnk_alerts.expiring_soon : [],
            plat_expired: Array.isArray(d.stnk_alerts?.plat_expired) ? d.stnk_alerts.plat_expired : [],
            plat_expiring_soon: Array.isArray(d.stnk_alerts?.plat_expiring_soon)
              ? d.stnk_alerts.plat_expiring_soon
              : [],
          },
        });
        setHasLoadedOnce(true);
      }
    } catch {
      if (isStale()) return;
      if (!silent) {
        setLoadError("Gagal memuat statistik BMN. Tarik ke bawah untuk mencoba lagi.");
      }
    } finally {
      if (!isStale()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void fetchDashboardStats(false);
    }, [fetchDashboardStats])
  );

  const silentRefresh = useCallback(() => {
    void fetchDashboardStats(true);
  }, [fetchDashboardStats]);

  useForegroundRefresh(silentRefresh);

  const onRefresh = () => {
    setRefreshing(true);
    void fetchDashboardStats(true);
  };

  const navigateCatalog = (kondisi?: string) => {
    const params = kondisi ? { initialKondisi: kondisi, filterNonce: Date.now() } : undefined;
    if (onNavigateToCatalog) {
      onNavigateToCatalog(params);
    } else {
      nav?.navigate?.("Aset", params);
    }
  };

  const navigateLoans = (filter?: LoanFilterKey) => {
    const params = filter ? { initialFilter: filter, filterNonce: Date.now() } : undefined;
    if (onNavigateToLoans) {
      onNavigateToLoans(params);
    } else {
      nav?.navigate?.("Peminjaman", params);
    }
  };

  const navigateDetail = (assetId?: string | number | null) => {
    if (!assetId) return;
    nav?.navigate?.("BmnDetail", { id: assetId });
  };

  const handleSelectNavTab = (tabKey: string) => {
    if (tabKey === "home" || tabKey === "portal" || tabKey === "dashboard") {
      onBack?.();
    } else {
      onNavigateToModule?.(tabKey);
    }
  };

  const conditionSummary = useMemo(
    () => computeAssetConditionSummary(stats.total_asset, stats.asset_by_condition),
    [stats.total_asset, stats.asset_by_condition]
  );

  const combinedVehicleAlerts = useMemo(
    () => [
      ...(stats.stnk_alerts?.expired || []).map((item) => ({
        ...item,
        alertKind: "STNK Expired",
        alertDate: item.tanggal_pajak_stnk,
        urgent: true,
      })),
      ...(stats.stnk_alerts?.plat_expired || []).map((item) => ({
        ...item,
        alertKind: "Plat Expired",
        alertDate: item.tanggal_ganti_plat,
        urgent: true,
      })),
      ...(stats.stnk_alerts?.expiring_soon || []).map((item) => ({
        ...item,
        alertKind: "STNK < 30 Hari",
        alertDate: item.tanggal_pajak_stnk,
        urgent: false,
      })),
      ...(stats.stnk_alerts?.plat_expiring_soon || []).map((item) => ({
        ...item,
        alertKind: "Plat < 30 Hari",
        alertDate: item.tanggal_ganti_plat,
        urgent: false,
      })),
    ],
    [stats.stnk_alerts]
  );

  const overdueLoans = stats.overdue_loans || [];
  const visibleOverdueLoans = overdueLoans.slice(0, 5);
  const hasMoreOverdue = overdueLoans.length > 5;

  const jenisList = stats.asset_by_jenis || [];
  const visibleJenis = jenisExpanded ? jenisList : jenisList.slice(0, 4);
  const jenisDenominator = Math.max(
    conditionSummary.totalAssets || 0,
    ...jenisList.map((j) => Number(j.total) || 0),
    1
  );

  const lokasiList = stats.asset_by_lokasi || [];
  const visibleLokasi = lokasiExpanded ? lokasiList : lokasiList.slice(0, 4);
  const maxLokasiTotal = Math.max(...lokasiList.map((l) => Number(l.total) || 0), 1);

  const isNarrowHero = r.width < 340;
  const ringSize = isNarrowHero ? 70 : 78;
  const ringStrokeWidth = isNarrowHero ? 6.5 : 7;
  const isInitialLoading = loading && !hasLoadedOnce;

  const metricColorMap = {
    baik: colors.accentFg,
    rusakRingan: colors.warningFg,
    rusakBerat: colors.dangerFg,
  };

  const heroCard = (
    <View
      testID="bmn-hero-card"
      style={[
        styles.heroCard,
        {
          backgroundColor: colors.heroSurface,
          paddingHorizontal: isNarrowHero ? 12 : 14,
        },
      ]}
    >
      {isInitialLoading ? (
        <View testID="bmn-hero-skeleton" style={styles.heroSkeletonWrap}>
          <View style={styles.heroTopRow}>
            <View style={styles.heroLeftCol}>
              <View style={[styles.skeletonLine, { width: 96, backgroundColor: colors.chartTrack }]} />
              <View style={[styles.skeletonLineLg, { width: 112, marginTop: 4, backgroundColor: colors.chartTrack }]} />
              <View style={[styles.skeletonLine, { width: 148, marginTop: 6, backgroundColor: colors.chartTrack }]} />
            </View>
            <ConditionDistributionRing
              summary={conditionSummary}
              size={ringSize}
              strokeWidth={ringStrokeWidth}
              loading
              colors={{
                track: colors.chartTrack,
                baik: colors.condBaik,
                rusakRingan: colors.condRusakRingan,
                rusakBerat: colors.condRusakBerat,
                centerText: colors.headingText,
                centerSubText: colors.heroSecondaryText,
              }}
              fontFamily={BMN_FONT_FAMILY}
            />
          </View>
          <View style={[styles.heroDivider, { backgroundColor: colors.heroDivider }]} />
          <View style={styles.heroMetricsRow}>
            {["Baik", "Rusak ringan", "Rusak berat"].map((lbl, idx) => (
              <View
                key={lbl}
                style={[
                  styles.heroMetricCol,
                  idx > 0 && { borderLeftWidth: 1, borderLeftColor: colors.heroDivider },
                ]}
              >
                <Text style={[styles.heroMetricLabel, { color: colors.heroSecondaryText, fontFamily: BMN_FONT_FAMILY }]}>
                  {lbl}
                </Text>
                <Text style={[styles.heroMetricCount, { color: colors.headingText, fontFamily: BMN_FONT_FAMILY }]}>
                  —
                </Text>
              </View>
            ))}
          </View>
        </View>
      ) : (
        <>
          <View style={styles.heroTopRow}>
            <View style={styles.heroLeftCol}>
              <Text
                style={[
                  styles.heroLabel,
                  { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                ]}
              >
                Total aset BMN
              </Text>

              <View
                style={[
                  styles.heroMetricRow,
                  { gap: isNarrowHero ? 6 : 10 },
                ]}
              >
                <Text
                  testID="bmn-hero-total-asset"
                  style={[
                    styles.heroTotalValue,
                    {
                      color: colors.headingText,
                      fontFamily: BMN_FONT_FAMILY,
                      fontSize: isNarrowHero ? 24 : 26,
                      lineHeight: isNarrowHero ? 28 : 30,
                    },
                  ]}
                >
                  {stats.total_asset !== null
                    ? stats.total_asset.toLocaleString("id-ID")
                    : "—"}
                </Text>

                <View style={styles.heroMetricMetaCol}>
                  <Text
                    style={[
                      styles.heroMetricUnitTitle,
                      { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                    ]}
                    numberOfLines={1}
                  >
                    Unit aset
                  </Text>
                  <Text
                    testID="bmn-hero-category-count"
                    style={[
                      styles.heroMetricUnitSub,
                      { color: colors.heroSecondaryText, fontFamily: BMN_FONT_FAMILY },
                    ]}
                    numberOfLines={1}
                  >
                    {`${jenisList.length.toLocaleString("id-ID")} kategori`}
                  </Text>
                </View>
              </View>

              <View style={styles.heroNilaiBlock}>
                <Text
                  style={[
                    styles.heroNilaiLabel,
                    { color: colors.heroSecondaryText, fontFamily: BMN_FONT_FAMILY },
                  ]}
                >
                  Nilai perolehan
                </Text>
                <Text
                  testID="bmn-hero-nilai-perolehan"
                  style={[
                    styles.heroNilaiValue,
                    {
                      color: colors.headingText,
                      fontFamily: BMN_FONT_FAMILY,
                      fontSize: isNarrowHero ? 13 : 14,
                      lineHeight: 18,
                    },
                  ]}
                >
                  {formatFullCurrencyIdr(stats.total_asset_value)}
                </Text>
              </View>
            </View>

            <ConditionDistributionRing
              summary={conditionSummary}
              size={ringSize}
              strokeWidth={ringStrokeWidth}
              colors={{
                track: colors.chartTrack,
                baik: colors.condBaik,
                rusakRingan: colors.condRusakRingan,
                rusakBerat: colors.condRusakBerat,
                centerText: colors.headingText,
                centerSubText: colors.heroSecondaryText,
              }}
              fontFamily={BMN_FONT_FAMILY}
            />
          </View>

          <View style={[styles.heroDivider, { backgroundColor: colors.heroDivider }]} />

          <View testID="bmn-hero-condition-metrics" style={styles.heroMetricsRow}>
            {conditionSummary.allMetrics.map((metric, idx) => (
              <View
                key={metric.key}
                testID={`bmn-condition-metric-${metric.key}`}
                style={[
                  styles.heroMetricCol,
                  idx > 0 && { borderLeftWidth: 1, borderLeftColor: colors.heroDivider },
                ]}
              >
                <View style={styles.heroMetricLabelRow}>
                  <View
                    style={[
                      styles.heroMetricDot,
                      { backgroundColor: metricColorMap[metric.key] },
                    ]}
                  />
                  <Text
                    style={[
                      styles.heroMetricLabel,
                      { color: colors.heroSecondaryText, fontFamily: BMN_FONT_FAMILY },
                    ]}
                    numberOfLines={1}
                  >
                    {metric.label}
                  </Text>
                </View>

                <Text
                  style={[
                    styles.heroMetricCount,
                    { color: metricColorMap[metric.key], fontFamily: BMN_FONT_FAMILY },
                  ]}
                >
                  {metric.count.toLocaleString("id-ID")}
                </Text>
              </View>
            ))}
          </View>

          {conditionSummary.hasUnclassified ? (
            <Text
              testID="bmn-condition-unclassified-note"
              style={[
                styles.unclassifiedNote,
                { color: colors.warningFg, fontFamily: BMN_FONT_FAMILY },
              ]}
            >
              {`${conditionSummary.unclassifiedCount.toLocaleString("id-ID")} unit kondisi lainnya / belum terklasifikasi`}
            </Text>
          ) : null}

          <View style={styles.heroFooterRow}>
            <TouchableOpacity
              testID="bmn-hero-daftar-aset"
              onPress={() => navigateCatalog()}
              hitSlop={{ top: 12, bottom: 12, left: 16, right: 10 }}
              style={styles.heroFooterAction}
              accessibilityRole="button"
              accessibilityLabel="Buka Daftar aset"
              activeOpacity={0.75}
            >
              <Text
                style={[
                  styles.heroFooterActionText,
                  { color: colors.accentFg, fontFamily: BMN_FONT_FAMILY },
                ]}
              >
                Daftar aset
              </Text>
              <Ionicons name="chevron-forward" size={13} color={colors.accentFg} />
            </TouchableOpacity>
          </View>
        </>
      )}
    </View>
  );

  return (
    <BmnShell
      title={onBack ? "BMN & Aset" : "BMN & Aset"}
      subtitle="Pengelolaan barang milik negara"
      onBackPress={onBack}
      heroContent={heroCard}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { maxWidth: r.size.maxContentWidth, width: "100%", alignSelf: "center", paddingBottom: bottomInset },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.accentFg}
            colors={[colors.accentSolid]}
          />
        }
      >
        {loadError && !hasLoadedOnce ? (
          <View
            testID="bmn-dashboard-error"
            style={[
              styles.errorCard,
              { backgroundColor: colors.cardBg, borderColor: colors.dangerBorder },
              shadowXs,
            ]}
          >
            <View style={[styles.statusIconCircle, { backgroundColor: colors.dangerBg }]}>
              <Ionicons name="alert-circle-outline" size={22} color={colors.dangerFg} />
            </View>
            <Text style={[styles.errorCardTitle, { color: colors.headingText, fontFamily: BMN_FONT_FAMILY }]}>
              Gagal memuat statistik BMN
            </Text>
            <Text style={[styles.errorCardBody, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}>
              {loadError}
            </Text>
            <TouchableOpacity
              testID="bmn-dashboard-retry-btn"
              onPress={() => void fetchDashboardStats(false)}
              style={[styles.retryBtn, { backgroundColor: colors.accentSolid }]}
              accessibilityRole="button"
              accessibilityLabel="Coba muat ulang statistik BMN"
            >
              <Text style={[styles.retryBtnText, { color: colors.accentOnSolid, fontFamily: BMN_FONT_FAMILY }]}>
                Coba lagi
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {loadError ? (
              <View
                style={[
                  styles.warningInlineBanner,
                  { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
                ]}
              >
                <Ionicons name="alert-circle-outline" size={16} color={colors.dangerFg} />
                <Text style={[styles.warningInlineText, { color: colors.dangerFg, fontFamily: BMN_FONT_FAMILY }]}>
                  {loadError}
                </Text>
              </View>
            ) : null}

            {/* 4. Ringkasan Operasional */}
            <View testID="bmn-section-operational" style={styles.sectionBlock}>
              <View style={styles.sectionHeaderRow}>
                <Text
                  style={[
                    styles.sectionHeading,
                    { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                  ]}
                >
                  Ringkasan operasional
                </Text>
                <TouchableOpacity
                  testID="bmn-dashboard-refresh-btn"
                  onPress={onRefresh}
                  accessibilityRole="button"
                  accessibilityLabel="Muat ulang statistik BMN"
                  style={styles.refreshHitTarget}
                  activeOpacity={0.75}
                >
                  <View
                    style={[
                      styles.refreshVisualBtn,
                      { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                    ]}
                  >
                    {refreshing ? (
                      <ActivityIndicator size="small" color={colors.accentFg} />
                    ) : (
                      <Ionicons name="refresh-outline" size={18} color={colors.accentFg} />
                    )}
                  </View>
                </TouchableOpacity>
              </View>

              {isInitialLoading ? (
                <View style={styles.opGrid}>
                  <View
                    style={[
                      styles.opCard,
                      { backgroundColor: colors.cardBg, borderColor: colors.glassBorder, height: 128 },
                    ]}
                  />
                  {canManageDisposal ? (
                    <View
                      style={[
                        styles.opCard,
                        { backgroundColor: colors.cardBg, borderColor: colors.glassBorder, height: 128 },
                      ]}
                    />
                  ) : null}
                </View>
              ) : (
                <View style={[styles.opGrid, r.width < 300 && styles.opGridStack]}>
                  {/* Card 1: Sedang Dipinjam */}
                  <TouchableOpacity
                    testID="bmn-card-active-loans"
                    onPress={() => navigateLoans("all")}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel={`Sedang dipinjam: ${stats.active_loans_count ?? 0} unit pinjaman aktif`}
                    style={[
                      styles.opCard,
                      !canManageDisposal && styles.opCardFull,
                      { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                      shadowXs,
                    ]}
                  >
                    <View style={styles.opCardTopRow}>
                      <View style={[styles.opIconBox, { backgroundColor: colors.activeSurface }]}>
                        <Ionicons name="swap-horizontal" size={18} color={colors.accentFg} />
                      </View>
                      <Ionicons name="chevron-forward" size={15} color={colors.textSecondary} />
                    </View>
                    <Text
                      testID="bmn-active-loans-count"
                      style={[
                        styles.opMetricValue,
                        { color: colors.accentFg, fontFamily: BMN_FONT_FAMILY },
                      ]}
                    >
                      {stats.active_loans_count !== null
                        ? stats.active_loans_count.toLocaleString("id-ID")
                        : "—"}
                    </Text>
                    <Text
                      style={[
                        styles.opCardTitle,
                        { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                      ]}
                    >
                      Sedang dipinjam
                    </Text>
                    <Text
                      style={[
                        styles.opCardSub,
                        { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY },
                      ]}
                    >
                      Unit pinjaman aktif
                    </Text>
                  </TouchableOpacity>

                  {/* Card 2: Kelola Penghapusan BMN (permission-gated, never repeats rusak berat count) */}
                  {canManageDisposal ? (
                    <TouchableOpacity
                      testID="bmn-card-disposal"
                      onPress={() => navigateCatalog("Rusak Berat")}
                      activeOpacity={0.85}
                      accessibilityRole="button"
                      accessibilityLabel="Kelola Penghapusan BMN, tinjau kandidat rusak berat"
                      style={[
                        styles.opCard,
                        { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                        shadowXs,
                      ]}
                    >
                      <View style={styles.opCardTopRow}>
                        <View style={[styles.opIconBox, { backgroundColor: colors.dangerBg }]}>
                          <Ionicons name="hammer-outline" size={18} color={colors.dangerFg} />
                        </View>
                        <Ionicons name="chevron-forward" size={15} color={colors.textSecondary} />
                      </View>
                      <Text
                        style={[
                          styles.opActionValue,
                          { color: colors.dangerFg, fontFamily: BMN_FONT_FAMILY },
                        ]}
                      >
                        Kelola
                      </Text>
                      <Text
                        style={[
                          styles.opCardTitle,
                          { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                        ]}
                      >
                        Penghapusan BMN
                      </Text>
                      <Text
                        style={[
                          styles.opCardSub,
                          { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY },
                        ]}
                      >
                        Tinjau kandidat rusak berat
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              )}
            </View>

            {/* 5. Perlu Perhatian (Overdue Loans Priority Alerts) */}
            <View testID="bmn-section-overdue" style={styles.sectionBlock}>
              <View style={styles.sectionHeaderRow}>
                <Text
                  style={[
                    styles.sectionHeading,
                    { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                  ]}
                >
                  Perlu perhatian
                </Text>
                {!isInitialLoading && overdueLoans.length > 0 ? (
                  <Text
                    testID="bmn-overdue-count-label"
                    style={[
                      styles.sectionMetaRight,
                      { color: colors.dangerFg, fontFamily: BMN_FONT_FAMILY },
                    ]}
                  >
                    {`${overdueLoans.length.toLocaleString("id-ID")} terlambat`}
                  </Text>
                ) : null}
              </View>

              {overdueLoans.length === 0 ? (
                <View
                  testID="bmn-overdue-empty"
                  style={[
                    styles.compactStatusCard,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                    shadowXs,
                  ]}
                >
                  <View style={[styles.opIconBox, { backgroundColor: colors.successBg }]}>
                    <Ionicons name="checkmark-circle-outline" size={18} color={colors.successFg} />
                  </View>
                  <View style={styles.compactStatusBody}>
                    <Text
                      style={[
                        styles.compactStatusTitle,
                        { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                      ]}
                    >
                      Peminjaman terkendali
                    </Text>
                    <Text
                      style={[
                        styles.compactStatusSub,
                        { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY },
                      ]}
                    >
                      Tidak ada pinjaman lewat jatuh tempo.
                    </Text>
                  </View>
                </View>
              ) : (
                <View
                  style={[
                    styles.groupedCard,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                    shadowXs,
                  ]}
                >
                  {visibleOverdueLoans.map((item, idx) => (
                    <React.Fragment key={item.id || `overdue-${idx}`}>
                      {idx > 0 ? (
                        <View style={[styles.rowDivider, { backgroundColor: colors.divider }]} />
                      ) : null}
                      <TouchableOpacity
                        testID={`bmn-overdue-row-${item.id || idx}`}
                        onPress={() =>
                          item.asset_id ? navigateDetail(item.asset_id) : navigateLoans("terlambat")
                        }
                        activeOpacity={0.78}
                        accessibilityRole="button"
                        accessibilityLabel={`${item.asset || "Aset BMN"}, peminjam ${item.borrower || "-"}, jatuh tempo ${formatIndoShortDate(item.due_date)}, Terlambat`}
                        style={styles.groupedRow}
                      >
                        <View style={[styles.rowIconBox, { backgroundColor: colors.dangerBg }]}>
                          <Ionicons
                            name={resolveCategoryIcon(item.asset)}
                            size={18}
                            color={colors.dangerFg}
                          />
                        </View>
                        <View style={styles.groupedRowBody}>
                          <Text
                            style={[
                              styles.rowTitle,
                              { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                            ]}
                          >
                            {item.asset || "Aset BMN"}
                          </Text>
                          <Text
                            style={[
                              styles.rowSub,
                              { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY },
                            ]}
                          >
                            {item.borrower || "Peminjam tidak tercatat"}
                          </Text>
                          <Text
                            style={[
                              styles.rowMetaDate,
                              { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY },
                            ]}
                          >
                            {`Jatuh tempo ${formatIndoShortDate(item.due_date)}`}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.statusBadge,
                            { backgroundColor: colors.dangerBg },
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusBadgeText,
                              { color: colors.dangerFg, fontFamily: BMN_FONT_FAMILY },
                            ]}
                          >
                            Terlambat
                          </Text>
                        </View>
                      </TouchableOpacity>
                    </React.Fragment>
                  ))}

                  {hasMoreOverdue ? (
                    <Text
                      style={[
                        styles.overflowHintText,
                        { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY },
                      ]}
                    >
                      {`Menampilkan 5 dari ${overdueLoans.length.toLocaleString("id-ID")} keterlambatan`}
                    </Text>
                  ) : null}

                  <View style={[styles.rowDivider, { backgroundColor: colors.divider }]} />

                  <View style={styles.groupedFooterRow}>
                    <Text
                      style={[
                        styles.groupedFooterLabel,
                        { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY },
                      ]}
                    >
                      Peringatan peminjaman
                    </Text>
                    <TouchableOpacity
                      testID="bmn-overdue-review-btn"
                      onPress={() => navigateLoans("terlambat")}
                      accessibilityRole="button"
                      accessibilityLabel="Tinjau peminjaman terlambat"
                      style={styles.inlineLinkBtn}
                      activeOpacity={0.75}
                    >
                      <Text
                        style={[
                          styles.inlineLinkText,
                          { color: colors.dangerFg, fontFamily: BMN_FONT_FAMILY },
                        ]}
                      >
                        Tinjau
                      </Text>
                      <Ionicons name="chevron-forward" size={14} color={colors.dangerFg} />
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>

            {/* 6. Peringatan Kendaraan */}
            <View testID="bmn-section-vehicle-alerts" style={styles.sectionBlock}>
              <View style={styles.sectionHeaderRow}>
                <Text
                  style={[
                    styles.sectionHeading,
                    { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                  ]}
                >
                  Peringatan kendaraan
                </Text>
                {combinedVehicleAlerts.length > 0 ? (
                  <Text
                    style={[
                      styles.sectionMetaRight,
                      {
                        color: combinedVehicleAlerts.some((a) => a.urgent)
                          ? colors.dangerFg
                          : colors.warningFg,
                        fontFamily: BMN_FONT_FAMILY,
                      },
                    ]}
                  >
                    {`${combinedVehicleAlerts.length.toLocaleString("id-ID")} peringatan`}
                  </Text>
                ) : null}
              </View>

              {combinedVehicleAlerts.length === 0 ? (
                <View
                  testID="bmn-vehicle-empty"
                  style={[
                    styles.compactStatusCard,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                    shadowXs,
                  ]}
                >
                  <View style={[styles.opIconBox, { backgroundColor: colors.successBg }]}>
                    <Ionicons name="shield-checkmark-outline" size={18} color={colors.successFg} />
                  </View>
                  <View style={styles.compactStatusBody}>
                    <Text
                      style={[
                        styles.compactStatusTitle,
                        { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                      ]}
                    >
                      STNK &amp; plat kendaraan
                    </Text>
                    <Text
                      style={[
                        styles.compactStatusSub,
                        { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY },
                      ]}
                    >
                      Tidak ada peringatan saat ini.
                    </Text>
                  </View>
                </View>
              ) : (
                <View
                  style={[
                    styles.groupedCard,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                    shadowXs,
                  ]}
                >
                  {combinedVehicleAlerts.map((item, idx) => {
                    const fg = item.urgent ? colors.dangerFg : colors.warningFg;
                    const bg = item.urgent ? colors.dangerBg : colors.warningBg;
                    return (
                      <React.Fragment key={`${item.alertKind}-${item.id ?? idx}`}>
                        {idx > 0 ? (
                          <View style={[styles.rowDivider, { backgroundColor: colors.divider }]} />
                        ) : null}
                        <TouchableOpacity
                          testID={`bmn-vehicle-alert-${item.id ?? idx}`}
                          disabled={!item.id}
                          onPress={() => navigateDetail(item.id)}
                          activeOpacity={0.78}
                          style={styles.groupedRow}
                        >
                          <View style={[styles.rowIconBox, { backgroundColor: bg }]}>
                            <Ionicons name="car-outline" size={18} color={fg} />
                          </View>
                          <View style={styles.groupedRowBody}>
                            <Text
                              style={[
                                styles.rowTitle,
                                { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                              ]}
                            >
                              {`${item.nama_barang || "Kendaraan Dinas"}${item.merk ? ` (${item.merk})` : ""}`}
                            </Text>
                            <Text
                              style={[
                                styles.rowSub,
                                { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY },
                              ]}
                            >
                              {item.no_polisi || "Nomor polisi belum diisi"}
                            </Text>
                            <Text
                              style={[
                                styles.rowMetaDate,
                                { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY },
                              ]}
                            >
                              {`Jatuh tempo ${formatIndoShortDate(item.alertDate)}`}
                            </Text>
                          </View>
                          <View style={[styles.statusBadge, { backgroundColor: bg }]}>
                            <Text style={[styles.statusBadgeText, { color: fg, fontFamily: BMN_FONT_FAMILY }]}>
                              {item.alertKind}
                            </Text>
                          </View>
                        </TouchableOpacity>
                      </React.Fragment>
                    );
                  })}
                </View>
              )}
            </View>

            {/* 7. Distribusi Jenis BMN (4 default, expandable in-place) */}
            <View testID="bmn-section-jenis" style={styles.sectionBlock}>
              <View style={styles.sectionHeaderRow}>
                <Text
                  style={[
                    styles.sectionHeading,
                    { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                  ]}
                >
                  Distribusi jenis BMN
                </Text>
                <Text
                  style={[
                    styles.sectionCountRight,
                    { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY },
                  ]}
                >
                  {`${jenisList.length.toLocaleString("id-ID")} jenis`}
                </Text>
              </View>

              <View
                style={[
                  styles.groupedCard,
                  { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                  shadowXs,
                ]}
              >
                {jenisList.length === 0 ? (
                  <Text style={[styles.emptyCardMsg, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}>
                    Belum ada data distribusi jenis BMN.
                  </Text>
                ) : (
                  <>
                    <View style={styles.barsStack}>
                      {visibleJenis.map((jenis, index) => {
                        const rowKey = `${jenis.jenis_bmn}-${index}`;
                        const pct = Math.max(
                          jenis.total > 0 ? 4 : 0,
                          Math.min(100, Math.round((jenis.total / jenisDenominator) * 100))
                        );
                        const isValueExpanded = selectedJenisKey === rowKey;
                        const shortVal = formatCategoryCurrencyShort(jenis.total_nilai);
                        const fullVal = formatFullCurrencyIdr(jenis.total_nilai);

                        return (
                          <TouchableOpacity
                            key={rowKey}
                            testID={`bmn-jenis-row-${index}`}
                            activeOpacity={0.75}
                            onPress={() =>
                              setSelectedJenisKey((prev) => (prev === rowKey ? null : rowKey))
                            }
                            accessibilityRole="button"
                            accessibilityLabel={`${jenis.jenis_bmn}: ${jenis.total.toLocaleString("id-ID")} unit, nilai perolehan ${fullVal}`}
                            style={styles.barItem}
                          >
                            <View style={styles.barHeaderRow}>
                              <Text
                                style={[
                                  styles.barLabel,
                                  { color: colors.textDark, fontFamily: BMN_FONT_FAMILY },
                                ]}
                              >
                                {jenis.jenis_bmn}
                              </Text>
                              <Text
                                style={[
                                  styles.barCount,
                                  { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                                ]}
                              >
                                {Number(jenis.total || 0).toLocaleString("id-ID")}
                              </Text>
                            </View>

                            <View style={[styles.progressTrack, { backgroundColor: colors.activeSurface }]}>
                              <Animated.View
                                style={[
                                  styles.progressFill,
                                  {
                                    backgroundColor: colors.accentSolid,
                                    width: chartProgress.interpolate({
                                      inputRange: [0, 1],
                                      outputRange: ["0%", `${pct}%`],
                                    }),
                                  },
                                ]}
                              />
                            </View>

                            <Text
                              style={[
                                styles.barValueCaption,
                                { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY },
                              ]}
                            >
                              {isValueExpanded ? fullVal : shortVal}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    {jenisList.length > 4 ? (
                      <>
                        <View style={[styles.rowDivider, { backgroundColor: colors.divider, marginTop: 12 }]} />
                        <TouchableOpacity
                          testID="bmn-jenis-expand-btn"
                          onPress={() => setJenisExpanded((prev) => !prev)}
                          accessibilityRole="button"
                          accessibilityState={{ expanded: jenisExpanded }}
                          style={styles.expandFooterBtn}
                          activeOpacity={0.75}
                        >
                          <Text
                            style={[
                              styles.expandFooterText,
                              { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                            ]}
                          >
                            {jenisExpanded
                              ? "Tampilkan lebih sedikit"
                              : `Lihat seluruh ${jenisList.length.toLocaleString("id-ID")} jenis BMN`}
                          </Text>
                          <Ionicons
                            name={jenisExpanded ? "chevron-up" : "chevron-down"}
                            size={16}
                            color={colors.textSecondary}
                          />
                        </TouchableOpacity>
                      </>
                    ) : null}
                  </>
                )}
              </View>
            </View>

            {/* 8. Top Lokasi Aset (4 default, expandable when > 4) */}
            <View testID="bmn-section-lokasi" style={styles.sectionBlock}>
              <View style={styles.sectionHeaderRow}>
                <Text
                  style={[
                    styles.sectionHeading,
                    { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                  ]}
                >
                  Top lokasi aset
                </Text>
                {lokasiList.length > 4 ? (
                  <TouchableOpacity
                    testID="bmn-lokasi-expand-btn"
                    onPress={() => setLokasiExpanded((prev) => !prev)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: lokasiExpanded }}
                    style={styles.headerLinkBtn}
                    activeOpacity={0.75}
                  >
                    <Text
                      style={[
                        styles.headerLinkText,
                        { color: colors.accentFg, fontFamily: BMN_FONT_FAMILY },
                      ]}
                    >
                      {lokasiExpanded
                        ? "Ringkas"
                        : `Lihat top ${lokasiList.length.toLocaleString("id-ID")}`}
                    </Text>
                    <Ionicons
                      name={lokasiExpanded ? "chevron-up" : "chevron-forward"}
                      size={14}
                      color={colors.accentFg}
                    />
                  </TouchableOpacity>
                ) : null}
              </View>

              <View
                style={[
                  styles.groupedCard,
                  { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                  shadowXs,
                ]}
              >
                {lokasiList.length === 0 ? (
                  <Text style={[styles.emptyCardMsg, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}>
                    Belum ada data lokasi aset.
                  </Text>
                ) : (
                  <View style={styles.barsStack}>
                    {visibleLokasi.map((lok, index) => {
                      const label = lok.lokasi_ruang?.trim() || "Belum berlokasi";
                      const unlocated = isUnlocatedLabel(label);
                      const pct = Math.max(
                        lok.total > 0 ? 4 : 0,
                        Math.min(100, Math.round((lok.total / maxLokasiTotal) * 100))
                      );
                      const fillColor = unlocated
                        ? isDark
                          ? colors.condRusakRingan
                          : colors.warningFg
                        : colors.accentSolid;
                      const trackColor = unlocated ? colors.warningBg : colors.activeSurface;
                      const countColor = unlocated ? colors.warningFg : colors.headingText;

                      return (
                        <View
                          key={`${label}-${index}`}
                          testID={`bmn-lokasi-row-${index}`}
                          style={styles.barItem}
                        >
                          <View style={styles.barHeaderRow}>
                            <Text
                              style={[
                                styles.barLabel,
                                {
                                  color: unlocated ? colors.warningFg : colors.textDark,
                                  fontFamily: BMN_FONT_FAMILY,
                                  fontWeight: unlocated ? "600" : "500",
                                },
                              ]}
                            >
                              {label}
                            </Text>
                            <Text
                              style={[
                                styles.barCount,
                                { color: countColor, fontFamily: BMN_FONT_FAMILY },
                              ]}
                            >
                              {Number(lok.total || 0).toLocaleString("id-ID")}
                            </Text>
                          </View>

                          <View style={[styles.progressTrack, { backgroundColor: trackColor }]}>
                            <Animated.View
                              style={[
                                styles.progressFill,
                                {
                                  backgroundColor: fillColor,
                                  width: chartProgress.interpolate({
                                    inputRange: [0, 1],
                                    outputRange: ["0%", `${pct}%`],
                                  }),
                                },
                              ]}
                            />
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            </View>

            {/* 9. Aktivitas Terbaru */}
            <View testID="bmn-section-activity" style={styles.sectionBlock}>
              <View style={styles.sectionHeaderRow}>
                <Text
                  style={[
                    styles.sectionHeading,
                    { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                  ]}
                >
                  Aktivitas terbaru
                </Text>
                <TouchableOpacity
                  testID="bmn-activity-all-btn"
                  onPress={() => navigateLoans("all")}
                  accessibilityRole="button"
                  accessibilityLabel="Buka seluruh log peminjaman"
                  style={styles.headerLinkBtn}
                  activeOpacity={0.75}
                >
                  <Text
                    style={[
                      styles.headerLinkText,
                      { color: colors.accentFg, fontFamily: BMN_FONT_FAMILY },
                    ]}
                  >
                    Semua log
                  </Text>
                  <Ionicons name="chevron-forward" size={14} color={colors.accentFg} />
                </TouchableOpacity>
              </View>

              <View
                style={[
                  styles.groupedCard,
                  { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                  shadowXs,
                ]}
              >
                {stats.recent_transactions.length === 0 ? (
                  <View testID="bmn-activity-empty" style={styles.emptyActivityInline}>
                    <View style={[styles.rowIconBox, { backgroundColor: colors.activeSurface }]}>
                      <Ionicons name="time-outline" size={18} color={colors.accentFg} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        style={[
                          styles.compactStatusTitle,
                          { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                        ]}
                      >
                        Belum ada aktivitas terbaru
                      </Text>
                      <Text
                        style={[
                          styles.compactStatusSub,
                          { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY },
                        ]}
                      >
                        Riwayat peminjaman dan pemeliharaan BMN akan tampil di sini.
                      </Text>
                    </View>
                  </View>
                ) : (
                  stats.recent_transactions.map((tx, idx) => {
                    const isMaintenance = tx.type === "maintenance";
                    const secondaryLine = tx.borrower
                      ? tx.borrower
                      : tx.keterangan || (isMaintenance ? "Pemeliharaan BMN" : "Peminjaman BMN");
                    return (
                      <React.Fragment key={`${tx.type}-${tx.id ?? idx}`}>
                        {idx > 0 ? (
                          <View style={[styles.rowDivider, { backgroundColor: colors.divider }]} />
                        ) : null}
                        <View
                          testID={`bmn-activity-row-${idx}`}
                          style={styles.activityRow}
                        >
                          <View
                            style={[
                              styles.activityIconBox,
                              { backgroundColor: colors.activeSurface },
                            ]}
                          >
                            <Ionicons
                              name={isMaintenance ? "construct-outline" : "swap-horizontal"}
                              size={16}
                              color={colors.accentFg}
                            />
                          </View>
                          <View style={styles.activityMain}>
                            <Text
                              style={[
                                styles.activityTitle,
                                { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                              ]}
                            >
                              {tx.asset || "Aset BMN"}
                            </Text>
                            <Text
                              style={[
                                styles.activitySub,
                                { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY },
                              ]}
                            >
                              {tx.status ? `${secondaryLine} • ${tx.status}` : secondaryLine}
                            </Text>
                          </View>
                          <Text
                            style={[
                              styles.activityDate,
                              { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY },
                            ]}
                            numberOfLines={1}
                          >
                            {formatIndoShortDate(tx.tanggal)}
                          </Text>
                        </View>
                      </React.Fragment>
                    );
                  })
                )}
              </View>
            </View>
          </>
        )}
      </ScrollView>

      {showFab ? (
        <FabMenu
          onNavigateToModule={(mod) => handleSelectNavTab(mod)}
          activeModule="bmn"
          activeSubmenu="bmn"
        />
      ) : null}
    </BmnShell>
  );
};

const styles = StyleSheet.create({
  heroCard: {
    borderRadius: 16,
    paddingVertical: 11,
  },
  heroSkeletonWrap: {
    gap: 8,
  },
  skeletonLine: {
    height: 11,
    borderRadius: 6,
  },
  skeletonLineLg: {
    height: 26,
    borderRadius: 8,
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  heroLeftCol: {
    flex: 1,
    minWidth: 0,
  },
  heroLabel: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: "500",
  },
  heroMetricRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 2,
  },
  heroTotalValue: {
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
    letterSpacing: -0.5,
  },
  heroMetricMetaCol: {
    flex: 1,
    minWidth: 0,
  },
  heroMetricUnitTitle: {
    fontSize: 11.5,
    lineHeight: 14,
    fontWeight: "600",
  },
  heroMetricUnitSub: {
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: "400",
    marginTop: 1,
  },
  heroNilaiBlock: {
    marginTop: 5,
  },
  heroDivider: {
    height: 1,
    marginTop: 8,
    marginBottom: 7,
  },
  heroMetricsRow: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  heroMetricCol: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    paddingHorizontal: 4,
  },
  heroMetricLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  heroMetricDot: {
    width: 5.5,
    height: 5.5,
    borderRadius: 3,
    flexShrink: 0,
  },
  heroMetricLabel: {
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: "500",
    textAlign: "center",
    flexShrink: 1,
  },
  heroMetricCount: {
    fontSize: 15.5,
    lineHeight: 19,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
    marginTop: 2,
  },
  unclassifiedNote: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: "500",
    textAlign: "center",
    marginTop: 6,
  },
  heroNilaiLabel: {
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: "400",
  },
  heroNilaiValue: {
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
    marginTop: 1,
  },
  heroFooterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    marginTop: 5,
  },
  heroFooterAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingLeft: 8,
    paddingVertical: 1,
  },
  heroFooterActionText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "600",
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 18,
  },
  sectionBlock: {
    gap: 10,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  sectionHeading: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "600",
  },
  sectionMetaRight: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  sectionCountRight: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  refreshHitTarget: {
    minWidth: 44,
    minHeight: 44,
    marginVertical: -6,
    marginRight: -2,
    alignItems: "center",
    justifyContent: "center",
  },
  refreshVisualBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  errorCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
    alignItems: "center",
    gap: 8,
  },
  statusIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  errorCardTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "600",
    textAlign: "center",
  },
  errorCardBody: {
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
  },
  retryBtn: {
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 18,
    marginTop: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  retryBtnText: {
    fontSize: 13.5,
    fontWeight: "600",
  },
  warningInlineBanner: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  warningInlineText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "500",
  },
  opGrid: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 12,
  },
  opGridStack: {
    flexDirection: "column",
  },
  opCard: {
    flex: 1,
    minWidth: 0,
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
  },
  opCardFull: {
    flex: 1,
  },
  opCardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  opIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  opMetricValue: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  opActionValue: {
    fontSize: 21,
    lineHeight: 28,
    fontWeight: "600",
  },
  opCardTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "600",
    marginTop: 4,
  },
  opCardSub: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "400",
    marginTop: 2,
  },
  compactStatusCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  compactStatusBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  compactStatusTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "500",
  },
  compactStatusSub: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "400",
  },
  groupedCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
  },
  groupedRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 6,
  },
  rowIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  groupedRowBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "600",
  },
  rowSub: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "400",
  },
  rowMetaDate: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "400",
    fontVariant: ["tabular-nums"],
  },
  statusBadge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignSelf: "flex-start",
    flexShrink: 0,
  },
  statusBadgeText: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: "500",
  },
  overflowHintText: {
    fontSize: 11.5,
    lineHeight: 16,
    marginTop: 8,
    textAlign: "center",
  },
  rowDivider: {
    height: 1,
    marginVertical: 8,
  },
  groupedFooterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  groupedFooterLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "400",
  },
  inlineLinkBtn: {
    minHeight: 44,
    marginVertical: -10,
    paddingLeft: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  inlineLinkText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: "500",
  },
  headerLinkBtn: {
    minHeight: 44,
    marginVertical: -12,
    paddingLeft: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  headerLinkText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: "500",
  },
  barsStack: {
    gap: 14,
  },
  barItem: {
    gap: 6,
  },
  barHeaderRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  barLabel: {
    flex: 1,
    minWidth: 0,
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: "500",
  },
  barCount: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
    flexShrink: 0,
  },
  progressTrack: {
    height: 6,
    borderRadius: 999,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 999,
  },
  barValueCaption: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "400",
    fontVariant: ["tabular-nums"],
    textAlign: "right",
  },
  expandFooterBtn: {
    minHeight: 44,
    marginBottom: -4,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  expandFooterText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "500",
  },
  emptyCardMsg: {
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
    paddingVertical: 10,
  },
  emptyActivityInline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 4,
  },
  activityRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 6,
  },
  activityIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  activityMain: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  activityTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "500",
  },
  activitySub: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "400",
  },
  activityDate: {
    fontSize: 11.5,
    lineHeight: 16,
    fontWeight: "400",
    fontVariant: ["tabular-nums"],
    flexShrink: 0,
  },
});
