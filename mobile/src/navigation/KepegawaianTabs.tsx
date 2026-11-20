import React from "react";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@expo/vector-icons";
import { Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { AnimateUiScreen } from "../components/motion/AnimateUi";
import { KepegawaianDashboardScreen } from "../features/kepegawaian/KepegawaianDashboardScreen";
import { KepegawaianScreen } from "../features/kepegawaian/KepegawaianScreen";
import { TambahPegawaiScreen } from "../features/kepegawaian/TambahPegawaiScreen";
import { InboxSuratTugasScreen } from "../features/kepegawaian/InboxSuratTugasScreen";
import { RiwayatSuratTugasScreen } from "../features/kepegawaian/RiwayatSuratTugasScreen";
import { BuatSuratTugasScreen } from "../features/kepegawaian/BuatSuratTugasScreen";
import { InboxSuratCutiScreen } from "../features/kepegawaian/screens/InboxSuratCutiScreen";
import {
  KEPEGAWAIAN_BLUE_BACKING,
  KepegawaianShell,
  useKepegawaianTheme,
} from "../features/kepegawaian/KepegawaianShell";
import { usePermissions } from "../lib/permissions";

export type KepegawaianTabParamList = {
  Beranda: undefined;
  Pegawai: undefined;
  AksiCepat_Placeholder: undefined;
  SuratTugas: { initialSegment?: "inbox" | "riwayat" } | undefined;
  Cuti: undefined;
  KepegawaianDashboard: undefined;
  TambahPegawai: undefined;
  InboxSuratTugas: undefined;
  RiwayatSuratTugas: undefined;
  InboxSuratCuti: undefined;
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
  initialSegment,
}: {
  navigation?: any;
  route?: any;
  initialSegment?: "inbox" | "riwayat";
}) {
  const { colors, r, shadowXs } = useKepegawaianTheme();
  const routeSegment = route?.params?.initialSegment as "inbox" | "riwayat" | undefined;
  const [segment, setSegment] = React.useState<"inbox" | "riwayat">(
    routeSegment || initialSegment || "inbox"
  );
  const [hasInboxDetail, setHasInboxDetail] = React.useState(false);
  const [stCount, setStCount] = React.useState<number | null>(null);
  const closeDetailRef = React.useRef<(() => void) | null>(null);
  const refreshRef = React.useRef<(() => void) | null>(null);

  const showDetailHeader = segment === "inbox" && hasInboxDetail;
  const hubTitle = showDetailHeader
    ? "Detail Surat Tugas"
    : segment === "inbox"
    ? "Inbox Surat Tugas"
    : "Riwayat Surat Tugas";
  const hubSubtitle = showDetailHeader
    ? "Rincian penugasan personil & lampiran"
    : segment === "inbox"
    ? stCount !== null
      ? `Total ${stCount} Penugasan Dinas`
      : "Daftar penugasan dinas & status berjalan"
    : "Arsip penugasan dinas & sampah ST";

  const floatingTitleCard = (
    <View
      testID="st-hub-title-card"
      style={[
        styles.hubTitleCard,
        { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
        shadowXs,
      ]}
    >
      <View style={styles.hubTitleTextWrap}>
        <Text style={[styles.hubTitleText, { color: colors.textDark, fontSize: r.type.xl }]} numberOfLines={1}>
          {hubTitle}
        </Text>
        <Text style={[styles.hubSubtitleText, { color: colors.textMuted }]} numberOfLines={1}>
          {hubSubtitle}
        </Text>
      </View>
      <View style={styles.hubActionsRow}>
        <TouchableOpacity
          testID="st-hub-create-btn"
          style={[styles.hubCreateBtn, { backgroundColor: colors.accentSolid }]}
          onPress={() => navigation?.navigate?.("BuatSuratTugas")}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Buat Surat Tugas Baru"
        >
          <Ionicons name="add" size={16} color={colors.accentOnSolid} />
          <Text style={[styles.hubCreateBtnText, { color: colors.accentOnSolid }]}>Buat ST</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="st-hub-refresh-btn"
          style={[
            styles.hubRefreshBtn,
            { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
          ]}
          onPress={() => refreshRef.current?.()}
          hitSlop={4}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Muat ulang daftar surat tugas"
        >
          <Ionicons name="refresh" size={18} color={colors.accentFg} />
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <KepegawaianShell
      title={showDetailHeader ? "Detail Surat Tugas" : undefined}
      floatingHeader={showDetailHeader ? undefined : floatingTitleCard}
      onBackPress={showDetailHeader ? () => closeDetailRef.current?.() : undefined}
    >
      {!showDetailHeader ? (
        <View style={[styles.segmentWrap, { maxWidth: r.size.maxContentWidth, paddingHorizontal: r.space.x4, paddingTop: 10 }]}>
          <View
            style={[
              styles.segmentContainer,
              {
                backgroundColor: colors.cardBg,
                borderColor: colors.glassBorder,
                borderRadius: r.radius.segment,
                padding: r.space.x1,
              },
              shadowXs,
            ]}
          >
            {[
              { key: "inbox" as const, label: "Inbox Surat Tugas" },
              { key: "riwayat" as const, label: "Riwayat & Sampah" },
            ].map((item) => {
              const active = segment === item.key;
              return (
                <TouchableOpacity
                  key={item.key}
                  testID={`st-segment-${item.key}`}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    setSegment(item.key);
                    if (item.key !== "inbox") setHasInboxDetail(false);
                  }}
                  style={[
                    styles.segmentBtn,
                    { borderRadius: r.radius.inner, paddingVertical: r.space.x2 },
                    active && { backgroundColor: colors.accentSolid },
                  ]}
                  activeOpacity={0.8}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.segmentText,
                      {
                        fontSize: r.type.xs,
                        color: active ? colors.accentOnSolid : colors.textMuted,
                      },
                      active && styles.segmentTextActive,
                    ]}
                  >
                    {item.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      ) : null}

      {segment === "inbox" ? (
        <InboxSuratTugasScreen
          navigation={navigation}
          embedded
          onDetailChange={setHasInboxDetail}
          closeDetailRef={closeDetailRef}
          refreshRef={refreshRef}
          onCountChange={setStCount}
        />
      ) : (
        <RiwayatSuratTugasScreen
          navigation={navigation}
          embedded
          refreshRef={refreshRef}
          onCountChange={setStCount}
        />
      )}
    </KepegawaianShell>
  );
}

function InboxSuratTugasHubTab(props: any) {
  return <SuratTugasHub {...props} initialSegment="inbox" />;
}

function RiwayatSuratTugasHubTab(props: any) {
  return <SuratTugasHub {...props} initialSegment="riwayat" />;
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
  const { colors, r, shadowLg } = useKepegawaianTheme();
  const currentRoute = state?.routes?.[state.index]?.name;

  if (FORM_ROUTES.has(currentRoute)) {
    return null;
  }

  const activeTab = resolveActiveTab(currentRoute);

  const renderTab = (tab: (typeof LEFT_TABS)[number] | (typeof RIGHT_TABS)[number]) => {
    const isFocused = activeTab === tab.name;
    const tint = isFocused ? colors.accentFg : colors.textMuted;
    return (
      <TouchableOpacity
        key={tab.name}
        testID={`kepegawaian-tab-${tab.name}`}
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
      testID="kepegawaian-bottom-nav"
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
            shadowLg,
          ]}
          onPress={onOpenQuickActions}
          accessibilityRole="button"
          accessibilityLabel="Buka aksi cepat kepegawaian"
          activeOpacity={0.9}
        >
          <Ionicons name="add" size={r.size.iconXl} color={colors.accentOnSolid} />
        </TouchableOpacity>
      </View>

      {RIGHT_TABS.map(renderTab)}
    </View>
  );
}

function KepegawaianQuickActionsModal({
  visible,
  onClose,
  onSelectRoute,
}: {
  visible: boolean;
  onClose: () => void;
  onSelectRoute: (routeName: "BuatSuratTugas" | "TambahPegawai") => void;
}) {
  const { colors, r, shadowLg } = useKepegawaianTheme();
  const pendingRoute = React.useRef<"BuatSuratTugas" | "TambahPegawai" | null>(null);

  const handleChoose = (routeName: "BuatSuratTugas" | "TambahPegawai") => {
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
      <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={onClose}>
        <View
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
                Aksi Cepat Kepegawaian
              </Text>
              <Text style={[styles.menuModalSubtitle, { fontSize: r.type.xs, marginTop: r.space.x1, color: colors.textMuted }]}>
                Pilih tindakan atau formulir SDM yang ingin dibuka
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Tutup aksi cepat"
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

          <TouchableOpacity
            testID="quick-action-buat-st"
            style={[
              styles.modalOptionCard,
              {
                padding: r.space.x4,
                borderRadius: r.radius.card,
                marginBottom: r.space.x3,
                backgroundColor: colors.accentSoft,
                borderColor: colors.accentSoftBorder,
              },
            ]}
            activeOpacity={0.8}
            onPress={() => handleChoose("BuatSuratTugas")}
          >
            <View
              style={[
                styles.modalOptionIconBg,
                { borderRadius: r.radius.inner, marginRight: r.space.x3, backgroundColor: colors.accentSolid },
              ]}
            >
              <Ionicons name="document-text" size={r.size.iconLg} color={colors.accentOnSolid} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.modalOptionTitle, { fontSize: r.type.sm, marginBottom: r.space.x1, color: colors.textDark }]}>
                Buat Surat Tugas (ST) Baru
              </Text>
              <Text style={[styles.modalOptionDesc, { fontSize: r.type.xs, lineHeight: r.lineHeight.body, color: colors.textMuted }]}>
                Susun surat tugas personil, jadwal pelaksanaan, dasar surat, dan cetak PDF resmi.
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={r.size.iconMd} color={colors.accentFg} />
          </TouchableOpacity>

          <TouchableOpacity
            testID="quick-action-tambah-pegawai"
            style={[
              styles.modalOptionCard,
              {
                padding: r.space.x4,
                borderRadius: r.radius.card,
                marginBottom: r.space.x3,
                backgroundColor: colors.infoBg,
                borderColor: colors.infoBorder,
              },
            ]}
            activeOpacity={0.8}
            onPress={() => handleChoose("TambahPegawai")}
          >
            <View
              style={[
                styles.modalOptionIconBg,
                { borderRadius: r.radius.inner, marginRight: r.space.x3, backgroundColor: colors.infoFg },
              ]}
            >
              <Ionicons name="person-add" size={r.size.iconLg} color={colors.accentOnSolid} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.modalOptionTitle, { fontSize: r.type.sm, marginBottom: r.space.x1, color: colors.textDark }]}>
                Tambah Pegawai Baru
              </Text>
              <Text style={[styles.modalOptionDesc, { fontSize: r.type.xs, lineHeight: r.lineHeight.body, color: colors.textMuted }]}>
                Daftarkan personil baru beserta NIP, jabatan, pangkat/golongan, dan penempatan satker.
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={r.size.iconMd} color={colors.infoFg} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.cancelModalBtn,
              {
                borderRadius: r.radius.inner,
                paddingVertical: r.space.x3,
                marginTop: r.space.x1,
                backgroundColor: colors.surfaceMuted,
                borderColor: colors.glassBorder,
              },
            ]}
            onPress={onClose}
          >
            <Text style={[styles.cancelModalBtnText, { fontSize: r.type.sm, color: colors.textSecondary }]}>
              Tutup Menu
            </Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

