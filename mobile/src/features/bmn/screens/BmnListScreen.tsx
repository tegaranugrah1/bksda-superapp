import React, { useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useForegroundRefresh } from '@/hooks/useForegroundRefresh';
import { LoadingSkeleton } from '@/components/LoadingSkeleton';
import { ErrorState } from '@/components/ErrorState';
import { EmptyState } from '@/components/EmptyState';
import { SearchInput } from '@/components/SearchInput';
import { IconButton } from '@/components/IconButton';
import { useAssets } from '../useAssets';
import AssetCard from '../components/AssetCard';
import { BmnStackParamList } from '../navigation/BmnNavigator';
import { AssetListItem } from '../types';
import AssetFilterSheet, { FilterState } from '../components/AssetFilterSheet';
import { BmnShell, BmnTransitionView, useBmnTheme } from '../BmnShell';

type KondisiFilterKey = 'all' | 'baik' | 'rusak-ringan' | 'rusak-berat';

export default function BmnListScreen() {
  const { spacing } = useAppTheme();
  const { colors, r, shadowXs, bottomInset } = useBmnTheme();
  const navigation = useNavigation<NativeStackNavigationProp<BmnStackParamList>>();
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filters, setFilters] = useState<FilterState>({});
  const [filterVisible, setFilterVisible] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  React.useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(search);
    }, 400);

    return () => {
      clearTimeout(handler);
    };
  }, [search]);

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

  const handleApplyFilters = (newFilters: FilterState) => {
    setFilters(newFilters);
  };

  const handleSelectKondisiTab = (kondisi?: FilterState['kondisi']) => {
    setFilters((prev) => ({ ...prev, kondisi }));
  };

  const handleAssetPress = (asset: AssetListItem) => {
    navigation.navigate('BmnDetail', { id: asset.id });
  };

  const numColumns = viewMode === 'grid' ? r.grid.bmnCols : 1;

  const renderItem = ({ item }: { item: AssetListItem }) => {
    if (viewMode === 'grid' && numColumns > 1) {
      return (
        <View style={[styles.gridCell, { width: `${100 / numColumns}%` }]}>
          <AssetCard asset={item} variant="grid" onPress={() => handleAssetPress(item)} />
        </View>
      );
    }
    if (viewMode === 'grid') {
      return (
        <View style={styles.singleGridCell}>
          <AssetCard asset={item} variant="grid" onPress={() => handleAssetPress(item)} />
        </View>
      );
    }
    return <AssetCard asset={item} variant="list" onPress={() => handleAssetPress(item)} />;
  };

  const renderFooter = () => (
    <View style={[styles.pagination, { borderTopColor: colors.glassBorder }]}>
      <IconButton
        icon={<Text style={{ color: page > 1 ? colors.textDark : colors.textMuted }}>‹</Text>}
        onPress={() => goToPage(page - 1)}
        disabled={page <= 1 || isLoading || isFetchingNextPage}
        accessibilityLabel="Halaman sebelumnya"
      />
      <Text style={[styles.paginationText, { color: colors.textMuted }]}>Halaman {page}</Text>
      <IconButton
        icon={
          isFetchingNextPage ? (
            <ActivityIndicator size="small" color={colors.accentFg} />
          ) : (
            <Text style={{ color: hasNextPage ? colors.textDark : colors.textMuted }}>›</Text>
          )
        }
        onPress={() => goToPage(page + 1)}
        disabled={!hasNextPage || isLoading || isFetchingNextPage}
        accessibilityLabel="Halaman berikutnya"
      />
    </View>
  );

  const kondisiTabs: {
    key: KondisiFilterKey;
    label: string;
    value?: FilterState['kondisi'];
    accent: string;
    activeBg: string;
    activeBorder: string;
    activeFg: string;
  }[] = [
    {
      key: 'all',
      label: 'Semua',
      value: undefined,
      accent: colors.accentFg,
      activeBg: colors.accentSoft,
      activeBorder: colors.accentSoftBorder,
      activeFg: colors.accentFg,
    },
    {
      key: 'baik',
      label: 'Baik',
      value: 'Baik',
      accent: colors.successFg,
      activeBg: colors.successBg,
      activeBorder: colors.successBorder,
      activeFg: colors.successFg,
    },
    {
      key: 'rusak-ringan',
      label: 'Rusak Ringan',
      value: 'Rusak Ringan',
      accent: colors.warningFg,
      activeBg: colors.warningBg,
      activeBorder: colors.warningBorder,
      activeFg: colors.warningFg,
    },
    {
      key: 'rusak-berat',
      label: 'Rusak Berat',
      value: 'Rusak Berat',
      accent: colors.dangerFg,
      activeBg: colors.dangerBg,
      activeBorder: colors.dangerBorder,
      activeFg: colors.dangerFg,
    },
  ];

  const hasExtraFilter = Boolean(filters.jenis_bmn || filters.lokasi_ruang);
  const subtitleText =
    typeof total === 'number'
      ? `Total ${total.toLocaleString('id-ID')} Aset BMN`
      : 'Katalog seluruh Barang Milik Negara.';

  const floatingTitleCard = (
    <View
      testID="bmn-aset-title-card"
      style={[
        styles.titleCard,
        { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
        shadowXs,
      ]}
    >
      <View style={styles.titleTextWrap}>
        <Text style={[styles.titleText, { color: colors.textDark, fontSize: r.type.xl }]} numberOfLines={1}>
          Data Aset
        </Text>
        <Text style={[styles.subtitleText, { color: colors.textMuted }]} numberOfLines={1}>
          {subtitleText}
        </Text>
      </View>
      <View style={styles.titleActionsRow}>
        <TouchableOpacity
          testID="bmn-aset-filter-btn"
          style={[
            styles.titleIconBtn,
            {
              backgroundColor: hasExtraFilter ? colors.accentSoft : colors.surfaceMuted,
              borderColor: hasExtraFilter ? colors.accentSoftBorder : colors.glassBorder,
            },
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
            styles.titleIconBtn,
            { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
          ]}
          onPress={refetch}
          accessibilityRole="button"
          accessibilityLabel="Muat ulang daftar aset"
          activeOpacity={0.8}
        >
          <Ionicons name="refresh" size={18} color={colors.accentFg} />
        </TouchableOpacity>
      </View>
    </View>
  );

  const renderContent = () => {
    if (isLoading && items.length === 0) {
      return (
        <View style={{ flex: 1, paddingVertical: spacing.md }}>
          <LoadingSkeleton variant="card" count={3} />
        </View>
      );
    }

    if (error && items.length === 0) {
      return (
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <ErrorState
            title="Gagal Memuat Data"
            message={error.message || 'Terjadi kesalahan saat mengambil daftar aset. Silakan coba lagi.'}
            onRetry={refetch}
          />
        </View>
      );
    }

    if (items.length === 0) {
      return (
        <View style={{ flex: 1, justifyContent: 'center' }}>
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
        onRefresh={refetch}
        refreshing={isRefreshing}
        onEndReached={undefined}
        ListFooterComponent={renderFooter}
      />
    );
  };

  return (
    <BmnShell floatingHeader={floatingTitleCard}>
      <View
        style={[
          styles.container,
          { maxWidth: r.size.maxContentWidth, width: '100%', alignSelf: 'center' },
        ]}
      >
        <View style={styles.searchToolbarRow}>
          <View style={styles.searchInputWrap}>
            <SearchInput
              value={search}
              onChangeText={setSearch}
              placeholder="Cari nama, kode, atau merk aset..."
              onClear={() => setSearch('')}
            />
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
                viewMode === 'grid' && { backgroundColor: colors.accentSolid },
              ]}
              onPress={() => setViewMode('grid')}
              accessibilityRole="button"
              accessibilityLabel="Tampilan Grid"
              accessibilityState={{ selected: viewMode === 'grid' }}
              activeOpacity={0.8}
            >
              <Ionicons
                name="grid-outline"
                size={18}
                color={viewMode === 'grid' ? colors.accentOnSolid : colors.textMuted}
              />
            </TouchableOpacity>
            <TouchableOpacity
              testID="bmn-view-list"
              style={[
                styles.viewToggleBtn,
                viewMode === 'list' && { backgroundColor: colors.accentSolid },
              ]}
              onPress={() => setViewMode('list')}
              accessibilityRole="button"
              accessibilityLabel="Tampilan List"
              accessibilityState={{ selected: viewMode === 'list' }}
              activeOpacity={0.8}
            >
              <Ionicons
                name="list-outline"
                size={18}
                color={viewMode === 'list' ? colors.accentOnSolid : colors.textMuted}
              />
            </TouchableOpacity>
          </View>
        </View>

        <ScrollView
          testID="bmn-asset-filter-strip"
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.filterStripScroll}
          contentContainerStyle={styles.filterRow}
        >
          {kondisiTabs.map((tab) => {
            const active = filters.kondisi === tab.value;
            return (
              <TouchableOpacity
                key={tab.key}
                testID={`bmn-asset-filter-${tab.key}`}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active ? tab.activeBg : colors.cardBg,
                    borderColor: active ? tab.activeBorder : colors.glassBorder,
                  },
                ]}
                onPress={() => handleSelectKondisiTab(tab.value)}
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
                    styles.filterChipDot,
                    { color: active ? tab.activeFg : tab.accent },
                  ]}
                  numberOfLines={1}
                >
                  {active ? '●' : '○'}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <BmnTransitionView
          testID="bmn-asset-list-transition"
          transitionKey={`${viewMode}:${filters.kondisi || 'all'}:${page || 1}`}
          variant="tab"
          style={styles.listMotionWrap}
        >
          {renderContent()}
        </BmnTransitionView>
      </View>

      <AssetFilterSheet
        key={filterVisible ? 'visible' : 'hidden'}
        visible={filterVisible}
        onClose={() => setFilterVisible(false)}
        filters={filters}
        onApply={handleApplyFilters}
      />
    </BmnShell>
  );
}

const styles = StyleSheet.create({
  titleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  subtitleText: {
    fontSize: 12.5,
    fontWeight: '500',
    marginTop: 2,
  },
  titleActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  titleIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  container: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  searchToolbarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  searchInputWrap: {
    flex: 1,
  },
  viewToggleBox: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    padding: 3,
    gap: 2,
  },
  viewToggleBtn: {
    width: 38,
    height: '100%',
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridRow: {
    alignItems: 'stretch',
  },
  gridCell: {
    paddingHorizontal: 5,
    marginBottom: 10,
  },
  singleGridCell: {
    marginBottom: 10,
  },
  filterStripScroll: {
    flexGrow: 0,
    marginBottom: 10,
  },
  filterRow: {
    gap: 8,
    paddingRight: 16,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  filterChipTextActive: {
    fontWeight: '700',
  },
  filterChipDot: {
    fontSize: 11,
    fontWeight: '800',
  },
  listMotionWrap: {
    flex: 1,
    minHeight: 0,
  },
  pagination: {
    minHeight: 58,
    borderTopWidth: 1,
    marginTop: 8,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
  },
  paginationText: {
    fontSize: 12,
    fontWeight: '700',
  },
});
