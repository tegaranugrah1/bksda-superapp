import React, { useEffect } from "react";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";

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
  SURAT_FONT_FAMILY,
  SuratTransitionView,
  resolveSuratCapabilities,
  useSuratTheme,
  type SuratCapabilities,
  type SuratMotionVariant,
} from "../features/surat/SuratShell";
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
  const { colors, r, navBottomOffset } = useSuratTheme();
  const currentRoute = state?.routes?.[state.index]?.name;

  if (DETAIL_FORM_ROUTES.has(currentRoute)) {
    return null;
  }

  const activeTab = resolveActiveTab(currentRoute);

  const renderTab = (tab: (typeof LEFT_TABS)[number] | (typeof RIGHT_TABS)[number]) => {
    const isFocused = activeTab === tab.name;
    const tint = isFocused ? colors.accentFg : colors.textSecondary;
    return (
      <TouchableOpacity
        key={tab.name}
        testID={`surat-tab-${tab.name}`}
        style={styles.navItem}
        onPress={() => navigation.navigate(tab.name)}
        accessibilityRole="tab"
        accessibilityState={{ selected: isFocused }}
        accessibilityLabel={tab.label}
        activeOpacity={0.8}
      >
        <View
          style={[
            styles.navIconPill,
            isFocused && { backgroundColor: colors.activeSurface },
          ]}
        >
          <Ionicons
            name={(isFocused ? tab.activeIcon : tab.icon) as any}
            size={20}
            color={tint}
          />
        </View>
        <Text
          numberOfLines={1}
          style={[
            styles.navText,
            {
              color: tint,
              fontSize: 11,
              fontWeight: isFocused ? "600" : "500",
              fontFamily: SURAT_FONT_FAMILY,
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
      testID="surat-bottom-nav-wrap"
      pointerEvents="box-none"
      style={[styles.bottomNavWrap, { bottom: navBottomOffset }]}
    >
      <View
        testID="surat-bottom-nav"
        accessibilityRole="tablist"
        style={[
          styles.bottomNavCapsule,
          {
            backgroundColor: colors.cardBg,
            borderColor: colors.glassBorder,
          },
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
            ]}
            onPress={onOpenQuickActions}
            accessibilityRole="button"
            accessibilityLabel="Buka aksi cepat persuratan"
            activeOpacity={0.85}
          >
            <Ionicons name="add" size={r.size.iconXl} color={colors.accentOnSolid} />
          </TouchableOpacity>
        </View>

        {RIGHT_TABS.map(renderTab)}
      </View>
    </View>
  );
}

function SuratQuickActionsModal({
  visible,
  capabilities,
  onClose,
  onSelectRoute,
}: {
  visible: boolean;
  capabilities: SuratCapabilities;
  onClose: () => void;
  onSelectRoute: (routeName: QuickActionRoute) => void;
}) {
  const { colors, insets } = useSuratTheme();
  const [pendingRoute, setPendingRoute] = React.useState<QuickActionRoute | null>(null);

  useEffect(() => {
    if (Platform.OS !== "web" || visible || !pendingRoute) return;
    const timer = setTimeout(() => {
      setPendingRoute(null);
      if (typeof document !== "undefined") {
        (document.activeElement as HTMLElement | null)?.blur?.();
      }
      onSelectRoute(pendingRoute);
    }, 0);
    return () => clearTimeout(timer);
  }, [visible, pendingRoute, onSelectRoute]);

  const handleChoose = (routeName: QuickActionRoute) => {
    if (Platform.OS === "web") {
      setPendingRoute(routeName);
      onClose();
    } else {
      onClose();
      onSelectRoute(routeName);
    }
  };

  const options: {
    key: string;
    testID: string;
    routeName: QuickActionRoute;
    title: string;
    desc: string;
    icon: keyof typeof Ionicons.glyphMap;
    visible: boolean;
    surface: string;
    border: string;
    iconBg: string;
    iconFg: string;
    chevron: string;
  }[] = [
    {
      key: "masuk",
      testID: "quick-action-surat-masuk",
      routeName: "SuratMasukForm",
      title: "Input Surat Masuk & Disposisi",
      desc: "Catat agenda masuk dan teruskan disposisi unit.",
      icon: "mail-unread-outline",
      visible: capabilities.canCreateSuratMasuk,
      surface: colors.masukSurface,
      border: colors.masukBorder,
      iconBg: colors.masukIconBg,
      iconFg: colors.masukIconFg,
      chevron: colors.accentFg,
    },
    {
      key: "keluar",
      testID: "quick-action-surat-keluar",
      routeName: "SuratKeluarForm",
      title: "Input Surat Keluar",
      desc: "Registrasi manual penomoran surat keluar.",
      icon: "paper-plane-outline",
      visible: capabilities.canCreateSuratKeluar,
      surface: colors.keluarSurface,
      border: colors.keluarBorder,
      iconBg: colors.keluarIconBg,
      iconFg: colors.keluarIconFg,
      chevron: colors.infoFg,
    },
    {
      key: "naskah",
      testID: "quick-action-tata-naskah",
      routeName: "SuratNaskahForm",
      title: "Buat Naskah Dinas",
      desc: "Surat Dinas, Nota Dinas & Memorandum.",
      icon: "document-text-outline",
      visible: capabilities.canCreateNaskahDinas,
      surface: colors.naskahSurface,
      border: colors.naskahBorder,
      iconBg: colors.naskahIconBg,
      iconFg: colors.naskahIconFg,
      chevron: colors.warningFg,
    },
  ];

  const visibleOptions = options.filter((item) => item.visible);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.modalOverlay} accessibilityViewIsModal>
        <Pressable
          testID="surat-fab-sheet-backdrop"
          style={[styles.modalBackdrop, { backgroundColor: colors.fabBackdrop }]}
          accessible={false}
          onPress={onClose}
        />

        <View
          testID="surat-quick-actions-modal"
          style={[
            styles.menuModalContent,
            {
              backgroundColor: colors.cardBg,
              borderColor: colors.glassBorder,
              paddingBottom: Math.max(20, insets.bottom + 16),
            },
          ]}
        >
          <View
            testID="surat-fab-sheet-handle"
            style={[styles.sheetHandle, { backgroundColor: colors.fabHandle }]}
          />

          <View style={styles.menuModalHeader}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                style={[
                  styles.menuModalTitle,
                  { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY },
                ]}
              >
                Aksi Cepat Persuratan
              </Text>
              <Text
                style={[
                  styles.menuModalSubtitle,
                  { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY },
                ]}
              >
                Pilih tindakan atau formulir surat.
              </Text>
            </View>
            <TouchableOpacity
              testID="surat-fab-sheet-close"
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Tutup aksi cepat persuratan"
              style={[
                styles.modalCloseBtn,
                { backgroundColor: colors.bgDark, borderColor: colors.glassBorder },
              ]}
              activeOpacity={0.75}
            >
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView bounces={false} showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetCardsWrap}>
            {visibleOptions.length > 0 ? (
              visibleOptions.map((item) => (
                <TouchableOpacity
                  key={item.key}
                  testID={item.testID}
                  style={[
                    styles.modalOptionCard,
                    { backgroundColor: item.surface, borderColor: item.border },
                  ]}
                  activeOpacity={0.82}
                  accessibilityRole="button"
                  accessibilityLabel={item.title}
                  onPress={() => handleChoose(item.routeName)}
                >
                  <View style={[styles.modalOptionIconBg, { backgroundColor: item.iconBg }]}>
                    <Ionicons name={item.icon} size={22} color={item.iconFg} />
                  </View>
                  <View style={styles.modalOptionBody}>
                    <Text
                      style={[
                        styles.modalOptionTitle,
                        { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY },
                      ]}
                    >
                      {item.title}
                    </Text>
                    <Text
                      style={[
                        styles.modalOptionDesc,
                        { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY },
                      ]}
                    >
                      {item.desc}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={item.chevron} />
                </TouchableOpacity>
              ))
            ) : (
              <View
                testID="surat-fab-no-action"
                style={[
                  styles.emptyActionBox,
                  { backgroundColor: colors.bgDark, borderColor: colors.glassBorder },
                ]}
              >
                <Ionicons name="lock-closed-outline" size={20} color={colors.textSecondary} />
                <Text
                  style={[
                    styles.modalOptionDesc,
                    { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY, flex: 1 },
                  ]}
                >
                  Akun Anda saat ini hanya memiliki akses baca Persuratan.
                </Text>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const EmptySlot = () => null;

function SuratRouteMotion({
  variant,
  children,
}: {
  variant: SuratMotionVariant;
  children: React.ReactNode;
}) {
  const [focusTick, setFocusTick] = React.useState(0);
  useFocusEffect(
    React.useCallback(() => {
      setFocusTick((prev) => prev + 1);
    }, [])
  );
  return (
    <SuratTransitionView
      testID={`surat-route-motion-${variant}`}
      transitionKey={focusTick}
      variant={variant}
      style={{ flex: 1 }}
    >
      {children}
    </SuratTransitionView>
  );
}

export default function SuratTabs({ navigation }: any) {
  const { colors } = useSuratTheme();
  const perms = usePermissions();
  const [quickActionsVisible, setQuickActionsVisible] = React.useState(false);
  const tabNavRef = React.useRef<any>(null);
  const canAccessSurat = perms.hasModule("surat");
  const capabilities = resolveSuratCapabilities(perms);

  useEffect(() => {
    if (!canAccessSurat) {
      const parent = navigation?.getParent?.();
      if (parent) parent.navigate("Dashboard");
      else navigation?.navigate?.("Dashboard");
    }
  }, [canAccessSurat, navigation]);

  if (!canAccessSurat) return null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.headerBg }}>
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
          sceneStyle: { backgroundColor: colors.headerBg },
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
        capabilities={capabilities}
        onClose={() => setQuickActionsVisible(false)}
        onSelectRoute={(routeName) => (tabNavRef.current ?? navigation)?.navigate?.(routeName)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bottomNavWrap: {
    position: "absolute",
    left: 16,
    right: 16,
    alignItems: "center",
  },
  bottomNavCapsule: {
    width: "100%",
    maxWidth: 640,
    borderRadius: 9999,
    borderWidth: 1,
    overflow: "visible",
    paddingHorizontal: 8,
    paddingVertical: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    shadowColor: "#141F24",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  navItem: {
    flex: 1,
    minWidth: 44,
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    paddingVertical: 2,
  },
  navIconPill: {
    paddingHorizontal: 12,
    paddingVertical: 3,
    borderRadius: 9999,
    alignItems: "center",
    justifyContent: "center",
  },
  navText: {
    lineHeight: 14,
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
    marginTop: -26,
    borderWidth: 4,
    shadowColor: "#141F24",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 4,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFill,
  },
  menuModalContent: {
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 14,
  },
  menuModalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12,
    marginBottom: 16,
  },
  menuModalTitle: {
    fontSize: 19,
    lineHeight: 24,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  menuModalSubtitle: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "400",
    marginTop: 2,
  },
  modalCloseBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  sheetCardsWrap: {
    gap: 12,
    paddingBottom: 6,
  },
  modalOptionCard: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    gap: 12,
  },
  modalOptionIconBg: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  modalOptionBody: {
    flex: 1,
    minWidth: 0,
  },
  modalOptionTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "600",
    marginBottom: 2,
  },
  modalOptionDesc: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "400",
  },
  emptyActionBox: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
});
