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
  const [page, setPage] = useState(1);
  const [lastPage, setLastPage] = useState(1);
  const [total, setTotal] = useState(0);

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

  const fetchLeaveRequests = useCallback(async () => {
    try {
      const response = await apiClient.get("/kepegawaian/leave-requests", {
        params: {
          page,
          per_page: 15,
          search: searchQuery.trim() || undefined,
        },
      });
      setLoadError(null);

      if (response.data?.data && Array.isArray(response.data.data)) {
        setRequests(response.data.data);
        setPage(response.data.current_page || 1);
        setLastPage(response.data.last_page || 1);
        setTotal(response.data.total || response.data.data.length);
      } else {
        const listData = Array.isArray(response.data) ? response.data : [];
        setRequests(listData);
        setTotal(listData.length);
      }
    } catch {
      setLoadError("Gagal memuat daftar permohonan cuti.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [page, searchQuery]);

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
    const isProcessing = processingId === item.id;

    const statusBadgeBg = isSetuju ? colors.successBg : isTolak ? colors.dangerBg : colors.warningBg;
    const statusBadgeFg = isSetuju ? colors.successFg : isTolak ? colors.dangerFg : colors.warningFg;

    return (
      <View style={[styles.card, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
        <View style={styles.cardHeaderRow}>
          <View style={[styles.badgeContainer, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}>
            <Text style={[styles.badgeJenisText, { color: colors.accentFg }]}>{item.jenis_cuti}</Text>
          </View>

          <View style={[styles.statusBadge, { backgroundColor: statusBadgeBg }]}>
            <Text style={[styles.statusText, { color: statusBadgeFg }]}>{status}</Text>
          </View>
        </View>

        <Text style={[styles.empNameText, { color: colors.textDark }]}>{empName}</Text>
        <Text style={[styles.empNipText, { color: colors.textMuted }]}>{empNip} • {emp.jabatan || "Pegawai"}</Text>

        <View style={[styles.divider, { backgroundColor: colors.glassBorder }]} />

        <View style={styles.infoRow}>
          <Ionicons name="calendar-outline" size={16} color={colors.textMuted} style={{ marginRight: 6 }} />
          <Text style={[styles.infoText, { color: colors.textSecondary }]}>
            {item.tanggal_mulai} s/d {item.tanggal_selesai} ({item.jumlah_hari} Hari Kerja)
          </Text>
        </View>

        <View style={styles.infoRow}>
          <Ionicons name="chatbox-ellipses-outline" size={16} color={colors.textMuted} style={{ marginRight: 6 }} />
          <Text style={[styles.infoText, { color: colors.textSecondary }]} numberOfLines={2}>
            Alasan: {item.alasan_cuti || "-"}
          </Text>
        </View>

        {/* Action Buttons Row (Form Cuti, Edit, Hapus) */}
        <View style={[styles.actionRow, { borderTopColor: colors.glassBorder }]}>
          <TouchableOpacity
            style={[styles.previewBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
            onPress={() => openPreview(item)}
            activeOpacity={0.8}
          >
            <Ionicons name="eye-outline" size={14} color={colors.accentFg} style={{ marginRight: 4 }} />
            <Text style={[styles.previewBtnText, { color: colors.accentFg }]}>Form Cuti</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.editBtn, { backgroundColor: colors.warningBg, borderColor: colors.warningBorder }]}
            onPress={() => openEdit(item)}
            activeOpacity={0.8}
          >
            <Ionicons name="create-outline" size={14} color={colors.warningFg} style={{ marginRight: 4 }} />
            <Text style={[styles.editBtnText, { color: colors.warningFg }]}>Edit</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.deleteBtn, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}
            onPress={() => item.id && handleDeleteRequest(item.id)}
            disabled={isProcessing}
            activeOpacity={0.8}
          >
            <Ionicons name="trash-outline" size={14} color={colors.dangerFg} style={{ marginRight: 4 }} />
            <Text style={[styles.deleteBtnText, { color: colors.dangerFg }]}>Hapus</Text>
          </TouchableOpacity>
        </View>

        {/* Admin Action Row (Setujui / Tolak / Reset ke Pengajuan) */}
        <View style={styles.statusActionGroup}>
          {!isSetuju && (
            <TouchableOpacity
              style={[styles.approveBtn, { backgroundColor: colors.successFg }, isProcessing && styles.btnDisabled]}
              onPress={() => item.id && openConfirmDialog(item.id, "DISETUJUI", empName)}
              disabled={isProcessing}
              activeOpacity={0.8}
            >
              <Ionicons name="checkmark-circle-outline" size={15} color={colors.accentOnSolid} style={{ marginRight: 4 }} />
              <Text style={[styles.approveBtnText, { color: colors.accentOnSolid }]}>Setujui</Text>
            </TouchableOpacity>
          )}

          {!isTolak && (
            <TouchableOpacity
              style={[styles.rejectBtn, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }, isProcessing && styles.btnDisabled]}
              onPress={() => item.id && openConfirmDialog(item.id, "DITOLAK", empName)}
              disabled={isProcessing}
              activeOpacity={0.8}
            >
              <Ionicons name="close-circle-outline" size={15} color={colors.dangerFg} style={{ marginRight: 4 }} />
              <Text style={[styles.rejectBtnText, { color: colors.dangerFg }]}>Tolak</Text>
            </TouchableOpacity>
          )}

          {!isPengajuan && (
            <TouchableOpacity
              style={[styles.resetBtn, { backgroundColor: colors.warningBg, borderColor: colors.warningBorder }, isProcessing && styles.btnDisabled]}
              onPress={() => item.id && openConfirmDialog(item.id, "PENGAJUAN", empName)}
              disabled={isProcessing}
              activeOpacity={0.8}
            >
              <Ionicons name="refresh-circle-outline" size={15} color={colors.warningFg} style={{ marginRight: 4 }} />
              <Text style={[styles.resetBtnText, { color: colors.warningFg }]}>Kembalikan Pengajuan</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  return (
    <KepegawaianShell
      title={showBack ? "Inbox Surat Cuti" : undefined}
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
        {/* Section Heading & Refresh */}
        <View style={styles.sectionTopRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.pageTitle, { color: colors.textDark, fontSize: r.type.xxl }]}>
              Inbox Surat Cuti
            </Text>
            <Text style={[styles.pageSubtitle, { color: colors.textMuted }]}>
              Total {total} Pengajuan Cuti
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.refreshBtn, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
            onPress={onRefresh}
            accessibilityRole="button"
            accessibilityLabel="Muat ulang daftar cuti"
          >
            <Ionicons name="refresh" size={20} color={colors.accentFg} />
          </TouchableOpacity>
        </View>

        {/* Search Input */}
        <View style={[styles.searchContainer, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
          <Ionicons name="search-outline" size={18} color={colors.textMuted} style={{ marginRight: 8 }} />
          <TextInput
            style={[styles.searchInput, { color: colors.textDark }]}
            placeholder="Cari nama pegawai, NIP, atau jenis cuti..."
            placeholderTextColor={colors.textMuted}
            value={searchQuery}
            onChangeText={(text) => {
              setSearchQuery(text);
              setPage(1);
            }}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery("")}>
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          )}
        </View>

        {/* Filter Chips */}
        <View style={styles.filterBar}>
          {["Semua", "Pengajuan", "Disetujui", "Ditolak"].map((filter) => {
            const active = selectedFilter === filter;
            return (
              <TouchableOpacity
                key={filter}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active ? colors.accentSolid : colors.cardBg,
                    borderColor: active ? colors.accentSolid : colors.glassBorder,
                  },
                ]}
                onPress={() => setSelectedFilter(filter)}
                activeOpacity={0.8}
              >
                <Text style={[styles.filterChipText, { color: active ? colors.accentOnSolid : colors.textSecondary }, active && styles.filterChipTextActive]}>
                  {filter}
                </Text>
              </TouchableOpacity>
            );
          })}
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
              lastPage > 1 ? (
                <View style={[styles.paginationRow, { borderTopColor: colors.glassBorder }]}>
                  <TouchableOpacity
                    style={[styles.pageBtn, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, page <= 1 && styles.pageBtnDisabled]}
                    disabled={page <= 1}
                    onPress={() => setPage((p) => Math.max(1, p - 1))}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="chevron-back" size={16} color={page <= 1 ? colors.textMuted : colors.textDark} />
                    <Text style={[styles.pageBtnText, { color: page <= 1 ? colors.textMuted : colors.textDark }]}>Sebelumnya</Text>
                  </TouchableOpacity>

                  <Text style={[styles.pageInfoText, { color: colors.textMuted }]}>
                    Hal {page} dari {lastPage}
                  </Text>

                  <TouchableOpacity
                    style={[styles.pageBtn, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, page >= lastPage && styles.pageBtnDisabled]}
                    disabled={page >= lastPage}
                    onPress={() => setPage((p) => Math.min(lastPage, p + 1))}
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
                <Text style={{ fontWeight: "800", color: colors.textDark }}>{confirmTarget.employeeName}</Text>{" "}
                menjadi <Text style={{ fontWeight: "800", color: colors.textDark }}>{confirmTarget.newStatus}</Text>?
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
  sectionTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 10,
  },
  pageTitle: {
    fontWeight: "800",
    letterSpacing: -0.3,
  },
  pageSubtitle: {
    fontSize: 12.5,
    marginTop: 2,
  },
  refreshBtn: {
    width: 44,
    height: 44,
    borderRadius: 9999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  errorBanner: {
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 10,
    borderRadius: 10,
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
    marginTop: 12,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    padding: 0,
  },

  filterBar: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: 16,
    marginBottom: 10,
    gap: 8,
  },
  filterChip: {
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: "600",
  },
  filterChipTextActive: {
    fontWeight: "700",
  },

  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 24,
  },
  card: {
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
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
    fontWeight: "800",
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statusText: { fontSize: 11, fontWeight: "800" },

  empNameText: {
    fontSize: 15,
    fontWeight: "800",
  },
  empNipText: {
    fontSize: 12,
    marginTop: 2,
  },
  divider: {
    height: 1,
    marginVertical: 10,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 6,
  },
  infoText: {
    fontSize: 13,
    flex: 1,
  },

  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  previewBtn: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  previewBtnText: {
    fontSize: 12,
    fontWeight: "700",
  },
  editBtn: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  editBtnText: {
    fontSize: 12,
    fontWeight: "700",
  },
  deleteBtn: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  deleteBtnText: {
    fontSize: 12,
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
    borderWidth: 1,
    paddingVertical: 8,
    borderRadius: 8,
  },
  rejectBtnText: {
    fontSize: 12,
    fontWeight: "700",
  },
  approveBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
    borderRadius: 8,
  },
  approveBtnText: {
    fontSize: 12,
    fontWeight: "700",
  },
  resetBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    paddingVertical: 8,
    borderRadius: 8,
  },
  resetBtnText: {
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
    fontWeight: "800",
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
    paddingVertical: 14,
    paddingHorizontal: 4,
    marginTop: 8,
    borderTopWidth: 1,
  },
  pageBtn: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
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
    fontWeight: "800",
    marginTop: 12,
  },
  emptySubtitle: {
    fontSize: 13,
    textAlign: "center",
    marginTop: 4,
  },
});
