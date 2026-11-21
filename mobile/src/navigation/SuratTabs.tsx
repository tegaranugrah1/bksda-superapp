import React, { useEffect } from "react";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";

import {
  SuratMasukHistoryScreen,
  type SuratMasukRecord,
} from "../features/surat/SuratMasukHistoryScreen";
import { SuratMasukInputScreen } from "../features/surat/SuratMasukInputScreen";
import {
  SuratDashboardScreen,
  SuratKeluarFormScreen,
  SuratKeluarScreen,
  SuratLaporanScreen,
  SuratMoreScreen,
  SuratNaskahDinasScreen,
  type FavoriteTemplateId,
  type SuratKeluarRecord,
} from "../features/surat/SuratScreens";
import {
  BMN_FOREST_BACKING,
  BmnTransitionView,
  useBmnTheme,
  type BmnMotionVariant,
} from "../features/bmn/BmnShell";
import { usePermissions } from "../lib/permissions";

export type SuratTabParamList = {
  Beranda: undefined;
  Masuk: undefined;
  AksiCepat_Placeholder: undefined;
  Keluar: undefined;
  Lainnya: undefined;
  SuratMasukForm: { item?: SuratMasukRecord } | undefined;
  SuratKeluarForm: { item?: SuratKeluarRecord } | undefined;
  SuratNaskahForm: { item?: SuratKeluarRecord; templateType?: FavoriteTemplateId } | undefined;
  SuratLaporan: undefined;
};

type QuickActionRoute = "SuratMasukForm" | "SuratKeluarForm" | "SuratNaskahForm";

const Tab = createBottomTabNavigator<SuratTabParamList>();
const DETAIL_FORM_ROUTES = new Set([
  "SuratMasukForm",
  "SuratKeluarForm",
  "SuratNaskahForm",
  "SuratLaporan",
]);

const hiddenRouteOptions = {
  tabBarButton: () => null,
  tabBarItemStyle: { display: "none" as const },
};

const LEFT_TABS = [
  { name: "Beranda", label: "Beranda", icon: "home-outline", activeIcon: "home" },
  { name: "Masuk", label: "Masuk", icon: "mail-unread-outline", activeIcon: "mail-unread" },
] as const;

const RIGHT_TABS = [
  { name: "Keluar", label: "Keluar", icon: "paper-plane-outline", activeIcon: "paper-plane" },
  { name: "Lainnya", label: "Lainnya", icon: "grid-outline", activeIcon: "grid" },
] as const;

function resolveActiveTab(currentRoute?: string): string {
  if (
    currentRoute === "Beranda" ||
    currentRoute === "Masuk" ||
    currentRoute === "Keluar" ||
    currentRoute === "Lainnya"
  ) {
    return currentRoute;
  }
  return "Beranda";
}

function SuratBottomNav({
  state,
  navigation,
  onOpenQuickActions,
}: {
  state: any;
  navigation: any;
  onOpenQuickActions: () => void;
}) {
  const { colors, r, shadowLg } = useBmnTheme();
  const currentRoute = state?.routes?.[state.index]?.name;

  if (DETAIL_FORM_ROUTES.has(currentRoute)) {
    return null;
  }

  const activeTab = resolveActiveTab(currentRoute);

  const renderTab = (tab: (typeof LEFT_TABS)[number] | (typeof RIGHT_TABS)[number]) => {
    const isFocused = activeTab === tab.name;
    const tint = isFocused ? colors.accentFg : colors.textMuted;
    return (
      <TouchableOpacity
        key={tab.name}
        testID={`surat-tab-${tab.name}`}
        style={styles.navItem}
        onPress={() => navigation.navigate(tab.name)}
        accessibilityRole="tab"
        accessibilityState={{ selected: isFocused }}
        accessibilityLabel={tab.label}
        activeOpacity={0.75}
      >
        <Ionicons
          name={(isFocused ? tab.activeIcon : tab.icon) as any}
          size={r.size.iconLg}
          color={tint}
        />
        <Text
          numberOfLines={1}
          style={[
            styles.navText,
            {
              color: tint,
              fontSize: r.type.xs,
              marginTop: r.space.x1,
              fontWeight: isFocused ? "700" : "500",
            },
          ]}
        >
          {tab.label}
        </Text>
      </TouchableOpacity>
    );
  };

  return (
    <View
      testID="surat-bottom-nav"
      style={[
        styles.bottomNavContainer,
        {
          bottom: r.size.bottomNavBottom,
          left: r.space.x4,
          right: r.space.x4,
          height: r.size.bottomNavHeight,
          borderRadius: r.radius.pill,
          paddingHorizontal: r.space.x2,
          backgroundColor: colors.cardBg,
          borderColor: colors.glassBorder,
        },
        shadowLg,
      ]}
    >
      {LEFT_TABS.map(renderTab)}

      <View style={styles.fabWrapper}>
        <TouchableOpacity
          testID="surat-fab-btn"
          style={[
            styles.fabButton,
            {
              width: r.size.fab,
              height: r.size.fab,
              borderRadius: r.radius.pill,
              backgroundColor: colors.accentSolid,
              borderColor: colors.cardBg,
            },
            shadowLg,
          ]}
          onPress={onOpenQuickActions}
          accessibilityRole="button"
          accessibilityLabel="Buka aksi cepat persuratan"
          activeOpacity={0.9}
        >
          <Ionicons name="add" size={r.size.iconXl} color={colors.accentOnSolid} />
        </TouchableOpacity>
      </View>

      {RIGHT_TABS.map(renderTab)}
    </View>
  );
}

