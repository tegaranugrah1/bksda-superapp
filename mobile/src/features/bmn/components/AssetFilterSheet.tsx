import React, { useState } from "react";
import {
  Modal,
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  ScrollView,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BMN_FONT_FAMILY, useBmnTheme } from "../BmnShell";

export interface FilterState {
  kondisi?: string;
  jenis_bmn?: string;
  lokasi_ruang?: string;
}

interface AssetFilterSheetProps {
  visible: boolean;
  onClose: () => void;
  filters: FilterState;
  onApply: (newFilters: FilterState) => void;
}

const KONDISI_OPTIONS = ["Baik", "Rusak Ringan", "Rusak Berat"];
const JENIS_BMN_OPTIONS = [
  "ALAT ANGKUTAN BERMOTOR",
  "ALAT BESAR",
  "ALAT PERSENJATAAN",
  "BANGUNAN AIR",
  "BANGUNAN DAN GEDUNG",
  "MESIN PERALATAN KHUSUS TIK",
  "MESIN PERALATAN NON TIK",
  "RUMAH NEGARA",
  "TANAH",
];
const LOKASI_OPTIONS = [
  "Kantor Balai KSDA Kalimantan Timur",
  "Seksi KSDA Wilayah I (Berau)",
  "Seksi KSDA Wilayah II (Tenggarong)",
  "Seksi KSDA Wilayah III (Balikpapan)",
];

export default function AssetFilterSheet({
  visible,
  onClose,
  filters,
  onApply,
}: AssetFilterSheetProps) {
  const { colors, insets } = useBmnTheme();

  const [localKondisi, setLocalKondisi] = useState<string | undefined>(filters.kondisi);
  const [localJenisBmn, setLocalJenisBmn] = useState<string | undefined>(filters.jenis_bmn);
  const [localLokasi, setLocalLokasi] = useState<string | undefined>(filters.lokasi_ruang);

  const handleApply = () => {
    onApply({
      kondisi: localKondisi,
      jenis_bmn: localJenisBmn,
      lokasi_ruang: localLokasi,
    });
    onClose();
  };

  const handleClearAll = () => {
    setLocalKondisi(undefined);
    setLocalJenisBmn(undefined);
    setLocalLokasi(undefined);
  };

  const renderChip = (
    value: string,
    selectedValue: string | undefined,
    onSelect: (val: string | undefined) => void
  ) => {
    const isSelected = selectedValue === value;
    return (
      <TouchableOpacity
        key={value}
        onPress={() => onSelect(isSelected ? undefined : value)}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityState={{ selected: isSelected }}
        style={[
          styles.chip,
          {
            backgroundColor: isSelected ? colors.accentSolid : colors.activeSurface,
            borderColor: isSelected ? colors.accentSolid : colors.glassBorder,
          },
        ]}
      >
        <Text
          style={[
            styles.chipText,
            {
              color: isSelected ? colors.accentOnSolid : colors.textDark,
              fontFamily: BMN_FONT_FAMILY,
              fontWeight: isSelected ? "600" : "500",
            },
          ]}
        >
          {value}
        </Text>
      </TouchableOpacity>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={[styles.backdrop, { backgroundColor: colors.overlayBg }]}>
          <TouchableWithoutFeedback>
            <View
              style={[
                styles.sheetContainer,
                {
                  backgroundColor: colors.modalSurface,
                  borderTopColor: colors.glassBorder,
                  paddingBottom: Math.max(16, insets.bottom + 12),
                },
              ]}
            >
              <View style={[styles.indicator, { backgroundColor: colors.divider }]} />

              <View style={styles.header}>
                <Text
                  style={[
                    styles.title,
                    { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                  ]}
                >
                  Filter Aset BMN
                </Text>
                <TouchableOpacity
                  onPress={onClose}
                  style={[
                    styles.closeBtn,
                    { backgroundColor: colors.activeSurface, borderColor: colors.glassBorder },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Tutup filter aset"
                >
                  <Ionicons name="close" size={18} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <ScrollView
                style={styles.scrollArea}
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
              >
                <View style={styles.section}>
                  <Text
                    style={[
                      styles.sectionLabel,
                      { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                    ]}
                  >
                    Kondisi Barang
                  </Text>
                  <View style={styles.chipRow}>
                    {KONDISI_OPTIONS.map((opt) => renderChip(opt, localKondisi, setLocalKondisi))}
                  </View>
                </View>

                <View style={styles.section}>
                  <Text
                    style={[
                      styles.sectionLabel,
                      { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                    ]}
                  >
                    Jenis Barang (BMN)
                  </Text>
                  <View style={styles.chipRow}>
                    {JENIS_BMN_OPTIONS.map((opt) =>
                      renderChip(opt, localJenisBmn, setLocalJenisBmn)
                    )}
                  </View>
                </View>

                <View style={styles.section}>
                  <Text
                    style={[
                      styles.sectionLabel,
                      { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                    ]}
                  >
                    Lokasi Wilayah/Ruang
                  </Text>
                  <View style={styles.chipRow}>
                    {LOKASI_OPTIONS.map((opt) => renderChip(opt, localLokasi, setLocalLokasi))}
                  </View>
                </View>
              </ScrollView>

              <View style={[styles.actionRow, { borderTopColor: colors.divider }]}>
                <TouchableOpacity
                  testID="btn-hapus-semua"
                  onPress={handleClearAll}
                  accessibilityRole="button"
                  style={[
                    styles.secondaryBtn,
                    { backgroundColor: colors.activeSurface, borderColor: colors.glassBorder },
                  ]}
                >
                  <Text
                    style={[
                      styles.btnText,
                      { color: colors.textDark, fontFamily: BMN_FONT_FAMILY },
                    ]}
                  >
                    Hapus Semua
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  testID="btn-terapkan"
                  onPress={handleApply}
                  accessibilityRole="button"
                  style={[styles.primaryBtn, { backgroundColor: colors.accentSolid }]}
                >
                  <Text
                    style={[
                      styles.btnText,
                      { color: colors.accentOnSolid, fontFamily: BMN_FONT_FAMILY },
                    ]}
                  >
                    Terapkan
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
  },
  sheetContainer: {
    maxHeight: "82%",
    width: "100%",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  indicator: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 12,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
    gap: 8,
  },
  title: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: "600",
    letterSpacing: -0.25,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  scrollArea: {
    marginVertical: 4,
  },
  scrollContent: {
    paddingBottom: 16,
  },
  section: {
    marginBottom: 18,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: "600",
    marginBottom: 8,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  chip: {
    minHeight: 40,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  chipText: {
    fontSize: 12.5,
    textAlign: "center",
  },
  actionRow: {
    flexDirection: "row",
    gap: 10,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  btnText: {
    fontSize: 13.5,
    fontWeight: "600",
  },
});
