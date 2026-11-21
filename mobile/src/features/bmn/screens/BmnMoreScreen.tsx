import React from "react";
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { NavigationContext } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { BmnShell, useBmnTheme } from "../BmnShell";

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

  const floatingTitleCard = (
    <View
      testID="bmn-more-title-card"
      style={[
        styles.titleCard,
        { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
        shadowXs,
      ]}
    >
      <View style={styles.titleTextWrap}>
        <Text style={[styles.titleText, { color: colors.textDark, fontSize: r.type.xl }]} numberOfLines={1}>
          Lainnya
        </Text>
        <Text style={[styles.subtitleText, { color: colors.textMuted }]} numberOfLines={1}>
          Pemeliharaan, dokumen, lelang &amp; arsip BMN
        </Text>
      </View>
      <View
        style={[
          styles.headerIconBox,
          { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
        ]}
      >
        <Ionicons name="grid-outline" size={20} color={colors.accentFg} />
      </View>
    </View>
  );

  return (
    <BmnShell floatingHeader={floatingTitleCard}>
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
        <View style={styles.cardStack}>
          {menuItems.map((item) => (
            <TouchableOpacity
              key={item.key}
              testID={item.testID}
              style={[
                styles.menuCard,
                {
                  backgroundColor: colors.cardBg,
                  borderColor: item.active ? colors.accentSoftBorder : colors.glassBorder,
                },
                shadowXs,
              ]}
              onPress={item.onPress}
              activeOpacity={0.82}
              accessibilityRole="button"
              accessibilityLabel={item.title}
            >
              <View
                style={[
                  styles.menuIconBox,
                  {
                    backgroundColor: item.active ? colors.accentSoft : colors.surfaceMuted,
                    borderColor: item.active ? colors.accentSoftBorder : colors.glassBorder,
                  },
                ]}
              >
                <Ionicons
                  name={item.icon}
                  size={22}
                  color={item.active ? colors.accentFg : colors.textMuted}
                />
              </View>

              <View style={styles.menuBody}>
                <View style={styles.menuTitleRow}>
                  <Text style={[styles.menuTitle, { color: colors.textDark }]} numberOfLines={1}>
                    {item.title}
                  </Text>
                  <View
                    style={[
                      styles.statusBadge,
                      item.active
                        ? { backgroundColor: colors.successBg, borderColor: colors.successBorder }
                        : { backgroundColor: colors.neutralBg, borderColor: colors.neutralBorder },
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusBadgeText,
                        { color: item.active ? colors.successFg : colors.neutralFg },
                      ]}
                    >
                      {item.active ? "Aktif" : "Tersedia di Web"}
                    </Text>
                  </View>
                </View>

                <Text style={[styles.menuDesc, { color: colors.textMuted }]}>
                  {item.description}
                </Text>
              </View>

              <Ionicons
                name={item.active ? "chevron-forward" : "information-circle-outline"}
                size={18}
                color={item.active ? colors.accentFg : colors.textMuted}
              />
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </BmnShell>
  );
}

const styles = StyleSheet.create({
  titleCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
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
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  subtitleText: {
    fontSize: 12.5,
    fontWeight: "500",
    marginTop: 2,
  },
  headerIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  cardStack: {
    gap: 12,
  },
  menuCard: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 18,
    borderWidth: 1,
    padding: 15,
    gap: 12,
  },
  menuIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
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
    gap: 8,
  },
  menuTitle: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: "700",
  },
  statusBadge: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusBadgeText: {
    fontSize: 10.5,
    fontWeight: "700",
  },
  menuDesc: {
    fontSize: 12,
    lineHeight: 17,
  },
});
