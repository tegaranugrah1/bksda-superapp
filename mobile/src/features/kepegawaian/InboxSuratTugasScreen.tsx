import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Alert,
  BackHandler,
  RefreshControl,
  ActivityIndicator,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { RADIUS } from "../../theme";
import { GlassCard } from "../../components/ui/GlassCard";
import { KepegawaianShell, useKepegawaianTheme } from "./KepegawaianShell";
import {
  extractSuratTugasDalamRangka,
  formatDateIndo,
  formatSumberDanaLabel,
  getPortalStStatusMeta,
  isCompletedSt,
  isPendingSt,
  isRunningSt,
} from "../dashboard/portalHelpers";
import { apiClient } from "../../lib/api/client";
import { useForegroundRefresh } from "../../hooks/useForegroundRefresh";
import { useReverbRefresh } from "../../hooks/useReverbRefresh";
import { downloadAssignmentFile } from "@/lib/files/download";
import { shareFile } from "@/lib/files/share";

function formatPeriodeIndo(tglMulai?: string | null, tglSelesai?: string | null): string {
  if (!tglMulai) return "-";
  const startClean = String(tglMulai).split("T")[0].trim();
  const endClean = tglSelesai ? String(tglSelesai).split("T")[0].trim() : startClean;

  if (startClean === endClean) {
    return formatDateIndo(startClean);
  }

  const p1 = startClean.split("-");
  const p2 = endClean.split("-");
  if (p1.length === 3 && p2.length === 3) {
    const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agt", "Sep", "Okt", "Nov", "Des"];
    const y1 = parseInt(p1[0], 10);
    const m1 = parseInt(p1[1], 10) - 1;
    const d1 = parseInt(p1[2], 10);
    const y2 = parseInt(p2[0], 10);
    const m2 = parseInt(p2[1], 10) - 1;
    const d2 = parseInt(p2[2], 10);

    if (y1 === y2 && m1 === m2) {
      return `${d1} - ${d2} ${months[m1]} ${y1}`;
    }
  }
  return `${formatDateIndo(startClean)} - ${formatDateIndo(endClean)}`;
}

type InboxStFilter = "all" | "running" | "pending" | "completed";

interface InboxSuratTugasScreenProps {
  navigation?: any;
  onBack?: () => void;
  onNavigateToModule?: (moduleKey: string) => void;
  embedded?: boolean;
  onDetailChange?: (hasDetail: boolean) => void;
  closeDetailRef?: React.MutableRefObject<(() => void) | null>;
  refreshRef?: React.MutableRefObject<(() => void) | null>;
  onCountChange?: (count: number) => void;
}

interface SuratTugasItem {
  id: string;
  status: "DRAFT" | "DITERBITKAN" | "DITOLAK";
  statusColor: string;
  nomor_surat?: string;
  date: string;
  periode: string;
  title: string;
  location: string;
  dana: string;
  personil: { name: string; nip: string }[];
  rawItem?: any;
}

