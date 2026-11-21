import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { apiClient } from "../../../lib/api/client";
import { normalizeError } from "../../../lib/api/errors";
import { getSessionVersion } from "../../../lib/auth/tokenStorage";
import { ConfirmModal } from "../../../components/ui/ConfirmModal";
import { useForegroundRefresh } from "../../../hooks/useForegroundRefresh";
import { BmnShell, BmnTransitionView, useBmnTheme } from "../BmnShell";

interface LoanRecord {
  id: string;
  loan_date?: string | null;
  due_date?: string | null;
  return_date?: string | null;
  status?: string | null;
  purpose?: string | null;
  late_days?: number | null;
  asset?: {
    nama_barang?: string | null;
    kode_barang?: string | null;
    nup?: string | number | null;
    merk_tipe?: string | null;
    no_polisi?: string | null;
    lokasi_ruang?: string | null;
  };
  borrower?: { name?: string | null; nip?: string | null };
}

type LoanFilterKey = "all" | "dipinjam" | "terlambat" | "dikembalikan";

const STATUS_LABEL: Record<string, string> = {
  dipinjam: "Dipinjam",
  terlambat: "Terlambat",
  dikembalikan: "Dikembalikan",
};

const formatDate = (value?: string | null) => {
  if (!value) return "-";
  const clean = String(value).split("T")[0].trim();
  const [year, month, day] = clean.split("-");
  return day && month && year ? `${day}/${month}/${year}` : value;
};