function SuratQuickActionsModal({
  visible,
  canManageMasuk,
  onClose,
  onSelectRoute,
}: {
  visible: boolean;
  canManageMasuk: boolean;
  onClose: () => void;
  onSelectRoute: (routeName: QuickActionRoute) => void;
}) {
  const { colors, r, shadowLg } = useBmnTheme();

  const handleChoose = (routeName: QuickActionRoute) => {
    if (Platform.OS === "web" && typeof document !== "undefined") {
      (document.activeElement as HTMLElement | null)?.blur();
    }
    onClose();
    onSelectRoute(routeName);
  };

  const options: {
    key: string;
    testID: string;
    routeName: QuickActionRoute;
    title: string;
    desc: string;
    icon: keyof typeof Ionicons.glyphMap;
    visible: boolean;
    tone: "accent" | "info" | "success";
  }[] = [
    {
      key: "naskah",
      testID: "quick-action-tata-naskah",
      routeName: "SuratNaskahForm",
      title: "Tata Naskah Dinas",
      desc: "Surat Dinas, Nota Dinas & Memorandum (3 Favorit Permen 1/2025).",
      icon: "sparkles-outline",
      visible: true,
      tone: "accent",
    },
    {
      key: "keluar",
      testID: "quick-action-surat-keluar",
      routeName: "SuratKeluarForm",
      title: "Input Surat Keluar",
      desc: "Registrasi manual penomoran dan pengagendaan naskah keluar.",
      icon: "paper-plane-outline",
      visible: true,
      tone: "info",
    },
    {
      key: "masuk",
      testID: "quick-action-surat-masuk",
      routeName: "SuratMasukForm",
      title: "Input Surat Masuk & Disposisi",
      desc: "Catat agenda surat masuk dan lembar disposisi resmi BKSDA.",
      icon: "mail-unread-outline",
      visible: canManageMasuk,
      tone: "success",
    },
  ];

  const toneColors = (tone: "accent" | "info" | "success") => {
    if (tone === "info") {
      return { bg: colors.infoBg, border: colors.infoBorder, iconBg: colors.infoFg, chevron: colors.infoFg };
    }
    if (tone === "success") {
      return {
        bg: colors.successBg,
        border: colors.successBorder,
        iconBg: colors.successFg,
        chevron: colors.successFg,
      };
    }
    return {
      bg: colors.accentSoft,
      border: colors.accentSoftBorder,
      iconBg: colors.accentSolid,
      chevron: colors.accentFg,
    };
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={onClose}>
        <View
          testID="surat-quick-actions-modal"
          style={[
            styles.menuModalContent,
            {
              maxWidth: r.size.maxContentWidth,
              padding: r.space.x4,
              borderTopLeftRadius: r.radius.card,
              borderTopRightRadius: r.radius.card,
              backgroundColor: colors.cardBg,
              borderColor: colors.glassBorder,
            },
            shadowLg,
          ]}
          onStartShouldSetResponder={() => true}
        >
          <View
            style={[
              styles.sheetHandle,
              {
                height: r.space.x1,
                borderRadius: r.radius.bar,
                marginBottom: r.space.x4,
                backgroundColor: colors.glassBorder,
              },
            ]}
          />

          <View style={[styles.menuModalHeader, { gap: r.space.x3, marginBottom: r.space.x4 }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.menuModalTitle, { fontSize: r.type.xl, color: colors.textDark }]}>
                Aksi Cepat Persuratan
              </Text>
              <Text
                style={[
                  styles.menuModalSubtitle,
                  { fontSize: r.type.xs, marginTop: r.space.x1, color: colors.textMuted },
                ]}
              >
                Pilih input agenda atau format tata naskah dinas
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Tutup aksi cepat persuratan"
              style={[
                styles.modalCloseBtn,
                {
                  borderRadius: r.radius.pill,
                  backgroundColor: colors.surfaceMuted,
                  borderColor: colors.glassBorder,
                },
              ]}
            >
              <Ionicons name="close" size={r.size.iconMd} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          {options
            .filter((item) => item.visible)
            .map((item) => {
              const tone = toneColors(item.tone);
              return (
                <TouchableOpacity
                  key={item.key}
                  testID={item.testID}
                  style={[
                    styles.modalOptionCard,
                    {
                      padding: r.space.x4,
                      borderRadius: r.radius.card,
                      marginBottom: r.space.x3,
                      backgroundColor: tone.bg,
                      borderColor: tone.border,
                    },
                  ]}
                  activeOpacity={0.8}
                  onPress={() => handleChoose(item.routeName)}
                >
                  <View
                    style={[
                      styles.modalOptionIconBg,
                      { borderRadius: r.radius.inner, marginRight: r.space.x3, backgroundColor: tone.iconBg },
                    ]}
                  >
                    <Ionicons name={item.icon} size={r.size.iconLg} color={colors.accentOnSolid} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        styles.modalOptionTitle,
                        { fontSize: r.type.sm, marginBottom: r.space.x1, color: colors.textDark },
                      ]}
                    >
                      {item.title}
                    </Text>
                    <Text
                      style={[
                        styles.modalOptionDesc,
                        { fontSize: r.type.xs, lineHeight: r.lineHeight.body, color: colors.textMuted },
                      ]}
                    >
                      {item.desc}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={r.size.iconMd} color={tone.chevron} />
                </TouchableOpacity>
              );
            })}
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

