import React from "react";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { KepegawaianDashboardScreen } from "../features/kepegawaian/KepegawaianDashboardScreen";
import { KepegawaianScreen } from "../features/kepegawaian/KepegawaianScreen";
import { TambahPegawaiScreen } from "../features/kepegawaian/TambahPegawaiScreen";
import { InboxSuratTugasScreen, type InboxStFilter } from "../features/kepegawaian/InboxSuratTugasScreen";
import { BuatSuratTugasScreen } from "../features/kepegawaian/BuatSuratTugasScreen";
import { InboxSuratCutiScreen } from "../features/kepegawaian/screens/InboxSuratCutiScreen";
import {
  KEPEGAWAIAN_FONT_FAMILY,
  KepegawaianShell,
  KepegawaianTransitionView,
  canWriteKepegawaian,
  useKepegawaianTheme,
  type KepegawaianMotionVariant,
} from "../features/kepegawaian/KepegawaianShell";
import { usePermissions } from "../lib/permissions";

export type KepegawaianTabParamList = {
  Beranda: undefined;
  Pegawai: undefined;
  AksiCepat_Placeholder: undefined;
  SuratTugas: { initialSegment?: "inbox" | "riwayat"; initialFilter?: InboxStFilter } | undefined;
  Cuti: { openCatatSiAt?: number } | undefined;
  KepegawaianDashboard: undefined;
  TambahPegawai: undefined;
  InboxSuratTugas: undefined;
  RiwayatSuratTugas: undefined;
  InboxSuratCuti: { openCatatSiAt?: number } | undefined;
  BuatSuratTugas: undefined;
};

const Tab = createBottomTabNavigator<KepegawaianTabParamList>();
const FORM_ROUTES = new Set(["BuatSuratTugas", "TambahPegawai"]);

const hiddenRouteOptions = {
  tabBarButton: () => null,
  tabBarItemStyle: { display: "none" as const },
};

const LEFT_TABS = [
  { name: "Beranda", label: "Beranda", icon: "home-outline", activeIcon: "home" },
  { name: "Pegawai", label: "Pegawai", icon: "people-outline", activeIcon: "people" },
] as const;

const RIGHT_TABS = [
  { name: "SuratTugas", label: "Tugas", icon: "document-text-outline", activeIcon: "document-text" },
  { name: "Cuti", label: "Cuti", icon: "calendar-outline", activeIcon: "calendar" },
] as const;

function resolveActiveTab(currentRoute?: string): string {
  if (currentRoute === "KepegawaianDashboard") return "Beranda";
  if (currentRoute === "InboxSuratTugas" || currentRoute === "RiwayatSuratTugas") return "SuratTugas";
  if (currentRoute === "InboxSuratCuti") return "Cuti";
  return currentRoute || "Beranda";
}

function SuratTugasHub({
  navigation,
  route,
  initialFilter,
}: {
  navigation?: any;
  route?: any;
  initialFilter?: InboxStFilter;
}) {
  const routeFilter = route?.params?.initialFilter as InboxStFilter | undefined;
  const resolvedInitialFilter: InboxStFilter = routeFilter || initialFilter || "all";
  const [stCount, setStCount] = React.useState<number | null>(null);
  const refreshRef = React.useRef<(() => void) | null>(null);

  return (
    <KepegawaianShell
      title="Surat Tugas"
      subtitle={stCount !== null ? `Total ${stCount} surat tugas` : "Daftar penugasan dinas & sampah ST"}
    >
      <InboxSuratTugasScreen
        navigation={navigation}
        embedded
        initialFilter={resolvedInitialFilter}
        refreshRef={refreshRef}
        onCountChange={setStCount}
      />
    </KepegawaianShell>
  );
}

function InboxSuratTugasHubTab(props: any) {
  return <SuratTugasHub {...props} initialFilter="all" />;
}

function RiwayatSuratTugasHubTab(props: any) {
  const explicitFilter = props?.route?.params?.initialFilter as InboxStFilter | undefined;
  return <SuratTugasHub {...props} initialFilter={explicitFilter === "trashed" ? "trashed" : "all"} />;
}

