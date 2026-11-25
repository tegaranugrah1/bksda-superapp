import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import { useForegroundRefresh } from "@/hooks/useForegroundRefresh";
import { LoadingSkeleton } from "@/components/LoadingSkeleton";
import { ErrorState } from "@/components/ErrorState";
import { EmptyState } from "@/components/EmptyState";
import { apiClient } from "@/lib/api/client";
import { PortalSegmentedControl, type PortalSegmentItem } from "@/features/dashboard/PortalSegmentedControl";
import { useAssets } from "../useAssets";
import AssetCard from "../components/AssetCard";
import { BmnStackParamList, AssetListItem } from "../types";
import AssetFilterSheet, { FilterState } from "../components/AssetFilterSheet";
import { BMN_FONT_FAMILY, BmnShell, BmnTransitionView, useBmnTheme } from "../BmnShell";
import { computeAssetConditionSummary } from "../components/ConditionDistributionRing";

type KondisiFilterKey = "all" | "baik" | "rusak-ringan" | "rusak-berat";

interface ConditionStatsCounts {
  total: number;
  baik: number;
  rusakRingan: number;
  rusakBerat: number;
}

async function fetchConditionStatsSummary(): Promise<ConditionStatsCounts | null> {
  const getter = (apiClient as any)?.get;
  if (typeof getter !== "function") return null;
  try {
    const response = await getter("/bmn/dashboard/stats");
    const d = response?.data?.data ?? response?.data;
    if (d && typeof d === "object") {
      const summary = computeAssetConditionSummary(d.total_asset, d.asset_by_condition);
      return {
        total: summary.totalAssets,
        baik: summary.baik,
        rusakRingan: summary.rusakRingan,
        rusakBerat: summary.rusakBerat,
      };
    }
  } catch {
    // Keep list functional if optional count summary fails.
  }
  return null;
}

