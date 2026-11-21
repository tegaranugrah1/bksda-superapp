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
import BmnLoansScreen from "../features/bmn/screens/BmnLoansScreen";
import BmnMoreScreen from "../features/bmn/screens/BmnMoreScreen";
import BmnMaintenanceScreen from "../features/bmn/screens/BmnMaintenanceScreen";
import {
  BMN_FOREST_BACKING,
  BmnTransitionView,
  useBmnTheme,
  type BmnMotionVariant,
} from "../features/bmn/BmnShell";
import { usePermissions } from "../lib/permissions";

export type BmnTabParamList = {
  Beranda: undefined;
  Aset: undefined;
  AksiCepat_Placeholder: undefined;
  Peminjaman: undefined;
  Lainnya: undefined;
  BmnDetail: { id: string | number };
  BmnForm: { id?: string | number };
  BmnPhotoCapture: { assetId: string | number; type: string; initialUri?: string };
  BmnLoans: undefined;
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
        testID={`bmn-tab-${tab.name}`}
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
      testID="bmn-bottom-nav"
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
            shadowLg,
          ]}
          onPress={() => navigation.navigate("BmnLoanCreate")}
          accessibilityRole="button"
          accessibilityLabel="Buat peminjaman aset BMN"
          activeOpacity={0.9}
        >
          <Ionicons name="add" size={r.size.iconXl} color={colors.accentOnSolid} />
        </TouchableOpacity>
      </View>

      {RIGHT_TABS.map(renderTab)}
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
      showFab={false}
      onNavigateToCatalog={() => navigation.navigate("Aset")}
      onNavigateToLoans={() => navigation.navigate("Peminjaman")}
    />
  );
}

export default function BmnTabs({ navigation }: any) {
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
    <View style={{ flex: 1, backgroundColor: BMN_FOREST_BACKING }}>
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
          sceneStyle: { backgroundColor: BMN_FOREST_BACKING },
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
});
