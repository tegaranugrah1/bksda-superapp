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
  Modal,
  Image,
  Platform,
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
import { openFile, shareFile } from "@/lib/files/share";

function base64DataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/i);
    if (!match || typeof atob !== "function" || typeof Blob === "undefined") return null;
    const mimeType = match[1] || "application/pdf";
    const binary = atob(match[2].replace(/\s+/g, ""));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
  } catch {
    return null;
  }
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

function cleanMaksudTujuanSt(text?: string | null): string {
  if (!text) return "";
  let clean = String(text).split(/\r?\n/)[0].trim();
  clean = clean
    .split(/(?=;?\s*(?:Membuat\s+laporan|Segala\s+biaya|Sumber\s+dana|Biaya\s+yang\s+timbul))/i)[0]
    .trim();
  clean = clean
    .replace(/[,;]?\s*selama\s+\d+.*$/i, "")
    .replace(/[,;]?\s*selama\s+.*$/i, "")
    .replace(/[,;]?\s*(?:terhitung\s+mulai|pada\s+tanggal|mulai\s+tanggal)\b.*$/i, "")
    .replace(/[;,.\s]+$/, "")
    .trim();
  return clean;
}

function extractPersonilList(st: any): { name: string; nip: string }[] {
  const rawArr =
    Array.isArray(st?.employees) && st.employees.length > 0
      ? st.employees
      : Array.isArray(st?.personel) && st.personel.length > 0
      ? st.personel
      : Array.isArray(st?.personil) && st.personil.length > 0
      ? st.personil
      : null;
  if (rawArr) {
    return rawArr.map((e: any) => ({
      name: e.nama_lengkap || e.name || "",
      nip: e.nip || "",
    }));
  }
  if (typeof st?.personel_summary === "string" && st.personel_summary.trim()) {
    return [{ name: st.personel_summary.trim(), nip: "" }];
  }
  return [];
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
  const { colors, r, shadowXs, bottomInset } = useKepegawaianTheme();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<InboxStFilter>("all");
  const [selectedSt, setSelectedSt] = useState<SuratTugasItem | null>(null);
  const [stList, setStList] = useState<SuratTugasItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isDownloadingDoc, setIsDownloadingDoc] = useState(false);
  const docPreviewBlobUrlRef = React.useRef<string | null>(null);
  const [docPreviewModal, setDocPreviewModal] = useState<{
    visible: boolean;
    loading: boolean;
    fileName: string;
    mimeType: string;
    dataUrl: string | null;
    blobUrl: string | null;
    error: string | null;
  }>({
    visible: false,
    loading: false,
    fileName: "",
    mimeType: "application/pdf",
    dataUrl: null,
    blobUrl: null,
    error: null,
  });

  const revokeDocPreviewBlob = React.useCallback(() => {
    if (docPreviewBlobUrlRef.current && typeof URL !== "undefined") {
      URL.revokeObjectURL(docPreviewBlobUrlRef.current);
    }
    docPreviewBlobUrlRef.current = null;
  }, []);

  useEffect(() => revokeDocPreviewBlob, [revokeDocPreviewBlob]);

  const closeDocPreviewModal = React.useCallback(() => {
    revokeDocPreviewBlob();
    setDocPreviewModal({
      visible: false,
      loading: false,
      fileName: "",
      mimeType: "application/pdf",
      dataUrl: null,
      blobUrl: null,
      error: null,
    });
  }, [revokeDocPreviewBlob]);

  const buildDocFilename = () => {
    if (!selectedSt) return "Surat-Tugas.pdf";
    const dasarSurat = (selectedSt.title || "Surat-Tugas").replace(/[^a-zA-Z0-9\s]/g, "").substring(0, 40).trim();
    const namaPersonel = selectedSt.personil[0]?.name || "Pegawai";
    const dateTag = selectedSt.date ? selectedSt.date.replace(/[\/\s]/g, "-") : "2026";
    return `${dasarSurat}-${namaPersonel}-${dateTag}.pdf`.replace(/[\/\\:*?"<>|]/g, "_");
  };

  const handleViewDoc = async () => {
    if (!selectedSt?.id) return;
    const fallbackName = buildDocFilename();
    revokeDocPreviewBlob();
    setDocPreviewModal({
      visible: true,
      loading: true,
      fileName: fallbackName,
      mimeType: "application/pdf",
      dataUrl: null,
      blobUrl: null,
      error: null,
    });

    try {
      const res = await apiClient.get<any>(`/surat-tugas/${encodeURIComponent(selectedSt.id)}/download`, {
        params: { preview: 1 },
      });
      const dataUrl = res.data?.data_url || res.data?.data?.data_url;
      if (
        typeof dataUrl !== "string" ||
        !/^data:(application\/pdf|image\/(png|jpeg|webp));base64,[A-Za-z0-9+/=\r\n]+$/i.test(dataUrl)
      ) {
        throw new Error("Format dokumen pendukung tidak didukung.");
      }
      const fileName = res.data?.file_name || res.data?.data?.file_name || fallbackName;
      const mimeType = String(res.data?.mime_type || res.data?.data?.mime_type || "application/pdf");
      let blobUrl: string | null = null;
      if (Platform.OS === "web" && typeof URL !== "undefined") {
        const blob = base64DataUrlToBlob(dataUrl);
        if (blob) {
          blobUrl = URL.createObjectURL(blob);
          docPreviewBlobUrlRef.current = blobUrl;
        }
      }
      setDocPreviewModal({
        visible: true,
        loading: false,
        fileName,
        mimeType,
        dataUrl,
        blobUrl,
        error: null,
      });
    } catch (err: any) {
      setDocPreviewModal({
        visible: true,
        loading: false,
        fileName: fallbackName,
        mimeType: "application/pdf",
        dataUrl: null,
        blobUrl: null,
        error: err?.message || "Gagal memuat pratinjau dokumen dasar surat.",
      });
    }
  };

  const handleOpenDocNative = async () => {
    if (!selectedSt?.id) return;
    try {
      const downloaded = await downloadAssignmentFile({
        assignmentId: selectedSt.id,
        mode: "management",
        filename: docPreviewModal.fileName || buildDocFilename(),
      });
      await openFile({
        localUri: downloaded.localUri,
        sessionVersion: downloaded.sessionVersion,
        filename: downloaded.filename,
        mimeType: downloaded.mimeType || docPreviewModal.mimeType,
        dialogTitle: docPreviewModal.fileName || "Dokumen Dasar Surat",
      });
    } catch (err: any) {
      Alert.alert("Gagal", err?.message || "Tidak dapat membuka dokumen pada perangkat.");
    }
  };

  const handleDownloadDoc = async () => {
    if (!selectedSt?.id) return;
    setIsDownloadingDoc(true);
    const cleanFilename = buildDocFilename();
    try {
      if (Platform.OS === "web" && typeof document !== "undefined" && typeof URL !== "undefined") {
        try {
          const res = await apiClient.get<any>(`/surat-tugas/${encodeURIComponent(selectedSt.id)}/download`, {
            params: { preview: 1 },
          });
          const dataUrl = res.data?.data_url || res.data?.data?.data_url;
          if (typeof dataUrl === "string") {
            const blob = base64DataUrlToBlob(dataUrl);
            if (blob) {
              const objectUrl = URL.createObjectURL(blob);
              const anchor = document.createElement("a");
              anchor.href = objectUrl;
              anchor.download = res.data?.file_name || res.data?.data?.file_name || cleanFilename;
              anchor.rel = "noopener";
              document.body.appendChild(anchor);
              anchor.click();
              anchor.remove();
              setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
              return;
            }
          }
        } catch {
          // Fall through to downloadAssignmentFile fallback below
        }
      }

      const downloaded = await downloadAssignmentFile({
        assignmentId: selectedSt.id,
        mode: "management",
        filename: cleanFilename,
      });
      await shareFile({
        localUri: downloaded.localUri,
        sessionVersion: downloaded.sessionVersion,
        filename: downloaded.filename,
        mimeType: downloaded.mimeType || "application/pdf",
        dialogTitle: cleanFilename,
      });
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
          const personilArr = extractPersonilList(st);

          const titleStr =
            cleanMaksudTujuanSt(st.nama_kegiatan || st.maksud_tujuan || st.kegiatan || st.perihal || st.title) || "-";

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

  const renderDetailContent = () => {
    if (!selectedSt) return null;

    const raw = selectedSt.rawItem || {};
    const statusMeta = getPortalStStatusMeta({ ...raw, status: raw.status || selectedSt.status }, colors);
    const extractedPersonil = extractPersonilList(raw);
    const detailPersonil = extractedPersonil.length > 0 ? extractedPersonil : selectedSt.personil;
    const detailTitle =
      extractSuratTugasDalamRangka(
        raw.maksud_tujuan || raw.kegiatan || selectedSt.title,
        raw.tempat_tujuan || raw.tujuan || selectedSt.location
      ) || selectedSt.title;
    const hasAttachment = Boolean(raw.file_surat_path || raw.has_file || raw.file?.available);
    const upperStatus = (selectedSt.status || "").toUpperCase();
    const isDetailPublished = ["DITERBITKAN", "APPROVED", "COMPLETED", "PUBLISHED"].includes(upperStatus);
    const isDetailPending = ["PENDING", "DIAJUKAN", "PROSES"].includes(upperStatus);

    const primaryAction = isDetailPublished
      ? { label: "Lihat Surat Tugas", icon: "eye-outline" as const, readOnly: true }
      : isDetailPending
      ? { label: "Proses Sekarang", icon: "checkmark-done-circle-outline" as const, readOnly: false }
      : { label: "Edit Surat Tugas", icon: "create-outline" as const, readOnly: false };

    const maksudTujuan =
      cleanMaksudTujuanSt(raw.maksud_tujuan || raw.kegiatan || selectedSt.title) || selectedSt.title || "-";

    const infoRows = [
      { icon: "calendar-outline" as const, label: "Periode Pelaksanaan", value: selectedSt.periode || "-" },
      { icon: "location-outline" as const, label: "Lokasi / Tempat Tujuan", value: selectedSt.location || "-" },
      { icon: "wallet-outline" as const, label: "Sumber Dana / Pembiayaan", value: selectedSt.dana || "-" },
      { icon: "document-text-outline" as const, label: "Maksud & Tujuan Penugasan", value: maksudTujuan },
      {
        icon: "attach-outline" as const,
        label: "Dokumen Dasar Surat",
        value: hasAttachment ? "Lampiran PDF tersedia" : "Tidak ada lampiran dokumen",
        muted: !hasAttachment,
      },
    ];

    const confirmReject = () => {
      Alert.alert("Tolak Surat Tugas", "Apakah Anda yakin ingin menolak permohonan Surat Tugas ini?", [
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
      ]);
    };

    const confirmArchive = () => {
      Alert.alert("Arsipkan Surat Tugas", "Surat Tugas ini akan dipindahkan ke arsip sampah. Lanjutkan?", [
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
      ]);
    };

    return (
      <View style={styles.detailStack}>
        {/* Card 1: Left-Aligned Document Header (Title + Top-Right Status + Nomor Surat & Personil Count) */}
        <View
          testID="st-detail-header-card"
          style={[styles.cockpitCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
        >
          <View style={styles.docHeaderTopRow}>
            <Text style={[styles.docTitleText, { color: colors.textDark }]}>{detailTitle}</Text>
            <View
              testID="st-detail-status-badge"
              style={[styles.pillBadge, { backgroundColor: statusMeta.tone.bg, borderColor: statusMeta.tone.border }]}
            >
              <Text style={[styles.pillBadgeText, { color: statusMeta.tone.fg }]}>{statusMeta.label}</Text>
            </View>
          </View>

          <View style={[styles.docHeaderMetaRow, { borderTopColor: colors.glassBorder }]}>
            <View style={[styles.nipChip, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}>
              <Ionicons name="document-text-outline" size={12} color={colors.accentFg} />
              <Text style={[styles.nipChipText, { color: colors.accentFg }]} numberOfLines={1}>
                {selectedSt.nomor_surat || "Belum bernomor"}
              </Text>
            </View>
          </View>
        </View>

        {/* Card 2: Daftar Personil Ditugaskan */}
        <View style={[styles.tabPanel, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
          <View style={styles.panelHeader}>
            <Text style={[styles.panelTitle, { color: colors.textDark }]}>Daftar Personil Ditugaskan</Text>
            <View style={[styles.pillBadge, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}>
              <Ionicons name="people-outline" size={12} color={colors.textSecondary} />
              <Text style={[styles.pillBadgeText, { color: colors.textSecondary }]}>
                {detailPersonil.length} Personil
              </Text>
            </View>
          </View>

          {detailPersonil.length === 0 ? (
            <Text style={[styles.infoMutedItalic, { color: colors.textMuted }]}>Belum ada personil terdaftar.</Text>
          ) : (
            <View style={styles.fieldStack}>
              {detailPersonil.map((p, idx) => {
                const initial = (p.name || "?").trim().charAt(0).toUpperCase() || "?";
                const nipLabel = p.nip
                  ? String(p.nip).toUpperCase().startsWith("NIP")
                    ? String(p.nip)
                    : `NIP. ${p.nip}`
                  : "Tanpa NIP";
                return (
                  <View
                    key={`${p.nip || ""}-${p.name || ""}-${idx}`}
                    style={[styles.personilFieldCard, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                  >
                    <View
                      style={[
                        styles.personilInitialBox,
                        { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                      ]}
                    >
                      <Text style={[styles.personilInitialText, { color: colors.accentFg }]}>{initial}</Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.personilName, { color: colors.textDark }]}>
                        {p.name || "-"}
                      </Text>
                      <Text style={[styles.personilNip, { color: colors.textMuted }]} numberOfLines={1}>
                        {nipLabel}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>

        {/* Card 3: Rincian Penugasan & Dokumen + Action Bar at Bottom */}
        <View style={[styles.tabPanel, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
          <View style={styles.panelHeader}>
            <Text style={[styles.panelTitle, { color: colors.textDark }]}>Rincian Penugasan & Dokumen</Text>
          </View>

          <View style={styles.infoList}>
            {infoRows.map((row, idx) => (
              <View
                key={row.label}
                style={[
                  styles.infoRow,
                  idx < infoRows.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.glassBorder },
                ]}
              >
                <View style={[styles.infoIconBox, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}>
                  <Ionicons name={row.icon} size={16} color={colors.accentFg} />
                </View>
                <View style={styles.infoBody}>
                  <Text style={[styles.infoLabel, { color: colors.textMuted }]}>{row.label}</Text>
                  <Text style={[row.muted ? styles.infoMutedItalic : styles.infoValue, { color: row.muted ? colors.textMuted : colors.textDark }]}>
                    {row.value}
                  </Text>
                </View>
              </View>
            ))}
          </View>

          <View style={[styles.adminActionsBar, { borderTopColor: colors.glassBorder }]}>
            <View style={styles.adminActionsRow}>
              <TouchableOpacity
                testID="st-detail-primary-btn"
                style={[styles.adminActionBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
                onPress={() => openInBuilder(selectedSt, primaryAction.readOnly)}
                activeOpacity={0.75}
              >
                <Ionicons name={primaryAction.icon} size={16} color={colors.accentFg} />
                <Text style={[styles.adminActionText, { color: colors.accentFg }]} numberOfLines={1}>
                  {primaryAction.label}
                </Text>
              </TouchableOpacity>

              {!isDetailPublished && (
                <TouchableOpacity
                  testID="st-detail-reject-btn"
                  style={[styles.adminActionBtn, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}
                  onPress={confirmReject}
                  activeOpacity={0.75}
                >
                  <Ionicons name="close-circle-outline" size={16} color={colors.dangerFg} />
                  <Text style={[styles.adminActionText, { color: colors.dangerFg }]} numberOfLines={1}>
                    Tolak
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.adminActionsRow}>
              {hasAttachment && (
                <>
                  <TouchableOpacity
                    testID="st-detail-download-btn"
                    style={[styles.adminActionBtn, { backgroundColor: colors.infoBg, borderColor: colors.infoBorder }]}
                    onPress={handleDownloadDoc}
                    disabled={isDownloadingDoc}
                    activeOpacity={0.75}
                  >
                    {isDownloadingDoc ? (
                      <ActivityIndicator size="small" color={colors.infoFg} />
                    ) : (
                      <>
                        <Ionicons name="cloud-download-outline" size={16} color={colors.infoFg} />
                        <Text style={[styles.adminActionText, { color: colors.infoFg }]} numberOfLines={1}>
                          Unduh
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    testID="st-detail-view-doc-btn"
                    style={[styles.adminActionBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
                    onPress={handleViewDoc}
                    activeOpacity={0.75}
                  >
                    <Ionicons name="eye-outline" size={16} color={colors.accentFg} />
                    <Text style={[styles.adminActionText, { color: colors.accentFg }]} numberOfLines={1}>
                      Lihat
                    </Text>
                  </TouchableOpacity>
                </>
              )}

              <TouchableOpacity
                testID="st-detail-archive-btn"
                style={[styles.adminActionBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                onPress={confirmArchive}
                activeOpacity={0.75}
              >
                <Ionicons name="archive-outline" size={16} color={colors.textSecondary} />
                <Text style={[styles.adminActionText, { color: colors.textSecondary }]} numberOfLines={1}>
                  Arsipkan
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
    );
  };

  const scrollBody = (
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            maxWidth: selectedSt ? 680 : r.size.maxContentWidth,
            paddingTop: selectedSt ? 16 : 10,
            width: "100%",
            alignSelf: "center",
            paddingBottom: embedded ? bottomInset : 40,
          },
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
                            <Text style={[styles.metaItemText, { color: colors.textMuted }]}>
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
          renderDetailContent()
        )}
      </ScrollView>
  );

  const docPreviewModalNode = (
    <Modal
      visible={docPreviewModal.visible}
      transparent
      animationType="slide"
      onRequestClose={closeDocPreviewModal}
    >
      <View style={styles.docModalOverlay}>
        <View style={[styles.docModalSheet, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
          <View style={[styles.docModalHeader, { borderBottomColor: colors.glassBorder }]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.docModalTitle, { color: colors.textDark }]} numberOfLines={1}>
                Dokumen Dasar Surat
              </Text>
              {docPreviewModal.fileName ? (
                <Text style={[styles.docModalSubtitle, { color: colors.textMuted }]} numberOfLines={1}>
                  {docPreviewModal.fileName}
                </Text>
              ) : null}
            </View>
            <TouchableOpacity
              testID="st-detail-doc-modal-close"
              onPress={closeDocPreviewModal}
              accessibilityLabel="Tutup pratinjau dokumen"
              style={[styles.docModalCloseBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
            >
              <Ionicons name="close" size={r.size.iconMd} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <View style={[styles.docModalBody, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}>
            {docPreviewModal.loading ? (
              <View style={styles.docModalCenter}>
                <ActivityIndicator size="large" color={colors.accentFg} />
                <Text style={[styles.docModalStateText, { color: colors.textMuted }]}>Memuat dokumen pendukung...</Text>
              </View>
            ) : docPreviewModal.error ? (
              <View style={styles.docModalCenter}>
                <Ionicons name="document-outline" size={36} color={colors.warningFg} />
                <Text style={[styles.docModalStateTitle, { color: colors.textDark }]}>Dokumen Tidak Dapat Dimuat</Text>
                <Text style={[styles.docModalStateText, { color: colors.textMuted }]}>{docPreviewModal.error}</Text>
              </View>
            ) : docPreviewModal.mimeType.includes("image") && docPreviewModal.dataUrl ? (
              <Image source={{ uri: docPreviewModal.dataUrl }} style={styles.docModalImage} resizeMode="contain" />
            ) : Platform.OS === "web" && docPreviewModal.blobUrl ? (
              React.createElement("iframe", {
                src: docPreviewModal.blobUrl,
                title: docPreviewModal.fileName || "Dokumen Dasar Surat",
                style: { width: "100%", height: "100%", border: "none", borderRadius: 10 },
              })
            ) : (
              <View style={styles.docModalCenter}>
                <Ionicons name="document-text-outline" size={38} color={colors.accentFg} />
                <Text style={[styles.docModalStateTitle, { color: colors.textDark }]}>Dokumen PDF Siap Dibuka</Text>
                <Text style={[styles.docModalStateText, { color: colors.textMuted }]}>
                  Ketuk tombol di bawah untuk membuka atau mengunduh dokumen pendukung.
                </Text>
                <TouchableOpacity
                  style={[styles.docModalActionBtn, { backgroundColor: colors.accentSolid }]}
                  onPress={handleOpenDocNative}
                  activeOpacity={0.8}
                >
                  <Ionicons name="open-outline" size={16} color={colors.accentOnSolid} />
                  <Text style={[styles.docModalActionText, { color: colors.accentOnSolid }]}>Buka Berkas PDF</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );

  if (embedded) {
    return (
      <View style={styles.container}>
        {scrollBody}
        {docPreviewModalNode}
      </View>
    );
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
      floatingHeader={selectedSt ? undefined : floatingTitleCard}
      onBackPress={handleGoBack}
    >
      {scrollBody}
      {docPreviewModalNode}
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
  detailStack: {
    gap: 14,
  },
  cockpitCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
  },
  docHeaderTopRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  docTitleText: {
    flex: 1,
    fontSize: 16,
    fontWeight: "800",
    lineHeight: 22,
    letterSpacing: -0.2,
  },
  docHeaderMetaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    paddingTop: 12,
    marginTop: 12,
    borderTopWidth: 1,
  },
  pillBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  pillBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    includeFontPadding: false,
  },
  nipChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
    maxWidth: "100%",
  },
  nipChipText: {
    fontSize: 12,
    fontWeight: "700",
    flexShrink: 1,
  },
  tabPanel: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
  },
  panelHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 12,
  },
  panelTitle: {
    fontSize: 15,
    fontWeight: "800",
    letterSpacing: -0.2,
  },
  fieldStack: {
    gap: 8,
  },
  personilFieldCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  personilInitialBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  personilInitialText: {
    fontSize: 14,
    fontWeight: "800",
  },
  personilName: {
    fontSize: 13,
    fontWeight: "700",
  },
  personilNip: {
    fontSize: 11.5,
    marginTop: 1,
  },
  infoList: {
    gap: 0,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 11,
  },
  infoIconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  infoBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  infoLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  infoValue: {
    fontSize: 13.5,
    fontWeight: "600",
    lineHeight: 19,
  },
  infoMutedItalic: {
    fontSize: 13,
    fontStyle: "italic",
    lineHeight: 18,
  },
  adminActionsBar: {
    flexDirection: "column",
    gap: 8,
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
  },
  adminActionsRow: {
    flexDirection: "row",
    gap: 8,
  },
  adminActionBtn: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 10,
    minHeight: 40,
  },
  adminActionText: {
    fontSize: 12.5,
    fontWeight: "700",
    flexShrink: 1,
  },
  docModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "flex-end",
  },
  docModalSheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 20,
    height: "84%",
  },
  docModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingBottom: 12,
    marginBottom: 12,
    borderBottomWidth: 1,
  },
  docModalTitle: {
    fontSize: 15,
    fontWeight: "800",
  },
  docModalSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  docModalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  docModalBody: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    overflow: "hidden",
    padding: 8,
  },
  docModalCenter: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
    gap: 8,
  },
  docModalStateTitle: {
    fontSize: 15,
    fontWeight: "800",
    textAlign: "center",
  },
  docModalStateText: {
    fontSize: 12.5,
    textAlign: "center",
    lineHeight: 18,
  },
  docModalImage: {
    width: "100%",
    height: "100%",
  },
  docModalActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 11,
    marginTop: 6,
  },
  docModalActionText: {
    fontSize: 13,
    fontWeight: "700",
  },
});
