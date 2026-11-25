import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Modal,
  Alert,
  Platform,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { RADIUS } from "../../theme";
import { GlassCard } from "../../components/ui/GlassCard";
import {
  KEPEGAWAIAN_FONT_FAMILY,
  KepegawaianShell,
  resolveKepegawaianCapabilities,
  useKepegawaianTheme,
} from "./KepegawaianShell";
import { AuthContext } from "../auth/AuthProvider";
import { apiClient } from "../../lib/api/client";

interface TambahPegawaiScreenProps {
  navigation?: any;
  onBack?: () => void;
  onNavigateToModule?: (moduleKey: string) => void;
}

export const TambahPegawaiScreen: React.FC<TambahPegawaiScreenProps> = ({
  navigation,
  onBack,
}) => {
  const { colors, r, bottomInset } = useKepegawaianTheme();
  const auth = React.useContext(AuthContext);
  const canCreateEmployee =
    auth === undefined ||
    resolveKepegawaianCapabilities(auth?.user, auth?.employee ?? auth?.user?.employee)
      .canCreateEmployee;

  // Form states matching Screenshot 1 & 2
  const [nipInduk, setNipInduk] = useState("");
  const [namaLengkap, setNamaLengkap] = useState("");
  const [jabatan, setJabatan] = useState("");
  const [pangkatGolongan, setPangkatGolongan] = useState("Pilih Pangkat/Golongan");
  const [penempatanSatker, setPenempatanSatker] = useState("Pilih Penempatan...");
  const statusKepegawaian = "Pegawai Aktif";
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Modal pickers state
  const [pangkatModalVisible, setPangkatModalVisible] = useState(false);
  const [satkerModalVisible, setSatkerModalVisible] = useState(false);
  const [pangkatSearch, setPangkatSearch] = useState("");
  const [satkerSearch, setSatkerSearch] = useState("");

  // Official Pangkat / Golongan Options Presisi Screenshot 1
  const pangkatOptions = [
    "- (Tidak ada pangkat)",
    "Juru Muda (I/a)",
    "Juru Muda Tingkat I (I/b)",
    "Juru (I/c)",
    "Juru Tingkat I (I/d)",
    "Pengatur Muda (II/a)",
    "Pengatur Muda Tingkat I (II/b)",
    "Pengatur (II/c)",
    "Pengatur Tingkat I (II/d)",
    "Penata Muda (III/a)",
    "Penata Muda Tingkat I (III/b)",
    "Penata (III/c)",
    "Penata Tingkat I (III/d)",
    "Pembina (IV/a)",
    "Pembina Tingkat I (IV/b)",
    "Pembina Utama Muda (IV/c)",
    "Pembina Utama Madya (IV/d)",
    "Pembina Utama (IV/e)",
    "PPPK Golongan I",
    "PPPK Golongan II",
    "PPPK Golongan III",
    "PPPK Golongan IV",
    "PPPK Golongan V",
    "PPPK Golongan VI",
    "PPPK Golongan VII",
    "PPPK Golongan VIII",
    "PPPK Golongan IX",
    "PPPK Golongan X",
    "PPPK Golongan XI",
    "PPPK Golongan XII",
    "PPPK Golongan XIII",
    "PPPK Golongan XIV",
    "PPPK Golongan XV",
    "PPPK Golongan XVI",
    "PPPK Golongan XVII",
  ];

  // Official Penempatan Satker & Resor Options Presisi Screenshot 2
  const satkerOptions = [
    "Kantor Balai KSDA Kalimantan Timur",
    "Seksi KSDA Wilayah I Berau",
    "Seksi KSDA Wil I - Resor 01. Berau",
    "Seksi KSDA Wil I - Resor 02. Pulau Semama dan Pulau Sangalaki",
    "Seksi KSDA Wil I - Resor 03. Tanjung Selor",
    "Seksi KSDA Wil I - Resor 04. Tarakan",
    "Seksi KSDA Wilayah II Tenggarong",
    "Seksi KSDA Wil II - Resor 05. Samarinda",
    "Seksi KSDA Wil II - Resor 06. Padang Luway",
    "Seksi KSDA Wil II - Resor 07. Muara Kaman Sedulang",
    "Seksi KSDA Wil II - Resor 08. Sangatta",
    "Seksi KSDA Wil II - Resor 09. Suaka Badak Kelian",
    "Seksi KSDA Wilayah III Balikpapan",
    "Seksi KSDA Wil III - Resor 10. Balikpapan",
    "Seksi KSDA Wil III - Resor 11. Teluk Adang",
    "Seksi KSDA Wil III - Resor 12. Teluk Apar",
    "Seksi KSDA Wil III - Resor 13. Paser",
    "Seksi KSDA Wil III - Resor 14. Ibu Kota Nusantara",
  ];

  const filteredPangkatOptions = pangkatOptions.filter((opt) =>
    opt.toLowerCase().includes(pangkatSearch.toLowerCase())
  );

  const filteredSatkerOptions = satkerOptions.filter((opt) =>
    opt.toLowerCase().includes(satkerSearch.toLowerCase())
  );

  const handleGoBack = () => {
    if (onBack) {
      onBack();
    } else if (navigation) {
      if (navigation.canGoBack?.()) {
        navigation.goBack();
      } else {
        const routeNames: string[] = navigation.getState?.()?.routeNames ?? [];
        navigation.navigate(routeNames.includes("Pegawai") ? "Pegawai" : "Kepegawaian");
      }
    }
  };

  const handleSimpanPegawai = async () => {
    if (!nipInduk.trim() || !namaLengkap.trim()) {
      Alert.alert("Perhatian", "Silakan lengkapi NIP Induk dan Nama Lengkap bertanda bintang (*).");
      return;
    }

    setIsSubmitting(true);
    try {
      await apiClient.post("/kepegawaian/employees", {
        nip: nipInduk.trim(),
        nama_lengkap: namaLengkap.trim(),
        jabatan: jabatan.trim() || "Staf BKSDA",
        satuan_kerja: penempatanSatker === "Pilih Penempatan..." ? "Kantor Balai KSDA Kalimantan Timur" : penempatanSatker,
        pangkat_golongan: pangkatGolongan === "Pilih Pangkat/Golongan" ? "Penata Muda (III/a)" : pangkatGolongan,
        status: statusKepegawaian,
      });

      const savedNama = namaLengkap.trim();
      const savedNip = nipInduk.trim();
      setNipInduk("");
      setNamaLengkap("");
      setJabatan("");
      setPangkatGolongan("Pilih Pangkat/Golongan");
      setPenempatanSatker("Pilih Penempatan...");

      Alert.alert(
        "Pegawai Berhasil Ditambahkan!",
        `Data pegawai atas nama ${savedNama} (NIP: ${savedNip}) telah berhasil disimpan ke database.`,
        [
          {
            text: "Lihat Daftar Pegawai",
            onPress: handleGoBack,
          },
        ]
      );
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || "Gagal menyimpan data pegawai ke server.";
      Alert.alert("Gagal Menyimpan", msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!canCreateEmployee) {
    return (
      <KepegawaianShell
        title="Tambah Pegawai Baru"
        subtitle="Registrasi personil & penempatan satker"
        onBackPress={handleGoBack}
      >
        <View
          testID="tambah-pegawai-forbidden"
          style={{
            flex: 1,
            maxWidth: r.size.maxContentWidth,
            width: "100%",
            alignSelf: "center",
            padding: 16,
            justifyContent: "center",
          }}
        >
          <GlassCard
            style={{
              backgroundColor: colors.cardBg,
              borderColor: colors.glassBorder,
              padding: 20,
              borderRadius: 16,
              alignItems: "center",
              gap: 10,
            }}
          >
            <Ionicons name="lock-closed-outline" size={28} color={colors.dangerFg} />
            <Text
              style={{
                fontFamily: KEPEGAWAIAN_FONT_FAMILY,
                fontSize: 16,
                fontWeight: "600",
                color: colors.textDark,
                textAlign: "center",
              }}
            >
              Akses Terbatas
            </Text>
            <Text
              style={{
                fontFamily: KEPEGAWAIAN_FONT_FAMILY,
                fontSize: 13,
                color: colors.textSecondary,
                textAlign: "center",
              }}
            >
              Anda tidak memiliki hak akses untuk menambahkan data pegawai baru.
            </Text>
            <TouchableOpacity
              testID="tambah-pegawai-forbidden-back"
              onPress={handleGoBack}
              style={{
                marginTop: 4,
                backgroundColor: colors.accentSolid,
                paddingHorizontal: 18,
                paddingVertical: 10,
                borderRadius: RADIUS.pill,
              }}
            >
              <Text
                style={{
                  fontFamily: KEPEGAWAIAN_FONT_FAMILY,
                  fontSize: 13,
                  fontWeight: "600",
                  color: colors.accentOnSolid,
                }}
              >
                Kembali
              </Text>
            </TouchableOpacity>
          </GlassCard>
        </View>
      </KepegawaianShell>
    );
  }

  return (
    <KepegawaianShell
      title="Tambah Pegawai Baru"
      subtitle="Registrasi personil & penempatan satker"
      onBackPress={handleGoBack}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { maxWidth: r.size.maxContentWidth, width: "100%", alignSelf: "center", paddingBottom: bottomInset },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Main Form Card */}
        <GlassCard style={[styles.formCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
          {/* PAS FOTO Upload Section */}
          <View style={[styles.pasFotoSection, { borderBottomColor: colors.glassBorder }]}>
            <Text style={[styles.pasFotoTitle, { color: colors.textDark }]}>PAS FOTO</Text>
            <Text style={[styles.pasFotoSub, { color: colors.textMuted }]}>MAX 10MB • RASIO 3:4</Text>

            <TouchableOpacity
              style={[styles.photoDottedBox, { borderColor: colors.borderControl, backgroundColor: colors.surfaceMuted }]}
              onPress={() => Alert.alert("Upload Pas Foto", "Membuka galeri foto perangkat...")}
              activeOpacity={0.7}
            >
              <Ionicons name="image-outline" size={32} color={colors.textMuted} style={{ marginBottom: 6 }} />
              <Text style={[styles.photoDottedText, { color: colors.textSecondary }]}>PILIH FOTO</Text>
            </TouchableOpacity>
          </View>

          {/* Input 1: NIP INDUK * */}
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>
              NIP INDUK <Text style={{ color: colors.dangerSolid }}>*</Text>
            </Text>
            <TextInput
              style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
              placeholder="19800101..."
              placeholderTextColor={colors.textMuted}
              keyboardType="numeric"
              value={nipInduk}
              onChangeText={setNipInduk}
            />
          </View>

          {/* Input 2: NAMA LENGKAP * */}
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>
              NAMA LENGKAP <Text style={{ color: colors.dangerSolid }}>*</Text>
            </Text>
            <TextInput
              style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
              placeholder="Nama lengkap beserta gelar..."
              placeholderTextColor={colors.textMuted}
              value={namaLengkap}
              onChangeText={setNamaLengkap}
            />
          </View>

          {/* Input 3: JABATAN */}
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>JABATAN</Text>
            <TextInput
              style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
              placeholder="Polhut / PEH / Staf..."
              placeholderTextColor={colors.textMuted}
              value={jabatan}
              onChangeText={setJabatan}
            />
          </View>

          {/* Input 4: PANGKAT / GOLONGAN */}
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>PANGKAT/GOLONGAN</Text>
            <TouchableOpacity
              style={[styles.pickerBox, { borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted }]}
              onPress={() => setPangkatModalVisible(true)}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.pickerText,
                  { color: pangkatGolongan.startsWith("Pilih") ? colors.textMuted : colors.textDark },
                ]}
                numberOfLines={1}
              >
                {pangkatGolongan}
              </Text>
              <Ionicons name="chevron-down" size={16} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          {/* Input 5: PENEMPATAN SATKER */}
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>PENEMPATAN SATKER</Text>
            <TouchableOpacity
              style={[styles.pickerBox, { borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted }]}
              onPress={() => setSatkerModalVisible(true)}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.pickerText,
                  { color: penempatanSatker.startsWith("Pilih") ? colors.textMuted : colors.textDark },
                ]}
                numberOfLines={1}
              >
                {penempatanSatker}
              </Text>
              <Ionicons name="chevron-down" size={16} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          {/* Input 6: STATUS KEPEGAWAIAN */}
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>STATUS KEPEGAWAIAN</Text>
            <View style={[styles.pickerBox, { borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted }]}>
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <View style={[styles.greenActiveDot, { backgroundColor: colors.successFg }]} />
                <Text style={[styles.pickerText, { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY }]}>{statusKepegawaian}</Text>
              </View>
            </View>
          </View>

          {/* Bottom Actions */}
          <View style={styles.formFooterRow}>
            <Text style={[styles.helperText, { color: colors.textMuted }]}>LENGKAPI SEMUA DATA BERTANDA BINTANG</Text>

            <TouchableOpacity
              style={[styles.simpanBtn, { backgroundColor: colors.accentSolid }, isSubmitting && { opacity: 0.6 }]}
              onPress={handleSimpanPegawai}
              disabled={isSubmitting}
              activeOpacity={0.8}
            >
              <Ionicons name="save-outline" size={16} color={colors.accentOnSolid} style={{ marginRight: 6 }} />
              <Text style={[styles.simpanBtnText, { color: colors.accentOnSolid }]}>
                {isSubmitting ? "Menyimpan..." : "Simpan Pegawai"}
              </Text>
            </TouchableOpacity>
          </View>
        </GlassCard>
      </ScrollView>

      {/* Modal Picker for PANGKAT/GOLONGAN */}
      <Modal
        visible={pangkatModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setPangkatModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <GlassCard style={[styles.modalContent, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.textDark }]}>Pilih Pangkat/Golongan</Text>
              <TouchableOpacity onPress={() => setPangkatModalVisible(false)}>
                <Ionicons name="close" size={22} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <View style={[styles.searchBox, { borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted, marginBottom: 12 }]}>
              <Ionicons name="search-outline" size={16} color={colors.textMuted} style={{ marginRight: 6 }} />
              <TextInput
                style={[styles.searchInput, { color: colors.textDark }]}
                placeholder="Cari pangkat/golongan..."
                placeholderTextColor={colors.textMuted}
                value={pangkatSearch}
                onChangeText={setPangkatSearch}
              />
            </View>

            <ScrollView style={{ maxHeight: 320 }} showsVerticalScrollIndicator={false}>
              {filteredPangkatOptions.map((opt, idx) => (
                <TouchableOpacity
                  key={idx}
                  style={[
                    styles.optionRow,
                    pangkatGolongan === opt && { backgroundColor: colors.accentSoft },
                  ]}
                  onPress={() => {
                    setPangkatGolongan(opt);
                    setPangkatModalVisible(false);
                  }}
                >
                  <Text
                    style={[
                      styles.optionText,
                      { color: colors.textDark },
                      pangkatGolongan === opt && { color: colors.accentFg, fontWeight: "800" },
                    ]}
                  >
                    {opt}
                  </Text>
                  {pangkatGolongan === opt && (
                    <Ionicons name="checkmark-circle" size={18} color={colors.accentFg} />
                  )}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </GlassCard>
        </View>
      </Modal>

      {/* Modal Picker for PENEMPATAN SATKER */}
      <Modal
        visible={satkerModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setSatkerModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <GlassCard style={[styles.modalContent, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.textDark }]}>Pilih Penempatan Satker / Resor</Text>
              <TouchableOpacity onPress={() => setSatkerModalVisible(false)}>
                <Ionicons name="close" size={22} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <View style={[styles.searchBox, { borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted, marginBottom: 12 }]}>
              <Ionicons name="search-outline" size={16} color={colors.textMuted} style={{ marginRight: 6 }} />
              <TextInput
                style={[styles.searchInput, { color: colors.textDark }]}
                placeholder="Cari satker atau resor..."
                placeholderTextColor={colors.textMuted}
                value={satkerSearch}
                onChangeText={setSatkerSearch}
              />
            </View>

            <ScrollView style={{ maxHeight: 340 }} showsVerticalScrollIndicator={false}>
              {filteredSatkerOptions.map((opt, idx) => (
                <TouchableOpacity
                  key={idx}
                  style={[
                    styles.optionRow,
                    penempatanSatker === opt && { backgroundColor: colors.accentSoft },
                  ]}
                  onPress={() => {
                    setPenempatanSatker(opt);
                    setSatkerModalVisible(false);
                  }}
                >
                  <Text
                    style={[
                      styles.optionText,
                      { color: colors.textDark },
                      penempatanSatker === opt && { color: colors.accentFg, fontWeight: "800" },
                    ]}
                  >
                    {opt}
                  </Text>
                  {penempatanSatker === opt && (
                    <Ionicons name="checkmark-circle" size={18} color={colors.accentFg} />
                  )}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </GlassCard>
        </View>
      </Modal>
    </KepegawaianShell>
  );
};

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  formCard: {
    padding: 20,
    borderRadius: 22,
  },

  pasFotoSection: {
    alignItems: "center",
    marginBottom: 20,
    paddingBottom: 16,
    borderBottomWidth: 1,
  },
  pasFotoTitle: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  pasFotoSub: {
    fontSize: 10,
    fontWeight: "700",
    marginBottom: 12,
  },
  photoDottedBox: {
    width: 140,
    height: 170,
    borderRadius: RADIUS.card,
    borderWidth: 2,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
  },
  photoDottedText: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.5,
  },

  inputGroup: {
    marginBottom: 14,
  },
  label: {
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: 14,
    height: 46,
    fontSize: Platform.select({ web: 16, default: 13.5 }),
  },
  pickerBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: 14,
    height: 46,
  },
  pickerText: {
    fontSize: 13,
    fontWeight: "600",
    flex: 1,
    paddingRight: 6,
  },
  greenActiveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },

  formFooterRow: {
    marginTop: 10,
    alignItems: "flex-end",
    gap: 10,
  },
  helperText: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.4,
    alignSelf: "flex-start",
  },
  simpanBtn: {
    borderRadius: RADIUS.pill,
    paddingVertical: 12,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "flex-end",
  },
  simpanBtnText: {
    fontSize: 13,
    fontWeight: "800",
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.65)",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  modalContent: {
    padding: 20,
    borderRadius: 22,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: "800",
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: 10,
    height: 40,
  },
  searchInput: {
    flex: 1,
    fontSize: 12.5,
  },
  optionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: RADIUS.input,
    marginBottom: 4,
  },
  optionText: {
    fontSize: 13,
    fontWeight: "600",
    flex: 1,
  },
});