const EmptySlot = () => null;

function SuratRouteMotion({
  variant,
  children,
}: {
  variant: BmnMotionVariant;
  children: React.ReactNode;
}) {
  const [focusTick, setFocusTick] = React.useState(0);
  useFocusEffect(
    React.useCallback(() => {
      setFocusTick((prev) => prev + 1);
    }, [])
  );
  return (
    <BmnTransitionView
      testID={`surat-route-motion-${variant}`}
      transitionKey={focusTick}
      variant={variant}
      style={{ flex: 1 }}
    >
      {children}
    </BmnTransitionView>
  );
}

export default function SuratTabs({ navigation }: any) {
  const { hasModule, isAdmin, isModuleAdmin } = usePermissions();
  const [quickActionsVisible, setQuickActionsVisible] = React.useState(false);
  const tabNavRef = React.useRef<any>(null);
  const canAccessSurat = hasModule("surat");
  const canManageMasuk = isModuleAdmin ? isModuleAdmin("surat") : isAdmin();

  useEffect(() => {
    if (!canAccessSurat) {
      const parent = navigation?.getParent?.();
      if (parent) parent.navigate("Dashboard");
      else navigation?.navigate?.("Dashboard");
    }
  }, [canAccessSurat, navigation]);

  if (!canAccessSurat) return null;

  return (
    <View style={{ flex: 1, backgroundColor: BMN_FOREST_BACKING }}>
      <Tab.Navigator
        screenLayout={({ route, children }) => (
          <SuratRouteMotion variant={DETAIL_FORM_ROUTES.has(route.name) ? "open" : "tab"}>
            {children}
          </SuratRouteMotion>
        )}
        backBehavior="history"
        tabBar={({ state, navigation: tabNavigation }) => {
          tabNavRef.current = tabNavigation;
          return (
            <SuratBottomNav
              state={state}
              navigation={tabNavigation}
              onOpenQuickActions={() => setQuickActionsVisible(true)}
            />
          );
        }}
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: BMN_FOREST_BACKING },
        }}
      >
        <Tab.Screen name="Beranda" component={SuratDashboardScreen} />
        <Tab.Screen name="Masuk" component={SuratMasukHistoryScreen} />
        <Tab.Screen name="AksiCepat_Placeholder" component={EmptySlot} />
        <Tab.Screen name="Keluar" component={SuratKeluarScreen} />
        <Tab.Screen name="Lainnya" component={SuratMoreScreen} />
        <Tab.Screen name="SuratMasukForm" component={SuratMasukInputScreen} options={hiddenRouteOptions} />
        <Tab.Screen name="SuratKeluarForm" component={SuratKeluarFormScreen} options={hiddenRouteOptions} />
        <Tab.Screen name="SuratNaskahForm" component={SuratNaskahDinasScreen} options={hiddenRouteOptions} />
        <Tab.Screen name="SuratLaporan" component={SuratLaporanScreen} options={hiddenRouteOptions} />
      </Tab.Navigator>

      <SuratQuickActionsModal
        visible={quickActionsVisible}
        canManageMasuk={canManageMasuk}
        onClose={() => setQuickActionsVisible(false)}
        onSelectRoute={(routeName) => (tabNavRef.current ?? navigation)?.navigate?.(routeName)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bottomNavContainer: {
    position: "absolute",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
  },
  navItem: {
    alignItems: "center",
    justifyContent: "center",
    height: "100%",
    flex: 1,
  },
  navText: {
    textAlign: "center",
  },
  fabWrapper: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  fabButton: {
    alignItems: "center",
    justifyContent: "center",
    marginTop: -28,
    borderWidth: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.4)",
    justifyContent: "flex-end",
  },
  menuModalContent: {
    width: "100%",
    alignSelf: "center",
    borderWidth: 1,
    borderBottomWidth: 0,
  },
  sheetHandle: {
    width: 44,
    alignSelf: "center",
  },
  menuModalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  menuModalTitle: {
    fontWeight: "800",
  },
  menuModalSubtitle: {},
  modalCloseBtn: {
    width: 48,
    height: 48,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  modalOptionCard: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
  },
  modalOptionIconBg: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  modalOptionTitle: {
    fontWeight: "800",
  },
  modalOptionDesc: {},
});
