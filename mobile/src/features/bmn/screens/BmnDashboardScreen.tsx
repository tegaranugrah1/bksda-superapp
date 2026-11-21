import React, { useCallback, useRef, useState } from "react";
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
import { useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useAnimateUiProgress } from "../../../components/motion/AnimateUi";
import { GlassCard } from "../../../components/ui/GlassCard";
import { FabMenu } from "../../../components/ui/FabMenu";
import { apiClient } from "../../../lib/api/client";
import { getSessionVersion } from "../../../lib/auth/tokenStorage";
import { useForegroundRefresh } from "../../../hooks/useForegroundRefresh";
import { BmnShell, useBmnTheme } from "../BmnShell";

interface BmnDashboardScreenProps {
  onBack?: () => void;
  onNavigateToModule?: (moduleKey: string) => void;
  onNavigateToCatalog?: () => void;
  onNavigateToLoans?: () => void;
  showFab?: boolean;
}

interface BmnStatsData {
  total_asset: number | null;
  total_asset_value: number | null;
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
    asset?: string;
    borrower?: string;
    tanggal?: string;
    status?: string;
    keterangan?: string;
  }[];
  stnk_alerts: {
    expired: any[];
    expiring_soon: any[];
    plat_expired: any[];
  };
}

const EMPTY_STATS: BmnStatsData = {
  total_asset: null,
  total_asset_value: null,
  asset_by_condition: {},
  asset_by_jenis: [],
  asset_by_lokasi: [],
  recent_transactions: [],
  stnk_alerts: {
    expired: [],
    expiring_soon: [],
    plat_expired: [],
  },
};

function formatCurrencyShort(value: number | null | undefined): string {
  if (value === null || value === undefined || isNaN(value)) return "—";
  if (value >= 1_000_000_000_000) {
    return `Rp ${(value / 1_000_000_000_000).toFixed(1).replace(".", ",")} T`;
  }
  if (value >= 1_000_000_000) {
    return `Rp ${Math.round(value / 1_000_000_000)} M`;
  }
  if (value >= 1_000_000) {
    return `Rp ${(value / 1_000_000).toFixed(1).replace(".", ",")} jt`;
  }
  return `Rp ${value.toLocaleString("id-ID")}`;
}

function formatCleanDate(dateStr?: string | null): string {
  if (!dateStr) return "-";
  return String(dateStr).split("T")[0];
}