const EmptySlot = () => null;

export default function KepegawaianTabs({ navigation }: any) {
  const { hasModule } = usePermissions();
  const [quickActionsVisible, setQuickActionsVisible] = React.useState(false);
  const tabNavRef = React.useRef<any>(null);
  const canAccessKepegawaian = hasModule("kepegawaian");

  React.useEffect(() => {
    if (!canAccessKepegawaian) {
      const parent = navigation?.getParent?.();
      if (parent) parent.navigate("Dashboard");
      else navigation?.navigate?.("Dashboard");
    }
  }, [canAccessKepegawaian, navigation]);

  if (!canAccessKepegawaian) return null;

  return (
    <View style={{ flex: 1, backgroundColor: KEPEGAWAIAN_BLUE_BACKING }}>
      <Tab.Navigator
        screenLayout={({ children }) => (
          <AnimateUiScreen style={{ flex: 1 }}>{children}</AnimateUiScreen>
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
          sceneStyle: { backgroundColor: KEPEGAWAIAN_BLUE_BACKING },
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
        onSelectRoute={(routeName) => (tabNavRef.current ?? navigation)?.navigate?.(routeName)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hubTitleCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  hubTitleTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  hubTitleText: {
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  hubSubtitleText: {
    fontSize: 12.5,
    fontWeight: "500",
    marginTop: 2,
  },
  hubActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  hubCreateBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  hubCreateBtnText: {
    fontSize: 12.5,
    fontWeight: "700",
  },
  hubRefreshBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentWrap: {
    width: "100%",
    alignSelf: "center",
  },
  segmentContainer: {
    flexDirection: "row",
    borderWidth: 1,
  },
  segmentBtn: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentText: {
    fontWeight: "600",
  },
  segmentTextActive: {
    fontWeight: "700",
  },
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
  cancelModalBtn: {
    borderWidth: 1,
    alignItems: "center",
  },
  cancelModalBtnText: {
    fontWeight: "700",
  },
});