export const InboxSuratTugasScreen: React.FC<InboxSuratTugasScreenProps> = ({
  navigation,
  onBack,
  onNavigateToModule,
  embedded = false,
  onDetailChange,
  closeDetailRef,
  refreshRef,
  onCountChange,
}) => {
  const { isDark, colors, r, shadowXs, bottomInset } = useKepegawaianTheme();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<InboxStFilter>("all");
  const [selectedSt, setSelectedSt] = useState<SuratTugasItem | null>(null);
  const [stList, setStList] = useState<SuratTugasItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isDownloadingDoc, setIsDownloadingDoc] = useState(false);

  const handleDownloadDoc = async () => {
    if (!selectedSt?.id) return;
    setIsDownloadingDoc(true);
    try {
      const dasarSurat = (selectedSt.title || "Surat-Tugas").replace(/[^a-zA-Z0-9\s]/g, "").substring(0, 40).trim();
      const namaPersonel = selectedSt.personil[0]?.name || "Pegawai";
      const dateTag = selectedSt.date ? selectedSt.date.replace(/[\/\s]/g, "-") : "2026";
      const cleanFilename = `${dasarSurat}-${namaPersonel}-${dateTag}.pdf`.replace(/[\/\\:*?"<>|]/g, "_");

      const downloaded = await downloadAssignmentFile({
        assignmentId: selectedSt.id,
        mode: "management",
        filename: cleanFilename,
      });
      await shareFile({ localUri: downloaded.localUri, sessionVersion: downloaded.sessionVersion, dialogTitle: cleanFilename });
    } catch (err: any) {
      console.error("Download doc error:", err);
      Alert.alert("Unduh Gagal", err?.message || "Gagal mengunduh dokumen dasar surat.");
    } finally {
      setIsDownloadingDoc(false);
    }
  };

  const fetchSuratTugas = React.useCallback(async () => {
    try {
      let rawList: any[] = [];
      try {
        const response = await apiClient.get<any>("/surat-tugas?mobile=true");
        if (response.data && Array.isArray(response.data.data)) {
          rawList = response.data.data;
        }
      } catch {}

      if (rawList.length === 0) {
        try {
          const myRes = await apiClient.get<any>("/surat-tugas/my");
          if (myRes.data && Array.isArray(myRes.data.data)) {
            rawList = myRes.data.data;
          }
        } catch {}
      }

      if (rawList.length > 0) {
        const apiList = rawList.map((st: any) => {
          const rawStatus = (st.status || "DRAFT").toUpperCase();
          const statusColor =
            rawStatus === "DITERBITKAN" || rawStatus === "APPROVED"
              ? "#2563eb"
              : rawStatus === "DITOLAK" || rawStatus === "REJECTED"
              ? "#ef4444"
              : "#64748b";
          const dateStr =
            st.tanggal_surat ||
            st.tanggal_mulai ||
            (st.created_at ? new Date(st.created_at).toLocaleDateString("id-ID") : "2026");
          const personilArr = st.personel_summary
            ? [{ name: st.personel_summary, nip: "" }]
            : Array.isArray(st.employees)
            ? st.employees.map((e: any) => ({ name: e.nama_lengkap || e.name || "", nip: e.nip || "" }))
            : Array.isArray(st.personil)
            ? st.personil
            : [];

          let cleanTitle = st.nama_kegiatan || (st.maksud_tujuan ? st.maksud_tujuan.split("\n")[0] : (st.kegiatan || st.perihal || st.title || "-"));
          const titleParts = cleanTitle.split(/(?=Membuat laporan|Segala biaya)/i);
          if (titleParts.length > 0) {
            cleanTitle = titleParts[0].trim();
          }
          cleanTitle = cleanTitle.replace(/,?\s*selama\s+.*$/i, '').trim().replace(/;$/, '').trim();
          const titleStr = cleanTitle;

          const tglMulai = st.tanggal_mulai?.split('T')[0];
          const tglSelesai = st.tanggal_selesai?.split('T')[0];
          const periodeStr = formatPeriodeIndo(tglMulai, tglSelesai);

          return {
            id: String(st.id),
            status: rawStatus,
            statusColor,
            nomor_surat: st.nomor_surat || st.st_number || "",
            date: dateStr,
            periode: periodeStr,
            title: titleStr,
            location: st.tempat_tujuan || st.tujuan || st.location || "Kalimantan Timur",
            dana: formatSumberDanaLabel(st) || "DIPA Balai KSDA Kalimantan Timur (693614)",
            personil: personilArr,
            rawItem: st,
          };
        });
        setStList(apiList);
        setSelectedSt((prev) => {
          if (!prev) return null;
          const updated = apiList.find((item: SuratTugasItem) => item.id === prev.id);
          return updated || prev;
        });
      } else {
        setStList([]);
      }
    } catch {
      setStList([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      fetchSuratTugas();
    }, [fetchSuratTugas])
  );

  useForegroundRefresh(fetchSuratTugas);
  useReverbRefresh(["admin:surat_tugas", "user"], fetchSuratTugas);

  useEffect(() => {
    onDetailChange?.(selectedSt !== null);
  }, [selectedSt, onDetailChange]);

  useEffect(() => {
    if (!closeDetailRef) return;
    closeDetailRef.current = () => setSelectedSt(null);
    return () => {
      closeDetailRef.current = null;
    };
  }, [closeDetailRef]);

  useEffect(() => {
    if (!refreshRef) return;
    refreshRef.current = fetchSuratTugas;
    return () => {
      refreshRef.current = null;
    };
  }, [refreshRef, fetchSuratTugas]);

  useEffect(() => {
    onCountChange?.(stList.length);
  }, [stList.length, onCountChange]);

  // Handle hardware back press only while focused so other tabs keep native back behavior
  useFocusEffect(
    React.useCallback(() => {
      const onBackPress = () => {
        if (selectedSt !== null) {
          setSelectedSt(null);
          return true;
        }
        if (!embedded && navigation) {
          navigation.navigate("Beranda");
          return true;
        }
        return false;
      };

      const subscription = BackHandler.addEventListener("hardwareBackPress", onBackPress);
      return () => subscription.remove();
    }, [selectedSt, embedded, navigation])
  );

  const handleGoBack = () => {
    if (selectedSt !== null) {
      setSelectedSt(null);
    } else if (onBack) {
      onBack();
    } else if (navigation) {
      navigation.navigate("Beranda");
    }
  };


  const isPendingOrDraft = (item: SuratTugasItem) =>
    isPendingSt(item.rawItem || item) || String(item.status || "").toUpperCase() === "DRAFT";

  const runningStCount = stList.filter((i) => isRunningSt(i.rawItem || i)).length;
  const pendingStCount = stList.filter(isPendingOrDraft).length;
  const completedStCount = stList.filter((i) => isCompletedSt(i.rawItem || i)).length;

  const filteredStList = stList.filter((item) => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      item.title.toLowerCase().includes(q) ||
      (item.nomor_surat && item.nomor_surat.toLowerCase().includes(q)) ||
      item.location.toLowerCase().includes(q) ||
      item.personil.some((p) => p.name.toLowerCase().includes(q));

    if (!matchesSearch) return false;
    const rawTarget = item.rawItem || item;
    if (selectedStatusFilter === "running") return isRunningSt(rawTarget);
    if (selectedStatusFilter === "pending") return isPendingOrDraft(item);
    if (selectedStatusFilter === "completed") return isCompletedSt(rawTarget);
    return true;
  });

  const openInBuilder = (item: SuratTugasItem, readOnly = false) => {
    const itemData = item.rawItem || item;
    if (navigation && typeof navigation.navigate === "function") {
      navigation.navigate("BuatSuratTugas", readOnly ? { editData: itemData, readOnly: true } : { editData: itemData });
    } else if (onNavigateToModule) {
      onNavigateToModule("buat-surat-tugas");
    }
  };

  const scrollBody = (
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { maxWidth: r.size.maxContentWidth, width: "100%", alignSelf: "center", paddingBottom: embedded ? bottomInset : 40 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isLoading}
            onRefresh={fetchSuratTugas}
            tintColor={colors.accentFg}
            colors={[colors.accentSolid]}
          />
        }
      >
        {/* VIEW 1: LIST MODE (Default List View) */}
        {!selectedSt ? (
          <>
            {/* Search Input Bar (Cuti parity) */}
            <View style={styles.searchToolbarRow}>
              <View style={[styles.searchBox, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
                <Ionicons name="search-outline" size={17} color={colors.textMuted} style={{ marginRight: 8 }} />
                <TextInput
                  testID="inbox-st-search-input"
                  style={[styles.searchInput, { color: colors.textDark }]}
                  placeholder="Cari nomor ST, kegiatan, lokasi, atau personil..."
                  placeholderTextColor={colors.textMuted}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                />
                {searchQuery.length > 0 ? (
                  <TouchableOpacity
                    testID="inbox-st-search-clear"
                    onPress={() => setSearchQuery("")}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel="Bersihkan pencarian"
                  >
                    <Ionicons name="close-circle" size={18} color={colors.textMuted} />
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            {/* 4-Tab Equal-Width Status Filter Bar (Cuti + Portal Tugas parity) */}
            <View style={styles.filterBar}>
              {(
                [
                  { key: "all", label: "Semua", count: stList.length, accent: colors.accentFg },
                  { key: "running", label: "Berjalan", count: runningStCount, accent: colors.accentFg },
                  { key: "pending", label: "Pengajuan", count: pendingStCount, accent: colors.warningFg },
                  { key: "completed", label: "Selesai", count: completedStCount, accent: colors.successFg },
                ] as { key: InboxStFilter; label: string; count: number; accent: string }[]
              ).map((tab) => {
                const active = selectedStatusFilter === tab.key;
                return (
                  <TouchableOpacity
                    key={tab.key}
                    testID={`inbox-st-filter-${tab.key}`}
                    style={[
                      styles.filterChip,
                      {
                        backgroundColor: active ? colors.accentSolid : colors.cardBg,
                        borderColor: active ? colors.accentSolid : colors.glassBorder,
                      },
                      !active && shadowXs,
                    ]}
                    onPress={() => setSelectedStatusFilter(tab.key)}
                    activeOpacity={0.8}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        { color: active ? colors.accentOnSolid : colors.textMuted },
                        active && styles.filterChipTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      {tab.label}
                    </Text>
                    <Text
                      style={[
                        styles.filterChipCount,
                        { color: active ? colors.accentOnSolid : tab.accent },
                      ]}
                      numberOfLines={1}
                    >
                      {tab.count}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Vertical List of Portal-Style Surat Tugas Cards */}
            <View style={styles.verticalListContainer}>
              {filteredStList.length === 0 ? (
                <GlassCard style={[styles.emptyCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
                  <Ionicons name="document-text-outline" size={38} color={colors.textMuted} />
                  <Text style={[styles.emptyTitle, { color: colors.textDark }]}>Belum Ada Surat Tugas</Text>
                  <Text style={[styles.emptySub, { color: colors.textMuted }]}>
                    Tidak ada daftar surat tugas yang cocok dengan filter saat ini.
                  </Text>
                </GlassCard>
              ) : filteredStList.map((item) => {
                const rawTarget = item.rawItem || item;
                const stMeta = getPortalStStatusMeta(rawTarget, colors);
                const isRunning = stMeta.kind === "running";
                const iconColor = isRunning ? colors.accentFg : colors.textMuted;
                const displayTitle =
                  extractSuratTugasDalamRangka(
                    rawTarget?.maksud_tujuan || rawTarget?.kegiatan || item.title,
                    item.location
                  ) ||
                  item.title ||
                  "Penugasan Kedinasan Resmi BKSDA";
                const displayPeriode = rawTarget?.tanggal_mulai
                  ? `${formatDateIndo(rawTarget.tanggal_mulai)} – ${formatDateIndo(rawTarget.tanggal_selesai || rawTarget.tanggal_mulai)}`
                  : item.periode;
                const displayDana = formatSumberDanaLabel(rawTarget) || item.dana;
                const personilNames = item.personil.map((p) => p.name).filter(Boolean).join(", ");

                return (
                  <TouchableOpacity
                    key={item.id}
                    testID={`inbox-st-card-${item.id}`}
                    onPress={() => setSelectedSt(item)}
                    activeOpacity={0.85}
                  >
                    <GlassCard
                      style={[
                        styles.activeDutyCard,
                        {
                          backgroundColor: colors.cardBg,
                          borderColor: isRunning ? colors.accentSoftBorder : colors.glassBorder,
                        },
                        shadowXs,
                      ]}
                    >
                      <View style={styles.activeDutyHeader}>
                        <Text style={[styles.activeDutyTitle, { color: colors.textDark }]} numberOfLines={2}>
                          {displayTitle}
                        </Text>
                        <View
                          style={[
                            styles.activeDutyBadge,
                            { backgroundColor: stMeta.tone.bg, borderColor: stMeta.tone.border },
                          ]}
                        >
                          <Text style={[styles.activeDutyBadgeText, { color: stMeta.tone.fg }]}>
                            {stMeta.label}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.activeDutyMetaStack}>
                        <View style={styles.metaItem}>
                          <Ionicons name="calendar-outline" size={r.size.iconSm} color={iconColor} />
                          <Text style={[styles.metaItemText, { color: colors.textMuted }]} numberOfLines={1}>
                            {displayPeriode}
                          </Text>
                        </View>
                        <View style={styles.metaItem}>
                          <Ionicons name="location-outline" size={r.size.iconSm} color={iconColor} />
                          <Text style={[styles.metaItemText, { color: colors.textMuted }]} numberOfLines={1}>
                            {item.location || "Wilayah Kerja BKSDA Kaltim"}
                          </Text>
                        </View>
                        {Boolean(displayDana) && (
                          <View style={styles.metaItem}>
                            <Ionicons name="wallet-outline" size={r.size.iconSm} color={iconColor} />
                            <Text style={[styles.metaItemText, { color: colors.textMuted }]} numberOfLines={1}>
                              {displayDana}
                            </Text>
                          </View>
                        )}
                        {Boolean(personilNames) && (
                          <View style={styles.metaItem}>
                            <Ionicons name="people-outline" size={r.size.iconSm} color={iconColor} />
                            <Text style={[styles.metaItemText, { color: colors.textMuted }]} numberOfLines={1}>
                              {personilNames}
                            </Text>
                          </View>
                        )}
                      </View>

                      <View style={[styles.activeDutyFooterDivider, { borderTopColor: colors.glassBorder }]}>
                        <Text style={[styles.activeDutyFooterCaption, { color: colors.textMuted }]} numberOfLines={1}>
                          {item.nomor_surat || "Belum bernomor"}
                        </Text>
                        <View style={styles.activeDutyFooterAction}>
                          <Text style={[styles.seeAllText, { color: colors.accentFg }]}>Lihat Surat</Text>
                          <Ionicons name="chevron-forward" size={r.size.iconSm} color={colors.accentFg} />
                        </View>
                      </View>
                    </GlassCard>
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        ) : (
          /* VIEW 2: DETAIL MODE (Opens when tapping a card) */
          <GlassCard style={[styles.detailCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
            {/* Top Back Button to List View */}
            <TouchableOpacity
              style={[styles.backToListBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
              onPress={() => setSelectedSt(null)}
              activeOpacity={0.7}
            >
              <Ionicons name="arrow-back" size={16} color={colors.accentFg} style={{ marginRight: 4 }} />
              <Text style={[styles.backToListText, { color: colors.accentFg }]}>Kembali ke Daftar Inbox</Text>
            </TouchableOpacity>

            {selectedSt.nomor_surat ? (
              <View style={{ backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, marginBottom: 10, alignSelf: "flex-start", flexDirection: "row", alignItems: "center" }}>
                <Ionicons name="document-text-outline" size={14} color={colors.accentFg} style={{ marginRight: 6 }} />
                <Text style={{ fontSize: 12, fontWeight: "800", color: colors.accentFg }}>
                  {selectedSt.nomor_surat}
                </Text>
              </View>
            ) : null}

            {/* Full Title / Activity Description */}
            <Text style={[styles.detailFullTitle, { color: colors.textDark }]}>
              {selectedSt.title}
            </Text>

            {/* DAFTAR PERSONIL Presisi User Directive: Ditaruh di Atas Lokasi & Bento Metrics */}
            <View style={styles.personilSection}>
              <View style={styles.personilHeaderRow}>
                <Ionicons name="people-outline" size={15} color={colors.accentFg} style={{ marginRight: 4 }} />
                <Text style={[styles.personilTitle, { color: colors.textSecondary }]}>
                  DAFTAR PERSONIL ({selectedSt.personil.length})
                </Text>
              </View>

              <View style={styles.personilGrid}>
                {selectedSt.personil.map((p, idx) => (
                  <View
                    key={idx}
                    style={[styles.personilCard, { backgroundColor: colors.surfaceMuted }]}
                  >
                    <View style={[styles.personilAvatar, { backgroundColor: colors.accentSoft }]}>
                      <Ionicons name="person-outline" size={14} color={colors.accentFg} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.personilName, { color: colors.textDark }]}>{p.name}</Text>
                      <Text style={[styles.personilNip, { color: colors.textMuted }]}>{p.nip}</Text>
                    </View>
                  </View>
                ))}
              </View>
            </View>

            {/* 3 Bento Metric Cards (PERIODE, LOKASI, DANA) */}
            <View style={styles.bentoMetricsRow}>
              {/* Metric 1: PERIODE */}
              <View style={[styles.metricCard, { backgroundColor: colors.surfaceMuted }]}>
                <Text style={[styles.metricLabel, { color: colors.textMuted }]}>PERIODE</Text>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                  <Ionicons name="calendar-outline" size={13} color={colors.accentFg} style={{ marginRight: 4 }} />
                  <Text style={[styles.metricValue, { color: colors.textDark }]} numberOfLines={2}>
                    {selectedSt.periode}
                  </Text>
                </View>
              </View>

              {/* Metric 2: LOKASI */}
              <View style={[styles.metricCard, { backgroundColor: colors.surfaceMuted }]}>
                <Text style={[styles.metricLabel, { color: colors.textMuted }]}>LOKASI</Text>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                  <Ionicons name="location-outline" size={13} color={colors.accentFg} style={{ marginRight: 4 }} />
                  <Text style={[styles.metricValue, { color: colors.textDark }]} numberOfLines={2}>
                    {selectedSt.location}
                  </Text>
                </View>
              </View>

              {/* Metric 3: DANA */}
              <View style={[styles.metricCard, { backgroundColor: colors.surfaceMuted }]}>
                <Text style={[styles.metricLabel, { color: colors.textMuted }]}>DANA</Text>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                  <View style={[styles.blueDot, { backgroundColor: colors.accentFg }]} />
                  <Text style={[styles.metricValue, { color: colors.textDark }]}>
                    {selectedSt.dana}
                  </Text>
                </View>
              </View>
            </View>

            {/* Dokumen Dasar Surat Card */}
            <View style={[styles.dokumenCard, { backgroundColor: isDark ? colors.surfaceRaised : "#0f172a" }]}>
              <View style={styles.dokumenHeaderRow}>
                <Ionicons name="document-text-outline" size={20} color="#60a5fa" style={{ marginRight: 10 }} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.dokumenTitle}>Dokumen Dasar Surat</Text>
                  <Text style={styles.dokumenSub}>PDF DOKUMEN PENDUKUNG</Text>
                </View>
              </View>
              {selectedSt.rawItem?.file_surat_path || selectedSt.rawItem?.has_file || selectedSt.rawItem?.file?.available ? (
                <TouchableOpacity
                  style={[styles.downloadDocBtn, { backgroundColor: colors.accentSolid }]}
                  onPress={handleDownloadDoc}
                  disabled={isDownloadingDoc}
                  activeOpacity={0.8}
                >
                  {isDownloadingDoc ? (
                    <ActivityIndicator size="small" color={colors.accentOnSolid} />
                  ) : (
                    <>
                      <Ionicons name="cloud-download-outline" size={18} color={colors.accentOnSolid} style={{ marginRight: 6 }} />
                      <Text style={[styles.downloadDocBtnText, { color: colors.accentOnSolid }]}>UNDUH / LIHAT LAMPIRAN PDF</Text>
                    </>
                  )}
                </TouchableOpacity>
              ) : (
                <Text style={[styles.dokumenStatusText, { backgroundColor: isDark ? colors.surfaceMuted : "#1e293b", color: colors.textMuted }]}>TIDAK ADA LAMPIRAN</Text>
              )}
            </View>

            {/* Action Button Group */}
            <View style={styles.actionGroup}>
              {["DITERBITKAN", "APPROVED", "COMPLETED", "PUBLISHED"].includes((selectedSt.status || "").toUpperCase()) ? (
                <TouchableOpacity
                  style={[styles.editStBtn, { backgroundColor: colors.accentSolid, flexDirection: "row", alignItems: "center", justifyContent: "center" }]}
                  onPress={() => openInBuilder(selectedSt, true)}
                  activeOpacity={0.8}
                >
                  <Ionicons name="eye-outline" size={18} color={colors.accentOnSolid} style={{ marginRight: 6 }} />
                  <Text style={[styles.editStText, { color: colors.accentOnSolid }]}>LIHAT SURAT TUGAS</Text>
                </TouchableOpacity>
              ) : ["PENDING", "DIAJUKAN", "PROSES"].includes((selectedSt.status || "").toUpperCase()) ? (
                <TouchableOpacity
                  style={[styles.editStBtn, { backgroundColor: colors.accentSolid, flexDirection: "row", alignItems: "center", justifyContent: "center" }]}
                  onPress={() => openInBuilder(selectedSt)}
                  activeOpacity={0.8}
                >
                  <Ionicons name="checkmark-done-circle-outline" size={18} color={colors.accentOnSolid} style={{ marginRight: 6 }} />
                  <Text style={[styles.editStText, { color: colors.accentOnSolid }]}>PROSES SEKARANG</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={[styles.editStBtn, { backgroundColor: colors.accentSolid, flexDirection: "row", alignItems: "center", justifyContent: "center" }]}
                  onPress={() => openInBuilder(selectedSt)}
                  activeOpacity={0.8}
                >
                  <Ionicons name="create-outline" size={18} color={colors.accentOnSolid} style={{ marginRight: 6 }} />
                  <Text style={[styles.editStText, { color: colors.accentOnSolid }]}>EDIT SURAT TUGAS</Text>
                </TouchableOpacity>
              )}

              <View style={styles.secondaryActionRow}>
                {!["DITERBITKAN", "APPROVED", "COMPLETED", "PUBLISHED"].includes((selectedSt.status || "").toUpperCase()) && (
                  <TouchableOpacity
                    style={[styles.tolakBtn, { backgroundColor: colors.dangerBg }]}
                    onPress={() => {
                      Alert.alert(
                        "Tolak Surat Tugas",
                        "Apakah Anda yakin ingin menolak permohonan Surat Tugas ini?",
                        [
                          { text: "Batal", style: "cancel" },
                          {
                            text: "Tolak",
                            style: "destructive",
                            onPress: async () => {
                              try {
                                await apiClient.put(`/surat-tugas/${selectedSt.id}/status`, { status: "rejected" });
                                Alert.alert("Berhasil", "Surat Tugas telah ditolak.");
                                fetchSuratTugas();
                                setSelectedSt(null);
                              } catch {
                                Alert.alert("Gagal", "Gagal memperbarui status.");
                              }
                            },
                          },
                        ]
                      );
                    }}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.tolakText}>TOLAK</Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  style={[
                    styles.arsipkanBtn,
                    { backgroundColor: colors.surfaceMuted },
                    ["DITERBITKAN", "APPROVED", "COMPLETED", "PUBLISHED"].includes((selectedSt.status || "").toUpperCase()) && { flex: 1 },
                  ]}
                  onPress={() => {
                    Alert.alert(
                      "Arsipkan Surat Tugas",
                      "Surat Tugas ini akan dipindahkan ke arsip sampah. Lanjutkan?",
                      [
                        { text: "Batal", style: "cancel" },
                        {
                          text: "Arsipkan",
                          onPress: async () => {
                            try {
                              await apiClient.delete(`/surat-tugas/${selectedSt.id}`);
                              Alert.alert("Berhasil", "Surat Tugas telah diarsipkan.");
                              fetchSuratTugas();
                              setSelectedSt(null);
                            } catch {
                              Alert.alert("Gagal", "Gagal mengarsipkan Surat Tugas.");
                            }
                          },
                        },
                      ]
                    );
                  }}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.arsipkanText, { color: colors.textSecondary }]}>ARSIPKAN</Text>
                </TouchableOpacity>
              </View>
            </View>
          </GlassCard>
        )}
      </ScrollView>
  );

  if (embedded) {
    return <View style={styles.container}>{scrollBody}</View>;
  }

  const floatingTitleCard = (
    <View
      testID="inbox-st-title-card"
      style={[
        styles.titleCard,
        { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
        shadowXs,
      ]}
    >
      <View style={styles.titleCardTextWrap}>
        <Text style={[styles.pageTitle, { color: colors.textDark, fontSize: r.type.xl }]} numberOfLines={1}>
          {selectedSt ? "Detail Surat Tugas" : "Inbox Surat Tugas"}
        </Text>
        <Text style={[styles.pageSubtitle, { color: colors.textMuted }]} numberOfLines={1}>
          {selectedSt ? "Rincian penugasan personil & lampiran" : `Total ${stList.length} Penugasan Dinas`}
        </Text>
      </View>
      <View style={styles.titleActionsRow}>
        <TouchableOpacity
          testID="inbox-st-create-btn"
          style={[styles.createStBtn, { backgroundColor: colors.accentSolid }]}
          onPress={() => {
            if (navigation && typeof navigation.navigate === "function") {
              navigation.navigate("BuatSuratTugas");
            } else if (onNavigateToModule) {
              onNavigateToModule("buat-surat-tugas");
            }
          }}
          activeOpacity={0.85}
        >
          <Ionicons name="add" size={16} color={colors.accentOnSolid} />
          <Text style={[styles.createStBtnText, { color: colors.accentOnSolid }]}>Buat ST</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="inbox-st-refresh-btn"
          style={[
            styles.refreshBtn,
            { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
          ]}
          onPress={fetchSuratTugas}
          hitSlop={4}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Muat ulang daftar surat tugas"
        >
          <Ionicons name="refresh" size={18} color={colors.accentFg} />
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <KepegawaianShell
      title={selectedSt ? "Detail Surat Tugas" : "Inbox Surat Tugas"}
      floatingHeader={floatingTitleCard}
      onBackPress={handleGoBack}
    >
      {scrollBody}
    </KepegawaianShell>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  titleCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  titleCardTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  titleActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  pageTitle: {
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  pageSubtitle: {
    fontSize: 12.5,
    fontWeight: "500",
    marginTop: 2,
  },
  createStBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  createStBtnText: {
    fontSize: 12.5,
    fontWeight: "700",
  },
  refreshBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyCard: {
    alignItems: "center",
    padding: 28,
    borderRadius: 18,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: "800",
    marginTop: 10,
  },
  emptySub: {
    fontSize: 12,
    textAlign: "center",
    marginTop: 4,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 90,
  },
  searchToolbarRow: {
    marginBottom: 10,
  },
  searchBox: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 42,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    padding: 0,
  },
  filterBar: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 6,
    width: "100%",
    marginBottom: 12,
  },
  filterChip: {
    flex: 1,
    minWidth: 0,
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 12,
    borderWidth: 1,
  },
  filterChipText: {
    fontSize: 11,
    fontWeight: "600",
  },
  filterChipTextActive: {
    fontWeight: "700",
  },
  filterChipCount: {
    fontSize: 14,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },

  /* Portal-Style Vertical List of ST Cards */
  verticalListContainer: {
    gap: 12,
  },
  activeDutyCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
  },
  activeDutyHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: 10,
  },
  activeDutyBadge: {
    flexShrink: 0,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  activeDutyBadgeText: {
    fontSize: 11,
    fontWeight: "700",
  },
  activeDutyTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    fontWeight: "700",
    lineHeight: 20,
    marginBottom: 0,
  },
  activeDutyMetaStack: {
    gap: 6,
  },
  metaItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  metaItemText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  activeDutyFooterDivider: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    borderTopWidth: 1,
    paddingTop: 10,
    marginTop: 10,
  },
  activeDutyFooterCaption: {
    flex: 1,
    minWidth: 0,
    fontSize: 12,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  activeDutyFooterAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  seeAllText: {
    fontSize: 12.5,
    fontWeight: "700",
  },

  /* Detail Card View */
  detailCard: {
    padding: 18,
    borderRadius: 22,
  },
  backToListBtn: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    backgroundColor: "#eff6ff",
    borderWidth: 1,
    borderColor: "#bfdbfe",
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: RADIUS.pill,
    marginBottom: 14,
  },
  backToListText: {
    color: "#2563eb",
    fontSize: 11.5,
    fontWeight: "800",
  },
  detailFullTitle: {
    fontSize: 13.5,
    fontWeight: "800",
    lineHeight: 19,
    marginBottom: 14,
  },

  personilSection: {
    marginBottom: 16,
  },
  personilHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
  },
  personilTitle: {
    color: "#1e293b",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  personilGrid: {
    gap: 6,
  },
  personilCard: {
    flexDirection: "row",
    alignItems: "center",
    padding: 8,
    borderRadius: RADIUS.input,
  },
  personilAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#eff6ff",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  personilName: {
    fontSize: 12,
    fontWeight: "800",
  },
  personilNip: {
    color: "#94a3b8",
    fontSize: 10,
  },

  bentoMetricsRow: {
    gap: 8,
    marginBottom: 16,
  },
  metricCard: {
    padding: 10,
    borderRadius: RADIUS.input,
  },
  metricLabel: {
    color: "#94a3b8",
    fontSize: 8.5,
    fontWeight: "800",
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  metricValue: {
    fontSize: 11.5,
    fontWeight: "700",
    lineHeight: 15,
  },
  blueDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#2563eb",
    marginRight: 6,
  },

  dokumenCard: {
    backgroundColor: "#0f172a",
    borderRadius: RADIUS.card,
    padding: 14,
    marginBottom: 16,
  },
  dokumenHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
  },
  dokumenTitle: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "800",
  },
  dokumenSub: {
    color: "#94a3b8",
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  dokumenStatusText: {
    color: "#64748b",
    fontSize: 10.5,
    fontWeight: "800",
    textAlign: "center",
    letterSpacing: 0.5,
    paddingVertical: 10,
    backgroundColor: "#1e293b",
    borderRadius: RADIUS.input,
  },

  actionGroup: {
    gap: 8,
  },
  editStBtn: {
    backgroundColor: "#4f46e5",
    borderRadius: RADIUS.input,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  editStText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  secondaryActionRow: {
    flexDirection: "row",
    gap: 8,
  },
  tolakBtn: {
    flex: 1,
    backgroundColor: "#fef2f2",
    borderRadius: RADIUS.input,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  tolakText: {
    color: "#ef4444",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  arsipkanBtn: {
    flex: 1,
    backgroundColor: "#f1f5f9",
    borderRadius: RADIUS.input,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  arsipkanText: {
    color: "#64748b",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  downloadDocBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#10b981",
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 10,
    marginTop: 12,
  },
  downloadDocBtnText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "800",
  },
});
