import React, { useState } from "react";
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { apiClient } from "@/lib/api/client";
import { calculateMasaKerja, type LeaveRequestPrintData } from "@/components/FormulirCutiPrintModal";
import { KEPEGAWAIAN_FONT_FAMILY, useKepegawaianTheme } from "../KepegawaianShell";
import { Platform } from "react-native";

interface EditCutiModalProps {
  visible: boolean;
  data: LeaveRequestPrintData | null;
  onClose: () => void;
  onSuccess: () => void;
}

const JENIS_CUTI_OPTIONS = [
  "Cuti Tahunan",
  "Cuti Besar",
  "Cuti Sakit",
  "Cuti Melahirkan",
  "Cuti Karena Alasan Penting",
  "Cuti Bersama",
  "Cuti di Luar Tanggungan Negara",
];

export const EditCutiModal: React.FC<EditCutiModalProps> = ({
  visible,
  data,
  onClose,
  onSuccess,
}) => {
  if (!data) return null;
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <EditCutiForm
        key={`${data.id ?? "edit"}-${visible ? 1 : 0}`}
        data={data}
        onClose={onClose}
        onSuccess={onSuccess}
      />
    </Modal>
  );
};

const EditCutiForm: React.FC<{
  data: LeaveRequestPrintData;
  onClose: () => void;
  onSuccess: () => void;
}> = ({ data, onClose, onSuccess }) => {
  const { colors } = useKepegawaianTheme();
  const [nomorPengajuan, setNomorPengajuan] = useState(data.nomor_pengajuan || data.surat_keluar?.no_surat || "");
  const [jenisCuti, setJenisCuti] = useState(data.jenis_cuti || "Cuti Tahunan");
  const [alasanCuti, setAlasanCuti] = useState(data.alasan_cuti || "");
  const [tanggalMulai, setTanggalMulai] = useState(data.tanggal_mulai || "");
  const [tanggalSelesai, setTanggalSelesai] = useState(data.tanggal_selesai || "");
  const [alamat, setAlamat] = useState(data.alamat_menjalankan_cuti || "");
  const [telepon, setTelepon] = useState(data.telepon || "");
  const [masaKerja, setMasaKerja] = useState(
    data.masa_kerja || calculateMasaKerja(data.employee?.nip, data.employee?.nama_lengkap)
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const jenisOptions = JENIS_CUTI_OPTIONS.includes(jenisCuti)
    ? JENIS_CUTI_OPTIONS
    : [jenisCuti, ...JENIS_CUTI_OPTIONS];

  const handleSubmit = async () => {
    if (!alasanCuti.trim()) {
      setErrorMsg("Mohon isi alasan permohonan cuti.");
      Alert.alert("Form Tidak Lengkap", "Mohon isi alasan permohonan cuti.");
      return;
    }
    if (!alamat.trim()) {
      setErrorMsg("Mohon isi alamat menjalankan cuti.");
      Alert.alert("Form Tidak Lengkap", "Mohon isi alamat menjalankan cuti.");
      return;
    }
    if (!tanggalMulai || !tanggalSelesai) {
      setErrorMsg("Mohon tentukan tanggal mulai & selesai cuti.");
      Alert.alert("Form Tidak Lengkap", "Mohon tentukan tanggal mulai & selesai cuti.");
      return;
    }

    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      await apiClient.put(`/kepegawaian/leave-requests/${encodeURIComponent(String(data.id))}`, {
        nomor_pengajuan: nomorPengajuan.trim() || null,
        jenis_cuti: jenisCuti,
        alasan_cuti: alasanCuti.trim(),
        tanggal_mulai: tanggalMulai,
        tanggal_selesai: tanggalSelesai,
        alamat_menjalankan_cuti: alamat.trim(),
        telepon: telepon.trim() || undefined,
        masa_kerja: masaKerja.trim() || undefined,
      });

      Alert.alert(
        "Berhasil Diperbarui",
        "Data pengajuan cuti pegawai telah berhasil diperbarui."
      );
      onSuccess();
      onClose();
    } catch (err: any) {
      const msg = err.response?.data?.message || err.response?.data?.error || err.message || "Gagal mengedit pengajuan cuti.";
      setErrorMsg(msg);
      Alert.alert("Gagal Edit", msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <View style={styles.overlay}>
        <View style={[styles.contentContainer, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder, borderWidth: 1 }]}>
          {/* Header */}
          <View style={[styles.header, { borderBottomColor: colors.glassBorder }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.headerTitle, { color: colors.textDark }]}>Edit Pengajuan Cuti</Text>
              <Text style={[styles.headerSubtitle, { color: colors.textMuted }]}>
                Pegawai: {data.employee?.nama_lengkap || "-"}
              </Text>
            </View>
            <TouchableOpacity style={[styles.closeBtn, { backgroundColor: colors.surfaceMuted }]} onPress={onClose}>
              <Ionicons name="close" size={22} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.formScroll} showsVerticalScrollIndicator={false}>
            {errorMsg ? (
              <View style={[styles.errorBanner, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}>
                <Text style={[styles.errorText, { color: colors.dangerFg }]}>{errorMsg}</Text>
              </View>
            ) : null}

            {/* 0. Nomor Surat Penetapan Resmi (SI) */}
            <Text style={[styles.label, { color: colors.textSecondary }]}>Nomor Surat Penetapan Resmi (SI)</Text>
            <TextInput
              testID="edit-cuti-nomor-input"
              style={[styles.input, { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
              placeholder="Contoh: SI.12/K.18/TU/PEG.11.01/B/11/2026"
              placeholderTextColor={colors.textMuted}
              value={nomorPengajuan}
              onChangeText={setNomorPengajuan}
            />
            <Text style={[styles.helperText, { color: colors.textMuted }]}>
              Kosongkan jika nomor surat izin belum diterbitkan.
            </Text>

            {/* 1. Jenis Cuti */}
            <Text style={[styles.label, { color: colors.textSecondary }]}>1. Jenis Cuti</Text>
            <View style={styles.chipRow}>
              {jenisOptions.map((option) => {
                const selected = jenisCuti === option;
                return (
                  <TouchableOpacity
                    key={option}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: selected ? colors.accentSoft : colors.surfaceMuted,
                        borderColor: selected ? colors.accentSoftBorder : colors.glassBorder,
                      },
                    ]}
                    onPress={() => setJenisCuti(option)}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        { color: selected ? colors.accentFg : colors.textSecondary },
                        selected && styles.chipTextSelected,
                      ]}
                    >
                      {selected ? "✓ " : ""}{option}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* 2. Alasan Cuti */}
            <Text style={[styles.label, { color: colors.textSecondary }]}>2. Alasan Cuti</Text>
            <TextInput
              style={[styles.input, styles.multilineInput, { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
              multiline
              numberOfLines={3}
              placeholder="Alasan permohonan cuti..."
              placeholderTextColor={colors.textMuted}
              value={alasanCuti}
              onChangeText={setAlasanCuti}
            />

            {/* 3. Tanggal Mulai & Tanggal Selesai */}
            <View style={styles.dateRow}>
              <View style={{ flex: 1, marginRight: 6 }}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Tanggal Mulai</Text>
                <TextInput
                  style={[styles.input, { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={colors.textMuted}
                  value={tanggalMulai}
                  onChangeText={setTanggalMulai}
                />
              </View>
              <View style={{ flex: 1, marginLeft: 6 }}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Tanggal Selesai</Text>
                <TextInput
                  style={[styles.input, { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={colors.textMuted}
                  value={tanggalSelesai}
                  onChangeText={setTanggalSelesai}
                />
              </View>
            </View>

            {/* 4. Alamat Menjalankan Cuti */}
            <Text style={[styles.label, { color: colors.textSecondary }]}>4. Alamat Menjalankan Cuti</Text>
            <TextInput
              style={[styles.input, styles.multilineInput, { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
              multiline
              numberOfLines={2}
              placeholder="Alamat lengkap..."
              placeholderTextColor={colors.textMuted}
              value={alamat}
              onChangeText={setAlamat}
            />

            {/* 5. Telepon & Masa Kerja */}
            <View style={styles.dateRow}>
              <View style={{ flex: 1, marginRight: 6 }}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Nomor Telepon</Text>
                <TextInput
                  style={[styles.input, { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                  placeholder="0812..."
                  placeholderTextColor={colors.textMuted}
                  keyboardType="phone-pad"
                  value={telepon}
                  onChangeText={setTelepon}
                />
              </View>
              <View style={{ flex: 1, marginLeft: 6 }}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Masa Kerja</Text>
                <TextInput
                  style={[styles.input, { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                  placeholder="Contoh: 2 Tahun 0 Bulan"
                  placeholderTextColor={colors.textMuted}
                  value={masaKerja}
                  onChangeText={setMasaKerja}
                />
              </View>
            </View>

            <View style={{ height: 20 }} />
          </ScrollView>

          {/* Footer Actions */}
          <View style={[styles.footer, { borderTopColor: colors.glassBorder, backgroundColor: colors.cardBg }]}>
            <TouchableOpacity style={[styles.cancelBtn, { backgroundColor: colors.surfaceMuted }]} onPress={onClose}>
              <Text style={[styles.cancelBtnText, { color: colors.textSecondary }]}>Batal</Text>
            </TouchableOpacity>

            <TouchableOpacity
              testID="edit-cuti-submit-btn"
              style={[styles.submitBtn, { backgroundColor: colors.accentSolid }, isSubmitting && styles.btnDisabled]}
              onPress={handleSubmit}
              disabled={isSubmitting}
              activeOpacity={0.8}
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color={colors.accentOnSolid} />
              ) : (
                <>
                  <Ionicons name="save-outline" size={16} color={colors.accentOnSolid} style={{ marginRight: 6 }} />
                  <Text style={[styles.submitBtnText, { color: colors.accentOnSolid }]}>Simpan Perubahan</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.75)",
    justifyContent: "flex-end",
  },
  contentContainer: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: "90%",
    paddingBottom: 24,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontFamily: KEPEGAWAIAN_FONT_FAMILY,
    fontSize: 17,
    fontWeight: "600",
  },
  headerSubtitle: {
    fontFamily: KEPEGAWAIAN_FONT_FAMILY,
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  formScroll: {
    paddingHorizontal: 20,
    paddingTop: 14,
  },
  errorBanner: {
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
  errorText: {
    fontSize: 12,
    fontWeight: "600",
  },
  helperText: {
    fontSize: 11,
    marginTop: 4,
  },
  label: {
    fontFamily: KEPEGAWAIAN_FONT_FAMILY,
    fontSize: 12.5,
    fontWeight: "600",
    marginBottom: 6,
    marginTop: 10,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  chip: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 20,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 12,
    fontWeight: "500",
  },
  chipTextSelected: {
    fontWeight: "600",
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: Platform.select({ web: 16, default: 13.5 }),
  },
  multilineInput: {
    textAlignVertical: "top",
    minHeight: 70,
  },
  dateRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingTop: 14,
    borderTopWidth: 1,
  },
  cancelBtn: {
    minHeight: 44,
    paddingVertical: 11,
    paddingHorizontal: 20,
    borderRadius: 12,
    justifyContent: "center",
  },
  cancelBtnText: {
    fontFamily: KEPEGAWAIAN_FONT_FAMILY,
    fontSize: 14,
    fontWeight: "600",
  },
  submitBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
    paddingVertical: 11,
    paddingHorizontal: 24,
    borderRadius: 12,
    flex: 1,
    marginLeft: 12,
  },
  submitBtnText: {
    fontFamily: KEPEGAWAIAN_FONT_FAMILY,
    fontSize: 14,
    fontWeight: "600",
  },
  btnDisabled: {
    opacity: 0.6,
  },
});
