import React, { useState, useCallback } from "react";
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
import { KepegawaianShell, useKepegawaianTheme } from "./KepegawaianShell";

import { EmployeeDetailModal } from "./EmployeeDetailModal";
import { EmployeeAccessModal } from "./EmployeeAccessModal";
import { useAuth } from "../auth/AuthProvider";
import { apiClient } from "../../lib/api/client";

interface EmployeeItem {
  id: string | number;
  name: string;
  nip: string;
  position: string;
  workUnit: string;
  locationId?: string | null;
  rankGrade?: string;
  remainingLeaveDays?: number;
  role?: string;
  accessModules?: string[];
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
  const { colors, r, shadowXs, bottomInset } = useKepegawaianTheme();
  const { user } = useAuth();
  const [searchQuery, setSearchQuery] = useState("");
  const [employees, setEmployees] = useState<EmployeeItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Pagination state (10 items per page)
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 10;

  // Selected Employee for Modals
  const [selectedEmployeeForDetail, setSelectedEmployeeForDetail] = useState<EmployeeItem | null>(null);
  const [detailModalVisible, setDetailModalVisible] = useState(false);
  const [selectedEmployeeForAccess, setSelectedEmployeeForAccess] = useState<EmployeeItem | null>(null);
  const [accessModalVisible, setAccessModalVisible] = useState(false);

  const isSuperAdmin = user?.role === "super_admin" || user?.role === "superadmin";

  const fetchEmployeeData = useCallback(async () => {
    try {
      setIsLoading(true);
      const response = await apiClient.get<any>("/kepegawaian/employees?per_page=500");
      setLoadError(null);
      if (response.data && Array.isArray(response.data.data)) {
        const apiList = response.data.data
          .filter((emp: any) =>
            emp.nip !== "198001012005011001" &&
            !String(emp.nama_lengkap || emp.name || "").toLowerCase().includes("administrator")
          )
          .map((emp: any) => ({
            id: emp.id,
            name: emp.nama_lengkap || emp.name,
            nip: emp.nip || "-",
            position: emp.jabatan || "Staf BKSDA",
            workUnit: emp.location?.parent
              ? `${emp.location.parent.name} • ${emp.location.name}`
              : emp.location?.name || emp.satuan_kerja || "Balai KSDA Kaltim",
            locationId: emp.location_id ?? null,
            rankGrade: emp.pangkat_golongan || undefined,
            remainingLeaveDays: emp.sisa_cuti ?? undefined,
            role: emp.user?.role || emp.role || "user",
            accessModules: Array.isArray(emp.user?.access_modules)
              ? emp.user.access_modules
              : Array.isArray(emp.access_modules)
              ? emp.access_modules
              : [],
          }));
        setEmployees(apiList);
      } else {
        setEmployees([]);
      }
    } catch {
      setEmployees([]);
      setLoadError("Gagal memuat daftar pegawai dari server.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      fetchEmployeeData();
    }, [fetchEmployeeData])
  );

  // Filter employees & reset page to 1 when typing search
  const filteredEmployees = employees.filter((emp) => {
    const q = searchQuery.toLowerCase();
    return (
      emp.name.toLowerCase().includes(q) ||
      emp.nip.includes(q) ||
      emp.position.toLowerCase().includes(q) ||
      emp.workUnit.toLowerCase().includes(q)
    );
  });

  const totalPages = Math.ceil(filteredEmployees.length / ITEMS_PER_PAGE);

  const displayedEmployees = filteredEmployees.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE
  );

  const handleSearchChange = (text: string) => {
    setSearchQuery(text);
    setCurrentPage(1);
  };