export default function BmnListScreen({ navigation: propNavigation, route }: any = {}) {
  const { colors, r, shadowXs, bottomInset } = useBmnTheme();
  const fallbackNavigation = useNavigation<any>();
  const navigation = propNavigation || fallbackNavigation;

  const incomingKondisi = route?.params?.initialKondisi as string | undefined;
  const incomingNonce = route?.params?.filterNonce as number | undefined;

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [filters, setFilters] = useState<FilterState>(() =>
    incomingKondisi ? { kondisi: incomingKondisi } : {}
  );
  const [filterVisible, setFilterVisible] = useState(false);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [conditionCounts, setConditionCounts] = useState<ConditionStatsCounts | null>(null);

  const paramSyncKey =
    incomingNonce !== undefined || incomingKondisi !== undefined
      ? `${incomingKondisi ?? ""}:${incomingNonce ?? ""}`
      : null;
  const [lastSyncedParamKey, setLastSyncedParamKey] = useState<string | null>(paramSyncKey);
  if (paramSyncKey !== null && paramSyncKey !== lastSyncedParamKey) {
    setLastSyncedParamKey(paramSyncKey);
    setFilters((prev) => ({ ...prev, kondisi: incomingKondisi }));
  }

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(search);
    }, 400);

    return () => {
      clearTimeout(handler);
    };
  }, [search]);

  useEffect(() => {
    let active = true;
    void fetchConditionStatsSummary().then((nextCounts) => {
      if (active && nextCounts) {
        setConditionCounts(nextCounts);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const {
    items,
    isLoading,
    error,
    isRefreshing,
    refetch,
    goToPage,
    page,
    total,
    hasNextPage,
    isFetchingNextPage,
  } = useAssets({
    search: debouncedSearch,
    kondisi: filters.kondisi,
    jenis_bmn: filters.jenis_bmn,
    lokasi_ruang: filters.lokasi_ruang,
  });
  useForegroundRefresh(refetch, { enabled: items.length > 0, staleMs: 60_000 });

  const handleRefreshAll = () => {
    refetch();
    void fetchConditionStatsSummary().then((nextCounts) => {
      if (nextCounts) {
        setConditionCounts(nextCounts);
      }
    });
  };

  const handleApplyFilters = (newFilters: FilterState) => {
    setFilters(newFilters);
  };

  const handleSelectKondisiTab = (kondisi?: FilterState["kondisi"]) => {
    setFilters((prev) => ({ ...prev, kondisi }));
  };

  const handleAssetPress = (asset: AssetListItem) => {
    (navigation as { navigate: (name: keyof BmnStackParamList, params: { id: string | number }) => void }).navigate(
      "BmnDetail",
      { id: asset.id }
    );
  };

  const numColumns = viewMode === "grid" ? r.grid.bmnCols : 1;

  const renderItem = ({ item }: { item: AssetListItem }) => {
    if (viewMode === "grid" && numColumns > 1) {
      return (
        <View style={[styles.gridCell, { width: `${100 / numColumns}%` }]}>
          <AssetCard asset={item} variant="grid" onPress={() => handleAssetPress(item)} />
        </View>
      );
    }
    if (viewMode === "grid") {
      return (
        <View style={styles.singleGridCell}>
          <AssetCard asset={item} variant="grid" onPress={() => handleAssetPress(item)} />
        </View>
      );
    }
    return <AssetCard asset={item} variant="list" onPress={() => handleAssetPress(item)} />;
  };

  const renderFooter = () => (
    <View style={[styles.pagination, { borderTopColor: colors.divider }]}>
      <TouchableOpacity
        onPress={() => goToPage(page - 1)}
        disabled={page <= 1 || isLoading || isFetchingNextPage}
        accessibilityRole="button"
        accessibilityLabel="Halaman sebelumnya"
        style={[
          styles.pageBtn,
          {
            backgroundColor: colors.cardBg,
            borderColor: colors.glassBorder,
            opacity: page <= 1 || isLoading || isFetchingNextPage ? 0.45 : 1,
          },
        ]}
      >
        <Text style={[styles.pageBtnArrow, { color: page > 1 ? colors.headingText : colors.textSecondary }]}>‹</Text>
      </TouchableOpacity>
      <Text style={[styles.paginationText, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}>
        {`Halaman ${page}`}
      </Text>
      <TouchableOpacity
        onPress={() => goToPage(page + 1)}
        disabled={!hasNextPage || isLoading || isFetchingNextPage}
        accessibilityRole="button"
        accessibilityLabel="Halaman berikutnya"
        style={[
          styles.pageBtn,
          {
            backgroundColor: colors.cardBg,
            borderColor: colors.glassBorder,
            opacity: !hasNextPage || isLoading || isFetchingNextPage ? 0.45 : 1,
          },
        ]}
      >
        {isFetchingNextPage ? (
          <ActivityIndicator size="small" color={colors.accentFg} />
        ) : (
          <Text style={[styles.pageBtnArrow, { color: hasNextPage ? colors.headingText : colors.textSecondary }]}>
            ›
          </Text>
        )}
      </TouchableOpacity>
    </View>
  );

  const hasExtraFilter = Boolean(filters.jenis_bmn || filters.lokasi_ruang);
  const showConditionCounts = Boolean(conditionCounts && !debouncedSearch.trim() && !hasExtraFilter);

  const activeSegmentKey: KondisiFilterKey =
    filters.kondisi === "Baik"
      ? "baik"
      : filters.kondisi === "Rusak Ringan"
      ? "rusak-ringan"
      : filters.kondisi === "Rusak Berat"
      ? "rusak-berat"
      : "all";

  const segmentValueByKey: Record<KondisiFilterKey, FilterState["kondisi"]> = {
    all: undefined,
    baik: "Baik",
    "rusak-ringan": "Rusak Ringan",
    "rusak-berat": "Rusak Berat",
  };

  const segmentItems: PortalSegmentItem[] = [
    {
      key: "all",
      label: "Semua",
      count: showConditionCounts ? conditionCounts!.total.toLocaleString("id-ID") : undefined,
      tone: "primary",
      testID: "bmn-asset-filter-all",
    },
    {
      key: "baik",
      label: "Baik",
      count: showConditionCounts ? conditionCounts!.baik.toLocaleString("id-ID") : undefined,
      tone: "success",
      testID: "bmn-asset-filter-baik",
    },
    {
      key: "rusak-ringan",
      label: "Rusak Ringan",
      count: showConditionCounts ? conditionCounts!.rusakRingan.toLocaleString("id-ID") : undefined,
      tone: "warning",
      testID: "bmn-asset-filter-rusak-ringan",
    },
    {
      key: "rusak-berat",
      label: "Rusak Berat",
      count: showConditionCounts ? conditionCounts!.rusakBerat.toLocaleString("id-ID") : undefined,
      tone: "danger",
      testID: "bmn-asset-filter-rusak-berat",
    },
  ];

  const subtitleText =
    typeof total === "number"
      ? `Total ${total.toLocaleString("id-ID")} Aset BMN`
      : "Katalog seluruh Barang Milik Negara.";

  const renderContent = () => {
    if (isLoading && items.length === 0) {
      return (
        <View style={{ flex: 1, paddingVertical: 12 }}>
          <LoadingSkeleton variant="card" count={3} />
        </View>
      );
    }

    if (error && items.length === 0) {
      return (
        <View style={{ flex: 1, justifyContent: "center" }}>
          <ErrorState
            title="Gagal Memuat Data"
            message={error.message || "Terjadi kesalahan saat mengambil daftar aset. Silakan coba lagi."}
            onRetry={handleRefreshAll}
          />
        </View>
      );
    }

    if (items.length === 0) {
      return (
        <View style={{ flex: 1, justifyContent: "center" }}>
          <EmptyState
            title="Tidak Ada Aset"
            message="Aset BMN tidak ditemukan. Coba hapus filter atau cari dengan kata kunci lain."
          />
        </View>
      );
    }

    return (
      <FlatList
        key={`bmn-assets-${viewMode}-${numColumns}`}
        data={items}
        renderItem={renderItem}
        keyExtractor={(item) => String(item.id)}
        numColumns={numColumns}
        columnWrapperStyle={numColumns > 1 ? styles.gridRow : undefined}
        contentContainerStyle={{
          paddingBottom: bottomInset,
          marginHorizontal: numColumns > 1 ? -5 : 0,
        }}
        showsVerticalScrollIndicator={false}
        onRefresh={handleRefreshAll}
        refreshing={isRefreshing}
        onEndReached={undefined}
        ListFooterComponent={renderFooter}
      />
    );
  };

  return (
    <BmnShell title="Data Aset" subtitle={subtitleText}>
      <View
        style={[
          styles.container,
          { maxWidth: r.size.maxContentWidth, width: "100%", alignSelf: "center" },
        ]}
      >
        {/* Single-row toolbar: Search + View toggle + Filter + Refresh */}
        <View style={styles.searchToolbarRow}>
          <View
            style={[
              styles.searchBox,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              shadowXs,
            ]}
          >
            <Ionicons name="search-outline" size={17} color={colors.textSecondary} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Cari nama, kode, atau merk aset..."
              placeholderTextColor={colors.textSecondary}
              accessibilityLabel="Cari aset BMN"
              style={[styles.searchInput, { color: colors.textDark, fontFamily: BMN_FONT_FAMILY }]}
            />
            {search.length > 0 ? (
              <TouchableOpacity
                onPress={() => setSearch("")}
                accessibilityRole="button"
                accessibilityLabel="Bersihkan pencarian"
                style={styles.searchClearBtn}
              >
                <Ionicons name="close-circle" size={17} color={colors.textSecondary} />
              </TouchableOpacity>
            ) : null}
          </View>

          <View
            testID="bmn-view-toggle"
            style={[
              styles.viewToggleBox,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              shadowXs,
            ]}
          >
            <TouchableOpacity
              testID="bmn-view-grid"
              style={[
                styles.viewToggleBtn,
                viewMode === "grid" && { backgroundColor: colors.accentSolid },
              ]}
              onPress={() => setViewMode("grid")}
              accessibilityRole="button"
              accessibilityLabel="Tampilan Grid"
              accessibilityState={{ selected: viewMode === "grid" }}
              activeOpacity={0.8}
            >
              <Ionicons
                name="grid-outline"
                size={17}
                color={viewMode === "grid" ? colors.accentOnSolid : colors.textSecondary}
              />
            </TouchableOpacity>
            <TouchableOpacity
              testID="bmn-view-list"
              style={[
                styles.viewToggleBtn,
                viewMode === "list" && { backgroundColor: colors.accentSolid },
              ]}
              onPress={() => setViewMode("list")}
              accessibilityRole="button"
              accessibilityLabel="Tampilan List"
              accessibilityState={{ selected: viewMode === "list" }}
              activeOpacity={0.8}
            >
              <Ionicons
                name="list-outline"
                size={17}
                color={viewMode === "list" ? colors.accentOnSolid : colors.textSecondary}
              />
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            testID="bmn-aset-filter-btn"
            style={[
              styles.toolIconBtn,
              {
                backgroundColor: hasExtraFilter ? colors.activeSurface : colors.cardBg,
                borderColor: hasExtraFilter ? colors.accentSolid : colors.glassBorder,
              },
              shadowXs,
            ]}
            onPress={() => setFilterVisible(true)}
            accessibilityRole="button"
            accessibilityLabel="Filter BMN"
            activeOpacity={0.8}
          >
            <Ionicons
              name="options-outline"
              size={18}
              color={hasExtraFilter ? colors.accentFg : colors.textSecondary}
            />
          </TouchableOpacity>

          <TouchableOpacity
            testID="bmn-aset-refresh-btn"
            style={[
              styles.toolIconBtn,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              shadowXs,
            ]}
            onPress={handleRefreshAll}
            accessibilityRole="button"
            accessibilityLabel="Muat ulang daftar aset"
            activeOpacity={0.8}
          >
            <Ionicons name="refresh" size={18} color={colors.accentFg} />
          </TouchableOpacity>
        </View>

        <PortalSegmentedControl
          testID="bmn-asset-filter-strip"
          items={segmentItems}
          value={activeSegmentKey}
          onChange={(key) => handleSelectKondisiTab(segmentValueByKey[key as KondisiFilterKey])}
          colors={colors}
          variant="primary"
          fontFamily={BMN_FONT_FAMILY}
          style={styles.segmentStrip}
        />

        <BmnTransitionView
          testID="bmn-asset-list-transition"
          transitionKey={`${viewMode}:${filters.kondisi || "all"}:${page || 1}`}
          variant="tab"
          style={styles.listMotionWrap}
        >
          {renderContent()}
        </BmnTransitionView>
      </View>

      <AssetFilterSheet
        key={filterVisible ? "visible" : "hidden"}
        visible={filterVisible}
        onClose={() => setFilterVisible(false)}
        filters={filters}
        onApply={handleApplyFilters}
      />
    </BmnShell>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  searchToolbarRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 10,
  },
  searchBox: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    paddingVertical: 8,
  },
  searchClearBtn: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  viewToggleBox: {
    flexDirection: "row",
    alignItems: "center",
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    padding: 3,
    gap: 2,
    flexShrink: 0,
  },
  viewToggleBtn: {
    width: 34,
    height: "100%",
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  toolIconBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  segmentStrip: {
    marginBottom: 10,
  },
  gridRow: {
    alignItems: "stretch",
  },
  gridCell: {
    paddingHorizontal: 5,
    marginBottom: 10,
  },
  singleGridCell: {
    marginBottom: 10,
  },
  listMotionWrap: {
    flex: 1,
    minHeight: 0,
  },
  pagination: {
    minHeight: 58,
    borderTopWidth: 1,
    marginTop: 8,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 12,
  },
  pageBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  pageBtnArrow: {
    fontSize: 18,
    fontWeight: "600",
    lineHeight: 20,
  },
  paginationText: {
    fontSize: 12,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
});
