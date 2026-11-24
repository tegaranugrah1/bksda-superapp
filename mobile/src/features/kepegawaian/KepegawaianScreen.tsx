import React, { useState, useCallback, useEffect, useRef } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Alert,
  ActivityIndicator,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { RADIUS } from "../../theme";
import { GlassCard } from "../../components/ui/GlassCard";
import {
  KEPEGAWAIAN_FONT_FAMILY,
  KEPEGAWAIAN_MODULE_HEADING,
  KepegawaianShell,
  KepegawaianTransitionView,
  canWriteKepegawaian,
  useKepegawaianTheme,
  resolveEmployeeCategory,
  splitEmployeePlacement,
  type EmployeeCategory,
} from "./KepegawaianShell";

import { EmployeeDetailModal } from "./EmployeeDetailModal";
import { EmployeeAccessModal } from "./EmployeeAccessModal";
import { useAuth } from "../auth/AuthProvider";
import { apiClient } from "../../lib/api/client";
import { getSessionVersion } from "../../lib/auth/tokenStorage";

type EmployeeFilterKey = "all" | "pns" | "pppk" | "mmp" | "inactive" | "trashed";

interface EmployeeCounts {
  total?: number;
  active?: number;
  pns?: number;
  pppk?: number;
  mmp?: number;
  inactive?: number;
  trashed?: number;
}

interface EmployeeItem {
  id: string | number;
  name: string;
  nip: string;
  category: EmployeeCategory;
  position: string;
  workUnit: string;
  resorUnit?: string;
  locationId?: string | null;
  rankGrade?: string;
  remainingLeaveDays?: number;
  role?: string;
  accessModules?: string[];
  isActive?: boolean;
}

interface KepegawaianScreenProps {
  navigation?: any;
  onBack?: () => void;
  onNavigateToModule?: (moduleKey: string) => void;
}