function KepegawaianBottomNav({
  state,
  navigation,
  onOpenQuickActions,
}: {
  state: any;
  navigation: any;
  onOpenQuickActions: () => void;
}) {
  const { colors, r, navBottomOffset } = useKepegawaianTheme();
  const currentRoute = state?.routes?.[state.index]?.name;

  if (FORM_ROUTES.has(currentRoute)) {
    return null;
  }

  const activeTab = resolveActiveTab(currentRoute);

  const renderTab = (tab: (typeof LEFT_TABS)[number] | (typeof RIGHT_TABS)[number]) => {
    const isFocused = activeTab === tab.name;
    const tint = isFocused ? colors.accentFg : colors.textSecondary;
    return (
      <TouchableOpacity
        key={tab.name}
        testID={`kepegawaian-tab-${tab.name}`}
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
              fontFamily: KEPEGAWAIAN_FONT_FAMILY,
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
      testID="kepegawaian-bottom-nav-wrap"
      pointerEvents="box-none"
      style={[styles.bottomNavWrap, { bottom: navBottomOffset }]}
    >
      <View
        testID="kepegawaian-bottom-nav"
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
            testID="kepegawaian-fab-btn"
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
            accessibilityLabel="Buka aksi cepat kepegawaian"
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

type QuickActionTarget = "BuatSuratTugas" | "CatatSI" | "TambahPegawai";

function KepegawaianQuickActionsModal({
  visible,
  onClose,
  onSelectRoute,
  canManageEmployees,
}: {
  visible: boolean;
  onClose: () => void;
  onSelectRoute: (routeName: QuickActionTarget) => void;
  canManageEmployees: boolean;
}) {
  const { colors, insets } = useKepegawaianTheme();
  const pendingRoute = React.useRef<QuickActionTarget | null>(null);

  const handleChoose = (routeName: QuickActionTarget) => {
    if (Platform.OS === "web") {
      pendingRoute.current = routeName;
      onClose();
    } else {
      onClose();
      onSelectRoute(routeName);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onDismiss={() => {
        const target = pendingRoute.current;
        if (!target) return;
        pendingRoute.current = null;
        if (Platform.OS === "web" && typeof document !== "undefined") {
          (document.activeElement as HTMLElement | null)?.blur();
        }
        onSelectRoute(target);
      }}
      onRequestClose={onClose}
    >
      <View style={styles.modalOverlay} accessibilityViewIsModal>
        <Pressable
          style={[styles.modalBackdrop, { backgroundColor: colors.fabBackdrop }]}
          accessible={false}
          onPress={onClose}
        />

        <View
          testID="kepegawaian-fab-sheet"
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
            testID="kepegawaian-fab-sheet-handle"
            style={[styles.sheetHandle, { backgroundColor: colors.fabHandle }]}
          />

          <View style={styles.menuModalHeader}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                style={[
                  styles.menuModalTitle,
                  { color: colors.textDark, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                ]}
              >
                Aksi Cepat Kepegawaian
              </Text>
              <Text
                style={[
                  styles.menuModalSubtitle,
                  { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                ]}
              >
                Pilih tindakan atau formulir SDM yang ingin dibuka.
              </Text>
            </View>
            <TouchableOpacity
              testID="kepegawaian-fab-sheet-close"
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Tutup aksi cepat"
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
            <TouchableOpacity
              testID="quick-action-buat-st"
              style={[
                styles.modalOptionCard,
                { backgroundColor: colors.activeSurface, borderColor: colors.glassBorder },
              ]}
              activeOpacity={0.82}
              onPress={() => handleChoose("BuatSuratTugas")}
            >
              <View style={[styles.modalOptionIconBg, { backgroundColor: colors.accentSolid }]}>
                <Ionicons name="document-text-outline" size={22} color={colors.accentOnSolid} />
              </View>
              <View style={styles.modalOptionBody}>
                <Text
                  style={[
                    styles.modalOptionTitle,
                    { color: colors.headerText, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                  ]}
                >
                  Buat Surat Tugas (ST) Baru
                </Text>
                <Text
                  style={[
                    styles.modalOptionDesc,
                    { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                  ]}
                >
                  Susun surat tugas personil, jadwal pelaksanaan, dasar surat, dan cetak PDF resmi.
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.accentFg} />
            </TouchableOpacity>

            {canManageEmployees ? (
              <>
                <TouchableOpacity
                  testID="quick-action-catat-si"
                  style={[
                    styles.modalOptionCard,
                    { backgroundColor: colors.warningBg, borderColor: colors.warningBorder },
                  ]}
                  activeOpacity={0.82}
                  onPress={() => handleChoose("CatatSI")}
                >
                  <View style={[styles.modalOptionIconBg, { backgroundColor: colors.warningFg }]}>
                    <Ionicons name="document-attach-outline" size={22} color={colors.accentOnSolid} />
                  </View>
                  <View style={styles.modalOptionBody}>
                    <Text
                      style={[
                        styles.modalOptionTitle,
                        { color: colors.headerText, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                      ]}
                    >
                      Catat SI
                    </Text>
                    <Text
                      style={[
                        styles.modalOptionDesc,
                        { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                      ]}
                    >
                      Catat surat izin cuti pegawai yang telah disetujui beserta unggah scan berkas.
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.warningFg} />
                </TouchableOpacity>

                <TouchableOpacity
                  testID="quick-action-tambah-pegawai"
                  style={[
                    styles.modalOptionCard,
                    { backgroundColor: colors.infoBg, borderColor: colors.infoBorder },
                  ]}
                  activeOpacity={0.82}
                  onPress={() => handleChoose("TambahPegawai")}
                >
                  <View style={[styles.modalOptionIconBg, { backgroundColor: colors.infoFg }]}>
                    <Ionicons name="person-add-outline" size={22} color={colors.accentOnSolid} />
                  </View>
                  <View style={styles.modalOptionBody}>
                    <Text
                      style={[
                        styles.modalOptionTitle,
                        { color: colors.headerText, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                      ]}
                    >
                      Tambah Pegawai Baru
                    </Text>
                    <Text
                      style={[
                        styles.modalOptionDesc,
                        { color: colors.textSecondary, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                      ]}
                    >
                      Daftarkan personil baru beserta NIP, jabatan, pangkat/golongan, dan penempatan satker.
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.infoFg} />
                </TouchableOpacity>
              </>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const EmptySlot = () => null;

function KepegawaianRouteMotion({
  variant,
  children,
}: {
  variant: KepegawaianMotionVariant;
  children: React.ReactNode;
}) {
  const [focusTick, setFocusTick] = React.useState(0);
  useFocusEffect(
    React.useCallback(() => {
      setFocusTick((prev) => prev + 1);
    }, [])
  );
  return (
    <KepegawaianTransitionView
      testID={`kepegawaian-route-motion-${variant}`}
      transitionKey={focusTick}
      variant={variant}
      style={{ flex: 1 }}
    >
      {children}
    </KepegawaianTransitionView>
  );
}

export default function KepegawaianTabs({ navigation }: any) {
  const { colors } = useKepegawaianTheme();
  const { hasModule, user } = usePermissions();
  const [quickActionsVisible, setQuickActionsVisible] = React.useState(false);
  const tabNavRef = React.useRef<any>(null);
  const catatTriggerSeqRef = React.useRef(0);
  const canAccessKepegawaian = hasModule("kepegawaian");
  const canManageEmployees = canWriteKepegawaian(user);

  React.useEffect(() => {
    if (!canAccessKepegawaian) {
      const parent = navigation?.getParent?.();
      if (parent) parent.navigate("Dashboard");
      else navigation?.navigate?.("Dashboard");
    }
  }, [canAccessKepegawaian, navigation]);

  if (!canAccessKepegawaian) return null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.headerBg }}>
      <Tab.Navigator
        screenLayout={({ route, children }) => (
          <KepegawaianRouteMotion variant={FORM_ROUTES.has(route.name) ? "open" : "tab"}>
            {children}
          </KepegawaianRouteMotion>
        )}
        backBehavior="history"
        tabBar={({ state, navigation: tabNavigation }) => {
          tabNavRef.current = tabNavigation;
          return (
            <KepegawaianBottomNav
              state={state}
              navigation={tabNavigation}
              onOpenQuickActions={() => setQuickActionsVisible(true)}
            />
          );
        }}
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: colors.bgDark },
        }}
      >
        <Tab.Screen name="Beranda" component={KepegawaianDashboardScreen} />
        <Tab.Screen name="Pegawai" component={KepegawaianScreen} />
        <Tab.Screen name="AksiCepat_Placeholder" component={EmptySlot} />
        <Tab.Screen name="SuratTugas" component={SuratTugasHub} />
        <Tab.Screen name="Cuti" component={InboxSuratCutiScreen} />
        <Tab.Screen name="KepegawaianDashboard" component={KepegawaianDashboardScreen} options={hiddenRouteOptions} />
        <Tab.Screen name="TambahPegawai" component={TambahPegawaiScreen} options={hiddenRouteOptions} />
        <Tab.Screen name="InboxSuratTugas" component={InboxSuratTugasHubTab} options={hiddenRouteOptions} />
        <Tab.Screen name="RiwayatSuratTugas" component={RiwayatSuratTugasHubTab} options={hiddenRouteOptions} />
        <Tab.Screen name="InboxSuratCuti" component={InboxSuratCutiScreen} options={hiddenRouteOptions} />
        <Tab.Screen name="BuatSuratTugas" component={BuatSuratTugasScreen} options={hiddenRouteOptions} />
      </Tab.Navigator>

      <KepegawaianQuickActionsModal
        visible={quickActionsVisible}
        onClose={() => setQuickActionsVisible(false)}
        onSelectRoute={(routeName) => {
          const targetNav = tabNavRef.current ?? navigation;
          if (routeName === "CatatSI") {
            const nextTrigger = Math.max(catatTriggerSeqRef.current + 1, Date.now());
            catatTriggerSeqRef.current = nextTrigger;
            targetNav?.navigate?.("Cuti", { openCatatSiAt: nextTrigger });
          } else {
            targetNav?.navigate?.(routeName);
          }
        }}
        canManageEmployees={canManageEmployees}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bottomNavWrap: {
    position: "absolute",
    left: 14,
    right: 14,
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
    shadowColor: "#141E2A",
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
    shadowColor: "#141E2A",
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
});
