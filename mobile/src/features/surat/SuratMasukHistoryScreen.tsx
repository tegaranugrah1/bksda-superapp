import React, { useCallback, useMemo, useState } from "react";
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
import { NavigationContext, useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { SuratShell, useSuratTheme } from "./SuratShell";
import { GlassCard } from "../../components/ui/GlassCard";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import {
  SURAT_DITERUSKAN_DEFAULTS,
  SURAT_SIFAT_OPTIONS,
  SuratDisposisiPrintPreviewModal,
  type SuratDisposisiItem,
} from "./SuratDisposisiPrintPreviewModal";
import { usePermissions } from "../../lib/permissions";
import { apiClient } from "../../lib/api/client";
import { normalizeError } from "../../lib/api/errors";
import { getSessionVersion } from "../../lib/auth/tokenStorage";
import { useForegroundRefresh } from "../../hooks/useForegroundRefresh";

export interface SuratDisposisiRecord {
  diteruskan_json?: string[] | null;
  instruksi_json?: string[] | null;
  catatan?: string | null;
  ka_subbag_tu_id?: number | null;
  kepala_balai_id?: number | null;
}

export interface SuratMasukRecord {
  id: number | string;
  no_agenda: string;
  tanggal_agenda?: string | null;
  indeks?: string | null;
  kode?: string | null;
  no_surat: string;
  referensi?: string | null;
  tanggal_penyelesaian?: string | null;
  tanggal_surat?: string | null;
  asal_surat?: string | null;
  isi_ringkas?: string | null;
  lampiran?: string | null;
  sifat_json?: string[] | null;
  sifat?: string | null;
  catatan?: string | null;
  disposisi?: SuratDisposisiRecord | null;
}

interface SuratMasukHistoryScreenProps {
  navigation?: any;
  onBack?: () => void;
  onNavigateToCreate?: () => void;
}

const FALLBACK_NAV_CONTEXT = React.createContext<any>(null);
const SIFAT_FILTERS = ["Semua", ...SURAT_SIFAT_OPTIONS] as const;

function normalizeSifatList(item: SuratMasukRecord): string[] {
  if (Array.isArray(item.sifat_json) && item.sifat_json.length > 0) {
    return item.sifat_json.map(String);
  }
  if (typeof item.sifat === "string" && item.sifat.trim()) {
    return [item.sifat.trim()];
  }
  return ["Biasa"];
}

function resolveSifatStyle(sifat: string, colors: ReturnType<typeof useSuratTheme>["colors"]) {
  const lower = sifat.toLowerCase();
  if (lower.includes("sangat penting") || lower.includes("rahasia") || lower.includes("kilat")) {
    return { bg: colors.dangerBg, fg: colors.dangerFg, border: colors.dangerBorder };
  }
  if (lower.includes("penting") || lower.includes("segera")) {
    return { bg: colors.warningBg, fg: colors.warningFg, border: colors.warningBorder };
  }
  return { bg: colors.accentSoft, fg: colors.accentFg, border: colors.accentSoftBorder };
}

function toDisposisiPreviewItem(item: SuratMasukRecord): SuratDisposisiItem {
  const sifatList = normalizeSifatList(item);
  const rawForward = Array.isArray(item.disposisi?.diteruskan_json)
    ? item.disposisi!.diteruskan_json!.filter(Boolean)
    : [];
  const numberedRows = rawForward.filter((row) => /^\d+\.\s+/.test(row));
  const selectedTargets = rawForward.filter((row) => !/^\d+\.\s+/.test(row));

  return {
    id: item.id,
    noAgenda: item.no_agenda || String(item.id),
    noSurat: item.no_surat || "-",
    tanggalSurat: item.tanggal_surat || "-",
    terimaAgenda: item.tanggal_agenda || "-",
    asalSurat: item.asal_surat || "-",
    lampiran: item.lampiran || "-",
    perihal: item.isi_ringkas || "-",
    sifatList,
    sifat: sifatList.join(", "),
    catatan: item.disposisi?.catatan || item.catatan || "",
    diteruskanList:
      numberedRows.length > 0 ? numberedRows : [...SURAT_DITERUSKAN_DEFAULTS],
    selectedDiteruskan: selectedTargets,
    instruksiList: Array.isArray(item.disposisi?.instruksi_json)
      ? item.disposisi!.instruksi_json!
      : [],
  };
}

export const SuratMasukHistoryScreen: React.FC<SuratMasukHistoryScreenProps> = ({
  navigation,
  onBack,
  onNavigateToCreate,
}) => {
  const { colors, r, shadowXs, bottomInset } = useSuratTheme();
  const contextNav = React.useContext(NavigationContext ?? FALLBACK_NAV_CONTEXT);
  const nav = navigation ?? contextNav;
  const { isAdmin, isModuleAdmin } = usePermissions();
  const canManageMasuk = isModuleAdmin ? isModuleAdmin("surat") : isAdmin();

  const [records, setRecords] = useState<SuratMasukRecord[]>([]);
  const [loading, setLoading] = useState(canManageMasuk);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSifat, setSelectedSifat] = useState<(typeof SIFAT_FILTERS)[number]>("Semua");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [previewModalVisible, setPreviewModalVisible] = useState(false);
  const [deletingItem, setDeletingItem] = useState<SuratMasukRecord | null>(null);

  const fetchSuratMasuk = useCallback(
    async (isRefresh = false) => {
      if (!canManageMasuk) {
        setLoading(false);
        setRefreshing(false);
        return;
      }
      const version = getSessionVersion();
      const isStale = () => version !== getSessionVersion();

      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const res = await apiClient.get<any>("/surat-masuk", {
          params: { per_page: 50 },
        });
        if (isStale()) return;
        const rows = Array.isArray(res.data?.data)
          ? res.data.data
          : Array.isArray(res.data)
          ? res.data
          : [];
        setRecords(rows as SuratMasukRecord[]);
      } catch (err) {
        if (isStale()) return;
        setError(normalizeError(err).message || "Gagal memuat agenda surat masuk.");
      } finally {
        if (!isStale()) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [canManageMasuk]
  );

  useFocusEffect(
    useCallback(() => {
      void fetchSuratMasuk();
    }, [fetchSuratMasuk])
  );

  useForegroundRefresh(
    useCallback(() => {
      void fetchSuratMasuk(true);
    }, [fetchSuratMasuk])
  );

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((item) => {
      const sifatList = normalizeSifatList(item);
      if (
        selectedSifat !== "Semua" &&
        !sifatList.some((s) => s.toLowerCase() === selectedSifat.toLowerCase())
      ) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        item.no_agenda,
        item.no_surat,
        item.asal_surat,
        item.isi_ringkas,
        item.kode,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [records, searchQuery, selectedSifat]);

  const toggleSelectId = (id: number | string) => {
    const key = String(id);
    setSelectedIds((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const allFilteredSelected =
    filteredList.length > 0 && filteredList.every((item) => selectedIds.includes(String(item.id)));

  const handleToggleSelectAll = () => {
    if (allFilteredSelected) {
      const visibleSet = new Set(filteredList.map((item) => String(item.id)));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
      return;
    }
    const nextIds = new Set(selectedIds);
    filteredList.forEach((item) => nextIds.add(String(item.id)));
    setSelectedIds(Array.from(nextIds));
  };

  const selectedSuratList = useMemo(
    () =>
      records
        .filter((item) => selectedIds.includes(String(item.id)))
        .map(toDisposisiPreviewItem),
    [records, selectedIds]
  );

  const handleOpenCreate = () => {
    if (onNavigateToCreate) {
      onNavigateToCreate();
      return;
    }
    nav?.navigate?.("SuratMasukForm");
  };

  const handleOpenEdit = (item: SuratMasukRecord) => {
    nav?.navigate?.("SuratMasukForm", { item });
  };

  const confirmDelete = async () => {
    if (!deletingItem) return;
    const target = deletingItem;
    setDeletingItem(null);
    try {
      await apiClient.delete(`/surat-masuk/${encodeURIComponent(String(target.id))}`);
      setSelectedIds((prev) => prev.filter((id) => id !== String(target.id)));
      await fetchSuratMasuk(true);
    } catch (err) {
      const message = normalizeError(err).message || "Gagal menghapus surat masuk.";
      setError(message);
      Alert.alert("Gagal Menghapus", message);
    }
  };

  const floatingTitleCard = (
    <View
      testID="surat-masuk-title-card"
      style={[
        styles.titleCard,
        { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
        shadowXs,
      ]}
    >
      <View style={styles.titleTextWrap}>
        <Text style={[styles.titleText, { color: colors.textDark, fontSize: r.type.xl }]} numberOfLines={1}>
          Agenda Surat Masuk
        </Text>
        <Text style={[styles.subtitleText, { color: colors.textMuted }]} numberOfLines={1}>
          {canManageMasuk ? `${filteredList.length} surat masuk • centang untuk cetak` : "Akses terbatas"}
        </Text>
      </View>
      {canManageMasuk ? (
        <View style={styles.headerActions}>
          <TouchableOpacity
            testID="surat-masuk-create-btn"
            onPress={handleOpenCreate}
            style={[styles.createBtn, { backgroundColor: colors.accentSolid }]}
            accessibilityRole="button"
            accessibilityLabel="Input Surat Masuk Baru"
            activeOpacity={0.85}
          >
            <Ionicons name="add" size={16} color={colors.accentOnSolid} />
            <Text style={[styles.createBtnText, { color: colors.accentOnSolid }]}>Input</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="surat-masuk-refresh-btn"
            onPress={() => void fetchSuratMasuk(true)}
            style={[
              styles.refreshBtn,
              { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Muat ulang agenda surat masuk"
            activeOpacity={0.8}
          >
            <Ionicons name="refresh-outline" size={18} color={colors.accentFg} />
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );

  if (!canManageMasuk) {
    return (
      <SuratShell title="Persuratan" subtitle="Agenda surat masuk & disposisi"
        onBackPress={onBack}
        floatingHeader={floatingTitleCard}
      >
        <ScrollView
          contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomInset }]}
          showsVerticalScrollIndicator={false}
        >
          <GlassCard
            testID="surat-masuk-restricted-card"
            style={[
              styles.restrictedCard,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              shadowXs,
            ]}
          >
            <View
              style={[
                styles.restrictedIconBox,
                { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
              ]}
            >
              <Ionicons name="lock-closed-outline" size={26} color={colors.accentFg} />
            </View>
            <Text style={[styles.restrictedTitle, { color: colors.textDark }]}>
              Akses Khusus Admin Persuratan
            </Text>
            <Text style={[styles.restrictedDesc, { color: colors.textMuted }]}>
              Agenda &amp; Disposisi Surat Masuk dikelola oleh Admin Persuratan / Tata Usaha. Anda
              tetap dapat mengelola Agenda Surat Keluar dan membuat Tata Naskah Dinas.
            </Text>
            <TouchableOpacity
              testID="surat-masuk-go-keluar-btn"
              onPress={() => nav?.navigate?.("Keluar")}
              style={[styles.restrictedCta, { backgroundColor: colors.accentSolid }]}
              accessibilityRole="button"
              accessibilityLabel="Buka Agenda Surat Keluar"
              activeOpacity={0.85}
            >
              <Ionicons name="paper-plane-outline" size={16} color={colors.accentOnSolid} />
              <Text style={[styles.restrictedCtaText, { color: colors.accentOnSolid }]}>
                Buka Agenda Surat Keluar
              </Text>
            </TouchableOpacity>
          </GlassCard>
        </ScrollView>
      </SuratShell>
    );
  }

  return (
    <SuratShell title="Persuratan" subtitle="Agenda surat masuk & disposisi"
      onBackPress={onBack}
      floatingHeader={floatingTitleCard}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: bottomInset, maxWidth: r.size.maxContentWidth, alignSelf: "center", width: "100%" },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void fetchSuratMasuk(true)}
            tintColor={colors.accentFg}
            colors={[colors.accentSolid]}
          />
        }
      >
        {/* Search Input */}
        <View
          style={[
            styles.searchBox,
            { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
            shadowXs,
          ]}
        >
          <Ionicons name="search-outline" size={18} color={colors.textMuted} />
          <TextInput
            testID="surat-masuk-search-input"
            style={[styles.searchInput, { color: colors.textDark }]}
            placeholder="Cari No. Agenda, No. Surat, Asal, atau Perihal..."
            placeholderTextColor={colors.textMuted}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery ? (
            <TouchableOpacity
              onPress={() => setSearchQuery("")}
              accessibilityLabel="Hapus pencarian"
              hitSlop={6}
            >
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Sifat Filter Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {SIFAT_FILTERS.map((sifat) => {
            const active = selectedSifat === sifat;
            return (
              <TouchableOpacity
                key={sifat}
                testID={`surat-masuk-filter-${sifat}`}
                onPress={() => setSelectedSifat(sifat)}
                style={[
                  styles.filterPill,
                  {
                    backgroundColor: active ? colors.accentSolid : colors.cardBg,
                    borderColor: active ? colors.accentSolid : colors.glassBorder,
                  },
                ]}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.filterPillText,
                    { color: active ? colors.accentOnSolid : colors.textSecondary },
                  ]}
                >
                  {sifat}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Selection & Batch Print Toolbar */}
        {filteredList.length > 0 ? (
          <View
            testID="surat-masuk-selection-bar"
            style={[
              styles.selectionBar,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              shadowXs,
            ]}
          >
            <TouchableOpacity
              testID="surat-masuk-select-all-btn"
              onPress={handleToggleSelectAll}
              style={styles.selectAllBtn}
              activeOpacity={0.75}
            >
              <Ionicons
                name={allFilteredSelected ? "checkbox" : "square-outline"}
                size={20}
                color={allFilteredSelected ? colors.accentFg : colors.textMuted}
              />
              <Text style={[styles.selectAllText, { color: colors.textDark }]}>
                {allFilteredSelected ? "Batal Pilih" : "Pilih Semua"}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              testID="surat-masuk-batch-print-btn"
              onPress={() => setPreviewModalVisible(true)}
              disabled={selectedSuratList.length === 0}
              style={[
                styles.batchPrintBtn,
                {
                  backgroundColor:
                    selectedSuratList.length > 0 ? colors.accentSolid : colors.surfaceMuted,
                  borderColor:
                    selectedSuratList.length > 0 ? colors.accentSolid : colors.glassBorder,
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Cetak Disposisi ${selectedSuratList.length} surat`}
              activeOpacity={0.85}
            >
              <Ionicons
                name="print-outline"
                size={16}
                color={selectedSuratList.length > 0 ? colors.accentOnSolid : colors.textMuted}
              />
              <Text
                style={[
                  styles.batchPrintText,
                  {
                    color: selectedSuratList.length > 0 ? colors.accentOnSolid : colors.textMuted,
                  },
                ]}
              >
                Cetak Disposisi ({selectedSuratList.length})
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {error ? (
          <GlassCard
            style={[
              styles.errorBanner,
              { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={18} color={colors.dangerFg} />
            <Text style={[styles.errorText, { color: colors.dangerFg }]}>{error}</Text>
          </GlassCard>
        ) : null}

        {loading && records.length === 0 ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={colors.accentFg} />
            <Text style={[styles.loadingText, { color: colors.textMuted }]}>
              Memuat agenda surat masuk...
            </Text>
          </View>
        ) : filteredList.length === 0 ? (
          <GlassCard
            testID="surat-masuk-empty"
            style={[styles.emptyCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
          >
            <Ionicons name="mail-open-outline" size={32} color={colors.textMuted} />
            <Text style={[styles.emptyTitle, { color: colors.textDark }]}>Belum Ada Surat Masuk</Text>
            <Text style={[styles.emptySub, { color: colors.textMuted }]}>
              {searchQuery || selectedSifat !== "Semua"
                ? "Tidak ditemukan surat masuk yang sesuai dengan filter saat ini."
                : "Tekan tombol Input atau ikon [+] di bawah untuk mencatat surat masuk baru."}
            </Text>
          </GlassCard>
        ) : (
          <View style={styles.cardList}>
            {filteredList.map((item) => {
              const sifatList = normalizeSifatList(item);
              const primarySifat = sifatList[0] || "Biasa";
              const sifatStyle = resolveSifatStyle(primarySifat, colors);
              const isSelected = selectedIds.includes(String(item.id));

              return (
                <GlassCard
                  key={String(item.id)}
                  testID={`surat-masuk-card-${item.id}`}
                  style={[
                    styles.itemCard,
                    {
                      backgroundColor: colors.cardBg,
                      borderColor: isSelected ? colors.accentSolid : colors.glassBorder,
                      borderWidth: isSelected ? 1.5 : 1,
                    },
                    shadowXs,
                  ]}
                >
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => toggleSelectId(item.id)}
                    style={styles.cardMainPress}
                  >
                    <View style={styles.cardTopRow}>
                      <View style={styles.checkAndAgenda}>
                        <TouchableOpacity
                          testID={`surat-masuk-check-${item.id}`}
                          onPress={() => toggleSelectId(item.id)}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: isSelected }}
                          accessibilityLabel={`Pilih Agenda #${item.no_agenda || item.id}`}
                          hitSlop={6}
                        >
                          <Ionicons
                            name={isSelected ? "checkbox" : "square-outline"}
                            size={22}
                            color={isSelected ? colors.accentFg : colors.textMuted}
                          />
                        </TouchableOpacity>
                        <View
                          style={[
                            styles.agendaBadge,
                            { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                          ]}
                        >
                          <Text style={[styles.agendaBadgeText, { color: colors.accentFg }]}>
                            Agenda #{item.no_agenda || item.id}
                          </Text>
                        </View>
                      </View>
                      <View
                        style={[
                          styles.sifatBadge,
                          { backgroundColor: sifatStyle.bg, borderColor: sifatStyle.border },
                        ]}
                      >
                        <Text style={[styles.sifatBadgeText, { color: sifatStyle.fg }]}>
                          {primarySifat.toUpperCase()}
                        </Text>
                      </View>
                    </View>

                    <Text style={[styles.noSuratText, { color: colors.textDark }]} numberOfLines={1}>
                      {item.no_surat || "-"}
                    </Text>
                    <Text style={[styles.metaText, { color: colors.textMuted }]} numberOfLines={1}>
                      Dari:{" "}
                      <Text style={{ color: colors.textSecondary, fontWeight: "700" }}>
                        {item.asal_surat || "-"}
                      </Text>
                      {item.tanggal_agenda ? ` • Tgl Agenda ${item.tanggal_agenda}` : ""}
                    </Text>
                    <Text style={[styles.perihalText, { color: colors.textSecondary }]} numberOfLines={3}>
                      {item.isi_ringkas || "-"}
                    </Text>
                  </TouchableOpacity>

                  <View style={[styles.actionRow, { borderTopColor: colors.glassBorder }]}>
                    <TouchableOpacity
                      testID={`surat-masuk-edit-${item.id}`}
                      onPress={() => handleOpenEdit(item)}
                      style={[
                        styles.secondaryActionBtn,
                        { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Edit Surat Masuk"
                      activeOpacity={0.8}
                    >
                      <Ionicons name="create-outline" size={15} color={colors.textSecondary} />
                      <Text style={[styles.secondaryActionText, { color: colors.textSecondary }]}>Edit</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      testID={`surat-masuk-delete-${item.id}`}
                      onPress={() => setDeletingItem(item)}
                      style={[
                        styles.dangerActionBtn,
                        { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Hapus Surat Masuk"
                      activeOpacity={0.8}
                    >
                      <Ionicons name="trash-outline" size={15} color={colors.dangerFg} />
                      <Text style={[styles.dangerActionText, { color: colors.dangerFg }]}>Hapus</Text>
                    </TouchableOpacity>
                  </View>
                </GlassCard>
              );
            })}
          </View>
        )}
      </ScrollView>

      <SuratDisposisiPrintPreviewModal
        visible={previewModalVisible}
        onClose={() => setPreviewModalVisible(false)}
        suratList={selectedSuratList}
      />

      <ConfirmModal
        visible={Boolean(deletingItem)}
        title="Hapus Surat Masuk?"
        message={`Agenda #${deletingItem?.no_agenda || deletingItem?.id} (${deletingItem?.no_surat || ""}) akan dihapus dari daftar surat masuk.`}
        confirmText="Ya, Hapus"
        cancelText="Batal"
        iconName="trash-outline"
        variant="danger"
        customColors={colors}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeletingItem(null)}
      />
    </SuratShell>
  );
};

const styles = StyleSheet.create({
  titleCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  titleTextWrap: { flex: 1, minWidth: 0, gap: 2 },
  titleText: { fontWeight: "800" },
  subtitleText: { fontSize: 12, fontWeight: "500" },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  createBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 12,
  },
  createBtnText: { fontSize: 12.5, fontWeight: "700" },
  refreshBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  scrollContent: { padding: 16, gap: 12 },
  restrictedCard: {
    padding: 24,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    gap: 10,
    marginTop: 8,
  },
  restrictedIconBox: {
    width: 56,
    height: 56,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  restrictedTitle: { fontSize: 17, fontWeight: "800", textAlign: "center" },
  restrictedDesc: { fontSize: 13, lineHeight: 19, textAlign: "center" },
  restrictedCta: {
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 18,
    height: 44,
    borderRadius: 12,
  },
  restrictedCtaText: { fontSize: 13.5, fontWeight: "700" },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, fontSize: 13.5 },
  filterRow: { gap: 8, paddingVertical: 2 },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterPillText: { fontSize: 12, fontWeight: "700" },
  selectionBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    gap: 10,
  },
  selectAllBtn: { flexDirection: "row", alignItems: "center", gap: 8 },
  selectAllText: { fontSize: 12.5, fontWeight: "700" },
  batchPrintBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
  },
  batchPrintText: { fontSize: 12.5, fontWeight: "700" },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  errorText: { flex: 1, fontSize: 12.5, fontWeight: "600" },
  loadingBox: { paddingVertical: 40, alignItems: "center", gap: 10 },
  loadingText: { fontSize: 13, fontWeight: "500" },
  emptyCard: {
    padding: 28,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    gap: 8,
  },
  emptyTitle: { fontSize: 15, fontWeight: "700" },
  emptySub: { fontSize: 12.5, textAlign: "center", lineHeight: 18 },
  cardList: { gap: 12 },
  itemCard: { padding: 14, borderRadius: 18, gap: 6 },
  cardMainPress: { gap: 6 },
  cardTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  checkAndAgenda: { flexDirection: "row", alignItems: "center", gap: 8 },
  agendaBadge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  agendaBadgeText: { fontSize: 11, fontWeight: "800" },
  sifatBadge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  sifatBadgeText: { fontSize: 10, fontWeight: "800" },
  noSuratText: { fontSize: 15, fontWeight: "800", marginTop: 2 },
  metaText: { fontSize: 12 },
  perihalText: { fontSize: 13, lineHeight: 19, marginTop: 2 },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderTopWidth: 1,
    paddingTop: 10,
    marginTop: 6,
  },
  secondaryActionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
  },
  secondaryActionText: { fontSize: 12.5, fontWeight: "700" },
  dangerActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
  },
  dangerActionText: { fontSize: 12.5, fontWeight: "700" },
});
