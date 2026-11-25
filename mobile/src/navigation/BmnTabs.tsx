import React, { useEffect } from "react";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { BmnDashboardScreen } from "../features/bmn/screens/BmnDashboardScreen";
import BmnListScreen from "../features/bmn/screens/BmnListScreen";
import BmnDetailScreen from "../features/bmn/screens/BmnDetailScreen";
import BmnFormScreen from "../features/bmn/screens/BmnFormScreen";
import BmnPhotoCaptureScreen from "../features/bmn/screens/BmnPhotoCaptureScreen";
import BmnLoanScreen from "../features/bmn/screens/BmnLoanScreen";
import BmnLoanCreateScreen from "../features/bmn/screens/BmnLoanCreateScreen";
import BmnLoansScreen, { type LoanFilterKey } from "../features/bmn/screens/BmnLoansScreen";
import BmnMoreScreen from "../features/bmn/screens/BmnMoreScreen";
import BmnMaintenanceScreen from "../features/bmn/screens/BmnMaintenanceScreen";
import {
  BMN_FONT_FAMILY,
  BmnTransitionView,
  useBmnTheme,
  type BmnMotionVariant,
} from "../features/bmn/BmnShell";
import { usePermissions } from "../lib/permissions";

export type BmnTabParamList = {
  Beranda: undefined;
  Aset: { initialKondisi?: string; filterNonce?: number } | undefined;
  AksiCepat_Placeholder: undefined;
  Peminjaman: { initialFilter?: LoanFilterKey; filterNonce?: number } | undefined;
  Lainnya: undefined;
  BmnDetail: { id: string | number };
  BmnForm: { id?: string | number };
  BmnPhotoCapture: { assetId: string | number; type: string; initialUri?: string };
  BmnLoans: { initialFilter?: LoanFilterKey; filterNonce?: number } | undefined;
  BmnLoanCreate: undefined;
  BmnLoan: { assetId: string | number };
  BmnMaintenance: undefined;
};

const Tab = createBottomTabNavigator<BmnTabParamList>();
const DETAIL_FORM_ROUTES = new Set([
  "BmnDetail",
  "BmnForm",
  "BmnPhotoCapture",
  "BmnLoanCreate",
  "BmnLoan",
  "BmnMaintenance",
]);

const hiddenRouteOptions = {
  tabBarButton: () => null,
  tabBarItemStyle: { display: "none" as const },
};

const LEFT_TABS = [
  { name: "Beranda", label: "Beranda", icon: "home-outline", activeIcon: "home" },
  { name: "Aset", label: "Aset", icon: "cube-outline", activeIcon: "cube" },
] as const;

const RIGHT_TABS = [
  { name: "Peminjaman", label: "Pinjaman", icon: "swap-horizontal-outline", activeIcon: "swap-horizontal" },
  { name: "Lainnya", label: "Lainnya", icon: "grid-outline", activeIcon: "grid" },
] as const;

function resolveActiveTab(currentRoute?: string): string {
  if (currentRoute === "BmnLoans") return "Peminjaman";
  if (
    currentRoute === "Beranda" ||
    currentRoute === "Aset" ||
    currentRoute === "Peminjaman" ||
    currentRoute === "Lainnya"
  ) {
    return currentRoute;
  }
  return "Aset";
}

function BmnBottomNav({ state, navigation }: { state: any; navigation: any }) {
  const { colors, r, navBottomOffset } = useBmnTheme();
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
        testID={`bmn-tab-${tab.name}`}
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
              fontFamily: BMN_FONT_FAMILY,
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
      testID="bmn-bottom-nav-wrap"
      pointerEvents="box-none"
      style={[styles.bottomNavWrap, { bottom: navBottomOffset }]}
    >
      <View
        testID="bmn-bottom-nav"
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
            testID="bmn-fab-btn"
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
            onPress={() => navigation.navigate("BmnLoanCreate")}
            accessibilityRole="button"
            accessibilityLabel="Buat peminjaman aset BMN"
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

const EmptySlot = () => null;

function BmnRouteMotion({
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
      testID={`bmn-route-motion-${variant}`}
      transitionKey={focusTick}
      variant={variant}
      style={{ flex: 1 }}
    >
      {children}
    </BmnTransitionView>
  );
}

function BmnDashboardTab({ navigation }: any) {
  return (
    <BmnDashboardScreen
      navigation={navigation}
      showFab={false}
      onNavigateToCatalog={(params) => navigation.navigate("Aset", params)}
      onNavigateToLoans={(params) => navigation.navigate("Peminjaman", params)}
    />
  );
}

export default function BmnTabs({ navigation }: any) {
  const { colors } = useBmnTheme();
  const { hasModule } = usePermissions();
  const canAccessBmn = hasModule("bmn");

  useEffect(() => {
    if (!canAccessBmn) {
      const parent = navigation?.getParent?.();
      if (parent) parent.navigate("Dashboard");
      else navigation?.navigate?.("Dashboard");
    }
  }, [canAccessBmn, navigation]);

  if (!canAccessBmn) return null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.headerBg }}>
      <Tab.Navigator
        screenLayout={({ route, children }) => (
          <BmnRouteMotion variant={DETAIL_FORM_ROUTES.has(route.name) ? "open" : "tab"}>
            {children}
          </BmnRouteMotion>
        )}
        backBehavior="history"
        tabBar={({ state, navigation: tabNavigation }) => (
          <BmnBottomNav state={state} navigation={tabNavigation} />
        )}
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: colors.bgDark },
        }}
      >
        <Tab.Screen name="Beranda" component={BmnDashboardTab} />
        <Tab.Screen name="Aset" component={BmnListScreen} />
        <Tab.Screen name="AksiCepat_Placeholder" component={EmptySlot} />
        <Tab.Screen name="Peminjaman" component={BmnLoansScreen} />
        <Tab.Screen name="Lainnya" component={BmnMoreScreen} />
        <Tab.Screen name="BmnDetail" component={BmnDetailScreen} options={hiddenRouteOptions} />
        <Tab.Screen name="BmnForm" component={BmnFormScreen} options={hiddenRouteOptions} />
        <Tab.Screen name="BmnPhotoCapture" component={BmnPhotoCaptureScreen} options={hiddenRouteOptions} />
        <Tab.Screen name="BmnLoans" component={BmnLoansScreen} options={hiddenRouteOptions} />
        <Tab.Screen name="BmnLoanCreate" component={BmnLoanCreateScreen} options={hiddenRouteOptions} />
        <Tab.Screen name="BmnLoan" component={BmnLoanScreen} options={hiddenRouteOptions} />
        <Tab.Screen name="BmnMaintenance" component={BmnMaintenanceScreen} options={hiddenRouteOptions} />
      </Tab.Navigator>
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
    shadowColor: "#141F1B",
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
    shadowColor: "#141F1B",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 4,
  },
});
