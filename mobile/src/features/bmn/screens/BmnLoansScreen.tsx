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
import {
  PortalSegmentedControl,
  type PortalSegmentItem,
} from "../../dashboard/PortalSegmentedControl";
import { BMN_FONT_FAMILY, BmnShell, BmnTransitionView, useBmnTheme } from "../BmnShell";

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

export type LoanFilterKey = "all" | "dipinjam" | "terlambat" | "dikembalikan";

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

export default function BmnLoansScreen({ navigation, route }: any = {}) {
  const { colors, r, shadowXs, bottomInset } = useBmnTheme();
  const fallbackNavigation = useNavigation<any>();
  const navigator = navigation || fallbackNavigation;

  const incomingFilter = route?.params?.initialFilter as LoanFilterKey | undefined;
  const incomingNonce = route?.params?.filterNonce as number | undefined;

  const [records, setRecords] = useState<LoanRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFilter, setSelectedFilter] = useState<LoanFilterKey>(incomingFilter || "all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingLoan, setDeletingLoan] = useState<LoanRecord | null>(null);
  const fetchSeqRef = useRef(0);

  const filterSyncKey = incomingFilter ? `${incomingFilter}:${incomingNonce ?? ""}` : null;
  const [lastSyncedFilterKey, setLastSyncedFilterKey] = useState<string | null>(filterSyncKey);
  if (filterSyncKey !== null && filterSyncKey !== lastSyncedFilterKey && incomingFilter) {
    setLastSyncedFilterKey(filterSyncKey);
    setSelectedFilter(incomingFilter);
  }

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

  const filterSegments: PortalSegmentItem[] = [
    { key: "all", label: "Semua", count: counts.all, tone: "primary", testID: "bmn-loan-filter-all" },
    { key: "dipinjam", label: "Dipinjam", count: counts.dipinjam, tone: "info", testID: "bmn-loan-filter-dipinjam" },
    { key: "terlambat", label: "Terlambat", count: counts.terlambat, tone: "danger", testID: "bmn-loan-filter-terlambat" },
    { key: "dikembalikan", label: "Dikembalikan", count: counts.dikembalikan, tone: "success", testID: "bmn-loan-filter-dikembalikan" },
  ];

  return (
    <BmnShell title="Peminjaman BMN" subtitle={`Total ${counts.all} Peminjaman Aset`}>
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
        <View style={styles.toolbarRow}>
          <View
            style={[
              styles.searchBox,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              shadowXs,
            ]}
          >
            <Ionicons name="search-outline" size={17} color={colors.textSecondary} />
            <TextInput
              testID="bmn-loans-search-input"
              style={[styles.searchInput, { color: colors.textDark, fontFamily: BMN_FONT_FAMILY }]}
              placeholder="Cari aset, kode barang, atau peminjam..."
              placeholderTextColor={colors.textSecondary}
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
                <Ionicons name="close-circle" size={17} color={colors.textSecondary} />
              </TouchableOpacity>
            ) : null}
          </View>

          <TouchableOpacity
            testID="bmn-loans-create-btn"
            style={[styles.createButton, { backgroundColor: colors.accentSolid }]}
            onPress={openCreate}
            accessibilityRole="button"
            accessibilityLabel="Pinjam aset"
            activeOpacity={0.85}
          >
            <Ionicons name="add" size={16} color={colors.accentOnSolid} />
            <Text style={[styles.createButtonText, { color: colors.accentOnSolid, fontFamily: BMN_FONT_FAMILY }]}>
              Pinjam
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            testID="bmn-loans-refresh-btn"
            style={[
              styles.refreshBtn,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              shadowXs,
            ]}
            onPress={() => void fetchLoans(true)}
            accessibilityRole="button"
            accessibilityLabel="Muat ulang peminjaman BMN"
            activeOpacity={0.8}
          >
            <Ionicons name="refresh" size={18} color={colors.accentFg} />
          </TouchableOpacity>
        </View>

        <PortalSegmentedControl
          testID="bmn-loan-filter-strip"
          items={filterSegments}
          value={selectedFilter}
          onChange={(key) => setSelectedFilter(key as LoanFilterKey)}
          colors={colors}
          variant="primary"
          fontFamily={BMN_FONT_FAMILY}
          style={styles.segmentStrip}
        />

        <BmnTransitionView
          testID="bmn-loans-list-transition"
          transitionKey={selectedFilter}
          variant="tab"
        >
          {loading && records.length === 0 ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={colors.accentFg} />
              <Text style={[styles.helper, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}>
                Memuat daftar peminjaman...
              </Text>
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
              <Text style={[styles.emptyTitle, { color: colors.headingText, fontFamily: BMN_FONT_FAMILY }]}>
                Gagal Memuat Data
              </Text>
              <Text style={[styles.helper, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}>
                {error}
              </Text>
              <TouchableOpacity
                onPress={() => void fetchLoans()}
                style={[styles.retryButton, { backgroundColor: colors.accentSolid }]}
              >
                <Text style={[styles.createButtonText, { color: colors.accentOnSolid, fontFamily: BMN_FONT_FAMILY }]}>
                  Coba Lagi
                </Text>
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
              <Ionicons name="file-tray-outline" size={40} color={colors.textSecondary} />
              <Text style={[styles.emptyTitle, { color: colors.headingText, fontFamily: BMN_FONT_FAMILY }]}>
                Belum Ada Peminjaman
              </Text>
              <Text style={[styles.helper, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}>
                {searchQuery.trim() || selectedFilter !== "all"
                  ? "Tidak ada data peminjaman yang cocok dengan filter saat ini."
                  : "Ajukan peminjaman aset BMN melalui tombol di atas."}
              </Text>
              <TouchableOpacity
                onPress={openCreate}
                style={[styles.retryButton, { backgroundColor: colors.accentSolid }]}
              >
                <Text style={[styles.createButtonText, { color: colors.accentOnSolid, fontFamily: BMN_FONT_FAMILY }]}>
                  Pinjam Aset
                </Text>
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
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.assetName, { color: colors.headingText, fontFamily: BMN_FONT_FAMILY }]}>
                        {asset?.nama_barang || "Aset BMN"}
                      </Text>
                      <Text style={[styles.assetMeta, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}>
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
                        <Text style={[styles.statusText, { color: badgeColors.fg, fontFamily: BMN_FONT_FAMILY }]}>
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
                    <Text style={[styles.detailText, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}>
                      {asset.merk_tipe}
                    </Text>
                  )}
                  {!!asset?.no_polisi && asset.no_polisi !== "-" && (
                    <View style={styles.infoRow}>
                      <Ionicons name="car-outline" size={14} color={colors.accentFg} />
                      <Text style={[styles.detailText, { color: colors.accentFg, fontWeight: "600", fontFamily: BMN_FONT_FAMILY }]}>
                        {asset.no_polisi}
                      </Text>
                    </View>
                  )}
                  {!!asset?.lokasi_ruang && (
                    <View style={styles.infoRow}>
                      <Ionicons name="location-outline" size={14} color={colors.textSecondary} />
                      <Text style={[styles.detailText, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}>
                        {asset.lokasi_ruang}
                      </Text>
                    </View>
                  )}
                  <View style={[styles.divider, { backgroundColor: colors.divider }]} />
                  <View style={styles.infoRow}>
                    <Ionicons name="person-outline" size={14} color={colors.textSecondary} />
                    <Text style={[styles.detailText, { color: colors.textDark, fontWeight: "500", fontFamily: BMN_FONT_FAMILY }]}>
                      {loan.borrower?.name || "Peminjam belum tersedia"}
                    </Text>
                  </View>
                  <View style={styles.dateRow}>
                    <Text style={[styles.detailText, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}>
                      {`Pinjam ${formatDate(loan.loan_date)}`}
                    </Text>
                    <Text
                      style={[
                        styles.detailText,
                        {
                          color: status === "terlambat" ? colors.dangerFg : colors.textSecondary,
                          fontFamily: BMN_FONT_FAMILY,
                          fontWeight: status === "terlambat" ? "600" : "400",
                        },
                      ]}
                    >
                      {`Jatuh tempo ${formatDate(loan.due_date)}`}
                    </Text>
                  </View>
                  {!!loan.purpose && (
                    <Text
                      style={[styles.purpose, { color: colors.textDark, fontFamily: BMN_FONT_FAMILY }]}
                      numberOfLines={2}
                    >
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
        customColors={colors}
        onConfirm={confirmDelete}
        onCancel={() => setDeletingLoan(null)}
      />
    </BmnShell>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  toolbarRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 10,
  },
  searchBox: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    paddingVertical: 8,
  },
  createButton: {
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flexShrink: 0,
  },
  createButtonText: {
    fontSize: 13,
    fontWeight: "600",
  },
  refreshBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  segmentStrip: {
    marginBottom: 12,
  },
  loanCard: {
    borderRadius: 16,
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
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  assetName: {
    fontSize: 14,
    fontWeight: "600",
    lineHeight: 19,
  },
  assetMeta: {
    fontSize: 12,
    fontVariant: ["tabular-nums"],
    marginTop: 2,
  },
  detailText: {
    fontSize: 12,
    lineHeight: 17,
    fontVariant: ["tabular-nums"],
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 5,
  },
  statusPill: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusText: {
    fontSize: 11.5,
    fontWeight: "500",
  },
  divider: {
    height: 1,
    marginTop: 10,
    marginBottom: 3,
  },
  dateRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 5,
  },
  purpose: {
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 8,
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 60,
  },
  helper: {
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 8,
  },
  emptyCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 24,
    alignItems: "center",
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: "600",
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