export default function BmnLoansScreen({ navigation }: any) {
  const { colors, r, shadowXs, bottomInset } = useBmnTheme();
  const fallbackNavigation = useNavigation<any>();
  const navigator = navigation || fallbackNavigation;
  const [records, setRecords] = useState<LoanRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFilter, setSelectedFilter] = useState<LoanFilterKey>("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingLoan, setDeletingLoan] = useState<LoanRecord | null>(null);
  const fetchSeqRef = useRef(0);

  const fetchLoans = useCallback(async (pullRefresh = false) => {
    const seq = ++fetchSeqRef.current;
    const sessionVersion = getSessionVersion();
    const isStale = () => seq !== fetchSeqRef.current || sessionVersion !== getSessionVersion();

    if (pullRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const response = await apiClient.get("/bmn/loans", { params: { page: 1, per_page: 50 } });
      if (isStale()) return;
      setRecords((response.data?.data || []) as LoanRecord[]);
    } catch (err) {
      if (isStale()) return;
      setError(normalizeError(err).message || "Gagal memuat daftar peminjaman.");
    } finally {
      if (!isStale()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void fetchLoans();
    }, [fetchLoans])
  );

  useForegroundRefresh(
    useCallback(() => {
      void fetchLoans(true);
    }, [fetchLoans])
  );

  const openCreate = () => navigator.navigate("BmnLoanCreate");

  const confirmDelete = async () => {
    if (!deletingLoan) return;
    const loan = deletingLoan;
    setDeletingLoan(null);
    try {
      await apiClient.delete(`/bmn/loans/${encodeURIComponent(String(loan.id))}`);
      await fetchLoans(true);
    } catch (err) {
      Alert.alert("Gagal Menghapus", normalizeError(err).message || "Riwayat peminjaman gagal dihapus.");
    }
  };

  const counts = useMemo(
    () => ({
      all: records.length,
      dipinjam: records.filter((item) => (item.status || "dipinjam").toLowerCase() === "dipinjam").length,
      terlambat: records.filter((item) => (item.status || "").toLowerCase() === "terlambat").length,
      dikembalikan: records.filter((item) => (item.status || "").toLowerCase() === "dikembalikan").length,
    }),
    [records]
  );

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((loan) => {
      const status = (loan.status || "dipinjam").toLowerCase();
      if (selectedFilter !== "all" && status !== selectedFilter) return false;
      if (!q) return true;
      const haystack = [
        loan.asset?.nama_barang,
        loan.asset?.kode_barang,
        loan.asset?.no_polisi,
        loan.borrower?.name,
        loan.purpose,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [records, searchQuery, selectedFilter]);

  const filterTabs: {
    key: LoanFilterKey;
    label: string;
    count: number;
    accent: string;
    activeBg: string;
    activeBorder: string;
    activeFg: string;
  }[] = [
    {
      key: "all",
      label: "Semua",
      count: counts.all,
      accent: colors.accentFg,
      activeBg: colors.accentSoft,
      activeBorder: colors.accentSoftBorder,
      activeFg: colors.accentFg,
    },
    {
      key: "dipinjam",
      label: "Dipinjam",
      count: counts.dipinjam,
      accent: colors.infoFg,
      activeBg: colors.infoBg,
      activeBorder: colors.infoBorder,
      activeFg: colors.infoFg,
    },
    {
      key: "terlambat",
      label: "Terlambat",
      count: counts.terlambat,
      accent: colors.dangerFg,
      activeBg: colors.dangerBg,
      activeBorder: colors.dangerBorder,
      activeFg: colors.dangerFg,
    },
    {
      key: "dikembalikan",
      label: "Dikembalikan",
      count: counts.dikembalikan,
      accent: colors.successFg,
      activeBg: colors.successBg,
      activeBorder: colors.successBorder,
      activeFg: colors.successFg,
    },
  ];

  const floatingTitleCard = (
    <View
      testID="bmn-loans-title-card"
      style={[
        styles.titleCard,
        { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
        shadowXs,
      ]}
    >
      <View style={styles.titleTextWrap}>
        <Text style={[styles.titleText, { color: colors.textDark, fontSize: r.type.xl }]} numberOfLines={1}>
          Peminjaman BMN
        </Text>
        <Text style={[styles.subtitleText, { color: colors.textMuted }]} numberOfLines={1}>
          Total {counts.all} Peminjaman Aset
        </Text>
      </View>
      <View style={styles.titleActionsRow}>
        <TouchableOpacity
          testID="bmn-loans-create-btn"
          style={[styles.createButton, { backgroundColor: colors.accentSolid }]}
          onPress={openCreate}
          accessibilityRole="button"
          accessibilityLabel="Pinjam aset"
          activeOpacity={0.85}
        >
          <Ionicons name="add" size={16} color={colors.accentOnSolid} />
          <Text style={[styles.createButtonText, { color: colors.accentOnSolid }]}>Pinjam</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="bmn-loans-refresh-btn"
          style={[
            styles.refreshBtn,
            { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
          ]}
          onPress={() => void fetchLoans(true)}
          accessibilityRole="button"
          accessibilityLabel="Muat ulang peminjaman BMN"
          activeOpacity={0.8}
        >
          <Ionicons name="refresh" size={18} color={colors.accentFg} />
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <BmnShell floatingHeader={floatingTitleCard}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void fetchLoans(true)}
            tintColor={colors.accentFg}
            colors={[colors.accentSolid]}
          />
        }
        contentContainerStyle={[
          styles.content,
          { maxWidth: r.size.maxContentWidth, width: "100%", alignSelf: "center", paddingBottom: bottomInset },
        ]}
      >
        <View
          style={[
            styles.searchBox,
            { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
            shadowXs,
          ]}
        >
          <Ionicons name="search-outline" size={17} color={colors.textMuted} style={{ marginRight: 8 }} />
          <TextInput
            testID="bmn-loans-search-input"
            style={[styles.searchInput, { color: colors.textDark }]}
            placeholder="Cari aset, kode barang, atau peminjam..."
            placeholderTextColor={colors.textMuted}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery.length > 0 ? (
            <TouchableOpacity
              testID="bmn-loans-search-clear"
              onPress={() => setSearchQuery("")}
              accessibilityRole="button"
              accessibilityLabel="Bersihkan pencarian"
            >
              <Ionicons name="close-circle" size={17} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

        <ScrollView
          testID="bmn-loan-filter-strip"
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.filterStripScroll}
          contentContainerStyle={styles.filterRow}
        >
          {filterTabs.map((tab) => {
            const active = selectedFilter === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                testID={`bmn-loan-filter-${tab.key}`}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active ? tab.activeBg : colors.cardBg,
                    borderColor: active ? tab.activeBorder : colors.glassBorder,
                  },
                ]}
                onPress={() => setSelectedFilter(tab.key)}
                activeOpacity={0.8}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    { color: active ? tab.activeFg : colors.textMuted },
                    active && styles.filterChipTextActive,
                  ]}
                  numberOfLines={1}
                >
                  {tab.label}
                </Text>
                <Text
                  style={[
                    styles.filterChipCount,
                    { color: active ? tab.activeFg : tab.accent },
                  ]}
                  numberOfLines={1}
                >
                  {tab.count}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <BmnTransitionView
          testID="bmn-loans-list-transition"
          transitionKey={selectedFilter}
          variant="tab"
        >
          {loading && records.length === 0 ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={colors.accentFg} />
              <Text style={[styles.helper, { color: colors.textMuted }]}>Memuat daftar peminjaman...</Text>
            </View>
          ) : error ? (
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: colors.cardBg, borderColor: colors.dangerBorder },
                shadowXs,
              ]}
            >
              <Ionicons name="alert-circle-outline" size={34} color={colors.dangerFg} />
              <Text style={[styles.emptyTitle, { color: colors.textDark }]}>Gagal Memuat Data</Text>
              <Text style={[styles.helper, { color: colors.textMuted }]}>{error}</Text>
              <TouchableOpacity
                onPress={() => void fetchLoans()}
                style={[styles.retryButton, { backgroundColor: colors.accentSolid }]}
              >
                <Text style={[styles.createButtonText, { color: colors.accentOnSolid }]}>Coba Lagi</Text>
              </TouchableOpacity>
            </View>
          ) : filteredRecords.length === 0 ? (
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                shadowXs,
              ]}
            >
              <Ionicons name="file-tray-outline" size={42} color={colors.textMuted} />
              <Text style={[styles.emptyTitle, { color: colors.textDark }]}>Belum Ada Peminjaman</Text>
              <Text style={[styles.helper, { color: colors.textMuted }]}>
                {searchQuery.trim() || selectedFilter !== "all"
                  ? "Tidak ada data peminjaman yang cocok dengan filter saat ini."
                  : "Ajukan peminjaman aset BMN melalui tombol di atas."}
              </Text>
              <TouchableOpacity
                onPress={openCreate}
                style={[styles.retryButton, { backgroundColor: colors.accentSolid }]}
              >
                <Text style={[styles.createButtonText, { color: colors.accentOnSolid }]}>Pinjam Aset</Text>
              </TouchableOpacity>
            </View>
          ) : (
            filteredRecords.map((loan) => {
              const status = (loan.status || "dipinjam").toLowerCase();
              const badgeColors =
                status === "terlambat"
                  ? { bg: colors.dangerBg, fg: colors.dangerFg, border: colors.dangerBorder }
                  : status === "dikembalikan"
                  ? { bg: colors.successBg, fg: colors.successFg, border: colors.successBorder }
                  : { bg: colors.infoBg, fg: colors.infoFg, border: colors.infoBorder };
              const asset = loan.asset;
              return (
                <View
                  key={loan.id}
                  testID={`bmn-loan-card-${loan.id}`}
                  style={[
                    styles.loanCard,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                    shadowXs,
                  ]}
                >
                  <View style={styles.loanHeader}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.assetName, { color: colors.textDark }]}>
                        {asset?.nama_barang || "Aset BMN"}
                      </Text>
                      <Text style={[styles.assetMeta, { color: colors.textMuted }]}>
                        {asset?.kode_barang || "-"} • NUP {asset?.nup || "-"}
                      </Text>
                    </View>
                    <View style={styles.loanHeaderActions}>
                      <View
                        style={[
                          styles.statusPill,
                          { backgroundColor: badgeColors.bg, borderColor: badgeColors.border, borderWidth: 1 },
                        ]}
                      >
                        <Text style={[styles.statusText, { color: badgeColors.fg }]}>
                          {STATUS_LABEL[status] || status}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => setDeletingLoan(loan)}
                        style={[
                          styles.deleteButton,
                          { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={`Hapus riwayat ${asset?.nama_barang || "peminjaman"}`}
                      >
                        <Ionicons name="trash-outline" size={17} color={colors.dangerFg} />
                      </TouchableOpacity>
                    </View>
                  </View>

                  {!!asset?.merk_tipe && (
                    <Text style={[styles.detailText, { color: colors.textMuted }]}>{asset.merk_tipe}</Text>
                  )}
                  {!!asset?.no_polisi && asset.no_polisi !== "-" && (
                    <View style={styles.infoRow}>
                      <Ionicons name="car-outline" size={14} color={colors.accentFg} />
                      <Text style={[styles.detailText, { color: colors.accentFg, fontWeight: "700" }]}>
                        {asset.no_polisi}
                      </Text>
                    </View>
                  )}
                  {!!asset?.lokasi_ruang && (
                    <View style={styles.infoRow}>
                      <Ionicons name="location-outline" size={14} color={colors.textMuted} />
                      <Text style={[styles.detailText, { color: colors.textMuted }]}>{asset.lokasi_ruang}</Text>
                    </View>
                  )}
                  <View style={[styles.divider, { backgroundColor: colors.glassBorder }]} />
                  <View style={styles.infoRow}>
                    <Ionicons name="person-outline" size={14} color={colors.textMuted} />
                    <Text style={[styles.detailText, { color: colors.textSecondary, fontWeight: "600" }]}>
                      {loan.borrower?.name || "Peminjam belum tersedia"}
                    </Text>
                  </View>
                  <View style={styles.dateRow}>
                    <Text style={[styles.detailText, { color: colors.textMuted }]}>
                      Pinjam {formatDate(loan.loan_date)}
                    </Text>
                    <Text style={[styles.detailText, { color: colors.textMuted }]}>
                      Jatuh tempo {formatDate(loan.due_date)}
                    </Text>
                  </View>
                  {!!loan.purpose && (
                    <Text style={[styles.purpose, { color: colors.textDark }]} numberOfLines={2}>
                      {loan.purpose}
                    </Text>
                  )}
                </View>
              );
            })
          )}
        </BmnTransitionView>
      </ScrollView>

      <ConfirmModal
        visible={!!deletingLoan}
        title="Hapus Riwayat Peminjaman?"
        message={`Riwayat peminjaman ${deletingLoan?.asset?.nama_barang || "aset ini"} akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.`}
        iconName="trash-outline"
        variant="danger"
        confirmText="Ya, Hapus"
        cancelText="Batal"
        onConfirm={confirmDelete}
        onCancel={() => setDeletingLoan(null)}
      />
    </BmnShell>
  );
}

