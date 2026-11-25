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
import {
  KEPEGAWAIAN_FONT_FAMILY,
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
  const { colors, r, shadowXs, bottomInset } = useKepegawaianTheme();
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

  const heroBentoCard = (
    <View
      testID="kepegawaian-hero-bento"
      style={[styles.heroBentoCard, { backgroundColor: colors.heroSurface }]}
    >
      <View style={styles.heroBentoTopRow}>
        <Text style={[styles.heroBentoTitle, { color: colors.headerText, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
          Total personil
        </Text>
        <Ionicons name="people-outline" size={20} color={colors.headerSubText} />
      </View>

      <View style={styles.heroBentoMetricRow}>
        {loading ? (
          <View style={styles.heroMetricLoadingWrap}>
            <ActivityIndicator size="small" color={colors.accentFg} />
          </View>
        ) : (
          <Text
            testID="kepegawaian-hero-total"
            style={[styles.heroMetricValue, { color: colors.headerText, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}
          >
            {stats.totalEmployees != null ? String(stats.totalEmployees) : "—"}
          </Text>
        )}
        <View style={styles.heroMetricMetaCol}>
          <Text style={[styles.heroMetricLabel, { color: colors.headerText, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
            Personil aktif
          </Text>
          <Text style={[styles.heroMetricSub, { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
            PNS, PPPK, MMP
          </Text>
        </View>
      </View>

      <View style={[styles.heroDivider, { backgroundColor: colors.glassBorder }]} />

      <View style={styles.heroFooterRow}>
        <View style={styles.heroRateWrap}>
          <Ionicons name="checkmark-circle-outline" size={15} color={colors.successFg} />
          <Text
            testID="kepegawaian-hero-active-rate"
            style={[styles.heroRateText, { color: colors.successFg, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}
          >
            {loading
              ? "Memuat keaktifan..."
              : stats.activeRate != null
              ? `${String(stats.activeRate).replace(/%$/, "")}% keaktifan`
              : "—"}
          </Text>
        </View>

        <TouchableOpacity
          testID="kepegawaian-hero-employees-btn"
          style={styles.heroFooterLink}
          onPress={() => handleNavigate("daftar-pegawai")}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel="Buka Daftar pegawai"
        >
          <Text style={[styles.heroLinkText, { color: colors.accentFg, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
            Daftar pegawai
          </Text>
          <Ionicons name="chevron-forward" size={14} color={colors.accentFg} />
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <KepegawaianShell
      title="Kepegawaian"
      subtitle="Pengelolaan SDM & administrasi"
      onBackPress={onBack}
      heroContent={heroBentoCard}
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
        <View style={[styles.bodyContent, styles.contentConstrain, { maxWidth: r.size.maxContentWidth }]}>
          {loadError ? (
            <GlassCard style={[styles.errorCard, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}>
              <Text style={[styles.errorText, { color: colors.dangerFg, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                {loadError}
              </Text>
            </GlassCard>
          ) : null}

          {/* 1. Direct Section Heading: Administrasi SDM + Compact Refresh */}
          <View>
            <View style={styles.sectionDirectHeaderRow}>
              <Text style={[styles.sectionDirectTitle, { color: colors.headerText, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                Administrasi SDM
              </Text>
              <TouchableOpacity
                testID="kepegawaian-dashboard-refresh"
                onPress={onRefresh}
                accessibilityRole="button"
                accessibilityLabel="Muat ulang ringkasan kepegawaian"
                style={styles.refreshHitBox}
                activeOpacity={0.75}
              >
                <View
                  style={[
                    styles.refreshIconBox,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                  ]}
                >
                  <Ionicons name="refresh-outline" size={18} color={colors.accentFg} />
                </View>
              </TouchableOpacity>
            </View>

            <View style={[styles.metricRow, r.width < 300 && styles.metricRowStack]}>
              <TouchableOpacity
                testID="kepegawaian-card-st"
                onPress={() => handleNavigate("inbox-surat-tugas")}
                activeOpacity={0.85}
                style={[
                  styles.metricCard,
                  { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                  shadowXs,
                ]}
              >
                <View style={styles.metricCardTopRow}>
                  <View style={[styles.metricIconBox, { backgroundColor: colors.activeSurface }]}>
                    <Ionicons name="document-text-outline" size={18} color={colors.accentFg} />
                  </View>
                  <Ionicons name="chevron-forward" size={15} color={colors.textSecondary} />
                </View>
                <View style={styles.metricValWrap}>
                  {loading ? (
                    <ActivityIndicator size="small" color={colors.accentFg} />
                  ) : (
                    <Text style={[styles.metricValue, { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                      {stats.activeSuratTugas != null ? String(stats.activeSuratTugas) : "—"}
                    </Text>
                  )}
                </View>
                <Text style={[styles.metricTitle, { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                  Surat tugas aktif
                </Text>
                <Text style={[styles.metricSub, { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                  Surat resmi diterbitkan
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                testID="kepegawaian-card-cuti"
                onPress={() => handleNavigate("inbox-surat-cuti")}
                activeOpacity={0.85}
                style={[
                  styles.metricCard,
                  { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                  shadowXs,
                ]}
              >
                <View style={styles.metricCardTopRow}>
                  <View style={[styles.metricIconBox, { backgroundColor: colors.cutiIconBg }]}>
                    <Ionicons name="calendar-outline" size={18} color={colors.cutiIconFg} />
                  </View>
                  <Ionicons name="chevron-forward" size={15} color={colors.textSecondary} />
                </View>
                <View style={styles.metricValWrap}>
                  {loading ? (
                    <ActivityIndicator size="small" color={colors.accentFg} />
                  ) : (
                    <Text style={[styles.metricValue, { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                      {stats.pendingCuti != null ? String(stats.pendingCuti) : "—"}
                    </Text>
                  )}
                </View>
                <Text style={[styles.metricTitle, { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                  Review cuti
                </Text>
                <Text style={[styles.metricSub, { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                  Menunggu persetujuan
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* 2. Aktivitas Terkini (Direct Section Heading + Grouped Card / Compact Empty State) */}
          <View>
            <View style={styles.sectionDirectHeaderRow}>
              <Text style={[styles.sectionDirectTitle, { color: colors.headerText, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                Aktivitas terkini
              </Text>
              <TouchableOpacity
                testID="kepegawaian-activity-see-all"
                style={styles.lihatSemuaBtn}
                onPress={() => handleNavigate("inbox-surat-tugas")}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Lihat semua Surat Tugas"
              >
                <Text style={[styles.lihatSemuaText, { color: colors.accentFg, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                  Lihat semua
                </Text>
                <Ionicons name="chevron-forward" size={14} color={colors.accentFg} />
              </TouchableOpacity>
            </View>

            <GlassCard
              style={[
                styles.sectionCard,
                { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                shadowXs,
              ]}
            >
              {loading && recentActivities.length === 0 ? (
                <View style={styles.compactStateRow}>
                  <ActivityIndicator size="small" color={colors.accentFg} />
                  <View style={styles.compactStateTextCol}>
                    <Text style={[styles.compactStateTitle, { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                      Memuat aktivitas terkini
                    </Text>
                    <Text style={[styles.compactStateSub, { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                      Mengambil riwayat penerbitan ST dan permohonan...
                    </Text>
                  </View>
                </View>
              ) : recentActivities.length === 0 ? (
                <View testID="kepegawaian-activity-empty" style={styles.compactStateRow}>
                  <View style={[styles.compactEmptyIconBox, { backgroundColor: colors.activeSurface }]}>
                    <Ionicons name="clipboard-outline" size={20} color={colors.accentFg} />
                  </View>
                  <View style={styles.compactStateTextCol}>
                    <Text style={[styles.compactStateTitle, { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                      {loadError ? "Aktivitas belum dapat dimuat" : "Belum ada aktivitas terbaru"}
                    </Text>
                    <Text style={[styles.compactStateSub, { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                      Riwayat penerbitan ST dan permohonan.
                    </Text>
                  </View>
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
                          !isLast && { borderBottomWidth: 1, borderBottomColor: colors.divider },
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
                        <View style={[styles.activityIconBox, { backgroundColor: colors.activeSurface }]}>
                          <Ionicons name="document-text-outline" size={17} color={colors.accentFg} />
                        </View>
                        <View style={styles.activityTextCol}>
                          <Text
                            style={[styles.activityTitle, { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}
                            numberOfLines={2}
                          >
                            {act.title}
                          </Text>
                          <View style={styles.activityMetaRow}>
                            <View style={[styles.activityStatusBadge, { backgroundColor: stColors.bg }]}>
                              <Text style={[styles.activityStatusText, { color: stColors.fg, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                                {act.status}
                              </Text>
                            </View>
                            <View style={styles.activityLocationRow}>
                              <Ionicons name="location-outline" size={12} color={colors.accentFg} style={styles.locationIcon} />
                              <Text style={[styles.activityLocationText, { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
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
          </View>

          {/* 3. Sebaran Personil per Satker (Direct Heading + Grouped White/Deep Blue Card) */}
          <View>
            <View style={styles.sectionDirectHeaderRow}>
              <Text style={[styles.sectionDirectTitle, { color: colors.headerText, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                Sebaran personil
              </Text>
              <Text style={[styles.wilayahCountText, { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                {satkerDistribution.length} wilayah
              </Text>
            </View>

            <GlassCard
              testID="kepegawaian-satker-card"
              style={[
                styles.sectionCard,
                { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                shadowXs,
              ]}
            >
              <View style={[styles.satkerCaptionRow, { borderBottomColor: colors.divider }]}>
                <Text style={[styles.satkerCaptionText, { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                  Distribusi Kantor Balai & Seksi Wilayah
                </Text>
              </View>

              {satkerDistribution.length === 0 ? (
                <View style={styles.emptyWrap}>
                  <Text style={[styles.emptyHintText, { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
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
                          !isLast && { borderBottomWidth: 1, borderBottomColor: colors.divider },
                        ]}
                      >
                        <View style={styles.satkerRowHeader}>
                          <View style={styles.satkerNameWrap}>
                            <View style={[styles.dotCircle, { backgroundColor: colors.accentSolid }]} />
                            <Text style={[styles.satkerNameText, { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                              {item.name}
                            </Text>
                          </View>
                          <Text style={[styles.satkerCountText, { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                            {item.count} ({item.percentage}%)
                          </Text>
                        </View>

                        <View style={[styles.satkerTrack, { backgroundColor: colors.accentSoft }]}>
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
  /* Hero Bento Card inside Header */
  heroBentoCard: {
    borderRadius: 16,
    padding: 16,
  },
  heroBentoTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  heroBentoTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "500",
  },
  heroBentoMetricRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    marginTop: 10,
  },
  heroMetricLoadingWrap: {
    minWidth: 44,
    minHeight: 38,
    alignItems: "flex-start",
    justifyContent: "center",
  },
  heroMetricValue: {
    fontSize: 32,
    lineHeight: 38,
    fontWeight: "600",
    letterSpacing: -0.6,
    fontVariant: ["tabular-nums"],
  },
  heroMetricMetaCol: {
    flex: 1,
    minWidth: 0,
  },
  heroMetricLabel: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: "600",
  },
  heroMetricSub: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "400",
    marginTop: 2,
  },
  heroDivider: {
    height: 1,
    marginVertical: 12,
  },
  heroFooterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  heroRateWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 1,
    minWidth: 0,
  },
  heroRateText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  heroFooterLink: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingLeft: 8,
    flexShrink: 0,
  },
  heroLinkText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: "600",
  },
  /* Workspace Body */
  bodyContent: {
    paddingHorizontal: 16,
    paddingTop: 18,
    gap: 18,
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
  sectionDirectHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: 10,
  },
  sectionDirectTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  refreshHitBox: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "flex-end",
    justifyContent: "center",
  },
  refreshIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  /* Administrasi SDM Two-Column Cards */
  metricRow: {
    flexDirection: "row",
    gap: 12,
  },
  metricRowStack: {
    flexDirection: "column",
  },
  metricCard: {
    flex: 1,
    minWidth: 0,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  metricCardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  metricIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  metricValWrap: {
    minHeight: 30,
    justifyContent: "center",
    marginTop: 12,
  },
  metricValue: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: "600",
    letterSpacing: -0.3,
    fontVariant: ["tabular-nums"],
  },
  metricTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "600",
    marginTop: 4,
  },
  metricSub: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "400",
    marginTop: 2,
  },
  /* Grouped Section Cards (Aktivitas Terkini & Sebaran Personil) */
  sectionCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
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
    fontSize: 12.5,
    fontWeight: "500",
    flexShrink: 0,
    fontVariant: ["tabular-nums"],
  },
  compactStateRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    gap: 12,
  },
  compactEmptyIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  compactStateTextCol: {
    flex: 1,
    minWidth: 0,
  },
  compactStateTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "600",
  },
  compactStateSub: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "400",
    marginTop: 2,
  },
  emptyWrap: {
    paddingHorizontal: 16,
    paddingVertical: 18,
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
    width: 36,
    height: 36,
    borderRadius: 10,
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
    fontSize: 13.5,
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
  satkerCaptionRow: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  satkerCaptionText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "400",
  },
  satkerRowItem: {
    paddingHorizontal: 16,
    paddingVertical: 12,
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
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 8,
    marginTop: 6,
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
    fontWeight: "500",
    flexShrink: 0,
    fontVariant: ["tabular-nums"],
  },
  satkerTrack: {
    height: 5,
    borderRadius: 9999,
    overflow: "hidden",
  },
  satkerBar: {
    height: "100%",
    borderRadius: 9999,
  },
});
