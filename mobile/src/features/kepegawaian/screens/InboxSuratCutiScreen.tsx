import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Modal,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { NavigationContext, NavigationRouteContext, useFocusEffect } from "@react-navigation/native";
import { apiClient } from "@/lib/api/client";
import { useForegroundRefresh } from "@/hooks/useForegroundRefresh";
import { useReverbRefresh } from "@/hooks/useReverbRefresh";
import {
  FormulirCutiPrintModal,
  LeaveRequestPrintData,
} from "@/components/FormulirCutiPrintModal";
import { EditCutiModal } from "../components/EditCutiModal";
import { KepegawaianShell, useKepegawaianTheme } from "../KepegawaianShell";

interface ConfirmTarget {
  id: number | string;
  newStatus: "DISETUJUI" | "DITOLAK" | "PENGAJUAN";
  employeeName: string;
}

interface SummaryCounts {
  all: number;
  PENGAJUAN: number;
  DISETUJUI: number;
  DITOLAK: number;
}

export const InboxSuratCutiScreen: React.FC<{ onBack?: () => void }> = ({ onBack }) => {
  const nav = React.useContext(NavigationContext);
  const route = React.useContext(NavigationRouteContext);
  const { colors, r, shadowXs, bottomInset } = useKepegawaianTheme();
  const showBack = Boolean(onBack || route?.name === "InboxSuratCuti");
  const [requests, setRequests] = useState<LeaveRequestPrintData[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFilter, setSelectedFilter] = useState("Semua");
  const [processingId, setProcessingId] = useState<number | string | null>(null);

  // Pagination State
  const flatListRef = React.useRef<FlatList<LeaveRequestPrintData>>(null);
  const [page, setPage] = useState(1);
  const [lastPage, setLastPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [summaryCounts, setSummaryCounts] = useState<SummaryCounts>({
    all: 0,
    PENGAJUAN: 0,
    DISETUJUI: 0,
    DITOLAK: 0,
  });

  // Selected item for Formulir Cuti Modal preview
  const [previewItem, setPreviewItem] = useState<LeaveRequestPrintData | null>(null);
  const [previewVisible, setPreviewVisible] = useState(false);

  // Selected item for Edit Modal
  const [editItem, setEditItem] = useState<LeaveRequestPrintData | null>(null);
  const [editVisible, setEditVisible] = useState(false);

  // Custom Status Confirmation Dialog State
  const [confirmTarget, setConfirmTarget] = useState<ConfirmTarget | null>(null);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  const goToPage = useCallback((nextPage: number) => {
    setPage(nextPage);
    flatListRef.current?.scrollToOffset?.({ offset: 0, animated: true });
  }, []);

  const fetchLeaveRequests = useCallback(async () => {
    const statusParam =
      selectedFilter === "Pengajuan"
        ? "PENGAJUAN"
        : selectedFilter === "Disetujui"
        ? "DISETUJUI"
        : selectedFilter === "Ditolak"
        ? "DITOLAK"
        : undefined;
    try {
      const response = await apiClient.get("/kepegawaian/leave-requests", {
        params: {
          page,
          per_page: 10,
          search: searchQuery.trim() || undefined,
          ...(statusParam ? { status: statusParam } : {}),
        },
      });
      setLoadError(null);

      const payload = response.data;
      const meta = payload?.meta;
      const list = Array.isArray(payload?.data)
        ? payload.data
        : Array.isArray(payload)
        ? payload
        : [];
      const rawTotal = meta?.total ?? payload?.total ?? payload?.summary_counts?.all;
      const parsedTotal = rawTotal !== undefined && rawTotal !== null ? Number(rawTotal) : NaN;
      const nextTotal = Number.isFinite(parsedTotal) ? parsedTotal : list.length;
      const rawLastPage = meta?.last_page ?? payload?.last_page;
      const parsedLastPage =
        rawLastPage !== undefined && rawLastPage !== null ? Number(rawLastPage) : NaN;
      const nextLastPage = Math.max(
        1,
        Number.isFinite(parsedLastPage) && parsedLastPage > 0
          ? parsedLastPage
          : Math.ceil(nextTotal / 10) || 1
      );

      setRequests(list);
      setLastPage(nextLastPage);
      setTotal(nextTotal);
      const sc = payload?.summary_counts;
      if (sc && typeof sc === "object") {
        setSummaryCounts({
          all: Number(sc.all ?? nextTotal) || 0,
          PENGAJUAN: Number(sc.PENGAJUAN ?? 0) || 0,
          DISETUJUI: Number(sc.DISETUJUI ?? 0) || 0,
          DITOLAK: Number(sc.DITOLAK ?? 0) || 0,
        });
      } else {
        setSummaryCounts({
          all: nextTotal,
          PENGAJUAN: list.filter(
            (x: LeaveRequestPrintData) => (x.status || "PENGAJUAN").toUpperCase() === "PENGAJUAN"
          ).length,
          DISETUJUI: list.filter(
            (x: LeaveRequestPrintData) => (x.status || "").toUpperCase() === "DISETUJUI"
          ).length,
          DITOLAK: list.filter(
            (x: LeaveRequestPrintData) => (x.status || "").toUpperCase() === "DITOLAK"
          ).length,
        });
      }
      if (page > nextLastPage) {
        setPage(nextLastPage);
      }
    } catch {
      setLoadError("Gagal memuat daftar permohonan cuti.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [page, searchQuery, selectedFilter]);

  useFocusEffect(
    useCallback(() => {
      fetchLeaveRequests();
    }, [fetchLeaveRequests])
  );

  useForegroundRefresh(fetchLeaveRequests);
  useReverbRefresh(["admin:kepegawaian"], fetchLeaveRequests);


  const onRefresh = () => {
    setRefreshing(true);
    fetchLeaveRequests();
  };

  const openConfirmDialog = (id: number | string, newStatus: "DISETUJUI" | "DITOLAK" | "PENGAJUAN", employeeName: string) => {
    setConfirmTarget({ id, newStatus, employeeName });
    setConfirmVisible(true);
  };

  const handleExecuteStatusUpdate = async () => {
    if (!confirmTarget) return;
    const { id, newStatus } = confirmTarget;

    setIsUpdatingStatus(true);
    setProcessingId(id);
    try {
      await apiClient.put(`/kepegawaian/leave-requests/${id}/status`, {
        status: newStatus,
      });

      setConfirmVisible(false);
      setConfirmTarget(null);
      fetchLeaveRequests();
    } catch (err: any) {
      const msg = err.response?.data?.message || err.response?.data?.error || "Gagal memperbarui status pengajuan cuti.";
      Alert.alert("Gagal Memperbarui", msg);
    } finally {
      setIsUpdatingStatus(false);
      setProcessingId(null);
    }
  };

  const handleDeleteRequest = (id: number | string) => {
    Alert.alert(
      "Konfirmasi Hapus",
      "Apakah Anda yakin ingin menghapus permohonan cuti ini secara permanen?",
      [
        { text: "Batal", style: "cancel" },
        {
          text: "Ya, Hapus",
          style: "destructive",
          onPress: async () => {
            setProcessingId(id);
            try {
              await apiClient.delete(`/kepegawaian/leave-requests/${id}`);
              fetchLeaveRequests();
            } catch (err: any) {
              const msg = err.response?.data?.message || "Gagal menghapus pengajuan cuti.";
              Alert.alert("Gagal Hapus", msg);
            } finally {
              setProcessingId(null);
            }
          },
        },
      ]
    );
  };

  const openPreview = (item: LeaveRequestPrintData) => {
    setPreviewItem(item);
    setPreviewVisible(true);
  };

  const openEdit = (item: LeaveRequestPrintData) => {
    setEditItem(item);
    setEditVisible(true);
  };

  const filteredRequests = requests.filter((item) => {
    const status = (item.status || "PENGAJUAN").toUpperCase();
    if (selectedFilter === "Pengajuan") return status === "PENGAJUAN";
    if (selectedFilter === "Disetujui") return status === "DISETUJUI";
    if (selectedFilter === "Ditolak") return status === "DITOLAK";
    return true;
  });

  const renderItem = ({ item }: { item: LeaveRequestPrintData }) => {
    const status = (item.status || "PENGAJUAN").toUpperCase();
    const isSetuju = status === "DISETUJUI";
    const isTolak = status === "DITOLAK";
    const isPengajuan = status === "PENGAJUAN";
    const emp = item.employee || {};
    const empName = emp.nama_lengkap || "-";
    const empNip = emp.nip ? `NIP. ${emp.nip}` : "-";
    const nomorSuratIzin = (item.surat_keluar?.no_surat || item.nomor_pengajuan || "").trim();
    const isProcessing = processingId === item.id;

    const statusBadgeBg = isSetuju ? colors.successBg : isTolak ? colors.dangerBg : colors.warningBg;
    const statusBadgeFg = isSetuju ? colors.successFg : isTolak ? colors.dangerFg : colors.warningFg;
    const statusBadgeBorder = isSetuju ? colors.successBorder : isTolak ? colors.dangerBorder : colors.warningBorder;

    return (
      <View
        testID={item.id != null ? `inbox-cuti-card-${item.id}` : undefined}
        style={[styles.card, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
      >
        <View style={styles.cardHeaderRow}>
          <View style={[styles.badgeContainer, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}>
            <Text style={[styles.badgeJenisText, { color: colors.accentFg }]}>{item.jenis_cuti}</Text>
          </View>

          <View style={[styles.statusBadge, { backgroundColor: statusBadgeBg, borderColor: statusBadgeBorder }]}>
            <Text style={[styles.statusText, { color: statusBadgeFg }]}>{status}</Text>
          </View>
        </View>

        <Text style={[styles.empNameText, { color: colors.textDark }]}>{empName}</Text>
        <Text style={[styles.empNipText, { color: colors.textMuted }]}>{empNip}</Text>

        <View style={[styles.divider, { backgroundColor: colors.glassBorder }]} />

        <View style={styles.nomorRow}>
          <Ionicons
            name="document-text-outline"
            size={15}
            color={nomorSuratIzin ? colors.accentFg : colors.warningFg}
            style={styles.infoIcon}
          />
          <Text
            style={[
              styles.nomorText,
              { color: nomorSuratIzin ? colors.textDark : colors.warningFg },
            ]}
            numberOfLines={1}
          >
            {nomorSuratIzin || "Belum Ada Nomor Surat Izin"}
          </Text>
        </View>

        <View style={styles.dateRow}>
          <View style={styles.dateLeft}>
            <Ionicons name="calendar-outline" size={15} color={colors.textMuted} style={styles.infoIcon} />
            <Text style={[styles.dateText, { color: colors.textSecondary }]} numberOfLines={1}>
              {item.tanggal_mulai} s/d {item.tanggal_selesai}
            </Text>
          </View>
          <View style={[styles.durationBadge, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}>
            <Text style={[styles.durationBadgeText, { color: colors.accentFg }]}>
              {item.jumlah_hari} Hari Kerja
            </Text>
          </View>
        </View>

        <View style={styles.reasonRow}>
          <Ionicons name="chatbox-ellipses-outline" size={15} color={colors.textMuted} style={styles.reasonIcon} />
          <Text style={[styles.reasonText, { color: colors.textMuted }]} numberOfLines={2}>
            Alasan: <Text style={[styles.reasonValueText, { color: colors.textDark }]}>{item.alasan_cuti || "-"}</Text>
          </Text>
        </View>

        {/* Action Buttons Row (Form Cuti, Edit, Hapus) */}
        <View style={[styles.actionRow, { borderTopColor: colors.glassBorder }]}>
          <TouchableOpacity
            style={[styles.secondaryActionBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
            onPress={() => openPreview(item)}
            activeOpacity={0.8}
          >
            <Ionicons name="eye-outline" size={14} color={colors.accentFg} />
            <Text style={[styles.secondaryActionText, { color: colors.accentFg }]} numberOfLines={1}>Form Cuti</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.secondaryActionBtn, { backgroundColor: colors.warningBg, borderColor: colors.warningBorder }]}
            onPress={() => openEdit(item)}
            activeOpacity={0.8}
          >
            <Ionicons name="create-outline" size={14} color={colors.warningFg} />
            <Text style={[styles.secondaryActionText, { color: colors.warningFg }]} numberOfLines={1}>Edit</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.secondaryActionBtn, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}
            onPress={() => item.id && handleDeleteRequest(item.id)}
            disabled={isProcessing}
            activeOpacity={0.8}
          >
            <Ionicons name="trash-outline" size={14} color={colors.dangerFg} />
            <Text style={[styles.secondaryActionText, { color: colors.dangerFg }]} numberOfLines={1}>Hapus</Text>
          </TouchableOpacity>
        </View>

        {/* Admin Action Row (Setujui / Tolak / Kembalikan) */}
        <View style={styles.statusActionGroup}>
          {!isSetuju && (
            <TouchableOpacity
              style={[styles.approveBtn, { backgroundColor: colors.successFg }, isProcessing && styles.btnDisabled]}
              onPress={() => item.id && openConfirmDialog(item.id, "DISETUJUI", empName)}
              disabled={isProcessing}
              activeOpacity={0.8}
            >
              <Ionicons name="checkmark-circle-outline" size={15} color={colors.accentOnSolid} />
              <Text style={[styles.statusActionText, { color: colors.accentOnSolid }]} numberOfLines={1}>Setujui</Text>
            </TouchableOpacity>
          )}

          {!isTolak && (
            <TouchableOpacity
              style={[styles.rejectBtn, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }, isProcessing && styles.btnDisabled]}
              onPress={() => item.id && openConfirmDialog(item.id, "DITOLAK", empName)}
              disabled={isProcessing}
              activeOpacity={0.8}
            >
              <Ionicons name="close-circle-outline" size={15} color={colors.dangerFg} />
              <Text style={[styles.statusActionText, { color: colors.dangerFg }]} numberOfLines={1}>Tolak</Text>
            </TouchableOpacity>
          )}

          {!isPengajuan && (
            <TouchableOpacity
              style={[styles.resetBtn, { backgroundColor: colors.warningBg, borderColor: colors.warningBorder }, isProcessing && styles.btnDisabled]}
              onPress={() => item.id && openConfirmDialog(item.id, "PENGAJUAN", empName)}
              disabled={isProcessing}
              activeOpacity={0.8}
            >
              <Ionicons name="arrow-undo-outline" size={15} color={colors.warningFg} />
              <Text style={[styles.statusActionText, { color: colors.warningFg }]} numberOfLines={1}>Kembalikan</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  const floatingTitleCard = (
    <View
      testID="inbox-cuti-title-card"
      style={[
        styles.titleCard,
        { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
        shadowXs,
      ]}
    >
      <View style={styles.titleCardTextWrap}>
        <Text style={[styles.pageTitle, { color: colors.textDark, fontSize: r.type.xl }]}>
          Inbox Surat Cuti
        </Text>
        <Text style={[styles.pageSubtitle, { color: colors.textMuted }]}>
          Total {total} Pengajuan Cuti
        </Text>
      </View>
      <TouchableOpacity
        testID="inbox-cuti-refresh-btn"
        style={[
          styles.refreshBtn,
          { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
        ]}
        onPress={onRefresh}
        hitSlop={4}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel="Muat ulang daftar cuti"
      >
        <Ionicons name="refresh" size={18} color={colors.accentFg} />
      </TouchableOpacity>
    </View>
  );

  return (
    <KepegawaianShell
      title={showBack ? "Inbox Surat Cuti" : undefined}
      floatingHeader={floatingTitleCard}
      onBackPress={
        showBack
          ? () => {
              if (onBack) onBack();
              else nav?.goBack();
            }
          : undefined
      }
    >
      <View style={[styles.widthContainer, { maxWidth: r.size.maxContentWidth }]}>
        {/* Search Input */}
        <View style={[styles.searchContainer, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
          <Ionicons name="search-outline" size={17} color={colors.textMuted} style={styles.searchIcon} />
          <TextInput
            testID="inbox-cuti-search-input"
            style={[styles.searchInput, { color: colors.textDark }]}
            placeholder="Cari nama, NIP, nomor surat, atau jenis cuti..."
            placeholderTextColor={colors.textMuted}
            value={searchQuery}
            onChangeText={(text) => {
              setSearchQuery(text);
              setPage(1);
            }}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity
              testID="inbox-cuti-search-clear"
              onPress={() => {
                setSearchQuery("");
                setPage(1);
              }}
            >
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          )}
        </View>

        {/* Equal-width Status Filter Tabs */}
        <View style={styles.filterWrap}>
          <View style={styles.filterBar}>
            {[
              { key: "Semua", count: summaryCounts.all, accent: colors.accentFg },
              { key: "Pengajuan", count: summaryCounts.PENGAJUAN, accent: colors.warningFg },
              { key: "Disetujui", count: summaryCounts.DISETUJUI, accent: colors.successFg },
              { key: "Ditolak", count: summaryCounts.DITOLAK, accent: colors.dangerFg },
            ].map((filter) => {
              const active = selectedFilter === filter.key;
              return (
                <TouchableOpacity
                  key={filter.key}
                  testID={`inbox-cuti-filter-${filter.key}`}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor: active ? colors.accentSolid : colors.cardBg,
                      borderColor: active ? colors.accentSolid : colors.glassBorder,
                    },
                    shadowXs,
                  ]}
                  onPress={() => {
                    setSelectedFilter(filter.key);
                    setPage(1);
                  }}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.filterChipText,
                      { color: active ? colors.accentOnSolid : colors.textSecondary },
                      active && styles.filterChipTextActive,
                    ]}
                    numberOfLines={1}
                  >
                    {filter.key}
                  </Text>
                  <Text
                    style={[
                      styles.filterChipCount,
                      { color: active ? colors.accentOnSolid : filter.accent },
                    ]}
                    numberOfLines={1}
                  >
                    {filter.count}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {loadError ? (
          <View style={[styles.errorBanner, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}>
            <Text style={[styles.errorText, { color: colors.dangerFg }]}>{loadError}</Text>
          </View>
        ) : null}

        {/* Content List */}
        {loading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={colors.accentFg} />
            <Text style={[styles.loadingText, { color: colors.textMuted }]}>Memuat inbox permohonan cuti...</Text>
          </View>
        ) : (
          <FlatList
            ref={flatListRef}
            data={filteredRequests}
            keyExtractor={(item, index) => item.id?.toString() || index.toString()}
            renderItem={renderItem}
            contentContainerStyle={[styles.listContent, { paddingBottom: showBack ? 32 : bottomInset }]}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={colors.accentFg}
                colors={[colors.accentSolid]}
              />
            }
            ListFooterComponent={
              filteredRequests.length > 0 || lastPage > 1 ? (
                <View
                  testID="inbox-cuti-pagination"
                  style={[
                    styles.paginationRow,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                    shadowXs,
                  ]}
                >
                  <TouchableOpacity
                    testID="inbox-cuti-prev-page"
                    style={[
                      styles.pageBtn,
                      { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                      page <= 1 && styles.pageBtnDisabled,
                    ]}
                    disabled={page <= 1}
                    onPress={() => goToPage(Math.max(1, page - 1))}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="chevron-back" size={16} color={page <= 1 ? colors.textMuted : colors.textDark} />
                    <Text style={[styles.pageBtnText, { color: page <= 1 ? colors.textMuted : colors.textDark }]}>Sebelumnya</Text>
                  </TouchableOpacity>

                  <Text style={[styles.pageInfoText, { color: colors.textMuted }]}>
                    Hal {page} dari {lastPage}
                  </Text>

                  <TouchableOpacity
                    testID="inbox-cuti-next-page"
                    style={[
                      styles.pageBtn,
                      { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                      page >= lastPage && styles.pageBtnDisabled,
                    ]}
                    disabled={page >= lastPage}
                    onPress={() => goToPage(Math.min(lastPage, page + 1))}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.pageBtnText, { color: page >= lastPage ? colors.textMuted : colors.textDark }]}>Berikutnya</Text>
                    <Ionicons name="chevron-forward" size={16} color={page >= lastPage ? colors.textMuted : colors.textDark} />
                  </TouchableOpacity>
                </View>
              ) : null
            }
            ListEmptyComponent={
              <View style={styles.emptyContainer}>
                <Ionicons name="calendar-outline" size={48} color={colors.textMuted} />
                <Text style={[styles.emptyTitle, { color: colors.textDark }]}>Tidak Ada Permohonan Cuti</Text>
                <Text style={[styles.emptySubtitle, { color: colors.textMuted }]}>
                  Belum ada pengajuan cuti pegawai dengan kriteria ini.
                </Text>
              </View>
            }
          />
        )}
      </View>

      {/* Custom Confirmation Modal */}
      {confirmVisible && confirmTarget && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setConfirmVisible(false)}>
          <View style={styles.modalOverlay}>
            <View style={[styles.confirmBox, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder, borderWidth: 1 }]}>
              <View
                style={[
                  styles.confirmIconContainer,
                  {
                    backgroundColor:
                      confirmTarget.newStatus === "DISETUJUI"
                        ? colors.successBg
                        : confirmTarget.newStatus === "DITOLAK"
                        ? colors.dangerBg
                        : colors.warningBg,
                  },
                ]}
              >
                <Ionicons
                  name={
                    confirmTarget.newStatus === "DISETUJUI"
                      ? "checkmark-circle"
                      : confirmTarget.newStatus === "DITOLAK"
                      ? "close-circle"
                      : "refresh-circle"
                  }
                  size={42}
                  color={
                    confirmTarget.newStatus === "DISETUJUI"
                      ? colors.successFg
                      : confirmTarget.newStatus === "DITOLAK"
                      ? colors.dangerFg
                      : colors.warningFg
                  }
                />
              </View>

              <Text style={[styles.confirmTitle, { color: colors.textDark }]}>
                {confirmTarget.newStatus === "DISETUJUI"
                  ? "Konfirmasi Persetujuan Cuti"
                  : confirmTarget.newStatus === "DITOLAK"
                  ? "Konfirmasi Penolakan Cuti"
                  : "Kembalikan Status ke Pengajuan"}
              </Text>

              <Text style={[styles.confirmMessage, { color: colors.textSecondary }]}>
                Apakah Anda yakin ingin memperbarui status pengajuan cuti pegawai{" "}
                <Text style={{ fontWeight: "700", color: colors.textDark }}>{confirmTarget.employeeName}</Text>{" "}
                menjadi <Text style={{ fontWeight: "700", color: colors.textDark }}>{confirmTarget.newStatus}</Text>?
              </Text>

              <View style={styles.confirmBtnRow}>
                <TouchableOpacity
                  style={[styles.confirmCancelBtn, { backgroundColor: colors.surfaceMuted }]}
                  onPress={() => setConfirmVisible(false)}
                  disabled={isUpdatingStatus}
                >
                  <Text style={[styles.confirmCancelBtnText, { color: colors.textSecondary }]}>Batal</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.confirmProceedBtn,
                    {
                      backgroundColor:
                        confirmTarget.newStatus === "DISETUJUI"
                          ? colors.successFg
                          : confirmTarget.newStatus === "DITOLAK"
                          ? colors.dangerSolid
                          : colors.warningFg,
                    },
                  ]}
                  onPress={handleExecuteStatusUpdate}
                  disabled={isUpdatingStatus}
                  activeOpacity={0.8}
                >
                  {isUpdatingStatus ? (
                    <ActivityIndicator size="small" color={colors.accentOnSolid} />
                  ) : (
                    <Text style={[styles.confirmProceedBtnText, { color: colors.accentOnSolid }]}>Ya, Lanjutkan</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* Pratinjau Formulir Cuti Modal */}
      <FormulirCutiPrintModal
        visible={previewVisible}
        data={previewItem}
        onClose={() => setPreviewVisible(false)}
      />

      {/* Edit Cuti Modal for Admin */}
      <EditCutiModal
        visible={editVisible}
        data={editItem}
        onClose={() => setEditVisible(false)}
        onSuccess={() => fetchLeaveRequests()}
      />
    </KepegawaianShell>
  );
};

const styles = StyleSheet.create({
  widthContainer: {
    flex: 1,
    width: "100%",
    alignSelf: "center",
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
  pageTitle: {
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  pageSubtitle: {
    fontSize: 12.5,
    fontWeight: "500",
    marginTop: 2,
  },
  refreshBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  errorBanner: {
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  errorText: {
    fontSize: 12.5,
    fontWeight: "600",
  },

  searchContainer: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    padding: 0,
  },

  filterWrap: {
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  filterBar: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 6,
    width: "100%",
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

  listContent: {
    paddingHorizontal: 16,
    paddingTop: 2,
    paddingBottom: 24,
  },
  card: {
    borderRadius: 18,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
  },
  cardHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  badgeContainer: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  badgeJenisText: {
    fontSize: 11,
    fontWeight: "600",
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 9999,
    borderWidth: 1,
  },
  statusText: {
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.4,
  },

  empNameText: {
    fontSize: 15,
    fontWeight: "700",
  },
  empNipText: {
    fontSize: 12,
    fontWeight: "500",
    marginTop: 2,
  },
  divider: {
    height: 1,
    marginVertical: 11,
    opacity: 0.65,
  },
  nomorRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 6,
  },
  nomorText: {
    fontSize: 12.5,
    fontWeight: "600",
    flex: 1,
  },
  dateRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 6,
  },
  dateLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    minWidth: 0,
  },
  infoIcon: {
    marginRight: 6,
  },
  dateText: {
    fontSize: 12.5,
    fontWeight: "500",
    flex: 1,
  },
  durationBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 9999,
    borderWidth: 1,
  },
  durationBadgeText: {
    fontSize: 11,
    fontWeight: "700",
  },
  reasonRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 2,
  },
  reasonIcon: {
    marginRight: 6,
    marginTop: 2,
  },
  reasonText: {
    fontSize: 12.5,
    flex: 1,
    lineHeight: 18,
  },
  reasonValueText: {
    fontWeight: "600",
  },

  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  secondaryActionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 11,
  },
  secondaryActionText: {
    fontSize: 11.5,
    fontWeight: "700",
  },

  statusActionGroup: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 8,
    gap: 8,
  },
  rejectBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    borderWidth: 1,
    paddingVertical: 9.5,
    paddingHorizontal: 8,
    borderRadius: 11,
  },
  approveBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 9.5,
    paddingHorizontal: 8,
    borderRadius: 11,
  },
  resetBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    borderWidth: 1,
    paddingVertical: 9.5,
    paddingHorizontal: 8,
    borderRadius: 11,
  },
  statusActionText: {
    fontSize: 12,
    fontWeight: "700",
  },
  btnDisabled: {
    opacity: 0.6,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.7)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  confirmBox: {
    width: "100%",
    borderRadius: 20,
    padding: 24,
    alignItems: "center",
  },
  confirmIconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  confirmTitle: {
    fontSize: 17,
    fontWeight: "700",
    textAlign: "center",
    marginBottom: 8,
  },
  confirmMessage: {
    fontSize: 13,
    textAlign: "center",
    lineHeight: 19,
    marginBottom: 20,
  },
  confirmBtnRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    width: "100%",
  },
  confirmCancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  confirmCancelBtnText: {
    fontSize: 14,
    fontWeight: "700",
  },
  confirmProceedBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  confirmProceedBtnText: {
    fontSize: 14,
    fontWeight: "700",
  },

  paginationRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginTop: 4,
    borderRadius: 16,
    borderWidth: 1,
  },
  pageBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    borderWidth: 1,
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 10,
  },
  pageBtnDisabled: {
    opacity: 0.45,
  },
  pageBtnText: {
    fontSize: 12,
    fontWeight: "700",
  },
  pageInfoText: {
    fontSize: 12,
    fontWeight: "700",
  },

  loadingContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 40,
  },
  loadingText: {
    fontSize: 13,
    marginTop: 10,
  },
  emptyContainer: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 60,
    paddingHorizontal: 20,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "700",
    marginTop: 12,
  },
  emptySubtitle: {
    fontSize: 13,
    textAlign: "center",
    marginTop: 4,
  },
});
