import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Modal,
  Alert,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { RADIUS } from "../../theme";
import { KEPEGAWAIAN_FONT_FAMILY, useKepegawaianTheme } from "./KepegawaianShell";
import { apiClient } from "../../lib/api/client";

interface EmployeeAccessModalProps {
  visible: boolean;
  onClose: () => void;
  employee: {
    id: string | number;
    name: string;
    nip: string;
    role?: string;
    accessModules?: string[];
  } | null;
  onSuccess?: () => void;
}

export const EmployeeAccessModal: React.FC<EmployeeAccessModalProps> = ({
  visible,
  onClose,
  employee,
  onSuccess,
}) => {
  const { colors } = useKepegawaianTheme();
  const [selectedRole, setSelectedRole] = useState<string>("user");
  const [selectedModules, setSelectedModules] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const availableModules = [
    {
      key: "kepegawaian",
      title: "Kepegawaian",
      subtitle: "Manajemen SDM & Data Pegawai",
    },
    {
      key: "bmn",
      title: "BMN & Aset",
      subtitle: "Barang Milik Negara & Inventaris Aset",
    },
    {
      key: "inventory",
      title: "Inventory",
      subtitle: "Stok Barang & Logistik Persediaan",
    },
    {
      key: "dereporting",
      title: "D-Reporting",
      subtitle: "Pelaporan Kejadian Digital Elektronik",
    },
    {
      key: "cms",
      title: "CMS Panel",
      subtitle: "Manajemen Konten Website & Portal Publik",
    },
    {
      key: "surat",
      title: "Persuratan & Disposisi",
      subtitle: "Pengelolaan Surat Masuk & Keluar",
    },
  ];

  useEffect(() => {
    let cancelled = false;

    const loadAccess = async () => {
      if (!employee) return;

      setSelectedRole(employee.role || "user");
      setSelectedModules(employee.accessModules || []);

      try {
        const response = await apiClient.get(
          `/kepegawaian/employees/${encodeURIComponent(String(employee.id))}/access`
        );
        const access = response.data?.data;
        if (!cancelled && access) {
          setSelectedRole(access.role || "user");
          setSelectedModules(Array.isArray(access.access_modules) ? access.access_modules : []);
        }
      } catch {
        // Keep the list data if the access detail request fails.
      }
    };

    loadAccess();
    return () => {
      cancelled = true;
    };
  }, [employee]);

  const toggleModule = (moduleKey: string) => {
    if (selectedModules.includes(moduleKey)) {
      setSelectedModules(selectedModules.filter((m) => m !== moduleKey));
    } else {
      setSelectedModules([...selectedModules, moduleKey]);
    }
  };

  const handleSave = async () => {
    if (!employee) return;
    setIsSubmitting(true);
    try {
      await apiClient.put(`/kepegawaian/employees/${encodeURIComponent(String(employee.id))}/access`, {
        role: selectedRole,
        access_modules: selectedModules,
      });

      Alert.alert(
        "Berhasil",
        `Hak akses untuk ${employee.name} berhasil diperbarui.`,
        [{ text: "OK", onPress: () => { onClose(); if (onSuccess) onSuccess(); } }]
      );
    } catch {
      Alert.alert("Gagal", "Hak akses gagal diperbarui. Periksa koneksi lalu coba lagi.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!employee) return null;

  const avatarInitial = (employee.name.charAt(0) || "A").toUpperCase();

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View
          style={[
            styles.modalContent,
            {
              backgroundColor: colors.cardBg,
              borderColor: colors.glassBorder,
            },
          ]}
        >
          {/* Header */}
          <View style={[styles.modalHeader, { borderBottomColor: colors.divider }]}>
            <View style={styles.headerTitleRow}>
              <View style={[styles.headerIconBg, { backgroundColor: colors.activeSurface }]}>
                <Ionicons name="shield-checkmark-outline" size={18} color={colors.accentFg} />
              </View>
              <Text style={[styles.modalTitle, { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                Manajemen Hak Akses
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: colors.bgDark, borderColor: colors.glassBorder }]}
              accessibilityRole="button"
              accessibilityLabel="Tutup"
            >
              <Ionicons name="close" size={19} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.scrollBody} showsVerticalScrollIndicator={false}>
            {/* Employee Info Header Card */}
            <View style={[styles.employeeCard, { backgroundColor: colors.activeSurface, borderColor: colors.glassBorder }]}>
              <View style={[styles.employeeAvatarCircle, { backgroundColor: colors.accentSolid }]}>
                <Text style={[styles.employeeAvatarText, { color: colors.accentOnSolid, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                  {avatarInitial}
                </Text>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.employeeName, { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                  {employee.name}
                </Text>
                <Text style={[styles.employeeNip, { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                  NIP: {employee.nip}
                </Text>
              </View>
            </View>

            {/* Role System Section */}
            <View style={styles.sectionGroup}>
              <Text style={[styles.sectionLabel, { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                Peran Sistem (Role)
              </Text>
              <View style={styles.rolePickerRow}>
                {[
                  { key: "admin", label: "Admin (Pengelola Modul)" },
                  { key: "super_admin", label: "Super Admin" },
                  { key: "user", label: "User (Pegawai Biasa)" },
                ].map((r) => {
                  const isSelected = selectedRole === r.key;
                  return (
                    <TouchableOpacity
                      key={r.key}
                      style={[
                        styles.roleChip,
                        { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                        isSelected && {
                          borderColor: colors.accentSolid,
                          backgroundColor: colors.activeSurface,
                        },
                      ]}
                      onPress={() => setSelectedRole(r.key)}
                      activeOpacity={0.8}
                    >
                      <Ionicons
                        name={isSelected ? "radio-button-on" : "radio-button-off"}
                        size={17}
                        color={isSelected ? colors.accentFg : colors.textSecondary}
                        style={{ marginRight: 8 }}
                      />
                      <Text
                        style={[
                          styles.roleChipText,
                          { color: isSelected ? colors.headerText : colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                          isSelected && styles.roleChipTextSelected,
                        ]}
                      >
                        {r.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Module Access Section */}
            <View style={styles.sectionGroup}>
              <View style={styles.moduleSectionHeader}>
                <Text style={[styles.sectionLabel, { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY, marginBottom: 0 }]}>
                  Akses Modul
                </Text>
                <View style={[styles.countBadge, { backgroundColor: colors.activeSurface, borderColor: colors.glassBorder }]}>
                  <Text style={[styles.countBadgeText, { color: colors.accentFg, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                    {selectedModules.length} Terpilih
                  </Text>
                </View>
              </View>

              <View style={styles.moduleList}>
                {availableModules.map((mod) => {
                  const isChecked = selectedModules.includes(mod.key);
                  return (
                    <TouchableOpacity
                      key={mod.key}
                      style={[
                        styles.moduleCardRow,
                        { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                        isChecked && {
                          backgroundColor: colors.activeSurface,
                          borderColor: colors.accentSolid,
                        },
                      ]}
                      onPress={() => toggleModule(mod.key)}
                      activeOpacity={0.8}
                    >
                      <View
                        style={[
                          styles.checkboxCircle,
                          { borderColor: colors.borderControl },
                          isChecked && {
                            backgroundColor: colors.accentSolid,
                            borderColor: colors.accentSolid,
                          },
                        ]}
                      >
                        {isChecked && <Ionicons name="checkmark" size={14} color={colors.accentOnSolid} />}
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text
                          style={[
                            styles.moduleTitle,
                            { color: isChecked ? colors.headerText : colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                          ]}
                        >
                          {mod.title}
                        </Text>
                        <Text style={[styles.moduleSub, { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                          {mod.subtitle}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </ScrollView>

          {/* Footer Action Buttons */}
          <View style={[styles.modalFooter, { borderTopColor: colors.divider }]}>
            <TouchableOpacity
              style={[styles.batalBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
              onPress={onClose}
              activeOpacity={0.75}
            >
              <Text style={[styles.batalText, { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>Batal</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.simpanBtn, { backgroundColor: colors.accentSolid }, isSubmitting && { opacity: 0.7 }]}
              onPress={handleSave}
              disabled={isSubmitting}
              activeOpacity={0.85}
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color={colors.accentOnSolid} />
              ) : (
                <>
                  <Ionicons name="shield-checkmark-outline" size={16} color={colors.accentOnSolid} style={{ marginRight: 6 }} />
                  <Text style={[styles.simpanText, { color: colors.accentOnSolid, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>
                    Simpan
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(20, 30, 42, 0.52)",
    justifyContent: "center",
    paddingHorizontal: 16,
    paddingVertical: 32,
  },
  modalContent: {
    borderRadius: 20,
    borderWidth: 1,
    maxHeight: "90%",
    padding: 20,
    elevation: 10,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 12,
    borderBottomWidth: 1,
    marginBottom: 14,
  },
  headerTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    minWidth: 0,
  },
  headerIconBg: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: "600",
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 8,
  },
  scrollBody: {
    maxHeight: 460,
  },
  employeeCard: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: RADIUS.card,
    borderWidth: 1,
    padding: 14,
    marginBottom: 16,
  },
  employeeAvatarCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  employeeAvatarText: {
    fontSize: 17,
    fontWeight: "600",
  },
  employeeName: {
    fontSize: 14.5,
    fontWeight: "600",
  },
  employeeNip: {
    fontSize: 12,
    marginTop: 2,
    fontVariant: ["tabular-nums"],
  },
  sectionGroup: {
    marginBottom: 16,
  },
  sectionLabel: {
    fontSize: 13.5,
    fontWeight: "600",
    marginBottom: 8,
  },
  rolePickerRow: {
    gap: 8,
  },
  roleChip: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: RADIUS.input,
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  roleChipText: {
    fontSize: 13,
    fontWeight: "500",
  },
  roleChipTextSelected: {
    fontWeight: "600",
  },
  moduleSectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  countBadge: {
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingVertical: 3,
    paddingHorizontal: 10,
  },
  countBadgeText: {
    fontSize: 11.5,
    fontWeight: "600",
  },
  moduleList: {
    gap: 8,
  },
  moduleCardRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: RADIUS.card,
    padding: 12,
  },
  checkboxCircle: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  moduleTitle: {
    fontSize: 13.5,
    fontWeight: "600",
  },
  moduleSub: {
    fontSize: 11.5,
    marginTop: 2,
  },
  modalFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingTop: 14,
    borderTopWidth: 1,
    marginTop: 10,
  },
  batalBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: RADIUS.button,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  batalText: {
    fontSize: 13.5,
    fontWeight: "600",
  },
  simpanBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: RADIUS.button,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  simpanText: {
    fontSize: 13.5,
    fontWeight: "600",
  },
});