  const handleOpenDetail = (emp: EmployeeItem) => {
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
      `Apakah Anda yakin ingin menghapus data pegawai ${emp.name}?`,
      [
        { text: "Batal", style: "cancel" },
        {
          text: "Hapus",
          style: "destructive",
          onPress: async () => {
            try {
              await apiClient.delete(`/kepegawaian/employees/${emp.id}`);
              setEmployees((prev) => prev.filter((item) => item.id !== emp.id));
              Alert.alert("Berhasil", `Data pegawai ${emp.name} telah dihapus.`);
            } catch (err: any) {
              Alert.alert("Gagal Menghapus", err?.response?.data?.message || "Tidak dapat menghapus data pegawai.");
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

  return (
    <KepegawaianShell title={onBack ? "Daftar Pegawai" : undefined} onBackPress={onBack}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { maxWidth: r.size.maxContentWidth, width: "100%", alignSelf: "center", paddingBottom: bottomInset },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Module Title Section */}
        <View style={styles.titleSection}>
          <Text style={[styles.mainTitle, { color: colors.textDark, fontSize: r.type.xxl }]}>Daftar Pegawai</Text>
          <Text style={[styles.mainSub, { color: colors.textMuted }]}>
            Kelola informasi personil dan hak akses sistem.
          </Text>
        </View>

        {/* Action Controls Row */}
        <View style={styles.controlsRow}>
          <View style={[styles.searchBox, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
            <Ionicons name="search-outline" size={16} color={colors.textMuted} style={{ marginRight: 6 }} />
            <TextInput
              style={[styles.searchInput, { color: colors.textDark }]}
              placeholder="Cari NIP / Nama..."
              placeholderTextColor={colors.textMuted}
              value={searchQuery}
              onChangeText={handleSearchChange}
            />
          </View>

          <TouchableOpacity
            style={[styles.tambahPegawaiBtn, { backgroundColor: colors.accentSolid }, shadowXs]}
            onPress={handleOpenTambahPegawai}
            activeOpacity={0.85}
          >
            <Ionicons name="person-add-outline" size={15} color={colors.accentOnSolid} style={{ marginRight: 6 }} />
            <Text style={[styles.tambahPegawaiText, { color: colors.accentOnSolid }]}>Tambah Pegawai</Text>
          </TouchableOpacity>
        </View>

        {loadError ? (
          <GlassCard style={[styles.errorCard, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}>
            <Text style={[styles.errorText, { color: colors.dangerFg }]}>{loadError}</Text>
          </GlassCard>
        ) : null}

        {/* Employee Table Container */}
        <GlassCard style={[styles.tableCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
          {/* Table Column Headers */}
          <View style={[styles.tableHeaderRow, { borderBottomColor: colors.glassBorder, backgroundColor: colors.surfaceMuted }]}>
            <Text style={[styles.tableHeaderCol1, { color: colors.textSecondary }]}>PROFIL PEGAWAI</Text>
            <Text style={[styles.tableHeaderCol2, { color: colors.textSecondary }]}>NIP</Text>
            <Text style={[styles.tableHeaderCol3, { color: colors.textSecondary }]}>AKSI</Text>
          </View>

          {isLoading ? (
            <View style={{ paddingVertical: 24, alignItems: "center" }}>
              <ActivityIndicator size="small" color={colors.accentFg} />
            </View>
          ) : displayedEmployees.length === 0 ? (
            <View style={{ paddingVertical: 24, paddingHorizontal: 16, alignItems: "center" }}>
              <Text style={{ color: colors.textMuted, fontSize: 13 }}>
                Tidak ada data pegawai ditemukan.
              </Text>
            </View>
          ) : (
            displayedEmployees.map((emp, index) => (
              <TouchableOpacity
                key={emp.id}
                style={[
                  styles.tableDataRow,
                  index < displayedEmployees.length - 1 && {
                    borderBottomWidth: 1,
                    borderBottomColor: colors.glassBorder,
                  },
                ]}
                activeOpacity={0.7}
                onPress={() => handleOpenDetail(emp)}
              >
                {/* Column 1: Profil Pegawai */}
                <View style={styles.tableDataCol1}>
                  <Text style={[styles.empName, { color: colors.textDark }]}>{emp.name}</Text>
                  <Text style={[styles.empUnit, { color: colors.textMuted }]}>{emp.workUnit}</Text>
                </View>

                {/* Column 2: NIP */}
                <View style={styles.tableDataCol2}>
                  <Text style={[styles.empNip, { color: colors.textDark }]} numberOfLines={1}>
                    {emp.nip}
                  </Text>
                </View>

                {/* Column 3: Action Buttons */}
                <View style={styles.tableDataCol3}>
                  <TouchableOpacity
                    style={styles.actionIconButton}
                    onPress={() => handleOpenDetail(emp)}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="search-outline" size={16} color={colors.accentFg} />
                  </TouchableOpacity>

                  {isSuperAdmin && (
                    <>
                      <TouchableOpacity
                        style={styles.actionIconButton}
                        onPress={() => handleOpenAccess(emp)}
                        activeOpacity={0.7}
                      >
                        <Ionicons name="key-outline" size={16} color={colors.successFg} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.actionIconButton}
                        onPress={() => handleDeleteEmployee(emp)}
                        activeOpacity={0.7}
                      >
                        <Ionicons name="trash-outline" size={16} color={colors.dangerFg} />
                      </TouchableOpacity>
                    </>
                  )}
                </View>
              </TouchableOpacity>
            ))
          )}

          {/* Table Pagination Bar */}
          <View style={[styles.paginationRow, { borderTopColor: colors.glassBorder }]}>
            <Text style={[styles.paginationText, { color: colors.textMuted }]}>
              HALAMAN {currentPage} DARI {totalPages || 1}
            </Text>

            <View style={styles.paginationBtnGroup}>
              <TouchableOpacity
                style={[
                  styles.pageBtn,
                  { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                  currentPage === 1 && styles.pageBtnDisabled,
                ]}
                disabled={currentPage === 1}
                onPress={() => setCurrentPage((p) => Math.max(1, p - 1))}
                activeOpacity={0.7}
              >
                <Text
                  style={[
                    styles.pageBtnText,
                    { color: colors.textDark },
                    currentPage === 1 && { color: colors.textMuted },
                  ]}
                >
                  Sebelumnya
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.pageBtn,
                  { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                  currentPage >= totalPages && styles.pageBtnDisabled,
                ]}
                disabled={currentPage >= totalPages}
                onPress={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                activeOpacity={0.7}
              >
                <Text
                  style={[
                    styles.pageBtnText,
                    { color: colors.textDark },
                    currentPage >= totalPages && { color: colors.textMuted },
                  ]}
                >
                  Berikutnya
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </GlassCard>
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
    paddingTop: 16,
  },
  titleSection: {
    marginBottom: 14,
  },
  mainTitle: {
    fontWeight: "800",
    letterSpacing: -0.4,
    marginBottom: 4,
  },
  mainSub: {
    fontSize: 13,
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 14,
  },
  searchBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: 10,
    height: 48,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
  },
  tambahPegawaiBtn: {
    borderRadius: RADIUS.input,
    paddingVertical: 8,
    paddingHorizontal: 14,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    height: 48,
  },
  tambahPegawaiText: {
    fontSize: 12.5,
    fontWeight: "800",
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
  tableCard: {
    borderRadius: 18,
    padding: 0,
    overflow: "hidden",
  },
  tableHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  tableHeaderCol1: {
    flex: 1.2,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  tableHeaderCol2: {
    flex: 1.5,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  tableHeaderCol3: {
    width: 64,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.5,
    textAlign: "center",
  },
  tableDataRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  tableDataCol1: {
    flex: 1.2,
    paddingRight: 4,
  },
  empName: {
    fontSize: 13,
    fontWeight: "800",
    marginBottom: 2,
  },
  empUnit: {
    fontSize: 10.5,
    lineHeight: 14,
  },
  tableDataCol2: {
    flex: 1.5,
    justifyContent: "center",
    paddingRight: 4,
  },
  empNip: {
    fontSize: 11,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  tableDataCol3: {
    width: 64,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  actionIconButton: {
    padding: 4,
  },
  paginationRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: 1,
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
