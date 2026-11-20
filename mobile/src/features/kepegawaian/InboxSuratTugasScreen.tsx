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
import { formatSumberDanaLabel } from "../dashboard/portalHelpers";
import { apiClient } from "../../lib/api/client";
import { useForegroundRefresh } from "../../hooks/useForegroundRefresh";
import { useReverbRefresh } from "../../hooks/useReverbRefresh";
import { downloadAssignmentFile } from "@/lib/files/download";
import { shareFile } from "@/lib/files/share";

function formatDateIndo(dateStr?: string | null): string {
  if (!dateStr) return "-";
  const cleaned = String(dateStr).split("T")[0].trim();
  const parts = cleaned.split("-");
  if (parts.length === 3) {
    const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agt", "Sep", "Okt", "Nov", "Des"];
    const year = parseInt(parts[0], 10);
    const monthIdx = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    if (!isNaN(year) && !isNaN(monthIdx) && !isNaN(day) && monthIdx >= 0 && monthIdx < 12) {
      return `${day} ${months[monthIdx]} ${year}`;
    }
  }
  return dateStr;
}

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

interface InboxSuratTugasScreenProps {
  navigation?: any;
  onBack?: () => void;
  onNavigateToModule?: (moduleKey: string) => void;
  embedded?: boolean;
  onDetailChange?: (hasDetail: boolean) => void;
  closeDetailRef?: React.MutableRefObject<(() => void) | null>;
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
}) => {
  const { isDark, colors, bottomInset } = useKepegawaianTheme();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedStatusFilter, setSelectedStatusFilter] = useState("Semua Status");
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


  const filteredStList = stList.filter((item) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      item.title.toLowerCase().includes(q) ||
      (item.nomor_surat && item.nomor_surat.toLowerCase().includes(q)) ||
      item.location.toLowerCase().includes(q) ||
      item.personil.some((p) => p.name.toLowerCase().includes(q));

    if (selectedStatusFilter === "Semua Status") return matchesSearch;
    return matchesSearch && item.status === selectedStatusFilter;
  });

  const getStatusBadgeStyle = (status: string) => {
    const upper = status.toUpperCase();
    if (upper === "DITERBITKAN" || upper === "APPROVED") return { bg: colors.infoBg, fg: colors.infoFg };
    if (upper === "DITOLAK" || upper === "REJECTED") return { bg: colors.dangerBg, fg: colors.dangerFg };
    return { bg: colors.neutralBg, fg: colors.neutralFg };
  };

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
          { paddingBottom: embedded ? bottomInset : 40 },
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
            {/* Controls Search & Filter Row */}
            <View style={styles.controlsRow}>
              <View style={[styles.searchBox, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
                <Ionicons name="search-outline" size={16} color={colors.textMuted} style={{ marginRight: 6 }} />
                <TextInput
                  style={[styles.searchInput, { color: colors.textDark }]}
                  placeholder="Cari kegiatan atau nama..."
                  placeholderTextColor={colors.textMuted}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                />
              </View>

              <TouchableOpacity
                style={[styles.filterBtn, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
                onPress={() =>
                  Alert.alert("Filter Status", "Pilih status pengajuan:", [
                    { text: "Semua Status", onPress: () => setSelectedStatusFilter("Semua Status") },
                    { text: "DRAFT", onPress: () => setSelectedStatusFilter("DRAFT") },
                    { text: "DITERBITKAN", onPress: () => setSelectedStatusFilter("DITERBITKAN") },
                    { text: "Batal", style: "cancel" },
                  ])
                }
                activeOpacity={0.8}
              >
                <Text style={[styles.filterBtnText, { color: colors.textDark }]}>
                  {selectedStatusFilter}
                </Text>
                <Ionicons name="chevron-down" size={14} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            {/* Vertical List of Surat Tugas Cards */}
            <View style={styles.verticalListContainer}>
              {filteredStList.length === 0 ? (
                <GlassCard style={[styles.emptyCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
                  <Ionicons name="document-text-outline" size={38} color={colors.textMuted} />
                  <Text style={[styles.emptyTitle, { color: colors.textDark }]}>Belum Ada Surat Tugas</Text>
                  <Text style={[styles.emptySub, { color: colors.textMuted }]}>
                    Tidak ada daftar surat tugas yang cocok dengan filter saat ini.
                  </Text>
                </GlassCard>
              ) : filteredStList.map((item) => {
                const badge = getStatusBadgeStyle(item.status);
                return (
                <TouchableOpacity
                  key={item.id}
                  style={[
                    styles.verticalStCard,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                  ]}
                  onPress={() => setSelectedSt(item)}
                  activeOpacity={0.8}
                >
                  <View style={styles.cardHeaderRow}>
                    <View style={[styles.statusBadge, { backgroundColor: badge.bg }]}>
                      <Text style={[styles.statusBadgeText, { color: badge.fg }]}>
                        {item.status}
                      </Text>
                    </View>
                    <Text style={[styles.cardDateText, { color: colors.textMuted }]}>{item.periode || item.date}</Text>
                  </View>

                  {item.nomor_surat ? (
                    <Text style={{ fontSize: 11, fontWeight: "700", color: colors.accentFg, marginBottom: 4 }} numberOfLines={1}>
                      {item.nomor_surat}
                    </Text>
                  ) : null}

                  <Text style={[styles.cardTitleText, { color: colors.textDark }]} numberOfLines={2}>
                    {item.title}
                  </Text>

                  <View style={[styles.cardFooterRow, { borderTopColor: colors.glassBorder }]}>
                    <View style={{ flexDirection: "row", alignItems: "center", flex: 1 }}>
                      <Ionicons name="location-outline" size={13} color={colors.accentFg} style={{ marginRight: 4 }} />
                      <Text style={[styles.cardLocationText, { color: colors.textMuted }]} numberOfLines={1}>
                        {item.location}
                      </Text>
                    </View>

                    <View style={[styles.viewDetailBadge, { backgroundColor: colors.accentSoft }]}>
                      <Text style={[styles.viewDetailText, { color: colors.accentFg }]}>Detail</Text>
                      <Ionicons name="chevron-forward" size={12} color={colors.accentFg} />
                    </View>
                  </View>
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

  return (
    <KepegawaianShell
      title={selectedSt ? "Detail Surat Tugas" : "Inbox Surat Tugas"}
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
    paddingTop: 16,
    paddingBottom: 90,
  },
  controlsRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 16,
  },
  searchBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: 10,
    height: 44,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
  },
  filterBtn: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: 12,
    height: 44,
    gap: 6,
  },
  filterBtnText: {
    fontSize: 12,
    fontWeight: "700",
  },

  /* Vertical List of ST Cards */
  verticalListContainer: {
    gap: 12,
  },
  verticalStCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
  },
  cardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  statusBadge: {
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: RADIUS.pill,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: "800",
  },
  cardDateText: {
    color: "#94a3b8",
    fontSize: 10,
    fontWeight: "700",
  },
  cardTitleText: {
    fontSize: 13,
    fontWeight: "800",
    lineHeight: 18,
    marginBottom: 10,
  },
  cardFooterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: "#f1f5f9",
  },
  cardLocationText: {
    color: "#64748b",
    fontSize: 11,
    fontWeight: "600",
  },
  viewDetailBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#eff6ff",
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: RADIUS.pill,
  },
  viewDetailText: {
    color: "#2563eb",
    fontSize: 11,
    fontWeight: "800",
    marginRight: 2,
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
