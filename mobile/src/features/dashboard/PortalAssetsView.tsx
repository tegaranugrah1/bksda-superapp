import { BmnPhotoImage } from "@/components/BmnPhotoImage";
import React from "react";
import { View, Text, TouchableOpacity, ScrollView, TextInput, ActivityIndicator } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { GlassCard } from "@/components/ui/GlassCard";
import type { PortalViewProps, PortalServiceScreen } from "./portalViewTypes";
import type { PortalLoadStatus } from "./usePortalData";
import { getTonePalette, formatDateIndo } from "./portalHelpers";
import { getPrimaryAssetPhoto, formatAssetCondition, formatAssetMerkTipe, matchesAssetCategory } from "./portalAssetHelpers";

interface PortalAssetsViewProps extends PortalViewProps {
  showHeader?: boolean;
  myAssetsList: any[];
  activeLoansList: any[];
  assetsStatus?: PortalLoadStatus;
  loansStatus?: PortalLoadStatus;
  onRetry?: () => void;
  bmnActiveTab: "aset" | "pinjaman";
  bmnSearchQuery: string;
  bmnCategoryFilter: string;
  bmnViewMode: "grid" | "list";
  failedBmnThumbs: Record<string, boolean>;
  loanCheckNowTs: number;
  isLoanOverdue: (loan: any) => boolean;
  setLayananSubScreen: (value: PortalServiceScreen) => void;
  setBmnActiveTab: (value: "aset" | "pinjaman") => void;
  setBmnSearchQuery: (value: string) => void;
  setBmnCategoryFilter: (value: string) => void;
  setBmnViewMode: (value: "grid" | "list") => void;
  setFailedBmnThumbs: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
}

