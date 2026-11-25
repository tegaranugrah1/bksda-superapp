import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { NavigationContext, useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { apiClient } from "../../../lib/api/client";
import { normalizeError } from "../../../lib/api/errors";
import { getSessionVersion } from "../../../lib/auth/tokenStorage";
import { useForegroundRefresh } from "../../../hooks/useForegroundRefresh";
import { BMN_FONT_FAMILY, BmnShell, useBmnTheme } from "../BmnShell";

export interface MaintenanceRecord {
  id: number | string;
  asset_id?: number | string | null;
  tanggal_service?: string | null;
  biaya?: number | string | null;
  deskripsi?: string | null;
  asset?: {
    id?: number | string;
    kode_barang?: string | null;
    nama_barang?: string | null;
  } | null;
}

const FALLBACK_NAV_CONTEXT = React.createContext<any>(null);

function formatCurrencyIdr(value?: number | string | null): string {
  const numeric = Number(value ?? 0);
  if (!Number.isFinite(numeric)) return "Rp 0";
  return `Rp ${Math.round(numeric).toLocaleString("id-ID")}`;
}

function formatServiceDate(value?: string | null): string {
  if (!value) return "-";
  const clean = String(value).split("T")[0].trim();
  const [year, month, day] = clean.split("-");
  return day && month && year ? `${day}/${month}/${year}` : clean;
}

export default function BmnMaintenanceScreen({ navigation }: { navigation?: any }) {
  const { colors, r, shadowXs } = useBmnTheme();
  const contextNav = React.useContext(NavigationContext ?? FALLBACK_NAV_CONTEXT);
  const nav = navigation ?? contextNav;

  const [records, setRecords] = useState<MaintenanceRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fetchSeqRef = useRef(0);

  const fetchMaintenances = useCallback(async (pullRefresh = false) => {
    const seq = ++fetchSeqRef.current;
    const sessionVersion = getSessionVersion();
    const isStale = () => seq !== fetchSeqRef.current || sessionVersion !== getSessionVersion();

    if (pullRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const response = await apiClient.get("/bmn/maintenances", {
        params: { page: 1, per_page: 20 },
      });
      if (isStale()) return;
      const list = Array.isArray(response.data?.data) ? response.data.data : [];
      setRecords(list as MaintenanceRecord[]);
    } catch (err) {
      if (isStale()) return;
      setError(normalizeError(err).message || "Gagal memuat riwayat pemeliharaan BMN.");
    } finally {
      if (!isStale()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void fetchMaintenances();
    }, [fetchMaintenances])
  );

  useForegroundRefresh(
    useCallback(() => {
      void fetchMaintenances(true);
    }, [fetchMaintenances])
  );

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return records;
    return records.filter((item) => {
      const text = [
        item.asset?.nama_barang,
        item.asset?.kode_barang,
        item.deskripsi,
        item.tanggal_service,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return text.includes(q);
    });
  }, [records, searchQuery]);

  const totalCost = useMemo(
    () =>
      filteredRecords.reduce((acc, item) => {
        const val = Number(item.biaya ?? 0);
        return acc + (Number.isFinite(val) ? val : 0);
      }, 0),
    [filteredRecords]
  );

  const handleBack = () => {
    if (nav?.canGoBack?.()) nav.goBack();
    else nav?.navigate?.("Lainnya");
  };

  return (
    <BmnShell
      title="Pemeliharaan BMN"
      subtitle="Riwayat servis & perawatan aset"
      onBackPress={handleBack}
      backAccessibilityLabel="Kembali"
      headerRightExtra={
        <TouchableOpacity
          testID="bmn-maintenance-refresh-btn"
          onPress={() => void fetchMaintenances(true)}
          style={styles.headerRefreshHit}
          accessibilityRole="button"
          accessibilityLabel="Muat ulang riwayat pemeliharaan"
          activeOpacity={0.75}
        >
          <View style={[styles.headerRefreshVisual, { backgroundColor: colors.headerControlBg }]}>
            <Ionicons name="refresh-outline" size={18} color={colors.accentFg} />
          </View>
        </TouchableOpacity>
      }
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void fetchMaintenances(true)}
            tintColor={colors.accentFg}
            colors={[colors.accentSolid]}
          />
        }
        contentContainerStyle={[
          styles.content,
          { maxWidth: r.size.maxContentWidth, width: "100%", alignSelf: "center" },
        ]}
      >
        <View style={[styles.summaryCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
          <View style={[styles.summaryIcon, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}>
            <Ionicons name="construct-outline" size={22} color={colors.accentFg} />
          </View>
          <View style={styles.summaryCol}>
            <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Riwayat Servis Aset</Text>
            <Text style={[styles.summaryValue, { color: colors.textDark }]}>
              {filteredRecords.length} Catatan
            </Text>
          </View>
          <View style={styles.summaryRight}>
            <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Akumulasi Biaya</Text>
            <Text style={[styles.summaryCost, { color: colors.accentFg }]}>
              {formatCurrencyIdr(totalCost)}
            </Text>
          </View>
        </View>

        <View
          style={[
            styles.searchBox,
            { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
            shadowXs,
          ]}
        >
          <Ionicons name="search-outline" size={18} color={colors.textMuted} />
          <TextInput
            testID="bmn-maintenance-search-input"
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Cari aset, kode barang, atau deskripsi servis..."
            placeholderTextColor={colors.textMuted}
            style={[styles.searchInput, { color: colors.textDark }]}
          />
          {searchQuery.length > 0 ? (
            <TouchableOpacity
              testID="bmn-maintenance-search-clear"
              onPress={() => setSearchQuery("")}
              accessibilityRole="button"
              accessibilityLabel="Bersihkan pencarian"
            >
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

        {loading && records.length === 0 ? (
          <View style={styles.centerState}>
            <ActivityIndicator size="large" color={colors.accentFg} />
            <Text style={[styles.stateText, { color: colors.textMuted }]}>
              Memuat riwayat pemeliharaan...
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
            <Text style={[styles.emptyTitle, { color: colors.textDark }]}>Gagal Memuat Data</Text>
            <Text style={[styles.stateText, { color: colors.textMuted }]}>{error}</Text>
            <TouchableOpacity
              onPress={() => void fetchMaintenances()}
              style={[styles.retryBtn, { backgroundColor: colors.accentSolid }]}
            >
              <Text style={[styles.retryBtnText, { color: colors.accentOnSolid }]}>Coba Lagi</Text>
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
            <Ionicons name="construct-outline" size={38} color={colors.textMuted} />
            <Text style={[styles.emptyTitle, { color: colors.textDark }]}>Belum Ada Riwayat Servis</Text>
            <Text style={[styles.stateText, { color: colors.textMuted }]}>
              {searchQuery.trim()
                ? "Tidak ada catatan pemeliharaan yang cocok dengan kata kunci."
                : "Belum ada catatan pemeliharaan BMN yang tercatat."}
            </Text>
          </View>
        ) : (
          <View style={styles.listStack}>
            {filteredRecords.map((item) => {
              const targetAssetId = item.asset_id ?? item.asset?.id;
              return (
                <TouchableOpacity
                  key={String(item.id)}
                  testID={`bmn-maintenance-card-${item.id}`}
                  disabled={!targetAssetId}
                  onPress={() => targetAssetId && nav?.navigate?.("BmnDetail", { id: targetAssetId })}
                  activeOpacity={0.82}
                  accessibilityRole={targetAssetId ? "button" : undefined}
                  style={[
                    styles.recordCard,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                    shadowXs,
                  ]}
                >
                  <View style={styles.recordHeader}>
                    <View style={styles.recordTitleWrap}>
                      <Text style={[styles.assetName, { color: colors.textDark }]} numberOfLines={2}>
                        {item.asset?.nama_barang || "Aset BMN"}
                      </Text>
                      {item.asset?.kode_barang ? (
                        <Text style={[styles.assetCode, { color: colors.accentFg }]}>
                          {item.asset.kode_barang}
                        </Text>
                      ) : null}
                    </View>
                    <View
                      style={[
                        styles.costPill,
                        { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                      ]}
                    >
                      <Text style={[styles.costPillText, { color: colors.accentFg }]}>
                        {formatCurrencyIdr(item.biaya)}
                      </Text>
                    </View>
                  </View>

                  {item.deskripsi ? (
                    <Text style={[styles.descText, { color: colors.textSecondary }]}>
                      {item.deskripsi}
                    </Text>
                  ) : null}

                  <View style={[styles.recordFooter, { borderTopColor: colors.glassBorder }]}>
                    <View style={styles.dateRow}>
                      <Ionicons name="calendar-outline" size={13} color={colors.textMuted} />
                      <Text style={[styles.dateText, { color: colors.textMuted }]}>
                        Tanggal Servis: {formatServiceDate(item.tanggal_service)}
                      </Text>
                    </View>
                    {targetAssetId ? (
                      <View style={styles.detailCue}>
                        <Text style={[styles.detailCueText, { color: colors.accentFg }]}>Detail Aset</Text>
                        <Ionicons name="chevron-forward" size={14} color={colors.accentFg} />
                      </View>
                    ) : null}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>
    </BmnShell>
  );
}

const styles = StyleSheet.create({
  headerRefreshHit: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  headerRefreshVisual: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    padding: 16,
    paddingBottom: 40,
    gap: 12,
  },
  summaryCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  summaryIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  summaryCol: {
    flex: 1,
    minWidth: 0,
  },
  summaryRight: {
    alignItems: "flex-end",
  },
  summaryLabel: {
    fontSize: 12,
    fontWeight: "500",
    fontFamily: BMN_FONT_FAMILY,
  },
  summaryValue: {
    fontSize: 18,
    fontWeight: "600",
    fontFamily: BMN_FONT_FAMILY,
    fontVariant: ["tabular-nums"],
    marginTop: 2,
  },
  summaryCost: {
    fontSize: 14,
    fontWeight: "600",
    fontFamily: BMN_FONT_FAMILY,
    fontVariant: ["tabular-nums"],
    marginTop: 2,
  },
  searchBox: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: BMN_FONT_FAMILY,
    paddingVertical: 8,
  },
  centerState: {
    paddingVertical: 56,
    alignItems: "center",
    gap: 10,
  },
  stateText: {
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: BMN_FONT_FAMILY,
    textAlign: "center",
  },
  emptyCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 24,
    alignItems: "center",
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: "600",
    fontFamily: BMN_FONT_FAMILY,
    marginTop: 4,
  },
  retryBtn: {
    marginTop: 8,
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  retryBtnText: {
    fontSize: 13.5,
    fontWeight: "600",
    fontFamily: BMN_FONT_FAMILY,
  },
  listStack: {
    gap: 10,
  },
  recordCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  recordHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  recordTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  assetName: {
    fontSize: 14,
    fontWeight: "600",
    fontFamily: BMN_FONT_FAMILY,
  },
  assetCode: {
    fontSize: 12,
    fontWeight: "500",
    fontFamily: BMN_FONT_FAMILY,
    fontVariant: ["tabular-nums"],
    marginTop: 2,
  },
  costPill: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  costPillText: {
    fontSize: 12,
    fontWeight: "600",
    fontFamily: BMN_FONT_FAMILY,
    fontVariant: ["tabular-nums"],
  },
  descText: {
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: BMN_FONT_FAMILY,
  },
  recordFooter: {
    borderTopWidth: 1,
    paddingTop: 9,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  dateRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  dateText: {
    fontSize: 12,
    fontWeight: "500",
    fontFamily: BMN_FONT_FAMILY,
    fontVariant: ["tabular-nums"],
  },
  detailCue: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  detailCueText: {
    fontSize: 12,
    fontWeight: "600",
    fontFamily: BMN_FONT_FAMILY,
  },
});
