import React, { useState, useCallback, useEffect } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  RefreshControl,
  ActivityIndicator,
  BackHandler,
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
} from "../dashboard/portalHelpers";

import { ConfirmModal } from "../../components/ui/ConfirmModal";
import { NotificationModal } from "../../components/ui/NotificationModal";
import { apiClient } from "../../lib/api/client";
import { useForegroundRefresh } from "../../hooks/useForegroundRefresh";
import { useReverbRefresh } from "../../hooks/useReverbRefresh";
import { downloadAssignmentFile } from "@/lib/files/download";
import { shareFile } from "@/lib/files/share";

function cleanMaksudTujuan(text?: string | null): string {
  if (!text) return "";
  let clean = text.split("\n")[0].trim();
  const parts = clean.split(/(?=Membuat laporan|Segala biaya)/i);
  if (parts.length > 0) {
    clean = parts[0].trim();
  }
  clean = clean.replace(/[,;]?\s*selama\s+.*$/i, "").trim().replace(/;$/, "").trim();
  return clean || text;
}

interface RiwayatSuratTugasScreenProps {
  navigation?: any;
  onBack?: () => void;
  onNavigateToModule?: (moduleKey: string) => void;
  embedded?: boolean;
  refreshRef?: React.MutableRefObject<(() => void) | null>;
  onCountChange?: (count: number) => void;
}

interface SuratTugasItem {
  id: string;
  nomor_surat?: string;
  maksud_tujuan: string;
  tempat_tujuan: string;
  tanggal_mulai: string;
  tanggal_selesai: string;
  status: string;
  file_surat_path?: string | null;
  employees?: { id: string; nama_lengkap?: string; name?: string; nip: string; peran?: string }[];
  rawItem?: any;
}