export function PortalAssetsView({
  showHeader = true,
  styles, colors, r,
  myAssetsList, activeLoansList,
  assetsStatus = "ready",
  loansStatus = "ready",
  onRetry,
  bmnActiveTab, bmnSearchQuery,
  bmnCategoryFilter, bmnViewMode, failedBmnThumbs, loanCheckNowTs,
  isLoanOverdue, setLayananSubScreen, setBmnActiveTab, setBmnSearchQuery,
  setBmnCategoryFilter, setBmnViewMode, setFailedBmnThumbs,
}: PortalAssetsViewProps) {
  const dividerColor = (colors as any).divider || colors.glassBorder;
  const inactiveSegText = (colors as any).headerSubText || colors.textSecondary;

  const failedPhotoUrls = Object.keys(failedBmnThumbs).filter(url => failedBmnThumbs[url]);
  const query = bmnSearchQuery.toLowerCase().trim();
  const matchesSearch = (item: any) =>
    !query ||
    String(item.nama_barang || "").toLowerCase().includes(query) ||
    String(item.kode_barang || "").toLowerCase().includes(query) ||
    String(item.nup || "").toLowerCase().includes(query) ||
    String(item.no_polisi || "").toLowerCase().includes(query) ||
    formatAssetMerkTipe(item).toLowerCase().includes(query);

  const filteredBmnAssets = myAssetsList.filter((item: any) => matchesSearch(item) && matchesAssetCategory(item, bmnCategoryFilter));
  const filteredBmnLoans = activeLoansList.filter(matchesSearch);

  const bmnCategoryCounts = {
    all: myAssetsList.length,
    kendaraan: myAssetsList.filter((item: any) => matchesAssetCategory(item, "kendaraan")).length,
    it: myAssetsList.filter((item: any) => matchesAssetCategory(item, "it")).length,
    peralatan: myAssetsList.filter((item: any) => matchesAssetCategory(item, "peralatan")).length,
  };
  const activeBmnItems = bmnActiveTab === "aset" ? filteredBmnAssets : filteredBmnLoans;
  const activeTabRawList = bmnActiveTab === "aset" ? myAssetsList : activeLoansList;
  const activeTabStatus = bmnActiveTab === "aset" ? assetsStatus : loansStatus;

  const resolveEmptyCopy = (): { testID: string; title: string; desc: string; icon: string } => {
    if (bmnActiveTab === "aset") {
      if (myAssetsList.length === 0) {
        return {
          testID: "bmn-empty-no-assets",
          icon: "cube-outline",
          title: "Belum ada aset tetap",
          desc: "Anda belum memiliki Barang Milik Negara yang tercatat atas nama Anda.",
        };
      }
      if (query.length > 0) {
        return {
          testID: "bmn-empty-search",
          icon: "search-outline",
          title: "Aset tidak ditemukan",
          desc: `Tidak ada Barang Milik Negara yang cocok dengan pencarian "${bmnSearchQuery.trim()}".`,
        };
      }
      return {
        testID: "bmn-empty-category",
        icon: "funnel-outline",
        title: "Tidak ada aset di kategori ini",
        desc: "Pilih kategori lain atau Semua untuk melihat daftar aset Anda.",
      };
    }
    if (activeLoansList.length === 0) {
      return {
        testID: "bmn-empty-no-loans",
        icon: "cube-outline",
        title: "Tidak ada pinjaman aktif",
        desc: "Anda tidak memiliki barang pinjaman yang sedang berjalan.",
      };
    }
    return {
      testID: "bmn-empty-loan-search",
      icon: "search-outline",
      title: "Pinjaman tidak ditemukan",
      desc: `Tidak ada pinjaman aktif yang cocok dengan pencarian "${bmnSearchQuery.trim()}".`,
    };
  };

  return (
    <>
      {showHeader && (
        <View style={styles.subScreenHeader}>
          <TouchableOpacity
            style={[styles.subScreenBackBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
            onPress={() => setLayananSubScreen("menu")}
            accessibilityRole="button"
            accessibilityLabel="Kembali ke menu layanan"
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={r.size.iconLg} color={colors.textDark} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={[styles.subScreenTitle, { color: colors.textDark }]}>Aset Saya</Text>
            <Text style={[styles.subScreenSubtitle, { color: colors.textMuted }]}>
              Barang Milik Negara & peminjaman operasional
            </Text>
          </View>
        </View>
      )}

      {/* Segmented Switcher [ Aset Tetap | Pinjaman Berjalan ] on Soft Sage surface */}
      <View
        testID="bmn-segmented-tabs"
        style={[styles.sfSegmentContainer, { backgroundColor: colors.accentSoft, marginBottom: 12 }]}
      >
        <TouchableOpacity
          testID="bmn-tab-aset"
          style={[styles.sfSegmentBtn, bmnActiveTab === "aset" && { backgroundColor: colors.accentSolid }]}
          onPress={() => setBmnActiveTab("aset")}
          accessibilityRole="button"
          accessibilityState={{ selected: bmnActiveTab === "aset" }}
          activeOpacity={0.8}
        >
          <Text
            style={[
              styles.sfSegmentText,
              { color: bmnActiveTab === "aset" ? colors.accentOnSolid : inactiveSegText },
              bmnActiveTab === "aset" && styles.sfSegmentTextActive,
            ]}
            numberOfLines={1}
          >
            {`Aset Tetap (${myAssetsList.length})`}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="bmn-tab-pinjaman"
          style={[styles.sfSegmentBtn, bmnActiveTab === "pinjaman" && { backgroundColor: colors.accentSolid }]}
          onPress={() => setBmnActiveTab("pinjaman")}
          accessibilityRole="button"
          accessibilityState={{ selected: bmnActiveTab === "pinjaman" }}
          activeOpacity={0.8}
        >
          <Text
            style={[
              styles.sfSegmentText,
              { color: bmnActiveTab === "pinjaman" ? colors.accentOnSolid : inactiveSegText },
              bmnActiveTab === "pinjaman" && styles.sfSegmentTextActive,
            ]}
            numberOfLines={1}
          >
            {`Pinjaman Berjalan (${activeLoansList.length})`}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Search Bar Input */}
      <View style={[styles.sfSearchInputRow, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
        <Ionicons name="search-outline" size={18} color={colors.textMuted} />
        <TextInput
          testID="bmn-search-input"
          style={[styles.searchInput, { color: colors.textDark }]}
          placeholder={bmnActiveTab === "aset" ? "Cari nama barang, merk, atau NUP..." : "Cari pinjaman aktif..."}
          placeholderTextColor={colors.textMuted}
          value={bmnSearchQuery}
          onChangeText={setBmnSearchQuery}
        />
        {bmnSearchQuery.length > 0 && (
          <TouchableOpacity
            style={styles.sfSearchClearBtn}
            accessibilityRole="button"
            accessibilityLabel="Hapus pencarian"
            onPress={() => setBmnSearchQuery("")}
          >
            <Ionicons name="close-circle" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        )}
      </View>

      {/* Category Filter Chips (Only when Aset Tetap tab is active) */}
      {bmnActiveTab === "aset" && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.catPillScrollView} contentContainerStyle={styles.catPillContent}>
          {[
            { key: "all", label: `Semua (${bmnCategoryCounts.all})` },
            { key: "kendaraan", label: `Kendaraan (${bmnCategoryCounts.kendaraan})` },
            { key: "it", label: `IT & PC (${bmnCategoryCounts.it})` },
            { key: "peralatan", label: `Peralatan (${bmnCategoryCounts.peralatan})` },
          ].map((pill) => {
            const active = bmnCategoryFilter === pill.key;
            return (
              <TouchableOpacity
                key={pill.key}
                testID={`bmn-cat-${pill.key}`}
                style={[
                  styles.catPillBtn,
                  {
                    backgroundColor: active ? colors.accentSoft : colors.cardBg,
                    borderColor: active ? colors.accentSoftBorder : colors.glassBorder,
                    minHeight: 38,
                    justifyContent: "center",
                  },
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setBmnCategoryFilter(pill.key)}
              >
                <Text
                  style={[
                    styles.catPillText,
                    { color: active ? colors.accentFg : colors.textSecondary },
                    active && styles.catPillTextActive,
                  ]}
                >
                  {pill.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}

      {/* View Switcher Toolbar */}
      <View style={styles.bmnViewToolbar}>
        <Text style={[styles.sfSectionHeading, { color: colors.textDark, fontSize: 15.5, flex: 1 }]}>
          {bmnActiveTab === "aset" ? "Daftar aset tetap" : "Daftar pinjaman aktif"}
          <Text style={{ color: colors.textMuted, fontWeight: "500" }}>
            {`  (${activeBmnItems.length})`}
          </Text>
        </Text>
        <View style={[styles.bmnViewToggleBox, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
          <TouchableOpacity
            testID="bmn-view-grid"
            style={[
              styles.bmnViewToggleBtn,
              { minWidth: 38, minHeight: 36 },
              bmnViewMode === "grid" && { backgroundColor: colors.accentSolid },
            ]}
            activeOpacity={0.8}
            onPress={() => setBmnViewMode("grid")}
            accessibilityRole="button"
            accessibilityLabel="Tampilan Grid"
            accessibilityState={{ selected: bmnViewMode === "grid" }}
          >
            <Ionicons
              name="grid-outline"
              size={r.size.iconMd}
              color={bmnViewMode === "grid" ? colors.accentOnSolid : colors.textSecondary}
            />
          </TouchableOpacity>
          <TouchableOpacity
            testID="bmn-view-list"
            style={[
              styles.bmnViewToggleBtn,
              { minWidth: 38, minHeight: 36 },
              bmnViewMode === "list" && { backgroundColor: colors.accentSolid },
            ]}
            activeOpacity={0.8}
            onPress={() => setBmnViewMode("list")}
            accessibilityRole="button"
            accessibilityLabel="Tampilan List"
            accessibilityState={{ selected: bmnViewMode === "list" }}
          >
            <Ionicons
              name="list-outline"
              size={r.size.iconMd}
              color={bmnViewMode === "list" ? colors.accentOnSolid : colors.textSecondary}
            />
          </TouchableOpacity>
        </View>
      </View>

      {/* Content Area */}
      {activeTabStatus === "loading" && activeTabRawList.length === 0 ? (
        <View
          testID="bmn-loading"
          style={[styles.sfInlineStatusCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder, marginTop: 12 }]}
        >
          <ActivityIndicator size="small" color={colors.accentFg} />
          <View style={styles.sfActivityRowBody}>
            <Text style={[styles.sfActivityRowTitle, { color: colors.textDark }]}>
              {bmnActiveTab === "aset" ? "Memuat daftar aset tetap" : "Memuat pinjaman aktif"}
            </Text>
            <Text style={[styles.sfActivityRowSub, { color: colors.textSecondary }]}>
              Sedang mengambil data inventaris terbaru...
            </Text>
          </View>
        </View>
      ) : activeTabStatus === "error" && activeTabRawList.length === 0 ? (
        <View
          testID="bmn-error"
          style={[styles.sfInlineStatusCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder, marginTop: 12 }]}
        >
          <Ionicons name="alert-circle-outline" size={20} color={colors.dangerFg} />
          <View style={styles.sfActivityRowBody}>
            <Text style={[styles.sfActivityRowTitle, { color: colors.textDark }]}>
              {bmnActiveTab === "aset" ? "Gagal memuat aset tetap" : "Gagal memuat pinjaman aktif"}
            </Text>
            <Text style={[styles.sfActivityRowSub, { color: colors.textSecondary }]}>
              Periksa koneksi lalu coba muat ulang.
            </Text>
          </View>
          {onRetry && (
            <TouchableOpacity
              testID="bmn-error-retry"
              style={[styles.sfRetryBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
              onPress={onRetry}
            >
              <Text style={[styles.sfRetryBtnText, { color: colors.accentFg }]}>Muat ulang</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : activeBmnItems.length === 0 ? (
        (() => {
          const empty = resolveEmptyCopy();
          return (
            <View
              testID={empty.testID}
              style={[
                styles.sfCompactEmptyCard,
                { backgroundColor: colors.cardBg, borderColor: colors.glassBorder, marginTop: 12 },
              ]}
            >
              <View style={[styles.sfActivityIconBox, { backgroundColor: bmnActiveTab === "aset" ? colors.accentSoft : colors.infoBg }]}>
                <Ionicons
                  name={empty.icon as any}
                  size={20}
                  color={bmnActiveTab === "aset" ? colors.accentFg : colors.infoFg}
                />
              </View>
              <View style={styles.sfCompactEmptyBody}>
                <Text style={[styles.sfCompactEmptyTitle, { color: colors.textDark }]}>
                  {empty.title}
                </Text>
                <Text style={[styles.sfCompactEmptySub, { color: colors.textSecondary }]}>
                  {empty.desc}
                </Text>
              </View>
            </View>
          );
        })()
      ) : bmnViewMode === "grid" ? (
        <View testID="bmn-grid-container" style={styles.bmnGrid}>
          {activeBmnItems.map((item: any, idx: number) => {
            const isLoanTab = bmnActiveTab === "pinjaman";
            const isLate = isLoanTab && isLoanOverdue(item);
            const photo = getPrimaryAssetPhoto(item, failedPhotoUrls);
            const thumbKey = `${bmnActiveTab}-grid-${item.loan_id || item.id || idx}`;
            const showPhoto = Boolean(photo);
            const condInfo = formatAssetCondition(item.kondisi);
            const condPal = getTonePalette(colors, condInfo.tone);
            const loanBadgePal = getTonePalette(colors, isLate ? "danger" : "info");
            const merkDisplay = formatAssetMerkTipe(item);
            const assetLokasi = item.lokasi || item.lokasi_ruang || item.lokasi_spesifik || "Balai KSDA";
            const dueRaw = item.due_date || item.tanggal_kembali;
            const dueDaysLeft = dueRaw
              ? Math.ceil((new Date(dueRaw).getTime() - loanCheckNowTs) / 86400000)
              : null;

            return (
              <View key={thumbKey} style={styles.bmnGridCol}>
                <GlassCard
                  style={[
                    styles.bmnGridCard,
                    {
                      backgroundColor: colors.cardBg,
                      borderColor: colors.glassBorder,
                    },
                  ]}
                >
                  {/* Top Photo / Placeholder Container */}
                  <View style={[styles.bmnGridPhotoWrap, { backgroundColor: colors.bgDark, borderBottomColor: dividerColor }]}>
                    {showPhoto ? (
                      <BmnPhotoImage
                        key={photo!.url}
                        source={{ uri: photo!.url }}
                        style={styles.bmnGridPhoto}
                        resizeMode="cover"
                        onError={() =>
                          setFailedBmnThumbs((prev) => ({ ...prev, [photo!.url]: true }))
                        }
                      />
                    ) : (
                      <View style={styles.bmnGridNoPhoto}>
                        <Ionicons name="camera-outline" size={r.size.iconLg} color={colors.textMuted} />
                        <Text style={[styles.bmnGridNoPhotoText, { color: colors.textMuted }]}>
                          {getPrimaryAssetPhoto(item) ? "Foto tidak dapat dimuat" : "Belum ada foto"}
                        </Text>
                      </View>
                    )}

                    {item.no_polisi && (
                      <View style={[styles.bmnGridPlateBadge, { backgroundColor: colors.infoBg, borderColor: colors.infoBorder }]}>
                        <Text style={[styles.bmnGridPlateText, { color: colors.infoFg }]} numberOfLines={1}>
                          {item.no_polisi}
                        </Text>
                      </View>
                    )}

                    {isLoanTab && (
                      <View
                        style={[
                          styles.bmnGridHeroBadge,
                          {
                            backgroundColor: isLate ? colors.dangerBg : loanBadgePal.bg,
                            borderColor: isLate ? colors.dangerBorder : loanBadgePal.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.bmnGridHeroBadgeText,
                            { color: isLate ? colors.dangerFg : loanBadgePal.fg },
                          ]}
                          numberOfLines={1}
                        >
                          {isLate ? "Terlambat" : "Dipinjam"}
                        </Text>
                      </View>
                    )}
                  </View>

                  {/* Card Body: Nama + Merk/Tipe top, Jenis & Lokasi + Footer anchored bottom */}
                  <View style={styles.bmnGridBody}>
                    <View>
                      <Text style={[styles.bmnGridTitle, { color: colors.textDark }]}>
                        {item.nama_barang}
                      </Text>
                      {merkDisplay !== "-" && (
                        <Text style={[styles.bmnGridSub, { color: colors.textSecondary }]}>
                          {merkDisplay}
                        </Text>
                      )}
                    </View>

                    <View style={styles.bmnGridBottom}>
                      <View style={[styles.bmnGridMetaBox, { backgroundColor: colors.bgDark, borderColor: dividerColor }]}>
                        {isLoanTab ? (
                          <>
                            <View style={styles.bmnGridMetaRow}>
                              <Text style={[styles.bmnGridMetaKey, { color: colors.textMuted }]}>Pinjam</Text>
                              <Text style={[styles.bmnGridMetaVal, { color: colors.textDark }]}>
                                {formatDateIndo(item.loan_date)}
                              </Text>
                            </View>
                            <View style={styles.bmnGridMetaRow}>
                              <Text style={[styles.bmnGridMetaKey, { color: colors.textMuted }]}>Jatuh tempo</Text>
                              <Text
                                style={[
                                  styles.bmnGridMetaVal,
                                  { color: isLate ? colors.dangerFg : colors.textDark },
                                ]}
                              >
                                {formatDateIndo(dueRaw)}
                              </Text>
                            </View>
                          </>
                        ) : (
                          <>
                            <View style={styles.bmnGridMetaRow} accessible accessibilityLabel={`Jenis aset: ${item.jenis_bmn || "BMN"}`}>
                              <Ionicons name="cube-outline" size={r.size.iconSm} color={colors.textMuted} accessible={false} />
                              <Text style={[styles.bmnGridMetaVal, { color: colors.textDark, textAlign: "left" }]}>
                                {item.jenis_bmn || "BMN"}
                              </Text>
                            </View>
                            <View style={styles.bmnGridMetaRow} accessible accessibilityLabel={`Lokasi aset: ${assetLokasi}`}>
                              <Ionicons name="location-outline" size={r.size.iconSm} color={colors.textMuted} accessible={false} />
                              <Text style={[styles.bmnGridMetaVal, { color: colors.textDark, textAlign: "left" }]}>
                                {assetLokasi}
                              </Text>
                            </View>
                          </>
                        )}
                      </View>

                      {/* Footer */}
                      <View style={[styles.bmnGridFooter, { borderTopColor: dividerColor }]}>
                        <View style={styles.bmnGridFooterIdCol}>
                          <Text style={[styles.bmnGridCode, { color: colors.textMuted }]}>
                            {item.kode_barang || "-"}
                          </Text>
                          <Text style={[styles.bmnGridNup, { color: colors.textDark }]}>
                            {`NUP ${item.nup || "-"}`}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.bmnGridCondPill,
                            isLoanTab
                              ? { backgroundColor: loanBadgePal.bg, borderColor: loanBadgePal.border }
                              : { backgroundColor: condPal.bg, borderColor: condPal.border },
                          ]}
                        >
                          <Text
                            style={[
                              styles.bmnGridCondText,
                              { color: isLoanTab ? loanBadgePal.fg : condPal.fg },
                            ]}
                            numberOfLines={1}
                          >
                            {isLoanTab
                              ? isLate
                                ? "Terlambat"
                                : dueDaysLeft !== null && dueDaysLeft >= 0
                                ? `${dueDaysLeft} Hari`
                                : "Aktif"
                              : condInfo.shortLabel}
                          </Text>
                        </View>
                      </View>

                      {isLate && (
                        <View
                          testID={`bmn-loan-overdue-${item.loan_id || item.id || idx}`}
                          style={[
                            styles.sfOverdueNoticeBox,
                            { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder, padding: 8, marginTop: 0 },
                          ]}
                        >
                          <Ionicons name="alert-circle-outline" size={14} color={colors.dangerFg} />
                          <Text style={[styles.sfOverdueDesc, { color: colors.dangerFg, flex: 1, fontWeight: "600" }]}>
                            Pengembalian terlambat
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>
                </GlassCard>
              </View>
            );
          })}
        </View>
      ) : (
        <View testID="bmn-list-container" style={styles.bmnListStack}>
          {activeBmnItems.map((item: any, idx: number) => {
            const isLoanTab = bmnActiveTab === "pinjaman";
            const isLate = isLoanTab && isLoanOverdue(item);
            const photo = getPrimaryAssetPhoto(item, failedPhotoUrls);
            const thumbKey = `${bmnActiveTab}-list-${item.loan_id || item.id || idx}`;
            const showPhoto = Boolean(photo);
            const condInfo = formatAssetCondition(item.kondisi);
            const condPal = getTonePalette(colors, condInfo.tone);
            const loanPal = getTonePalette(colors, isLate ? "danger" : "info");
            const merkDisplay = formatAssetMerkTipe(item);
            const assetLokasi = item.lokasi || item.lokasi_ruang || item.lokasi_spesifik || "Balai KSDA";
            const dueRaw = item.due_date || item.tanggal_kembali;
            const dueDaysLeft = dueRaw
              ? Math.ceil((new Date(dueRaw).getTime() - loanCheckNowTs) / 86400000)
              : null;

            return (
              <GlassCard
                key={thumbKey}
                style={[
                  styles.sfAssetListCard,
                  { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                ]}
              >
                {/* Top: Left Photo/Fallback + Right Metadata */}
                <View style={styles.sfAssetListTop}>
                  <View
                    style={[
                      styles.sfAssetPhotoBox,
                      {
                        backgroundColor: isLoanTab ? loanPal.bg : colors.accentSoft,
                      },
                    ]}
                  >
                    {showPhoto ? (
                      <BmnPhotoImage
                        key={photo!.url}
                        source={{ uri: photo!.url }}
                        style={styles.bmnThumbImg}
                        resizeMode="cover"
                        onError={() =>
                          setFailedBmnThumbs((prev) => ({ ...prev, [photo!.url]: true }))
                        }
                      />
                    ) : (
                      <>
                        <Ionicons
                          name={
                            isLoanTab
                              ? "swap-horizontal-outline"
                              : item.no_polisi
                              ? "car-outline"
                              : item.kategori === "it" || String(item.nama_barang || "").toLowerCase().includes("laptop")
                              ? "laptop-outline"
                              : "cube-outline"
                          }
                          size={24}
                          color={isLoanTab ? loanPal.fg : colors.accentFg}
                        />
                        <Text style={[styles.sfAssetNoPhotoLabel, { color: isLoanTab ? loanPal.fg : colors.textSecondary }]}>
                          {getPrimaryAssetPhoto(item) ? "Foto tidak dapat dimuat" : "Foto aset"}
                        </Text>
                      </>
                    )}
                  </View>

                  <View style={styles.sfAssetHeaderCol}>
                    <Text style={[styles.sfCardTitle, { color: colors.textDark }]}>
                      {item.nama_barang || "Aset BMN"}
                    </Text>

                    {merkDisplay !== "-" && (
                      <Text style={[styles.sfLoanSubText, { color: colors.textSecondary }]}>
                        {merkDisplay}
                      </Text>
                    )}

                    {Boolean(item.no_polisi) && (
                      <View style={[styles.sfAssetPlatePill, { backgroundColor: colors.infoBg }]}>
                        <Text style={[styles.sfAssetPlateText, { color: colors.infoFg }]}>
                          {item.no_polisi}
                        </Text>
                      </View>
                    )}

                    {isLoanTab ? (
                      <View style={{ alignSelf: "flex-start", marginTop: 2 }}>
                        <View
                          style={[
                            styles.sfStatusPill,
                            { backgroundColor: loanPal.bg, borderColor: loanPal.border },
                          ]}
                        >
                          <Text style={[styles.sfStatusPillText, { color: loanPal.fg }]}>
                            {isLate ? "Terlambat" : item.status || "Dipinjam"}
                          </Text>
                        </View>
                      </View>
                    ) : (
                      <View style={styles.sfConditionDotRow}>
                        <View style={[styles.sfConditionDot, { backgroundColor: condPal.fg }]} />
                        <Text style={[styles.sfConditionText, { color: condPal.fg }]}>
                          {condInfo.label}
                        </Text>
                      </View>
                    )}
                  </View>
                </View>

                <View style={[styles.sfAssetDivider, { backgroundColor: dividerColor }]} />

                {/* 2-Column Code & NUP Pair */}
                <View style={styles.sfAssetMetaPairRow}>
                  <View style={styles.sfAssetMetaPairCol}>
                    <Text style={[styles.sfAssetMetaLabel, { color: colors.textMuted }]}>Kode barang</Text>
                    <Text style={[styles.sfAssetMetaVal, { color: colors.textDark }]}>
                      {item.kode_barang || "-"}
                    </Text>
                  </View>
                  <View style={styles.sfAssetMetaPairCol}>
                    <Text style={[styles.sfAssetMetaLabel, { color: colors.textMuted }]}>NUP</Text>
                    <Text style={[styles.sfAssetMetaVal, { color: colors.textDark }]}>
                      {item.nup || "-"}
                    </Text>
                  </View>
                </View>

                {isLoanTab ? (
                  <>
                    <View style={[styles.sfAssetInfoBox, { backgroundColor: colors.bgDark }]}>
                      <View style={styles.sfLoanDateRow}>
                        <Text style={[styles.sfAssetMetaLabel, { color: colors.textSecondary }]}>
                          Tanggal pinjam
                        </Text>
                        <Text style={[styles.sfLoanDateValue, { color: colors.textDark }]}>
                          {formatDateIndo(item.loan_date)}
                        </Text>
                      </View>
                      <View style={styles.sfLoanDateRow}>
                        <Text style={[styles.sfAssetMetaLabel, { color: colors.textSecondary }]}>
                          Jatuh tempo
                        </Text>
                        <Text
                          style={[
                            styles.sfLoanDateValue,
                            { color: isLate ? colors.dangerFg : colors.textDark },
                          ]}
                        >
                          {formatDateIndo(dueRaw)}
                        </Text>
                      </View>
                      <View style={styles.sfLoanDateRow}>
                        <Text style={[styles.sfAssetMetaLabel, { color: colors.textSecondary }]}>
                          Status
                        </Text>
                        <Text style={[styles.sfLoanDateValue, { color: loanPal.fg }]}>
                          {isLate
                            ? "Terlambat"
                            : dueDaysLeft !== null && dueDaysLeft >= 0
                            ? `Sisa ${dueDaysLeft} Hari`
                            : "Aktif"}
                        </Text>
                      </View>
                    </View>

                    {isLate && (
                      <View
                        testID={`bmn-loan-overdue-${item.loan_id || item.id || idx}`}
                        style={[
                          styles.sfOverdueNoticeBox,
                          { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder, marginTop: 0 },
                        ]}
                      >
                        <Ionicons name="alert-circle-outline" size={16} color={colors.dangerFg} />
                        <View style={styles.sfOverdueTextCol}>
                          <Text style={[styles.sfOverdueTitle, { color: colors.dangerFg }]}>
                            Pengembalian terlambat
                          </Text>
                          <Text style={[styles.sfOverdueDesc, { color: colors.dangerFg }]}>
                            Segera lakukan pengembalian barang.
                          </Text>
                        </View>
                      </View>
                    )}
                  </>
                ) : (
                  <View style={[styles.sfAssetInfoBox, { backgroundColor: colors.bgDark }]}>
                    <View style={styles.sfAssetInfoRow}>
                      <Ionicons name="cube-outline" size={15} color={colors.textSecondary} />
                      <Text style={[styles.sfAssetInfoText, { color: colors.textDark }]}>
                        {item.jenis_bmn || "BMN"}
                      </Text>
                    </View>
                    <View style={styles.sfAssetInfoRow}>
                      <Ionicons name="location-outline" size={15} color={colors.textSecondary} />
                      <Text style={[styles.sfAssetInfoText, { color: colors.textSecondary }]}>
                        {assetLokasi}
                      </Text>
                    </View>
                  </View>
                )}
              </GlassCard>
            );
          })}
        </View>
      )}
    </>
  );
}