const styles = StyleSheet.create({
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
  titleTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  titleText: {
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  subtitleText: {
    fontSize: 12.5,
    fontWeight: "500",
    marginTop: 2,
  },
  titleActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  createButton: {
    height: 40,
    borderRadius: 12,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  createButtonText: {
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
  content: {
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  searchBox: {
    minHeight: 46,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    paddingVertical: 8,
  },
  filterStripScroll: {
    flexGrow: 0,
    marginBottom: 12,
  },
  filterRow: {
    gap: 8,
    paddingRight: 16,
  },
  filterChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: "600",
  },
  filterChipTextActive: {
    fontWeight: "700",
  },
  filterChipCount: {
    fontSize: 11.5,
    fontWeight: "800",
  },
  loanCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    marginBottom: 10,
  },
  loanHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  loanHeaderActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  deleteButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  assetName: {
    fontSize: 14.5,
    fontWeight: "800",
  },
  assetMeta: {
    fontSize: 11.5,
    marginTop: 3,
  },
  detailText: {
    fontSize: 11.5,
    lineHeight: 17,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 5,
  },
  statusPill: {
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  statusText: {
    fontSize: 10.5,
    fontWeight: "800",
  },
  divider: {
    height: 1,
    marginTop: 10,
    marginBottom: 3,
  },
  dateRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    marginTop: 5,
  },
  purpose: {
    fontSize: 12,
    lineHeight: 18,
    marginTop: 9,
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 60,
  },
  helper: {
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 8,
  },
  emptyCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 24,
    alignItems: "center",
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "800",
    marginTop: 10,
  },
  retryButton: {
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 18,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 14,
  },
});