export const RiwayatSuratTugasScreen: React.FC<RiwayatSuratTugasScreenProps> = ({
  navigation,
  onBack,
  onNavigateToModule,
  embedded = false,
  refreshRef,
  onCountChange,
}) => {
  const { colors, r, shadowXs, bottomInset } = useKepegawaianTheme();

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedStatus, setSelectedStatus] = useState<string>("");
  const [isTrashMode, setIsTrashMode] = useState<boolean>(false);
  const [stList, setStList] = useState<SuratTugasItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

  // Custom Modal States
  const [confirmModal, setConfirmModal] = useState<{
    visible: boolean;
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    iconName?: keyof typeof Ionicons.glyphMap;
    variant?: "danger" | "warning" | "info";
    onConfirm: () => void;
  }>({
    visible: false,
    title: "",
    message: "",
    onConfirm: () => {},
  });

  const [notifModal, setNotifModal] = useState<{
    visible: boolean;
    title: string;
    message: string;
    variant?: "danger" | "warning" | "success" | "info";
    buttonText?: string;
  }>({
    visible: false,
    title: "",
    message: "",
    variant: "info",
  });

  const fetchHistory = useCallback(async (silent = false) => {
    try {
      if (!silent) {
        setIsLoading(true);
      }
      const params = new URLSearchParams();
      if (selectedStatus) params.append("status", selectedStatus);
      if (isTrashMode) params.append("trashed", "true");
      params.append("per_page", "50");

      const res = await apiClient.get(`/surat-tugas?${params.toString()}`);
      const rawData = res.data?.data || res.data || [];
      const listArray = Array.isArray(rawData) ? rawData : [];

      const formatted: SuratTugasItem[] = listArray.map((item: any) => ({
        id: String(item.id),
        nomor_surat: item.nomor_surat || undefined,
        maksud_tujuan: cleanMaksudTujuan(item.maksud_tujuan || item.title || "Melaksanakan Perjalanan Dinas"),
        tempat_tujuan: item.tempat_tujuan || item.location || "Balai KSDA Kaltim",
        tanggal_mulai: item.tanggal_mulai || item.created_at || new Date().toISOString(),
        tanggal_selesai: item.tanggal_selesai || item.tanggal_mulai || new Date().toISOString(),
        status: String(item.status || "draft").toLowerCase(),
        file_surat_path: item.file_surat_path || null,
        employees: Array.isArray(item.employees)
          ? item.employees.map((e: any) => ({
              id: String(e.id),
              nama_lengkap: e.nama_lengkap || e.name || "Pegawai",
              nip: e.nip || "-",
              peran: e.pivot?.peran || e.peran || undefined,
            }))
          : [],
        rawItem: item,
      }));

      setLoadError(null);
      setStList(formatted);
    } catch {
      if (!silent) {
        setLoadError("Gagal memuat riwayat surat tugas. Tarik ke bawah untuk mencoba lagi.");
      }
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [selectedStatus, isTrashMode]);

  useFocusEffect(
    useCallback(() => {
      fetchHistory(false);
    }, [fetchHistory])
  );

  const silentRefresh = useCallback(() => {
    void fetchHistory(true);
  }, [fetchHistory]);

  useForegroundRefresh(silentRefresh);
  useReverbRefresh(["admin:surat_tugas"], silentRefresh);

  useFocusEffect(
    useCallback(() => {
      if (embedded) return;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        navigation?.navigate("SuratTugas");
        return true;
      });
      return () => subscription.remove();
    }, [embedded, navigation])
  );

  const handleRefresh = useCallback(() => {
    setIsRefreshing(true);
    fetchHistory();
  }, [fetchHistory]);

  useEffect(() => {
    if (!refreshRef) return;
    refreshRef.current = handleRefresh;
    return () => {
      refreshRef.current = null;
    };
  }, [refreshRef, handleRefresh]);

  useEffect(() => {
    onCountChange?.(stList.length);
  }, [stList.length, onCountChange]);

  const handleSoftDelete = (item: SuratTugasItem) => {
    const titleSnippet = item.maksud_tujuan.length > 45 ? `${item.maksud_tujuan.substring(0, 45)}...` : item.maksud_tujuan;
    setConfirmModal({
      visible: true,
      title: "Konfirmasi Hapus",
      message: `Apakah Anda yakin ingin memindahkan Surat Tugas "${item.nomor_surat || titleSnippet}" ke Sampah?`,
      confirmText: "Hapus ke Sampah",
      cancelText: "Batal",
      iconName: "trash-outline",
      variant: "danger",
      onConfirm: async () => {
        setConfirmModal((prev) => ({ ...prev, visible: false }));
        try {
          setActionLoadingId(item.id);
          await apiClient.delete(`/surat-tugas/${item.id}`);
          setNotifModal({
            visible: true,
            title: "Berhasil Dihapus",
            message: "Surat Tugas telah berhasil dipindahkan ke Sampah.",
            variant: "success",
          });
          fetchHistory();
        } catch (err: any) {
          setNotifModal({
            visible: true,
            title: "Gagal Hapus",
            message: err?.response?.data?.message || "Gagal memindahkan Surat Tugas ke Sampah.",
            variant: "danger",
          });
        } finally {
          setActionLoadingId(null);
        }
      },
    });
  };

  const handleRestore = (item: SuratTugasItem) => {
    const titleSnippet = item.maksud_tujuan.length > 45 ? `${item.maksud_tujuan.substring(0, 45)}...` : item.maksud_tujuan;
    setConfirmModal({
      visible: true,
      title: "Konfirmasi Pulihkan",
      message: `Apakah Anda yakin ingin memulihkan Surat Tugas "${item.nomor_surat || titleSnippet}" dari Sampah?`,
      confirmText: "Pulihkan Surat",
      cancelText: "Batal",
      iconName: "refresh-outline",
      variant: "info",
      onConfirm: async () => {
        setConfirmModal((prev) => ({ ...prev, visible: false }));
        try {
          setActionLoadingId(item.id);
          await apiClient.post(`/surat-tugas/${item.id}/restore`);
          setNotifModal({
            visible: true,
            title: "Berhasil Dipulihkan",
            message: "Surat Tugas telah berhasil dipulihkan dari Sampah.",
            variant: "success",
          });
          fetchHistory();
        } catch (err: any) {
          setNotifModal({
            visible: true,
            title: "Gagal Pulihkan",
            message: err?.response?.data?.message || "Gagal memulihkan Surat Tugas.",
            variant: "danger",
          });
        } finally {
          setActionLoadingId(null);
        }
      },
    });
  };

  const handleApproveDirect = (item: SuratTugasItem) => {
    const titleSnippet = item.maksud_tujuan.length > 45 ? `${item.maksud_tujuan.substring(0, 45)}...` : item.maksud_tujuan;
    setConfirmModal({
      visible: true,
      title: "Konfirmasi Terbitkan",
      message: `Apakah Anda yakin ingin menerbitkan Surat Tugas "${item.nomor_surat || titleSnippet}"?`,
      confirmText: "Terbitkan Sekarang",
      cancelText: "Batal",
      iconName: "checkmark-circle-outline",
      variant: "info",
      onConfirm: async () => {
        setConfirmModal((prev) => ({ ...prev, visible: false }));
        try {
          setActionLoadingId(item.id);
          await apiClient.put(`/surat-tugas/${item.id}/approve`, { status: "approved" });
          setNotifModal({
            visible: true,
            title: "Surat Tugas Diterbitkan",
            message: "Surat Tugas telah berhasil diterbitkan!",
            variant: "success",
          });
          fetchHistory();
        } catch (err: any) {
          setNotifModal({
            visible: true,
            title: "Gagal Menerbitkan",
            message: err?.response?.data?.message || "Gagal menerbitkan Surat Tugas.",
            variant: "danger",
          });
        } finally {
          setActionLoadingId(null);
        }
      },
    });
  };

  const handleDownloadDoc = async (item: SuratTugasItem) => {
    if (!item.file_surat_path) return;
    try {
      setActionLoadingId(item.id);
      const filename = item.nomor_surat ? `ST-${item.nomor_surat.replace(/\//g, "_")}.pdf` : `Surat-Tugas-${item.id}.pdf`;
      const res = await downloadAssignmentFile({ assignmentId: item.id, mode: "management", filename });
      await shareFile({ localUri: res.localUri, sessionVersion: res.sessionVersion, dialogTitle: "Bagikan Surat Tugas PDF", mimeType: "application/pdf" });
    } catch (err: any) {
      setNotifModal({
        visible: true,
        title: "Gagal Unduh Berkas",
        message: err?.message || "Terjadi kesalahan saat mengunduh PDF.",
        variant: "danger",
      });
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleEdit = (item: SuratTugasItem) => {
    const editPayload = item.rawItem || {
      id: item.id,
      maksud_tujuan: item.maksud_tujuan,
      tempat_tujuan: item.tempat_tujuan,
      tanggal_mulai: item.tanggal_mulai,
      tanggal_selesai: item.tanggal_selesai,
      status: item.status,
      nomor_surat: item.nomor_surat,
    };

    if (navigation && typeof navigation.navigate === "function") {
      navigation.navigate("BuatSuratTugas", { editId: item.id, editData: editPayload });
    } else if (onNavigateToModule) {
      onNavigateToModule("buat-surat-tugas");
    }
  };

  const filteredList = stList.filter((item) => {
    const q = searchQuery.toLowerCase();
    const matchSearch =
      item.maksud_tujuan.toLowerCase().includes(q) ||
      item.tempat_tujuan.toLowerCase().includes(q) ||
      (item.nomor_surat && item.nomor_surat.toLowerCase().includes(q)) ||
      item.employees?.some((e) => (e.nama_lengkap || "").toLowerCase().includes(q) || e.nip.includes(q));

    return matchSearch;
  });

  const statusOptions = [
    { key: "", label: "Semua" },
    { key: "draft", label: "Draft" },
    { key: "pending", label: "Pending" },
    { key: "approved", label: "Diterbitkan" },
    { key: "rejected", label: "Ditolak" },
    { key: "completed", label: "Selesai" },
  ];

  const scrollBody = (
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { maxWidth: r.size.maxContentWidth, width: "100%", alignSelf: "center", paddingBottom: embedded ? bottomInset : 40 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor={colors.accentFg}
            colors={[colors.accentSolid]}
          />
        }
      >
        {/* Clean Cuti-Style Toolbar */}
        <View style={styles.toolbarWrap}>
          <View style={[styles.searchRow, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
            <Ionicons name="search-outline" size={17} color={colors.textMuted} style={{ marginRight: 8 }} />
            <TextInput
              style={[styles.searchInput, { color: colors.textDark }]}
              placeholder="Cari nomor, maksud kegiatan, lokasi, pegawai..."
              placeholderTextColor={colors.textMuted}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery ? (
              <TouchableOpacity onPress={() => setSearchQuery("")}>
                <Ionicons name="close-circle" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>

          <View style={styles.archiveToggleRow}>
            <TouchableOpacity
              onPress={() => setIsTrashMode(false)}
              style={[
                styles.archiveChip,
                {
                  backgroundColor: !isTrashMode ? colors.accentSoft : colors.cardBg,
                  borderColor: !isTrashMode ? colors.accentSoftBorder : colors.glassBorder,
                },
                shadowXs,
              ]}
              activeOpacity={0.8}
            >
              <Ionicons name="folder-open-outline" size={14} color={!isTrashMode ? colors.accentFg : colors.textMuted} />
              <Text style={[styles.archiveChipText, { color: !isTrashMode ? colors.accentFg : colors.textMuted }]}>
                Daftar Riwayat
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setIsTrashMode(true)}
              style={[
                styles.archiveChip,
                {
                  backgroundColor: isTrashMode ? colors.dangerBg : colors.cardBg,
                  borderColor: isTrashMode ? colors.dangerBorder : colors.glassBorder,
                },
                shadowXs,
              ]}
              activeOpacity={0.8}
            >
              <Ionicons name={isTrashMode ? "trash" : "trash-outline"} size={14} color={isTrashMode ? colors.dangerFg : colors.textMuted} />
              <Text style={[styles.archiveChipText, { color: isTrashMode ? colors.dangerFg : colors.textMuted }]}>
                Sampah ST
              </Text>
            </TouchableOpacity>
          </View>

          {/* Status Chips */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={styles.chipContainer}>
            {statusOptions.map((opt) => {
              const isSelected = selectedStatus === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  onPress={() => setSelectedStatus(opt.key)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: isSelected ? colors.accentSolid : colors.cardBg,
                      borderColor: isSelected ? colors.accentSolid : colors.glassBorder,
                    },
                    !isSelected && shadowXs,
                  ]}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.chipText, { color: isSelected ? colors.accentOnSolid : colors.textSecondary }]}>
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {loadError ? (
          <GlassCard style={[styles.errorBanner, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}>
            <Text style={[styles.errorText, { color: colors.dangerFg }]}>{loadError}</Text>
          </GlassCard>
        ) : null}

        {/* List Content */}
        {isLoading ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={colors.accentFg} />
            <Text style={[styles.loadingText, { color: colors.textMuted }]}>Memuat riwayat surat tugas...</Text>
          </View>
        ) : filteredList.length === 0 ? (
          <GlassCard style={[styles.emptyBox, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
            <Ionicons name={isTrashMode ? "trash-bin-outline" : "document-text-outline"} size={44} color={colors.textMuted} />
            <Text style={[styles.emptyTitle, { color: colors.textDark }]}>
              {isTrashMode ? "Sampah Kosong" : "Belum Ada Surat Tugas"}
            </Text>
            <Text style={[styles.emptySub, { color: colors.textMuted }]}>
              {isTrashMode ? "Tidak ada berkas surat tugas di tempat sampah." : "Belum ada riwayat surat tugas yang diterbitkan."}
            </Text>
          </GlassCard>
        ) : (
          filteredList.map((item) => {
            const rawTarget = item.rawItem || item;
            const stMeta = getPortalStStatusMeta(rawTarget, colors);
            const isRunning = stMeta.kind === "running";
            const iconColor = isRunning ? colors.accentFg : colors.textMuted;
            const displayTitle =
              extractSuratTugasDalamRangka(
                rawTarget?.maksud_tujuan || rawTarget?.kegiatan || item.maksud_tujuan,
                item.tempat_tujuan
              ) || item.maksud_tujuan;
            const displayPeriode = `${formatDateIndo(item.tanggal_mulai)} – ${formatDateIndo(item.tanggal_selesai || item.tanggal_mulai)}`;
            const displayDana = formatSumberDanaLabel(rawTarget);
            const personilNames = item.employees
              ?.map((e) => e.nama_lengkap || e.name || "")
              .filter(Boolean)
              .join(", ");
            const isProcessingThis = actionLoadingId === item.id;

            return (
              <GlassCard
                key={item.id}
                style={[
                  styles.card,
                  {
                    backgroundColor: colors.cardBg,
                    borderColor: isRunning ? colors.accentSoftBorder : colors.glassBorder,
                  },
                  shadowXs,
                ]}
              >
                {/* Header Row: Title Top-Left & Portal Status Badge Top-Right */}
                <View style={styles.cardHeader}>
                  <Text style={[styles.titleText, { color: colors.textDark }]} numberOfLines={2}>
                    {displayTitle}
                  </Text>
                  <View
                    style={[
                      styles.statusBadge,
                      { backgroundColor: stMeta.tone.bg, borderColor: stMeta.tone.border },
                    ]}
                  >
                    <Text style={[styles.statusText, { color: stMeta.tone.fg }]}>{stMeta.label}</Text>
                  </View>
                </View>

                {/* Portal-Style Meta Stack */}
                <View style={styles.metaStack}>
                  <View style={styles.metaRow}>
                    <Ionicons name="calendar-outline" size={r.size.iconSm} color={iconColor} />
                    <Text style={[styles.metaText, { color: colors.textMuted }]} numberOfLines={1}>
                      {displayPeriode}
                    </Text>
                  </View>
                  <View style={styles.metaRow}>
                    <Ionicons name="location-outline" size={r.size.iconSm} color={iconColor} />
                    <Text style={[styles.metaText, { color: colors.textMuted }]} numberOfLines={1}>
                      {item.tempat_tujuan}
                    </Text>
                  </View>
                  {Boolean(displayDana) && (
                    <View style={styles.metaRow}>
                      <Ionicons name="wallet-outline" size={r.size.iconSm} color={iconColor} />
                      <Text style={[styles.metaText, { color: colors.textMuted }]} numberOfLines={1}>
                        {displayDana}
                      </Text>
                    </View>
                  )}
                  {Boolean(personilNames) && (
                    <View style={styles.metaRow}>
                      <Ionicons name="people-outline" size={r.size.iconSm} color={iconColor} />
                      <Text style={[styles.metaText, { color: colors.textMuted }]} numberOfLines={1}>
                        {personilNames}
                      </Text>
                    </View>
                  )}
                </View>

                {/* Bottom Divider + Nomor Surat + Actions */}
                <View style={[styles.footerWrap, { borderTopColor: colors.glassBorder }]}>
                  <Text style={[styles.nomorSuratText, { color: colors.textMuted }]} numberOfLines={1}>
                    {item.nomor_surat || "Belum bernomor"}
                  </Text>

                  <View style={styles.actionRow}>
                  {isTrashMode ? (
                    <TouchableOpacity
                      style={[styles.btnAction, { backgroundColor: colors.successBg, borderColor: colors.successBorder }]}
                      onPress={() => handleRestore(item)}
                      disabled={isProcessingThis}
                    >
                      <Ionicons name="refresh-outline" size={15} color={colors.successFg} style={{ marginRight: 4 }} />
                      <Text style={[styles.btnActionText, { color: colors.successFg }]}>Pulihkan</Text>
                    </TouchableOpacity>
                  ) : (
                    <>
                      <TouchableOpacity
                        style={[styles.btnAction, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
                        onPress={() => handleEdit(item)}
                        disabled={isProcessingThis}
                      >
                        <Ionicons name="create-outline" size={15} color={colors.accentFg} style={{ marginRight: 4 }} />
                        <Text style={[styles.btnActionText, { color: colors.accentFg }]}>Edit</Text>
                      </TouchableOpacity>

                      {item.file_surat_path ? (
                        <TouchableOpacity
                          style={[styles.btnAction, { backgroundColor: colors.infoBg, borderColor: colors.infoBorder }]}
                          onPress={() => handleDownloadDoc(item)}
                          disabled={isProcessingThis}
                        >
                          <Ionicons name="cloud-download-outline" size={15} color={colors.infoFg} style={{ marginRight: 4 }} />
                          <Text style={[styles.btnActionText, { color: colors.infoFg }]}>PDF</Text>
                        </TouchableOpacity>
                      ) : null}

                      {item.status === "pending" ? (
                        <TouchableOpacity
                          style={[styles.btnAction, { backgroundColor: colors.successBg, borderColor: colors.successBorder }]}
                          onPress={() => handleApproveDirect(item)}
                          disabled={isProcessingThis}
                        >
                          <Ionicons name="checkmark-circle-outline" size={15} color={colors.successFg} style={{ marginRight: 4 }} />
                          <Text style={[styles.btnActionText, { color: colors.successFg }]}>Terbitkan</Text>
                        </TouchableOpacity>
                      ) : null}

                      <TouchableOpacity
                        style={[styles.btnAction, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}
                        onPress={() => handleSoftDelete(item)}
                        disabled={isProcessingThis}
                      >
                        <Ionicons name="trash-outline" size={15} color={colors.dangerFg} style={{ marginRight: 4 }} />
                        <Text style={[styles.btnActionText, { color: colors.dangerFg }]}>Hapus</Text>
                      </TouchableOpacity>
                    </>
                  )}
                  </View>
                </View>
              </GlassCard>
            );
          })
        )}
      </ScrollView>
  );

  const modals = (
    <>
      {/* Custom Confirmation Modal */}
      <ConfirmModal
        visible={confirmModal.visible}
        title={confirmModal.title}
        message={confirmModal.message}
        confirmText={confirmModal.confirmText}
        cancelText={confirmModal.cancelText}
        iconName={confirmModal.iconName}
        variant={confirmModal.variant}
        onConfirm={confirmModal.onConfirm}
        onCancel={() => setConfirmModal((prev) => ({ ...prev, visible: false }))}
      />

      {/* Custom Notification Modal */}
      <NotificationModal
        visible={notifModal.visible}
        title={notifModal.title}
        message={notifModal.message}
        variant={notifModal.variant}
        buttonText={notifModal.buttonText || "Saya Mengerti"}
        onClose={() => setNotifModal((prev) => ({ ...prev, visible: false }))}
      />
    </>
  );

  if (embedded) {
    return (
      <View style={styles.container}>
        {scrollBody}
        {modals}
      </View>
    );
  }

  const floatingTitleCard = (
    <View
      testID="riwayat-st-title-card"
      style={[
        styles.titleCard,
        { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
        shadowXs,
      ]}
    >
      <View style={styles.titleCardTextWrap}>
        <Text style={[styles.pageTitle, { color: colors.textDark, fontSize: r.type.xl }]} numberOfLines={1}>
          {isTrashMode ? "Sampah Surat Tugas" : "Riwayat Surat Tugas"}
        </Text>
        <Text style={[styles.pageSubtitle, { color: colors.textMuted }]} numberOfLines={1}>
          Total {stList.length} Penugasan Dinas
        </Text>
      </View>
      <View style={styles.titleActionsRow}>
        <TouchableOpacity
          testID="riwayat-st-create-btn"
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
          testID="riwayat-st-refresh-btn"
          style={[
            styles.refreshBtn,
            { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
          ]}
          onPress={handleRefresh}
          hitSlop={4}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Muat ulang riwayat surat tugas"
        >
          <Ionicons name="refresh" size={18} color={colors.accentFg} />
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <KepegawaianShell
      title={isTrashMode ? "Sampah Surat Tugas" : "Riwayat Surat Tugas"}
      floatingHeader={floatingTitleCard}
      onBackPress={() => {
        if (onBack) onBack();
        else if (navigation) navigation.navigate("SuratTugas");
      }}
    >
      {scrollBody}
      {modals}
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
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 100,
  },
  toolbarWrap: {
    marginBottom: 12,
  },
  searchRow: {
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
  archiveToggleRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 10,
  },
  archiveChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  archiveChipText: {
    fontSize: 11.5,
    fontWeight: "700",
  },
  chipScroll: {
    marginTop: 10,
  },
  chipContainer: {
    flexDirection: "row",
    gap: 6,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 11.5,
    fontWeight: "700",
  },
  errorBanner: {
    padding: 12,
    borderRadius: RADIUS.input,
    borderWidth: 1,
    marginBottom: 12,
  },
  errorText: {
    fontSize: 12,
    fontWeight: "700",
  },
  loadingBox: {
    paddingVertical: 40,
    alignItems: "center",
  },
  loadingText: {
    marginTop: 10,
    fontSize: 13,
  },
  emptyBox: {
    padding: 30,
    alignItems: "center",
    borderRadius: 18,
    borderWidth: 1,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "800",
    marginTop: 12,
  },
  emptySub: {
    fontSize: 12,
    marginTop: 4,
    textAlign: "center",
  },
  card: {
    padding: 16,
    marginBottom: 12,
    borderRadius: 18,
    borderWidth: 1,
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 10,
    marginBottom: 10,
  },
  statusBadge: {
    flexShrink: 0,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusText: {
    fontSize: 11,
    fontWeight: "700",
  },
  nomorSuratText: {
    fontSize: 12,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
    marginBottom: 10,
  },
  titleText: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    fontWeight: "700",
    lineHeight: 20,
    marginBottom: 0,
  },
  metaStack: {
    gap: 6,
    marginBottom: 12,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  metaText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  footerWrap: {
    borderTopWidth: 1,
    paddingTop: 10,
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  btnAction: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.input,
    borderWidth: 1,
  },
  btnActionText: {
    fontSize: 11,
    fontWeight: "700",
  },
});
