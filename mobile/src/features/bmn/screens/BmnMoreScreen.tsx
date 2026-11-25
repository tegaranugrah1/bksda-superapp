import React from "react";
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { NavigationContext } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { BMN_FONT_FAMILY, BmnShell, useBmnTheme } from "../BmnShell";

const FALLBACK_NAV_CONTEXT = React.createContext<any>(null);

interface MoreMenuItem {
  key: string;
  testID: string;
  title: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
  active: boolean;
  onPress: () => void;
}

export default function BmnMoreScreen({ navigation }: { navigation?: any }) {
  const { colors, r, shadowXs, bottomInset } = useBmnTheme();
  const contextNav = React.useContext(NavigationContext ?? FALLBACK_NAV_CONTEXT);
  const nav = navigation ?? contextNav;

  const notifyWebFeature = (title: string) => {
    Alert.alert(
      title,
      `Menu ${title} saat ini tersedia melalui portal web BMN BKSDA Kaltim.`
    );
  };

  const menuItems: MoreMenuItem[] = [
    {
      key: "maintenance",
      testID: "bmn-more-maintenance",
      title: "Pemeliharaan Aset",
      description: "Pantau riwayat servis, biaya perawatan, dan akses cepat ke detail aset terkait.",
      icon: "construct-outline",
      active: true,
      onPress: () => nav?.navigate?.("BmnMaintenance"),
    },
    {
      key: "documents",
      testID: "bmn-more-documents",
      title: "Dokumen & Laporan",
      description:
        "Berita Acara Pemakaian & Serah Terima, Surat Kuasa Kendaraan, Surat Pengantar, dan Riwayat Dokumen.",
      icon: "document-text-outline",
      active: false,
      onPress: () => notifyWebFeature("Dokumen & Laporan"),
    },
    {
      key: "auction",
      testID: "bmn-more-auction",
      title: "Lelang & Kandidat Rusak Berat",
      description: "Pemetaan kandidat aset rusak berat dan penyusunan paket dokumen lelang KPKNL.",
      icon: "hammer-outline",
      active: false,
      onPress: () => notifyWebFeature("Lelang & Kandidat Rusak Berat"),
    },
    {
      key: "disposal",
      testID: "bmn-more-disposal",
      title: "Aset Dihapus",
      description: "Arsip penghapusan dan disposal Barang Milik Negara BKSDA Kaltim.",
      icon: "trash-outline",
      active: false,
      onPress: () => notifyWebFeature("Aset Dihapus"),
    },
  ];

  return (
    <BmnShell title="Lainnya" subtitle="Pemeliharaan, dokumen, lelang & arsip BMN">
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          {
            maxWidth: r.size.maxContentWidth,
            width: "100%",
            alignSelf: "center",
            paddingBottom: bottomInset,
          },
        ]}
      >
        <Text
          style={[
            styles.sectionHeading,
            { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
          ]}
        >
          Layanan &amp; arsip BMN
        </Text>

        <View
          style={[
            styles.groupedCard,
            { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
            shadowXs,
          ]}
        >
          {menuItems.map((item, idx) => (
            <React.Fragment key={item.key}>
              {idx > 0 ? (
                <View style={[styles.divider, { backgroundColor: colors.divider }]} />
              ) : null}
              <TouchableOpacity
                testID={item.testID}
                style={styles.menuRow}
                onPress={item.onPress}
                activeOpacity={0.82}
                accessibilityRole="button"
                accessibilityLabel={item.title}
              >
                <View
                  style={[
                    styles.menuIconBox,
                    {
                      backgroundColor: item.active ? colors.activeSurface : colors.neutralBg,
                    },
                  ]}
                >
                  <Ionicons
                    name={item.icon}
                    size={20}
                    color={item.active ? colors.accentFg : colors.neutralFg}
                  />
                </View>

                <View style={styles.menuBody}>
                  <View style={styles.menuTitleRow}>
                    <Text
                      style={[
                        styles.menuTitle,
                        { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
                      ]}
                    >
                      {item.title}
                    </Text>
                    <View
                      style={[
                        styles.statusBadge,
                        item.active
                          ? { backgroundColor: colors.successBg }
                          : { backgroundColor: colors.neutralBg },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusBadgeText,
                          {
                            color: item.active ? colors.successFg : colors.neutralFg,
                            fontFamily: BMN_FONT_FAMILY,
                          },
                        ]}
                      >
                        {item.active ? "Aktif" : "Tersedia di Web"}
                      </Text>
                    </View>
                  </View>

                  <Text
                    style={[
                      styles.menuDesc,
                      { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY },
                    ]}
                  >
                    {item.description}
                  </Text>
                </View>

                <Ionicons
                  name={item.active ? "chevron-forward" : "information-circle-outline"}
                  size={18}
                  color={item.active ? colors.accentFg : colors.textSecondary}
                />
              </TouchableOpacity>
            </React.Fragment>
          ))}
        </View>
      </ScrollView>
    </BmnShell>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 10,
  },
  sectionHeading: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "600",
  },
  groupedCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
  },
  divider: {
    height: 1,
    marginVertical: 10,
  },
  menuRow: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 4,
  },
  menuIconBox: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  menuBody: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  menuTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 6,
  },
  menuTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "600",
  },
  statusBadge: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusBadgeText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "500",
  },
  menuDesc: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "400",
  },
});
