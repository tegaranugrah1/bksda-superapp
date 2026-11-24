import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Animated,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useAnimateUiProgress } from "../../components/motion/AnimateUi";
import { GlassCard } from "../../components/ui/GlassCard";
import { apiClient } from "../../lib/api/client";
import { getSessionVersion } from "../../lib/auth/tokenStorage";
import { useForegroundRefresh } from "../../hooks/useForegroundRefresh";
import { useReverbRefresh } from "../../hooks/useReverbRefresh";
import { chunkGridRows } from "../../theme/ThemeContext";
import {
  KEPEGAWAIAN_FONT_FAMILY,
  KEPEGAWAIAN_MODULE_HEADING,
  KepegawaianShell,
  cleanSuratTugasMaksud,
  useKepegawaianTheme,
} from "./KepegawaianShell";

interface KepegawaianDashboardScreenProps {
  navigation?: any;
  onBack?: () => void;
  onNavigateToModule?: (moduleKey: string) => void;
}

export const KepegawaianDashboardScreen: React.FC<KepegawaianDashboardScreenProps> = ({
  navigation,
  onBack,
  onNavigateToModule,
}) => {
  const { isDark, colors, r, shadowXs, bottomInset } = useKepegawaianTheme();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const fetchSeqRef = React.useRef(0);
  const chartProgress = useAnimateUiProgress({ duration: 600, enabled: !loading });

  // Metrics Data State (truthful empty initial values, never fabricated headcounts)
  const [stats, setStats] = useState<{
    totalEmployees: number | null;
    activeSuratTugas: number | null;
    pendingCuti: number | null;
    activeRate: string | null;
  }>({
    totalEmployees: null,
    activeSuratTugas: null,
    pendingCuti: null,
    activeRate: null,
  });

  const [satkerDistribution, setSatkerDistribution] = useState<
    { code?: string; name: string; count: number; percentage: number }[]
  >([]);

  const [recentActivities, setRecentActivities] = useState<
    { id: string; title: string; status: string; location: string; rawItem?: any }[]
  >([]);

  const fetchDashboardData = useCallback(async (silent = false) => {
    const seq = ++fetchSeqRef.current;
    const sessionVersion = getSessionVersion();
    const isStale = () => seq !== fetchSeqRef.current || sessionVersion !== getSessionVersion();
    try {
      if (!silent) {
        setLoading(true);
      }
      const res = await apiClient.get("/kepegawaian/dashboard-stats");
      if (isStale()) return;
      const d = res.data?.data;
      setLoadError(null);
      if (d) {
        setStats({
          totalEmployees: d.total_employees ?? null,
          activeSuratTugas: d.active_surat_tugas ?? null,
          pendingCuti: d.pending_cuti ?? null,
          activeRate: d.active_rate ?? null,
        });

        if (Array.isArray(d.satker_breakdown)) {
          setSatkerDistribution(
            d.satker_breakdown.map((item: any) => ({
              code: item.code,
              name: item.name,
              count: item.count,
              percentage: item.percentage,
            }))
          );
        }

        if (Array.isArray(d.recent_activities)) {
          setRecentActivities(
            d.recent_activities.map((item: any, index: number) => ({
              id: String(item.id || `act-${index}`),
              title: cleanSuratTugasMaksud(item.title) || item.title || "Melaksanakan Perjalanan Dinas",
              status: item.status || "DITERBITKAN",
              location: item.tempat_tujuan || "Kalimantan Timur",
              rawItem: item,
            }))
          );
        }
      }
    } catch {
      if (isStale()) return;
      if (!silent) {
        setLoadError("Gagal memuat statistik kepegawaian. Tarik ke bawah untuk mencoba lagi.");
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
      fetchDashboardData(false);
    }, [fetchDashboardData])
  );

  const silentRefresh = useCallback(() => {
    void fetchDashboardData(true);
  }, [fetchDashboardData]);

  useForegroundRefresh(silentRefresh);
  useReverbRefresh(["admin:kepegawaian", "admin:surat_tugas"], silentRefresh);

  const onRefresh = () => {
    setRefreshing(true);
    fetchDashboardData();
  };

  const handleNavigate = (routeKey: string, params?: Record<string, any>) => {
    const routeMap: Record<string, string> = {
      "daftar-pegawai": "Pegawai",
      "tambah-pegawai": "TambahPegawai",
      "buat-surat-tugas": "BuatSuratTugas",
      "inbox-surat-tugas": "SuratTugas",
      "inbox-surat-cuti": "Cuti",
      "riwayat-surat-tugas": "RiwayatSuratTugas",
    };

    if (navigation && typeof navigation.navigate === "function") {
      const target = routeMap[routeKey] || "Kepegawaian";
      navigation.navigate(target, params);
    } else if (onNavigateToModule) {
      onNavigateToModule(routeKey);
    }
  };

  const statCards = [
    {
      key: "sdm",
      icon: "people" as const,
      title: "Total personil",
      value: stats.totalEmployees != null ? String(stats.totalEmployees) : "—",
      sub: "Personil aktif (PNS, PPPK, MMP)",
      iconBg: colors.accentSoft,
      iconColor: colors.accentFg,
      routeKey: "daftar-pegawai",
    },
    {
      key: "st",
      icon: "document-text" as const,
      title: "Surat tugas aktif",
      value: stats.activeSuratTugas != null ? String(stats.activeSuratTugas) : "—",
      sub: "Surat Tugas resmi diterbitkan",
      iconBg: colors.accentSoft,
      iconColor: colors.accentFg,
      routeKey: "inbox-surat-tugas",
    },
    {
      key: "cuti",
      icon: "calendar" as const,
      title: "Review cuti",
      value: stats.pendingCuti != null ? String(stats.pendingCuti) : "—",
      sub: "Permohonan menunggu persetujuan",
      iconBg: colors.warningBg,
      iconColor: colors.warningFg,
      routeKey: "inbox-surat-cuti",
    },
    {
      key: "rate",
      icon: "checkmark-circle" as const,
      title: "Keaktifan",
      value: stats.activeRate ?? "—",
      sub: "Status keaktifan personil SDM",
      iconBg: colors.successBg,
      iconColor: colors.successFg,
      routeKey: "daftar-pegawai",
    },
  ];

  const getActivityBadge = (status: string) => {
    const upper = status.toUpperCase();
    if (upper === "APPROVED" || upper === "DITERBITKAN" || upper === "COMPLETED") {
      return { bg: colors.successBg, fg: colors.successFg };
    }
    if (upper === "PENDING") return { bg: colors.warningBg, fg: colors.warningFg };
    if (upper === "REJECTED") return { bg: colors.dangerBg, fg: colors.dangerFg };
    if (upper === "DRAFT") return { bg: colors.neutralBg, fg: colors.neutralFg };
    return { bg: colors.infoBg, fg: colors.infoFg };
  };

  const statRows = chunkGridRows(statCards, r.grid.quickStatCols);
  const contextualHeadingColor = isDark ? colors.textDark : KEPEGAWAIAN_MODULE_HEADING;

  return (
    <KepegawaianShell
      title={onBack ? "Dashboard Kepegawaian" : undefined}
      onBackPress={onBack}
      seamlessHeader
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollOuter,
          { paddingBottom: bottomInset },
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
        {/* 1. Integrated Soft Blue Contextual Header (#E8EEF7 / #182536, Direct Page Header) */}
        <View
          testID="kepegawaian-hero"
          style={[
            styles.contextualBand,
            {
              backgroundColor: colors.headerBg,
              borderBottomColor: colors.headerBorder,
            },
          ]}
        >
          <View style={[styles.contentConstrain, { maxWidth: r.size.maxContentWidth }]}>
            <View style={styles.heroTitleRow}>
              <View style={styles.heroTitleTextWrap}>
                <Text
                  style={[
                    styles.heroTitle,
                    {
                      color: contextualHeadingColor,
                      fontSize: r.type.xxl,
                      fontFamily: KEPEGAWAIAN_FONT_FAMILY,
                    },
                  ]}
                >
                  Dashboard Kepegawaian
                </Text>
                <Text
                  style={[
                    styles.heroSubtitle,
                    {
                      color: colors.textSecondary,
                      fontFamily: KEPEGAWAIAN_FONT_FAMILY,
                    },
                  ]}
                >
                  Ringkasan SDM, Surat Tugas, dan Permohonan Cuti
                </Text>
              </View>

              <TouchableOpacity
                onPress={onRefresh}
                accessibilityRole="button"
                accessibilityLabel="Muat ulang ringkasan kepegawaian"
                style={[
                  styles.heroRefreshBtn,
                  {
                    backgroundColor: isDark ? colors.surfaceRaised : "#FFFFFF",
                    borderColor: colors.headerBorder,
                  },
                ]}
                activeOpacity={0.75}
              >
                <Ionicons name="refresh-outline" size={20} color={colors.accentFg} />
              </TouchableOpacity>
            </View>

            <View style={[styles.heroButtonsRow, r.isExtraNarrow && styles.heroButtonsStack]}>
              <TouchableOpacity
                style={[
                  styles.btnSecondary,
                  {
                    backgroundColor: colors.cardBg,
                    borderColor: colors.headerBorder,
                  },
                  shadowXs,
                ]}
                onPress={() => handleNavigate("daftar-pegawai")}
                activeOpacity={0.8}
              >
                <Ionicons name="people-outline" size={16} color={colors.accentFg} style={styles.btnIcon} />
                <Text
                  style={[
                    styles.btnSecondaryText,
                    { color: contextualHeadingColor, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                  ]}
                  numberOfLines={1}
                >
                  Daftar Pegawai
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.btnPrimary,
                  { backgroundColor: colors.accentSolid },
                  shadowXs,
                ]}
                onPress={() => handleNavigate("buat-surat-tugas")}
                activeOpacity={0.85}
              >
                <Ionicons name="document-text" size={16} color={colors.accentOnSolid} style={styles.btnIcon} />
                <Text
                  style={[
                    styles.btnPrimaryText,
                    { color: colors.accentOnSolid, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                  ]}
                  numberOfLines={1}
                >
                  Buat Surat Tugas
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* Main Workspace Content */}
        <View style={[styles.bodyContent, styles.contentConstrain, { maxWidth: r.size.maxContentWidth }]}>
          {loadError ? (
            <GlassCard style={[styles.errorCard, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}>
              <Text style={[styles.errorText, { color: colors.dangerFg, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                {loadError}
              </Text>
            </GlassCard>
          ) : null}

          {/* 2. Adaptive Two-Column Summary Cards */}
          <View style={styles.summaryRowsWrap}>
            {statRows.map((row, rowIdx) => (
              <View key={rowIdx} style={styles.summaryRow}>
                {row.map((card) => (
                  <TouchableOpacity
                    key={card.key}
                    onPress={() => handleNavigate(card.routeKey)}
                    activeOpacity={0.85}
                    style={[
                      styles.summaryCard,
                      {
                        backgroundColor: colors.cardBg,
                        borderColor: colors.glassBorder,
                      },
                      shadowXs,
                    ]}
                  >
                    <View style={styles.summaryCardTop}>
                      <View style={[styles.summaryIconBox, { backgroundColor: card.iconBg }]}>
                        <Ionicons name={card.icon} size={17} color={card.iconColor} />
                      </View>
                      <Text
                        style={[
                          styles.summaryTitle,
                          { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                        ]}
                      >
                        {card.title}
                      </Text>
                    </View>

                    <View style={styles.summaryValueWrap}>
                      {loading ? (
                        <ActivityIndicator size="small" color={colors.accentFg} />
                      ) : (
                        <Text
                          style={[
                            styles.summaryValue,
                            { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                          ]}
                        >
                          {card.value}
                        </Text>
                      )}
                    </View>

                    <Text
                      style={[
                        styles.summarySubText,
                        { color: colors.textMuted, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                      ]}
                      numberOfLines={2}
                    >
                      {card.sub}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            ))}
          </View>

          {/* 3. Aktivitas Terkini Surat Tugas (Grouped White Surface + Non-Overlapping Lihat Semua) */}
          <GlassCard
            style={[
              styles.sectionCard,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              shadowXs,
            ]}
          >
            <View style={[styles.sectionHeaderRow, { borderBottomColor: colors.glassBorder }]}>
              <View style={styles.sectionHeaderTitleWrap}>
                <Text
                  style={[
                    styles.sectionTitleText,
                    { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                  ]}
                >
                  Aktivitas terkini
                </Text>
                <Text
                  style={[
                    styles.sectionSubText,
                    { color: colors.textMuted, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                  ]}
                >
                  Riwayat penerbitan ST dan permohonan
                </Text>
              </View>

              <TouchableOpacity
                style={styles.lihatSemuaBtn}
                onPress={() => handleNavigate("inbox-surat-tugas")}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Lihat Semua Surat Tugas"
              >
                <Text
                  style={[
                    styles.lihatSemuaText,
                    { color: colors.accentFg, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                  ]}
                >
                  Lihat Semua
                </Text>
                <Ionicons name="chevron-forward" size={14} color={colors.accentFg} />
              </TouchableOpacity>
            </View>

            {recentActivities.length === 0 ? (
              <View style={styles.emptyWrap}>
                <Text style={[styles.emptyHintText, { color: colors.textMuted, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                  {loading ? "Memuat aktivitas..." : "Belum ada aktivitas surat tugas terbaru."}
                </Text>
              </View>
            ) : (
              <View>
                {recentActivities.map((act, idx) => {
                  const stColors = getActivityBadge(act.status);
                  const isLast = idx === recentActivities.length - 1;
                  return (
                    <TouchableOpacity
                      key={act.id}
                      style={[
                        styles.activityRowItem,
                        !isLast && { borderBottomWidth: 1, borderBottomColor: colors.glassBorder },
                      ]}
                      onPress={() => {
                        if (navigation && typeof navigation.navigate === "function") {
                          navigation.navigate("BuatSuratTugas", { editData: act.rawItem || act });
                        } else if (onNavigateToModule) {
                          onNavigateToModule("buat-surat-tugas");
                        }
                      }}
                      activeOpacity={0.75}
                    >
                      <View style={[styles.activityIconBox, { backgroundColor: colors.accentSoft }]}>
                        <Ionicons name="document-text" size={17} color={colors.accentFg} />
                      </View>
                      <View style={styles.activityTextCol}>
                        <Text
                          style={[
                            styles.activityTitle,
                            { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                          ]}
                          numberOfLines={2}
                        >
                          {act.title}
                        </Text>
                        <View style={styles.activityMetaRow}>
                          <View style={[styles.activityStatusBadge, { backgroundColor: stColors.bg }]}>
                            <Text
                              style={[
                                styles.activityStatusText,
                                { color: stColors.fg, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                              ]}
                            >
                              {act.status}
                            </Text>
                          </View>
                          <View style={styles.activityLocationRow}>
                            <Ionicons name="location-outline" size={12} color={colors.accentFg} style={styles.locationIcon} />
                            <Text
                              style={[
                                styles.activityLocationText,
                                { color: colors.textMuted, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                              ]}
                            >
                              {act.location}
                            </Text>
                          </View>
                        </View>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </GlassCard>

          {/* 4. Sebaran Personil per Satker (Grouped White Surface, Full Wrapping Names, Muted Blue Bars) */}
          <GlassCard
            style={[
              styles.sectionCard,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              shadowXs,
            ]}
          >
            <View style={[styles.sectionHeaderRow, { borderBottomColor: colors.glassBorder }]}>
              <View style={styles.sectionHeaderTitleWrap}>
                <Text
                  style={[
                    styles.sectionTitleText,
                    { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                  ]}
                >
                  Sebaran personil
                </Text>
                <Text
                  style={[
                    styles.sectionSubText,
                    { color: colors.textMuted, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                  ]}
                >
                  Distribusi Kantor Balai & Seksi Wilayah
                </Text>
              </View>

              <Text
                style={[
                  styles.wilayahCountText,
                  { color: colors.textMuted, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                ]}
              >
                {satkerDistribution.length} wilayah
              </Text>
            </View>

            {satkerDistribution.length === 0 ? (
              <View style={styles.emptyWrap}>
                <Text style={[styles.emptyHintText, { color: colors.textMuted, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                  {loading ? "Memuat distribusi personil..." : "Data sebaran personil belum tersedia."}
                </Text>
              </View>
            ) : (
              <View>
                {satkerDistribution.map((item, idx) => {
                  const isLast = idx === satkerDistribution.length - 1;
                  const pct = Math.min(100, Math.max(0, item.percentage));
                  return (
                    <TouchableOpacity
                      key={item.code || item.name || idx}
                      onPress={() => handleNavigate("daftar-pegawai", item.code ? { wilayah: item.code } : undefined)}
                      activeOpacity={0.75}
                      style={[
                        styles.satkerRowItem,
                        !isLast && { borderBottomWidth: 1, borderBottomColor: colors.glassBorder },
                      ]}
                    >
                      <View style={styles.satkerRowHeader}>
                        <View style={styles.satkerNameWrap}>
                          <View style={[styles.dotCircle, { backgroundColor: colors.accentSolid }]} />
                          <Text
                            style={[
                              styles.satkerNameText,
                              { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                            ]}
                          >
                            {item.name}
                          </Text>
                        </View>
                        <Text
                          style={[
                            styles.satkerCountText,
                            { color: colors.textMuted, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                          ]}
                        >
                          {item.count} ({item.percentage}%)
                        </Text>
                      </View>

                      <View style={[styles.satkerTrack, { backgroundColor: colors.surfaceMuted }]}>
                        <Animated.View
                          style={[
                            styles.satkerBar,
                            {
                              width: `${pct > 0 ? Math.max(4, pct) : 0}%`,
                              backgroundColor: colors.accentSolid,
                              transformOrigin: "left center",
                              transform: [{ scaleX: chartProgress }],
                            },
                          ]}
                        />
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </GlassCard>
        </View>
      </ScrollView>
    </KepegawaianShell>
  );
};

const styles = StyleSheet.create({
  scrollOuter: {
    flexGrow: 1,
  },
  contentConstrain: {
    width: "100%",
    alignSelf: "center",
  },
  contextualBand: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 16,
    borderBottomWidth: 1,
  },
  heroTitleRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 12,
  },
  heroTitleTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  heroTitle: {
    fontWeight: "600",
    letterSpacing: -0.3,
  },
  heroSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 3,
  },
  heroRefreshBtn: {
    minWidth: 44,
    minHeight: 44,
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  heroButtonsRow: {
    flexDirection: "row",
    gap: 10,
  },
  heroButtonsStack: {
    flexDirection: "column",
  },
  btnSecondary: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  btnSecondaryText: {
    fontSize: 13,
    fontWeight: "600",
  },
  btnPrimary: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  btnPrimaryText: {
    fontSize: 13,
    fontWeight: "600",
  },
  btnIcon: {
    marginRight: 6,
  },
  bodyContent: {
    padding: 16,
    gap: 14,
  },
  errorCard: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  errorText: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  /* Summary Grid */
  summaryRowsWrap: {
    gap: 10,
  },
  summaryRow: {
    flexDirection: "row",
    gap: 10,
  },
  summaryCard: {
    flex: 1,
    minWidth: 0,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    justifyContent: "space-between",
    gap: 8,
  },
  summaryCardTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  summaryIconBox: {
    width: 32,
    height: 32,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  summaryTitle: {
    fontSize: 12.5,
    fontWeight: "600",
    flex: 1,
    lineHeight: 16,
  },
  summaryValueWrap: {
    minHeight: 30,
    justifyContent: "center",
  },
  summaryValue: {
    fontSize: 24,
    fontWeight: "700",
    letterSpacing: -0.4,
    fontVariant: ["tabular-nums"],
  },
  summarySubText: {
    fontSize: 11.5,
    lineHeight: 16,
    fontWeight: "500",
  },
  /* Grouped Section Cards */
  sectionCard: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: "hidden",
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    gap: 10,
  },
  sectionHeaderTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  sectionTitleText: {
    fontSize: 15,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  sectionSubText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "400",
    marginTop: 2,
  },
  lihatSemuaBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    minHeight: 44,
    paddingLeft: 8,
    flexShrink: 0,
  },
  lihatSemuaText: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  wilayahCountText: {
    fontSize: 12,
    fontWeight: "500",
    flexShrink: 0,
    fontVariant: ["tabular-nums"],
  },
  emptyWrap: {
    paddingHorizontal: 16,
    paddingVertical: 20,
  },
  emptyHintText: {
    fontSize: 12.5,
    textAlign: "center",
  },
  /* Activity Items */
  activityRowItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingHorizontal: 16,
    paddingVertical: 13,
    gap: 12,
  },
  activityIconBox: {
    width: 34,
    height: 34,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
    flexShrink: 0,
  },
  activityTextCol: {
    flex: 1,
    minWidth: 0,
  },
  activityTitle: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "600",
    marginBottom: 6,
  },
  activityMetaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  activityStatusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 9999,
  },
  activityStatusText: {
    fontSize: 10.5,
    fontWeight: "600",
  },
  activityLocationRow: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 1,
  },
  locationIcon: {
    marginRight: 3,
  },
  activityLocationText: {
    fontSize: 11.5,
    fontWeight: "500",
  },
  /* Satker Distribution Rows */
  satkerRowItem: {
    paddingHorizontal: 16,
    paddingVertical: 13,
  },
  satkerRowHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: 8,
  },
  satkerNameWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "flex-start",
  },
  dotCircle: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 8,
    marginTop: 5,
    flexShrink: 0,
  },
  satkerNameText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "600",
    flex: 1,
  },
  satkerCountText: {
    fontSize: 12,
    lineHeight: 18,
    fontWeight: "600",
    flexShrink: 0,
    fontVariant: ["tabular-nums"],
  },
  satkerTrack: {
    height: 6,
    borderRadius: 3,
    overflow: "hidden",
  },
  satkerBar: {
    height: "100%",
    borderRadius: 3,
  },
});