export const BmnDashboardScreen: React.FC<BmnDashboardScreenProps> = ({
  onBack,
  onNavigateToModule,
  onNavigateToCatalog,
  onNavigateToLoans,
  showFab = false,
}) => {
  const { colors, r, shadowXs, bottomInset } = useBmnTheme();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [stats, setStats] = useState<BmnStatsData>(EMPTY_STATS);
  const fetchSeqRef = useRef(0);
  const chartProgress = useAnimateUiProgress({ duration: 600, enabled: !loading });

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
          total_asset: typeof d.total_asset === "number" ? d.total_asset : null,
          total_asset_value: typeof d.total_asset_value === "number" ? d.total_asset_value : null,
          asset_by_condition: d.asset_by_condition || {},
          asset_by_jenis: Array.isArray(d.asset_by_jenis) ? d.asset_by_jenis : [],
          asset_by_lokasi: Array.isArray(d.asset_by_lokasi) ? d.asset_by_lokasi : [],
          recent_transactions: Array.isArray(d.recent_transactions) ? d.recent_transactions : [],
          stnk_alerts: {
            expired: Array.isArray(d.stnk_alerts?.expired) ? d.stnk_alerts.expired : [],
            expiring_soon: Array.isArray(d.stnk_alerts?.expiring_soon) ? d.stnk_alerts.expiring_soon : [],
            plat_expired: Array.isArray(d.stnk_alerts?.plat_expired) ? d.stnk_alerts.plat_expired : [],
          },
        });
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

  const handleSelectNavTab = (tabKey: string) => {
    if (tabKey === "home" || tabKey === "portal" || tabKey === "dashboard") {
      onBack?.();
    } else {
      onNavigateToModule?.(tabKey);
    }
  };

  const barColors = [
    colors.accentSolid,
    colors.infoFg,
    colors.warningFg,
    colors.dangerFg,
    colors.successFg,
  ];

  const allStnkAlerts = [
    ...(stats.stnk_alerts?.expired || []).map((item) => ({ ...item, isExpired: true })),
    ...(stats.stnk_alerts?.expiring_soon || []).map((item) => ({ ...item, isExpired: false })),
  ];

  const maxJenisTotal = Math.max(...(stats.asset_by_jenis || []).map((j) => j.total), 1);
  const maxLokasiTotal = Math.max(...(stats.asset_by_lokasi || []).map((l) => l.total), 1);
  const baikCount = stats.asset_by_condition?.Baik;
  const rusakBeratCount = stats.asset_by_condition?.["Rusak Berat"];

  return (
    <BmnShell title={onBack ? "Dashboard BMN" : undefined} onBackPress={onBack}>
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
        <View testID="bmn-hero" style={styles.heroSection}>
          <View style={styles.heroTitleRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.mainTitle, { color: colors.textDark, fontSize: r.type.xxl }]}>
                Dashboard BMN
              </Text>
              <Text style={[styles.mainSubtitle, { color: colors.textMuted }]}>
                Ikhtisar pengelolaan Barang Milik Negara BKSDA Kalimantan Timur.
              </Text>
            </View>
            <TouchableOpacity
              testID="bmn-dashboard-refresh-btn"
              onPress={onRefresh}
              accessibilityRole="button"
              accessibilityLabel="Muat ulang statistik BMN"
              style={[
                styles.heroRefreshBtn,
                { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                shadowXs,
              ]}
              activeOpacity={0.75}
            >
              <Ionicons name="refresh-outline" size={20} color={colors.accentFg} />
            </TouchableOpacity>
          </View>
        </View>

        {loadError ? (
          <GlassCard
            style={[
              styles.errorBanner,
              { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
            ]}
          >
            <Text style={[styles.errorBannerText, { color: colors.dangerFg }]}>{loadError}</Text>
          </GlassCard>
        ) : null}

        {loading && stats.total_asset === null ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={colors.accentFg} />
            <Text style={[styles.loadingText, { color: colors.textMuted }]}>
              Memuat data dashboard BMN...
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.kpiGrid}>
              <TouchableOpacity
                style={styles.kpiTileWrap}
                disabled={!onNavigateToCatalog}
                onPress={onNavigateToCatalog}
                activeOpacity={0.85}
              >
                <GlassCard
                  style={[
                    styles.kpiCard,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                    shadowXs,
                  ]}
                >
                  <View style={styles.kpiHeaderRow}>
                    <View
                      style={[
                        styles.kpiIconBox,
                        { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                      ]}
                    >
                      <Ionicons name="cube-outline" size={18} color={colors.accentFg} />
                    </View>
                    <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>TOTAL ASET</Text>
                  </View>
                  <Text style={[styles.kpiValue, { color: colors.textDark }]}>
                    {stats.total_asset !== null ? stats.total_asset.toLocaleString("id-ID") : "—"}
                  </Text>
                  <Text style={[styles.kpiSubtext, { color: colors.successFg }]}>
                    {typeof baikCount === "number" ? `${baikCount.toLocaleString("id-ID")} kondisi baik` : "Belum tersedia"}
                  </Text>
                </GlassCard>
              </TouchableOpacity>

              <View style={styles.kpiTileWrap}>
                <GlassCard
                  style={[
                    styles.kpiCard,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                    shadowXs,
                  ]}
                >
                  <View style={styles.kpiHeaderRow}>
                    <View
                      style={[
                        styles.kpiIconBox,
                        { backgroundColor: colors.successBg, borderColor: colors.successBorder },
                      ]}
                    >
                      <Ionicons name="trending-up-outline" size={18} color={colors.successFg} />
                    </View>
                    <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>NILAI PEROLEHAN</Text>
                  </View>
                  <Text style={[styles.kpiValue, { color: colors.textDark }]}>
                    {formatCurrencyShort(stats.total_asset_value)}
                  </Text>
                  <Text style={[styles.kpiSubtext, { color: colors.textMuted }]}>Total akumulasi</Text>
                </GlassCard>
              </View>

              <TouchableOpacity
                style={styles.kpiTileWrap}
                disabled={!onNavigateToLoans}
                onPress={onNavigateToLoans}
                activeOpacity={0.85}
              >
                <GlassCard
                  style={[
                    styles.kpiCard,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                    shadowXs,
                  ]}
                >
                  <View style={styles.kpiHeaderRow}>
                    <View
                      style={[
                        styles.kpiIconBox,
                        { backgroundColor: colors.warningBg, borderColor: colors.warningBorder },
                      ]}
                    >
                      <Ionicons name="hand-left-outline" size={18} color={colors.warningFg} />
                    </View>
                    <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>PEMINJAMAN</Text>
                  </View>
                  <Text style={[styles.kpiValue, { color: colors.textDark }]}>Kelola</Text>
                  <Text style={[styles.kpiSubtext, { color: colors.warningFg, fontWeight: "700" }]}>
                    Lihat daftar pinjaman →
                  </Text>
                </GlassCard>
              </TouchableOpacity>

              <View style={styles.kpiTileWrap}>
                <GlassCard
                  style={[
                    styles.kpiCard,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                    shadowXs,
                  ]}
                >
                  <View style={styles.kpiHeaderRow}>
                    <View
                      style={[
                        styles.kpiIconBox,
                        { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
                      ]}
                    >
                      <Ionicons name="shield-outline" size={18} color={colors.dangerFg} />
                    </View>
                    <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>RUSAK BERAT</Text>
                  </View>
                  <Text style={[styles.kpiValue, { color: colors.textDark }]}>
                    {typeof rusakBeratCount === "number" ? rusakBeratCount.toLocaleString("id-ID") : "—"}
                  </Text>
                  <Text style={[styles.kpiSubtext, { color: colors.dangerFg }]}>Perlu perhatian</Text>
                </GlassCard>
              </View>
            </View>

            <GlassCard
              style={[
                styles.sectionContainer,
                { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                shadowXs,
              ]}
            >
              <View style={styles.sectionTitleRow}>
                <Ionicons name="shield-outline" size={20} color={colors.dangerFg} style={{ marginRight: 8 }} />
                <Text style={[styles.sectionHeading, { color: colors.textDark }]}>
                  Peringatan STNK &amp; Plat Kendaraan
                </Text>
              </View>

              <View style={styles.stnkList}>
                {allStnkAlerts.length === 0 ? (
                  <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                    Tidak ada peringatan STNK saat ini
                  </Text>
                ) : (
                  allStnkAlerts.map((item, index) => {
                    const isExp = item.isExpired;
                    const dateFormatted = formatCleanDate(item.tanggal_pajak_stnk || item.tanggal_ganti_plat);
                    return (
                      <View
                        key={item.id || index}
                        style={[
                          styles.stnkCard,
                          {
                            backgroundColor: isExp ? colors.dangerBg : colors.warningBg,
                            borderColor: isExp ? colors.dangerBorder : colors.warningBorder,
                          },
                        ]}
                      >
                        <View style={styles.stnkMainCol}>
                          <Text style={[styles.stnkTitle, { color: colors.textDark }]}>
                            {item.nama_barang || "Kendaraan Dinas"}
                          </Text>
                          <Text style={[styles.stnkMerk, { color: colors.textMuted }]}>
                            ({item.merk || "BMN"})
                          </Text>
                          <Text style={[styles.stnkNopol, { color: colors.textSecondary }]}>
                            {item.no_polisi || "KT 0000 XX"}
                          </Text>
                        </View>

                        <View
                          style={[
                            styles.stnkBadge,
                            {
                              backgroundColor: colors.cardBg,
                              borderColor: isExp ? colors.dangerBorder : colors.warningBorder,
                              borderWidth: 1,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.stnkBadgeText,
                              { color: isExp ? colors.dangerFg : colors.warningFg },
                            ]}
                          >
                            {isExp ? `Pajak Expired (${dateFormatted})` : `Pajak ${dateFormatted}`}
                          </Text>
                        </View>
                      </View>
                    );
                  })
                )}
              </View>
            </GlassCard>

            <GlassCard
              style={[
                styles.sectionContainer,
                { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                shadowXs,
              ]}
            >
              <View style={styles.sectionTitleRow}>
                <Ionicons name="bar-chart-outline" size={20} color={colors.accentFg} style={{ marginRight: 8 }} />
                <Text style={[styles.sectionHeading, { color: colors.textDark }]}>
                  Distribusi per Jenis BMN
                </Text>
              </View>

              {stats.asset_by_jenis.length === 0 ? (
                <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                  Belum ada data distribusi jenis BMN.
                </Text>
              ) : (
                <View style={styles.distribusiList}>
                  {stats.asset_by_jenis.map((jenis, index) => {
                    const percent = Math.min(100, Math.round((jenis.total / maxJenisTotal) * 100));
                    const barColor = barColors[index % barColors.length];
                    return (
                      <View key={jenis.jenis_bmn + index} style={styles.distribRow}>
                        <Text style={[styles.distribName, { color: colors.textSecondary }]} numberOfLines={1}>
                          {jenis.jenis_bmn}
                        </Text>
                        <View style={styles.distribBarWrapper}>
                          <View style={[styles.distribBarTrack, { backgroundColor: colors.surfaceMuted }]}>
                            <Animated.View
                              style={[
                                styles.distribBarFill,
                                {
                                  backgroundColor: barColor,
                                  width: chartProgress.interpolate({
                                    inputRange: [0, 1],
                                    outputRange: ["0%", `${percent}%`],
                                  }),
                                },
                              ]}
                            />
                          </View>
                        </View>
                        <View style={styles.distribValueCol}>
                          <Text style={[styles.distribCount, { color: colors.textDark }]}>{jenis.total}</Text>
                          <Text style={[styles.distribValueText, { color: colors.textMuted }]}>
                            {formatCurrencyShort(jenis.total_nilai)}
                          </Text>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </GlassCard>

            <GlassCard
              style={[
                styles.sectionContainer,
                { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                shadowXs,
              ]}
            >
              <View style={styles.sectionTitleRow}>
                <Ionicons name="location-outline" size={20} color={colors.accentFg} style={{ marginRight: 8 }} />
                <Text style={[styles.sectionHeading, { color: colors.textDark }]}>Top Lokasi</Text>
              </View>

              {stats.asset_by_lokasi.length === 0 ? (
                <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                  Belum ada data lokasi aset.
                </Text>
              ) : (
                <View style={styles.distribusiList}>
                  {stats.asset_by_lokasi.map((lok, index) => {
                    const percent = Math.min(100, Math.round((lok.total / maxLokasiTotal) * 100));
                    return (
                      <View key={(lok.lokasi_ruang || "lokasi") + index} style={styles.distribRow}>
                        <Text style={[styles.distribName, { color: colors.textSecondary }]} numberOfLines={1}>
                          {lok.lokasi_ruang || "Lainnya"}
                        </Text>
                        <View style={styles.distribBarWrapper}>
                          <View style={[styles.distribBarTrack, { backgroundColor: colors.surfaceMuted }]}>
                            <Animated.View
                              style={[
                                styles.distribBarFill,
                                {
                                  backgroundColor: colors.accentSolid,
                                  width: chartProgress.interpolate({
                                    inputRange: [0, 1],
                                    outputRange: ["0%", `${percent}%`],
                                  }),
                                },
                              ]}
                            />
                          </View>
                        </View>
                        <Text style={[styles.distribCountOnly, { color: colors.textDark }]}>
                          {lok.total}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}
            </GlassCard>

            <GlassCard
              style={[
                styles.sectionContainer,
                { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                shadowXs,
              ]}
            >
              <View style={styles.sectionTitleRow}>
                <Ionicons name="calendar-outline" size={20} color={colors.accentFg} style={{ marginRight: 8 }} />
                <Text style={[styles.sectionHeading, { color: colors.textDark }]}>
                  Aktivitas Terbaru
                </Text>
              </View>

              {stats.recent_transactions.length === 0 ? (
                <View style={styles.emptyAktivitasBox}>
                  <Text style={[styles.emptyText, { color: colors.textMuted }]}>Belum ada aktivitas</Text>
                </View>
              ) : (
                <View style={styles.recentList}>
                  {stats.recent_transactions.map((tx, idx) => (
                    <View
                      key={tx.id || idx}
                      style={[styles.recentRow, { borderBottomColor: colors.glassBorder }]}
                    >
                      <View
                        style={[
                          styles.recentIconBox,
                          { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                        ]}
                      >
                        <Ionicons
                          name={tx.type === "loan" ? "swap-horizontal-outline" : "construct-outline"}
                          size={16}
                          color={colors.accentFg}
                        />
                      </View>
                      <View style={styles.recentMainCol}>
                        <Text style={[styles.recentTitle, { color: colors.textDark }]}>
                          {tx.asset || "Aset BMN"}
                        </Text>
                        <Text style={[styles.recentMeta, { color: colors.textMuted }]}>
                          {tx.borrower ? `Peminjam: ${tx.borrower}` : tx.keterangan || "Transaksi BMN"}
                        </Text>
                      </View>
                      <Text style={[styles.recentDate, { color: colors.textMuted }]}>
                        {formatCleanDate(tx.tanggal)}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </GlassCard>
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
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  heroSection: {
    marginBottom: 14,
  },
  heroTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  heroRefreshBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  mainTitle: {
    fontWeight: "800",
    letterSpacing: -0.3,
  },
  mainSubtitle: {
    fontSize: 12.5,
    marginTop: 4,
    lineHeight: 18,
  },
  errorBanner: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginBottom: 14,
  },
  errorBannerText: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  loadingBox: {
    padding: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  loadingText: {
    marginTop: 12,
    fontSize: 13,
  },
  kpiGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: 16,
  },
  kpiTileWrap: {
    width: "48.5%",
  },
  kpiCard: {
    width: "100%",
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
  },
  kpiHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
  },
  kpiIconBox: {
    width: 32,
    height: 32,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 8,
  },
  kpiLabel: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.4,
    flex: 1,
  },
  kpiValue: {
    fontSize: 20,
    fontWeight: "800",
    marginBottom: 4,
  },
  kpiSubtext: {
    fontSize: 11,
  },
  sectionContainer: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
    marginBottom: 16,
  },
  sectionTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 14,
  },
  sectionHeading: {
    fontSize: 15,
    fontWeight: "800",
  },
  stnkList: {
    gap: 10,
  },
  stnkCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  stnkMainCol: {
    flex: 1,
    minWidth: 0,
  },
  stnkTitle: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  stnkMerk: {
    fontSize: 11,
    marginTop: 1,
  },
  stnkNopol: {
    fontSize: 11,
    fontWeight: "600",
    marginTop: 2,
  },
  stnkBadge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    maxWidth: "55%",
  },
  stnkBadgeText: {
    fontSize: 10.5,
    fontWeight: "800",
  },
  distribusiList: {
    gap: 12,
  },
  distribRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  distribName: {
    width: 140,
    fontSize: 11,
    fontWeight: "700",
  },
  distribBarWrapper: {
    flex: 1,
    marginHorizontal: 8,
  },
  distribBarTrack: {
    height: 8,
    borderRadius: 4,
    overflow: "hidden",
  },
  distribBarFill: {
    height: "100%",
    borderRadius: 4,
  },
  distribValueCol: {
    alignItems: "flex-end",
    minWidth: 70,
  },
  distribCount: {
    fontSize: 12,
    fontWeight: "800",
  },
  distribCountOnly: {
    fontSize: 12,
    fontWeight: "800",
    minWidth: 35,
    textAlign: "right",
  },
  distribValueText: {
    fontSize: 10,
  },
  emptyAktivitasBox: {
    paddingVertical: 20,
    alignItems: "center",
  },
  emptyText: {
    fontSize: 12.5,
  },
  recentList: {
    gap: 10,
  },
  recentRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
  recentIconBox: {
    width: 30,
    height: 30,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  recentMainCol: {
    flex: 1,
  },
  recentTitle: {
    fontSize: 12.5,
    fontWeight: "700",
  },
  recentMeta: {
    fontSize: 11,
  },
  recentDate: {
    fontSize: 11,
  },
});