export const KepegawaianScreen: React.FC<KepegawaianScreenProps> = ({
  navigation,
  onBack,
  onNavigateToModule,
}) => {
  const { isDark, colors, r, shadowXs, bottomInset } = useKepegawaianTheme();
  const headingInk = isDark ? colors.textDark : KEPEGAWAIAN_MODULE_HEADING;
  const controlBg = isDark ? colors.surfaceRaised : "#FFFFFF";
  const { user } = useAuth();
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState<EmployeeFilterKey>("all");
  const [employees, setEmployees] = useState<EmployeeItem[]>([]);
  const [counts, setCounts] = useState<EmployeeCounts | null>(null);
  const [serverLastPage, setServerLastPage] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const requestSeqRef = useRef(0);
  const scrollRef = useRef<ScrollView>(null);

  // Pagination state (10 items per page)
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 10;

  // Selected Employee for Modals
  const [selectedEmployeeForDetail, setSelectedEmployeeForDetail] = useState<EmployeeItem | null>(null);
  const [detailModalVisible, setDetailModalVisible] = useState(false);
  const [selectedEmployeeForAccess, setSelectedEmployeeForAccess] = useState<EmployeeItem | null>(null);
  const [accessModalVisible, setAccessModalVisible] = useState(false);

  const isSuperAdmin = user?.role === "super_admin" || user?.role === "superadmin";
  const canViewTrashed = canWriteKepegawaian(user);
  const effectiveFilter: EmployeeFilterKey = !canViewTrashed && activeFilter === "trashed" ? "all" : activeFilter;
  const isTrashedView = canViewTrashed && effectiveFilter === "trashed";

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const fetchEmployeeData = useCallback(async () => {
    const reqSeq = ++requestSeqRef.current;
    const sessionVersion = getSessionVersion();
    try {
      setIsLoading(true);
      const statusParam =
        effectiveFilter === "inactive" ? "inactive" : effectiveFilter === "trashed" ? "trashed" : "active";
      const jenisParam =
        effectiveFilter === "pns" || effectiveFilter === "pppk" || effectiveFilter === "mmp"
          ? effectiveFilter.toUpperCase()
          : undefined;
      const response = await apiClient.get<any>("/kepegawaian/employees", {
        params: {
          page: currentPage,
          per_page: ITEMS_PER_PAGE,
          status: statusParam,
          ...(jenisParam ? { jenis_pegawai: jenisParam } : {}),
          ...(debouncedSearch ? { search: debouncedSearch } : {}),
        },
      });
      if (reqSeq !== requestSeqRef.current || sessionVersion !== getSessionVersion()) return;
      setLoadError(null);
      const meta = response.data?.meta;
      const nextLastPage = typeof meta?.last_page === "number" ? Math.max(1, meta.last_page) : null;
      setCounts(meta?.counts ?? null);
      setServerLastPage(nextLastPage);
      if (nextLastPage !== null && currentPage > nextLastPage) setCurrentPage(nextLastPage);

      if (response.data && Array.isArray(response.data.data)) {
        const apiList = response.data.data
          .filter((emp: any) =>
            emp.nip !== "198001012005011001" &&
            !String(emp.nama_lengkap || emp.name || "").toLowerCase().includes("administrator")
          )
          .map((emp: any) => {
            const { unitName, resorName } = splitEmployeePlacement(emp);
            return {
              id: emp.id,
              name: emp.nama_lengkap || emp.name,
              nip: emp.nip || "-",
              category: resolveEmployeeCategory(emp),
              position: emp.jabatan || "Staf BKSDA",
              workUnit: unitName,
              resorUnit: resorName,
              locationId: emp.location_id ?? null,
              rankGrade: emp.pangkat_golongan || undefined,
              remainingLeaveDays: emp.sisa_cuti ?? undefined,
              role: emp.user?.role || emp.role || "user",
              accessModules: Array.isArray(emp.user?.access_modules)
                ? emp.user.access_modules
                : Array.isArray(emp.access_modules)
                ? emp.access_modules
                : [],
              isActive: emp.is_active ?? true,
            };
          });
        setEmployees(apiList);
      } else {
        setEmployees([]);
      }
    } catch {
      if (reqSeq !== requestSeqRef.current || sessionVersion !== getSessionVersion()) return;
      setEmployees([]);
      setServerLastPage(null);
      setLoadError("Gagal memuat daftar pegawai dari server.");
    } finally {
      if (reqSeq === requestSeqRef.current && sessionVersion === getSessionVersion()) {
        setIsLoading(false);
      }
    }
  }, [effectiveFilter, currentPage, debouncedSearch]);

  useFocusEffect(
    useCallback(() => {
      fetchEmployeeData();
    }, [fetchEmployeeData])
  );

  // Use backend filter/pagination when meta.last_page is provided; fallback to local filtering for bare responses.
  const localFilteredEmployees =
    serverLastPage !== null
      ? employees
      : employees.filter((emp) => {
          if (effectiveFilter === "pns" || effectiveFilter === "pppk" || effectiveFilter === "mmp") {
            if (emp.category !== effectiveFilter.toUpperCase()) return false;
          } else if (effectiveFilter === "inactive" && emp.isActive !== false) {
            return false;
          }
          const q = searchQuery.trim().toLowerCase();
          if (!q) return true;
          return (
            emp.name.toLowerCase().includes(q) ||
            emp.nip.toLowerCase().includes(q) ||
            emp.position.toLowerCase().includes(q) ||
            emp.workUnit.toLowerCase().includes(q)
          );
        });

  const totalPages = serverLastPage ?? Math.max(1, Math.ceil(localFilteredEmployees.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);

  const displayedEmployees =
    serverLastPage !== null
      ? employees
      : localFilteredEmployees.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);

  const filterOptions: {
    key: EmployeeFilterKey;
    label: string;
    count?: number;
    accent: string;
    danger?: boolean;
  }[] = [
    { key: "all", label: "Semua Pegawai", count: counts?.active ?? counts?.total, accent: colors.accentFg },
    { key: "pns", label: "PNS", count: counts?.pns, accent: colors.accentFg },
    { key: "pppk", label: "PPPK", count: counts?.pppk, accent: colors.warningFg },
    { key: "mmp", label: "MMP", count: counts?.mmp, accent: colors.successFg },
    { key: "inactive", label: "Purna Tugas", count: counts?.inactive, accent: colors.textSecondary },
    ...(canViewTrashed
      ? [{ key: "trashed" as const, label: "Terhapus", count: counts?.trashed, accent: colors.dangerFg, danger: true }]
      : []),
  ];

  const categoryTones: Record<EmployeeCategory, { bg: string; border: string; fg: string }> = {
    PNS: { bg: colors.accentSoft, border: colors.accentSoftBorder, fg: colors.accentFg },
    PPPK: { bg: colors.warningBg, border: colors.warningBorder, fg: colors.warningFg },
    MMP: { bg: colors.successBg, border: colors.successBorder, fg: colors.successFg },
  };

  const handleFilterChange = (nextFilter: EmployeeFilterKey) => {
    setActiveFilter(nextFilter);
    setCurrentPage(1);
  };

  const handleSearchChange = (text: string) => {
    setSearchQuery(text);
    if (!text.trim()) setDebouncedSearch("");
    setCurrentPage(1);
  };

  const handleOpenDetail = (emp: EmployeeItem) => {
    if (isTrashedView) return;
    setSelectedEmployeeForDetail(emp);
    setDetailModalVisible(true);
  };

  const handleOpenAccess = (emp: EmployeeItem) => {
    setSelectedEmployeeForAccess(emp);
    setAccessModalVisible(true);
  };

  const handleDeleteEmployee = (emp: EmployeeItem) => {
    Alert.alert(
      "Hapus Data Pegawai",
      `Apakah Anda yakin ingin memindahkan data pegawai ${emp.name} ke Data Terhapus?`,
      [
        { text: "Batal", style: "cancel" },
        {
          text: "Hapus",
          style: "destructive",
          onPress: async () => {
            try {
              await apiClient.delete(`/kepegawaian/employees/${encodeURIComponent(String(emp.id))}`);
              await fetchEmployeeData();
              Alert.alert("Berhasil", `Data pegawai ${emp.name} telah dipindahkan ke Data Terhapus.`);
            } catch (err: any) {
              Alert.alert("Gagal Menghapus", err?.response?.data?.message || "Tidak dapat menghapus data pegawai.");
            }
          },
        },
      ]
    );
  };

  const handleRestoreEmployee = (emp: EmployeeItem) => {
    Alert.alert(
      "Pulihkan Data Pegawai",
      `Pulihkan data pegawai ${emp.name} kembali ke daftar aktif?`,
      [
        { text: "Batal", style: "cancel" },
        {
          text: "Pulihkan",
          onPress: async () => {
            try {
              await apiClient.post(`/kepegawaian/employees/${encodeURIComponent(String(emp.id))}/restore`);
              await fetchEmployeeData();
              Alert.alert("Berhasil", `Data pegawai ${emp.name} berhasil dipulihkan.`);
            } catch (err: any) {
              Alert.alert("Gagal Memulihkan", err?.response?.data?.message || "Tidak dapat memulihkan data pegawai.");
            }
          },
        },
      ]
    );
  };

  const handleForceDeleteEmployee = (emp: EmployeeItem) => {
    Alert.alert(
      "Hapus Permanen",
      `Hapus permanen data pegawai ${emp.name}? Tindakan ini tidak dapat dibatalkan.`,
      [
        { text: "Batal", style: "cancel" },
        {
          text: "Hapus Permanen",
          style: "destructive",
          onPress: async () => {
            try {
              await apiClient.delete(`/kepegawaian/employees/${encodeURIComponent(String(emp.id))}/force`);
              await fetchEmployeeData();
              Alert.alert("Berhasil", `Data pegawai ${emp.name} berhasil dihapus permanen.`);
            } catch (err: any) {
              Alert.alert(
                "Gagal Menghapus Permanen",
                err?.response?.data?.message || "Tidak dapat menghapus permanen data pegawai."
              );
            }
          },
        },
      ]
    );
  };

  const handleOpenTambahPegawai = () => {
    if (navigation && typeof navigation.navigate === "function") {
      navigation.navigate("TambahPegawai");
    } else if (onNavigateToModule) {
      onNavigateToModule("tambah-pegawai");
    }
  };

  const totalEmployeeCount = counts?.active ?? counts?.total ?? displayedEmployees.length;

  const floatingTitleCard = (
    <View testID="pegawai-title-card" style={styles.titleCard}>
      <View style={styles.titleCardTextWrap}>
        <Text
          style={[
            styles.mainTitle,
            { color: headingInk, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
          ]}
        >
          Daftar Pegawai
        </Text>
        <Text
          style={[
            styles.mainSub,
            { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
          ]}
          numberOfLines={1}
        >
          Total {totalEmployeeCount} Personil BKSDA Kaltim
        </Text>
      </View>
      <View style={styles.titleActionsRow}>
        <TouchableOpacity
          testID="pegawai-tambah-btn"
          style={[styles.tambahPegawaiBtn, { backgroundColor: colors.accentSolid }]}
          onPress={handleOpenTambahPegawai}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Tambah Pegawai"
        >
          <Ionicons name="person-add-outline" size={15} color={colors.accentOnSolid} />
          <Text style={[styles.tambahPegawaiText, { color: colors.accentOnSolid, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
            Tambah
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="pegawai-refresh-btn"
          style={[
            styles.refreshBtn,
            { backgroundColor: controlBg, borderColor: colors.headerBorder },
          ]}
          onPress={fetchEmployeeData}
          hitSlop={4}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Muat ulang daftar pegawai"
        >
          <Ionicons name="refresh" size={18} color={colors.accentFg} />
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <KepegawaianShell
      title={onBack ? "Daftar Pegawai" : undefined}
      floatingHeader={floatingTitleCard}
      onBackPress={onBack}
    >
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[
          styles.scrollContent,
          { maxWidth: r.size.maxContentWidth, width: "100%", alignSelf: "center", paddingBottom: bottomInset },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Search Toolbar */}
        <View style={styles.controlsRow}>
          <View style={[styles.searchBox, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
            <Ionicons name="search-outline" size={17} color={colors.textMuted} style={{ marginRight: 8 }} />
            <TextInput
              style={[styles.searchInput, { color: colors.textDark }]}
              placeholder="Cari nama, NIP, atau penempatan..."
              placeholderTextColor={colors.textMuted}
              value={searchQuery}
              onChangeText={handleSearchChange}
            />
            {searchQuery.length > 0 ? (
              <TouchableOpacity
                onPress={() => handleSearchChange("")}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Bersihkan pencarian"
              >
                <Ionicons name="close-circle" size={17} color={colors.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {/* Horizontal Filter Pills (Web parity: Semua Pegawai, PNS, PPPK, MMP, Purna Tugas, Terhapus) */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.filterScroll}
          contentContainerStyle={styles.filterBar}
        >
          {filterOptions.map((opt) => {
            const active = effectiveFilter === opt.key;
            const activeBg = opt.danger ? colors.dangerSolid : colors.accentSolid;
            const activeFg = opt.danger ? "#ffffff" : colors.accentOnSolid;

            return (
              <TouchableOpacity
                key={opt.key}
                testID={`employee-filter-${opt.key}`}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active ? activeBg : colors.cardBg,
                    borderColor: active ? activeBg : colors.glassBorder,
                  },
                  !active && shadowXs,
                ]}
                onPress={() => handleFilterChange(opt.key)}
                activeOpacity={0.8}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    { color: active ? activeFg : colors.textMuted },
                    active && styles.filterChipTextActive,
                  ]}
                  numberOfLines={1}
                >
                  {opt.label}
                </Text>
                <Text
                  style={[
                    styles.filterChipCount,
                    { color: active ? activeFg : opt.accent },
                  ]}
                  numberOfLines={1}
                >
                  {typeof opt.count === "number" ? opt.count : "—"}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <KepegawaianTransitionView
          testID="employee-list-transition"
          transitionKey={`${effectiveFilter}:${safePage}`}
          variant="tab"
        >
        {isTrashedView ? (
          <GlassCard style={[styles.noticeCard, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}>
            <Text style={[styles.noticeText, { color: colors.dangerFg }]}>
              Menampilkan Data Pegawai Terhapus (Soft Delete). Anda dapat memulihkan atau menghapus permanen.
            </Text>
          </GlassCard>
        ) : effectiveFilter === "inactive" ? (
          <GlassCard style={[styles.noticeCard, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}>
            <Text style={[styles.noticeText, { color: colors.textSecondary }]}>
              Menampilkan Daftar Pegawai Purna Tugas / Non-Aktif yang sudah diarsipkan.
            </Text>
          </GlassCard>
        ) : null}

        {loadError ? (
          <GlassCard style={[styles.errorCard, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}>
            <Text style={[styles.errorText, { color: colors.dangerFg }]}>{loadError}</Text>
          </GlassCard>
        ) : null}

        {/* Employee Card Stack (Portal NIP/Username card rhythm) */}
        {isLoading ? (
          <GlassCard style={[styles.stateCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
            <ActivityIndicator size="small" color={colors.accentFg} />
          </GlassCard>
        ) : displayedEmployees.length === 0 ? (
          <GlassCard style={[styles.stateCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>
              {isTrashedView ? "Tidak ada data pegawai di tempat sampah." : "Tidak ada data pegawai ditemukan."}
            </Text>
          </GlassCard>
        ) : (
          <View style={styles.listStack}>
            {displayedEmployees.map((emp) => {
              const badgeTone = categoryTones[emp.category];
              return (
                <GlassCard
                  key={emp.id}
                  style={[styles.employeeCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
                >
                  <TouchableOpacity
                    testID={`employee-card-body-${emp.id}`}
                    style={styles.employeeCardBody}
                    disabled={isTrashedView}
                    activeOpacity={0.75}
                    accessibilityRole={isTrashedView ? undefined : "button"}
                    accessibilityLabel={isTrashedView ? undefined : `Lihat detail pegawai ${emp.name}`}
                    onPress={() => handleOpenDetail(emp)}
                  >
                    <View style={styles.cardHeaderRow}>
                      <Text style={[styles.empName, { color: colors.textDark }]}>
                        {emp.name}
                      </Text>
                      <View
                        testID={`employee-category-badge-${emp.id}`}
                        style={[
                          styles.categoryBadge,
                          { backgroundColor: badgeTone.bg, borderColor: badgeTone.border },
                        ]}
                      >
                        <Text style={[styles.categoryBadgeText, { color: badgeTone.fg }]}>
                          {emp.category}
                        </Text>
                      </View>
                    </View>
                    <Text style={[styles.empNip, { color: colors.textSecondary }]} numberOfLines={1}>
                      {emp.nip}
                    </Text>
                  </TouchableOpacity>

                  <View style={[styles.employeeCardFooter, { borderTopColor: colors.glassBorder }]}>
                    <TouchableOpacity
                      testID={`employee-card-footer-${emp.id}`}
                      style={styles.locationTapArea}
                      disabled={isTrashedView}
                      activeOpacity={0.75}
                      accessibilityRole={isTrashedView ? undefined : "button"}
                      accessibilityLabel={isTrashedView ? undefined : `Lihat penempatan dan detail ${emp.name}`}
                      onPress={() => handleOpenDetail(emp)}
                    >
                      <Ionicons
                        name="location-outline"
                        size={14}
                        color={colors.accentFg}
                        style={styles.locationIcon}
                      />
                      <View style={styles.locationTextCol}>
                        <Text style={[styles.empUnit, { color: colors.textSecondary }]} numberOfLines={2}>
                          {emp.workUnit}
                        </Text>
                        {emp.resorUnit ? (
                          <Text
                            testID={`employee-resor-${emp.id}`}
                            style={[styles.empResor, { color: colors.textMuted }]}
                            numberOfLines={2}
                          >
                            {emp.resorUnit}
                          </Text>
                        ) : null}
                      </View>
                    </TouchableOpacity>

                    {isTrashedView ? (
                      <View style={styles.footerActions}>
                        <TouchableOpacity
                          testID={`employee-restore-btn-${emp.id}`}
                          style={[
                            styles.restoreBtn,
                            { backgroundColor: colors.successBg, borderColor: colors.successBorder },
                          ]}
                          onPress={() => handleRestoreEmployee(emp)}
                          activeOpacity={0.75}
                          hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                          accessibilityRole="button"
                          accessibilityLabel={`Pulihkan pegawai ${emp.name}`}
                        >
                          <Ionicons name="arrow-undo-outline" size={14} color={colors.successFg} />
                          <Text style={[styles.restoreBtnText, { color: colors.successFg }]}>Pulihkan</Text>
                        </TouchableOpacity>
                        {isSuperAdmin ? (
                          <TouchableOpacity
                            testID={`employee-force-delete-btn-${emp.id}`}
                            style={[
                              styles.actionSquareBtn,
                              { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
                            ]}
                            onPress={() => handleForceDeleteEmployee(emp)}
                            activeOpacity={0.75}
                            hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                            accessibilityRole="button"
                            accessibilityLabel={`Hapus permanen pegawai ${emp.name}`}
                          >
                            <Ionicons name="trash-outline" size={16} color={colors.dangerFg} />
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    ) : isSuperAdmin ? (
                      <View style={styles.footerActions}>
                        <TouchableOpacity
                          testID={`employee-access-btn-${emp.id}`}
                          style={[
                            styles.actionSquareBtn,
                            { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                          ]}
                          onPress={() => handleOpenAccess(emp)}
                          activeOpacity={0.75}
                          hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                          accessibilityRole="button"
                          accessibilityLabel={`Kelola akses ${emp.name}`}
                        >
                          <Ionicons name="key-outline" size={16} color={colors.accentFg} />
                        </TouchableOpacity>
                        <TouchableOpacity
                          testID={`employee-delete-btn-${emp.id}`}
                          style={[
                            styles.actionSquareBtn,
                            { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
                          ]}
                          onPress={() => handleDeleteEmployee(emp)}
                          activeOpacity={0.75}
                          hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                          accessibilityRole="button"
                          accessibilityLabel={`Hapus pegawai ${emp.name}`}
                        >
                          <Ionicons name="trash-outline" size={16} color={colors.dangerFg} />
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <TouchableOpacity
                        testID={`employee-detail-cue-${emp.id}`}
                        style={styles.detailCueBtn}
                        onPress={() => handleOpenDetail(emp)}
                        activeOpacity={0.75}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                        accessibilityRole="button"
                        accessibilityLabel={`Detail ${emp.name}`}
                      >
                        <Text style={[styles.detailCueText, { color: colors.accentFg }]}>Detail</Text>
                        <Ionicons name="chevron-forward" size={14} color={colors.accentFg} />
                      </TouchableOpacity>
                    )}
                  </View>
                </GlassCard>
              );
            })}

            {/* Pagination Card */}
            <GlassCard style={[styles.paginationRow, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
              <Text style={[styles.paginationText, { color: colors.textMuted }]}>
                HALAMAN {safePage} DARI {totalPages}
              </Text>

              <View style={styles.paginationBtnGroup}>
                <TouchableOpacity
                  style={[
                    styles.pageBtn,
                    { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                    safePage === 1 && styles.pageBtnDisabled,
                  ]}
                  disabled={safePage === 1}
                  onPress={() => {
                    setCurrentPage(Math.max(1, safePage - 1));
                    scrollRef.current?.scrollTo({ y: 0, animated: true });
                  }}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[
                      styles.pageBtnText,
                      { color: colors.textDark },
                      safePage === 1 && { color: colors.textMuted },
                    ]}
                  >
                    Sebelumnya
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.pageBtn,
                    { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                    safePage >= totalPages && styles.pageBtnDisabled,
                  ]}
                  disabled={safePage >= totalPages}
                  onPress={() => {
                    setCurrentPage(Math.min(totalPages, safePage + 1));
                    scrollRef.current?.scrollTo({ y: 0, animated: true });
                  }}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[
                      styles.pageBtnText,
                      { color: colors.textDark },
                      safePage >= totalPages && { color: colors.textMuted },
                    ]}
                  >
                    Berikutnya
                  </Text>
                </TouchableOpacity>
              </View>
            </GlassCard>
          </View>
        )}
        </KepegawaianTransitionView>
      </ScrollView>

      {/* Modal Detail Pegawai (Opens when clicking any employee) */}
      <EmployeeDetailModal
        visible={detailModalVisible}
        onClose={() => setDetailModalVisible(false)}
        employee={selectedEmployeeForDetail}
        onEmployeeUpdated={fetchEmployeeData}
      />

      {/* Modal Manajemen Hak Akses IAM */}
      {isSuperAdmin && (
        <EmployeeAccessModal
          visible={accessModalVisible}
          onClose={() => setAccessModalVisible(false)}
          employee={selectedEmployeeForAccess}
          onSuccess={fetchEmployeeData}
        />
      )}
    </KepegawaianShell>
  );
};

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  titleCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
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
  mainTitle: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: "600",
    letterSpacing: -0.3,
  },
  mainSub: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "500",
    marginTop: 4,
  },
  refreshBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 10,
  },
  searchBox: {
    flex: 1,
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
  tambahPegawaiBtn: {
    borderRadius: 12,
    paddingHorizontal: 14,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 5,
    minHeight: 44,
  },
  tambahPegawaiText: {
    fontSize: 13,
    fontWeight: "600",
  },
  filterScroll: {
    marginBottom: 12,
  },
  filterBar: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 8,
    paddingRight: 4,
  },
  filterChip: {
    minWidth: 74,
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    paddingVertical: 8,
    paddingHorizontal: 12,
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
  noticeCard: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },
  noticeText: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "600",
  },
  errorCard: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },
  errorText: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  stateCard: {
    borderRadius: 18,
    borderWidth: 1,
    paddingVertical: 24,
    paddingHorizontal: 16,
    alignItems: "center",
  },
  listStack: {
    gap: 10,
  },
  employeeCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 0,
    overflow: "hidden",
  },
  employeeCardBody: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 12,
  },
  cardHeaderRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: 4,
  },
  empName: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    fontWeight: "600",
    lineHeight: 20,
  },
  categoryBadge: {
    flexShrink: 0,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  categoryBadgeText: {
    fontSize: 10.5,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  empNip: {
    fontSize: 13.5,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  employeeCardFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  locationTapArea: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
  },
  locationIcon: {
    flexShrink: 0,
    marginTop: 2,
  },
  locationTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  empUnit: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "600",
  },
  empResor: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: "500",
  },
  footerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  actionSquareBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  restoreBtn: {
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  restoreBtnText: {
    fontSize: 12,
    fontWeight: "700",
  },
  detailCueBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingVertical: 6,
    paddingLeft: 6,
  },
  detailCueText: {
    fontSize: 12,
    fontWeight: "700",
  },
  paginationRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginTop: 2,
  },
  paginationText: {
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  paginationBtnGroup: {
    flexDirection: "row",
    gap: 6,
  },
  pageBtn: {
    borderWidth: 1,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: RADIUS.pill,
  },
  pageBtnDisabled: {
    opacity: 0.45,
  },
  pageBtnText: {
    fontSize: 11.5,
    fontWeight: "700",
  },
});
