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
import { KepegawaianShell, cleanSuratTugasMaksud, useKepegawaianTheme } from "./KepegawaianShell";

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
    { name: string; count: number; percentage: number; color: string; dotColor: string }[]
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
          const colorPalette = [
            { color: "#2563eb", dotColor: "#3b82f6" },
            { color: "#0284c7", dotColor: "#38bdf8" },
            { color: "#10b981", dotColor: "#34d399" },
            { color: "#f59e0b", dotColor: "#fbbf24" },
          ];
          setSatkerDistribution(
            d.satker_breakdown.map((item: any, idx: number) => {
              const pal = colorPalette[idx % colorPalette.length];
              return {
                name: item.name,
                count: item.count,
                percentage: item.percentage,
                color: pal.color,
                dotColor: pal.dotColor,
              };
            })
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

  const handleNavigate = (routeKey: string) => {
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
      navigation.navigate(target);
    } else if (onNavigateToModule) {
      onNavigateToModule(routeKey);
    }
  };

  const statCards = [
    {
      key: "sdm",
      icon: "people" as const,
      badge: "SDM TOTAL",
      value: stats.totalEmployees != null ? String(stats.totalEmployees) : "—",
      pill: "Terdaftar",
      sub: "Personil Aktif (PNS, PPPK, MMP)",
      iconBg: colors.accentSoft,
      iconColor: colors.accentFg,
      badgeBg: colors.accentSoft,
      badgeBorder: colors.accentSoftBorder,
      badgeFg: colors.accentFg,
      pillBg: colors.successBg,
      pillFg: colors.successFg,
    },
    {
      key: "st",
      icon: "document-text" as const,
      badge: "ST AKTIF",
      value: stats.activeSuratTugas != null ? String(stats.activeSuratTugas) : "—",
      pill: "Berlangsung",
      sub: "Surat Tugas Resmi Balai",
      iconBg: colors.infoBg,
      iconColor: colors.infoFg,
      badgeBg: colors.infoBg,
      badgeBorder: colors.infoBorder,
      badgeFg: colors.infoFg,
      pillBg: colors.infoBg,
      pillFg: colors.infoFg,
    },
    {
      key: "cuti",
      icon: "calendar" as const,
      badge: "REVIEW CUTI",
      value: stats.pendingCuti != null ? String(stats.pendingCuti) : "—",
      pill: "Pending",
      sub: "Permohonan Cuti Menunggu",
      iconBg: colors.warningBg,
      iconColor: colors.warningFg,
      badgeBg: colors.warningBg,
      badgeBorder: colors.warningBorder,
      badgeFg: colors.warningFg,
      pillBg: colors.warningBg,
      pillFg: colors.warningFg,
    },
    {
      key: "rate",
      icon: "checkmark-circle" as const,
      badge: "KEAKTIFAN",
      value: stats.activeRate ?? "—",
      pill: "Normal",
      sub: "Status Keaktifan Personil SDM",
      iconBg: colors.successBg,
      iconColor: colors.successFg,
      badgeBg: colors.successBg,
      badgeBorder: colors.successBorder,
      badgeFg: colors.successFg,
      pillBg: colors.successBg,
      pillFg: colors.successFg,
    },
  ];

  const getActivityBadge = (status: string) => {
    const upper = status.toUpperCase();
    if (upper === "APPROVED" || upper === "DITERBITKAN") return { bg: colors.infoBg, fg: colors.infoFg };
    if (upper === "DRAFT") return { bg: colors.neutralBg, fg: colors.neutralFg };
    return { bg: colors.successBg, fg: colors.successFg };
  };

  return (
    <KepegawaianShell title={onBack ? "Dashboard Kepegawaian" : undefined} onBackPress={onBack}>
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
        {/* 1. Soft Sheet Hero Header (Modeled on PortalHomeTab welcome strip) */}
        <View testID="kepegawaian-hero" style={styles.heroSection}>
          <View style={styles.heroTitleRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.heroTitle, { color: colors.textDark, fontSize: r.type.xxl }]}>
                Dashboard Kepegawaian
              </Text>
              <Text style={[styles.heroSubtitle, { color: colors.textMuted }]}>
                Ringkasan SDM, Surat Tugas, dan Permohonan Cuti
              </Text>
            </View>
            <TouchableOpacity
              onPress={onRefresh}
              accessibilityRole="button"
              accessibilityLabel="Muat ulang ringkasan kepegawaian"
              style={[styles.heroRefreshBtn, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
              activeOpacity={0.75}
            >
              <Ionicons name="refresh-outline" size={20} color={colors.accentFg} />
            </TouchableOpacity>
          </View>

          <View style={styles.heroButtonsRow}>
            <TouchableOpacity
              style={[styles.btnSecondary, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
              onPress={() => handleNavigate("daftar-pegawai")}
              activeOpacity={0.8}
            >
              <Ionicons name="people-outline" size={16} color={colors.accentFg} style={{ marginRight: 6 }} />
              <Text style={[styles.btnSecondaryText, { color: colors.textDark }]}>Daftar Pegawai</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.btnPrimary, { backgroundColor: colors.accentSolid }, shadowXs]}
              onPress={() => handleNavigate("buat-surat-tugas")}
              activeOpacity={0.85}
            >
              <Ionicons name="document-text" size={16} color={colors.accentOnSolid} style={{ marginRight: 6 }} />
              <Text style={[styles.btnPrimaryText, { color: colors.accentOnSolid }]}>Buat Surat Tugas</Text>
            </TouchableOpacity>
          </View>
        </View>

        {loadError ? (
          <GlassCard style={[styles.errorCard, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}>
            <Text style={[styles.errorText, { color: colors.dangerFg }]}>{loadError}</Text>
          </GlassCard>
        ) : null}

        {/* 2. 2x2 Bento Stat Cards */}
        <View style={styles.bentoGrid}>
          {statCards.map((card) => (
            <GlassCard
              key={card.key}
              style={[styles.bentoCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
            >
              <View style={styles.bentoHeaderRow}>
                <View style={[styles.bentoIconBox, { backgroundColor: card.iconBg }]}>
                  <Ionicons name={card.icon} size={18} color={card.iconColor} />
                </View>
                <View style={[styles.bentoBadgePill, { backgroundColor: card.badgeBg, borderColor: card.badgeBorder }]}>
                  <Text style={[styles.bentoBadgeText, { color: card.badgeFg }]}>{card.badge}</Text>
                </View>
              </View>
              <View style={styles.bentoValueRow}>
                {loading ? (
                  <ActivityIndicator size="small" color={colors.accentFg} />
                ) : (
                  <Text style={[styles.bentoValueText, { color: colors.textDark }]}>{card.value}</Text>
                )}
                <View style={[styles.pillBadge, { backgroundColor: card.pillBg }]}>
                  <Text style={[styles.pillBadgeText, { color: card.pillFg }]}>{card.pill}</Text>
                </View>
              </View>
              <Text style={[styles.bentoSubText, { color: colors.textMuted }]} numberOfLines={1}>
                {card.sub}
              </Text>
            </GlassCard>
          ))}
        </View>

        {/* 3. Aktivitas Terkini Kepegawaian Card */}
        <GlassCard style={[styles.sectionCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionHeaderLeft}>
              <View style={[styles.sectionIconCircle, { backgroundColor: colors.accentSoft }]}>
                <Ionicons name="trending-up" size={18} color={colors.accentFg} />
              </View>
              <View>
                <Text style={[styles.sectionTitleText, { color: colors.textDark }]}>Aktivitas Terkini Kepegawaian</Text>
                <Text style={[styles.sectionSubText, { color: colors.textMuted }]}>Riwayat penerbitan ST dan permohonan</Text>
              </View>
            </View>

            <TouchableOpacity
              style={styles.lihatSemuaBtn}
              onPress={() => handleNavigate("inbox-surat-tugas")}
              activeOpacity={0.7}
            >
              <Text style={[styles.lihatSemuaText, { color: colors.accentFg }]}>Lihat Semua</Text>
              <Ionicons name="chevron-forward" size={14} color={colors.accentFg} />
            </TouchableOpacity>
          </View>

          <View style={styles.activityListContainer}>
            {recentActivities.length === 0 ? (
              <Text style={[styles.emptyHintText, { color: colors.textMuted }]}>
                {loading ? "Memuat aktivitas..." : "Belum ada aktivitas surat tugas terbaru."}
              </Text>
            ) : recentActivities.map((act) => {
              const stColors = getActivityBadge(act.status);
              return (
                <TouchableOpacity
                  key={act.id}
                  style={[styles.activityRowBox, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                  onPress={() => {
                    if (navigation && typeof navigation.navigate === "function") {
                      navigation.navigate("BuatSuratTugas", { editData: act.rawItem || act });
                    } else if (onNavigateToModule) {
                      onNavigateToModule("buat-surat-tugas");
                    }
                  }}
                  activeOpacity={0.8}
                >
                  <View style={[styles.activityIconBox, { backgroundColor: colors.accentSolid }]}>
                    <Ionicons name="document-text" size={18} color={colors.accentOnSolid} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.activityTitle, { color: colors.textDark }]} numberOfLines={2}>
                      {act.title}
                    </Text>
                    <View style={styles.activityMetaRow}>
                      <View style={[styles.activityStatusBadge, { backgroundColor: stColors.bg }]}>
                        <Text style={[styles.activityStatusText, { color: stColors.fg }]}>{act.status}</Text>
                      </View>
                      <View style={styles.activityLocationRow}>
                        <Ionicons name="location-outline" size={12} color={colors.accentFg} style={{ marginRight: 2 }} />
                        <Text style={[styles.activityLocationText, { color: colors.textMuted }]}>{act.location}</Text>
                      </View>
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </GlassCard>

        {/* 4. Sebaran Personil per Satker Card */}
        <GlassCard style={[styles.sectionCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionHeaderLeft}>
              <View style={[styles.sectionIconCircle, { backgroundColor: colors.accentSoft }]}>
                <Ionicons name="business" size={18} color={colors.accentFg} />
              </View>
              <View>
                <Text style={[styles.sectionTitleText, { color: colors.textDark }]}>Sebaran Personil per Satker</Text>
                <Text style={[styles.sectionSubText, { color: colors.textMuted }]}>Distribusi Kantor Balai & Seksi Wilayah</Text>
              </View>
            </View>

            <View style={[styles.wilayahBadgePill, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}>
              <Text style={[styles.wilayahBadgeText, { color: colors.accentFg }]}>
                {satkerDistribution.length} Wilayah
              </Text>
            </View>
          </View>

          <View style={styles.satkerListContainer}>
            {satkerDistribution.length === 0 ? (
              <Text style={[styles.emptyHintText, { color: colors.textMuted }]}>
                {loading ? "Memuat distribusi personil..." : "Data sebaran personil belum tersedia."}
              </Text>
            ) : satkerDistribution.map((item, idx) => (
              <View key={idx} style={[styles.satkerCardBox, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}>
                <View style={styles.satkerRowHeader}>
                  <View style={styles.satkerNameRow}>
                    <View style={[styles.dotCircle, { backgroundColor: item.dotColor }]} />
                    <Text style={[styles.satkerNameText, { color: colors.textDark }]} numberOfLines={1}>
                      {item.name}
                    </Text>
                  </View>
                  <Text style={[styles.satkerCountText, { color: colors.textMuted }]}>
                    {item.count} Personil ({item.percentage}%)
                  </Text>
                </View>

                <View style={[styles.satkerTrack, { backgroundColor: colors.cardBg }]}>
                  <Animated.View style={[styles.satkerBar, { width: `${Math.max(5, item.percentage)}%`, backgroundColor: item.color, transformOrigin: "left center", transform: [{ scaleX: chartProgress }] }]} />
                </View>
              </View>
            ))}
          </View>
        </GlassCard>
      </ScrollView>
    </KepegawaianShell>
  );
};

const styles = StyleSheet.create({
  scrollContent: {
    padding: 16,
    gap: 16,
  },
  heroSection: {
    gap: 12,
  },
  heroTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  heroTitle: {
    fontWeight: "800",
    letterSpacing: -0.4,
  },
  heroSubtitle: {
    fontSize: 13,
    marginTop: 2,
  },
  heroRefreshBtn: {
    width: 44,
    height: 44,
    borderRadius: 9999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  heroButtonsRow: {
    flexDirection: "row",
    gap: 10,
  },
  btnSecondary: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
  },
  btnSecondaryText: {
    fontSize: 13,
    fontWeight: "700",
  },
  btnPrimary: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 10,
  },
  btnPrimaryText: {
    fontSize: 13,
    fontWeight: "800",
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
  emptyHintText: {
    fontSize: 12.5,
    textAlign: "center",
    paddingVertical: 12,
  },
  /* 2. Bento Grid */
  bentoGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 10,
  },
  bentoCard: {
    width: "48.5%",
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  bentoHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  bentoIconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  bentoBadgePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
    borderWidth: 1,
  },
  bentoBadgeText: {
    fontSize: 8.5,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  bentoValueRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
    marginBottom: 4,
  },
  bentoValueText: {
    fontSize: 24,
    fontWeight: "700",
    letterSpacing: -0.4,
  },
  pillBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  pillBadgeText: {
    fontSize: 9.5,
    fontWeight: "600",
  },
  bentoSubText: {
    fontSize: 10.5,
    fontWeight: "500",
  },
  /* Section Card General */
  sectionCard: {
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  sectionHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
  },
  sectionIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionTitleText: {
    fontSize: 14,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  sectionSubText: {
    fontSize: 11,
    fontWeight: "500",
  },
  wilayahBadgePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  wilayahBadgeText: {
    fontSize: 10.5,
    fontWeight: "600",
  },
  satkerListContainer: {
    gap: 10,
  },
  satkerCardBox: {
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  satkerRowHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  satkerNameRow: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    paddingRight: 8,
  },
  dotCircle: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 8,
  },
  satkerNameText: {
    fontSize: 12,
    fontWeight: "700",
    flex: 1,
  },
  satkerCountText: {
    fontSize: 11,
    fontWeight: "700",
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
  /* Activity List */
  lihatSemuaBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  lihatSemuaText: {
    fontSize: 11.5,
    fontWeight: "800",
  },
  activityListContainer: {
    gap: 10,
  },
  activityRowBox: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    gap: 12,
  },
  activityIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  activityTitle: {
    fontSize: 12,
    fontWeight: "700",
    marginBottom: 6,
  },
  activityMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  activityStatusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  activityStatusText: {
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.4,
  },
  activityLocationRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  activityLocationText: {
    fontSize: 11,
    fontWeight: "600",
  },
});
