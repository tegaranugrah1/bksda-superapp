import React from "react";
import {
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { NavigationContext } from "@react-navigation/native";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import * as ThemeContextModule from "../../theme/ThemeContext";
import type { ResponsivePortalMetrics, ThemeColors } from "../../theme/ThemeContext";
import {
  KEPEGAWAIAN_FONT_FAMILY,
  KepegawaianTransitionView,
  type KepegawaianMotionVariant,
} from "../kepegawaian/KepegawaianShell";

export const BmnTransitionView = KepegawaianTransitionView;
export type BmnMotionVariant = KepegawaianMotionVariant;

export const BMN_FONT_FAMILY = KEPEGAWAIAN_FONT_FAMILY;

/** Soft Forest — Refined Eucalyptus Workspace header token (BMN Mobile). */
export const BMN_EUCALYPTUS_HEADER = "#ADCBBE";
/** Backward-compatible symbol alias retained for any external test/helper imports. */
export const BMN_FOREST_BACKING = BMN_EUCALYPTUS_HEADER;

export interface BmnThemeColors extends ThemeColors {
  heroSurface: string;
  heroDivider: string;
  heroSecondaryText: string;
  chartTrack: string;
  headingText: string;
  headerText: string;
  headerSubText: string;
  headerControlBg: string;
  activeSurface: string;
  softAccent: string;
  divider: string;
  modalSurface: string;
  focusRing: string;
  disabledBg: string;
  disabledFg: string;
  overlayBg: string;
  condBaik: string;
  condRusakRingan: string;
  condRusakBerat: string;
}

export const BMN_SURFACES: Record<"light" | "dark", BmnThemeColors> = {
  light: {
    headerBg: "#ADCBBE",
    headerBorder: "#D5E2DA",
    heroSurface: "#E3EEE8",
    heroDivider: "#CBDDD2",
    heroSecondaryText: "#536B5E",
    chartTrack: "#CBDDD2",
    bgDark: "#EDF3EF",
    bgSurface: "#FFFFFF",
    cardBg: "#FFFFFF",
    surfaceRaised: "#FFFFFF",
    surfaceMuted: "#E5EEE7",
    modalSurface: "#FFFFFF",
    activeSurface: "#E5EEE7",
    softAccent: "#E5EEE7",
    accentSoft: "#E5EEE7",
    accentSoftBorder: "#C4D9CC",
    emeraldPrimary: "#36745B",
    accentSolid: "#36745B",
    accentHover: "#285842",
    accentFg: "#36745B",
    accentOnSolid: "#FFFFFF",
    headingText: "#244B3D",
    headerText: "#244B3D",
    headerSubText: "#335446", // AA >= 4.83:1 on #ADCBBE
    headerControlBg: "#FFFFFF",
    textDark: "#202923",
    textSecondary: "#536B5E",
    textMuted: "#536B5E",
    glassBorder: "#D5E2DA",
    divider: "#D5E2DA",
    borderControl: "#8EA699",
    focusRing: "#36745B",
    disabledBg: "#DCE6E0",
    disabledFg: "#7A8E83",
    overlayBg: "rgba(20, 31, 27, 0.48)",
    condBaik: "#36745B",
    condRusakRingan: "#B07917", // AA >= 3.16:1 graphical on #E3EEE8
    condRusakBerat: "#C8505B",
    successBg: "#E8F3EA",
    successFg: "#287A50",
    successBorder: "#C5E2CD",
    warningBg: "#FCF4E3",
    warningFg: "#8C5810", // AA >= 5.01:1 on #E3EEE8 and 5.45:1 on #FCF4E3
    warningBorder: "#E8D5AE",
    dangerSolid: "#B83E49",
    dangerBg: "#FBEEEF",
    dangerFg: "#B83E49",
    dangerBorder: "#ECC8CC",
    infoBg: "#EDF3FB",
    infoFg: "#315E9A",
    infoBorder: "#C8DCF2",
    neutralBg: "#E8EDF2",
    neutralFg: "#536779",
    neutralBorder: "#D5E2DA",
  },
  dark: {
    headerBg: "#24483D",
    headerBorder: "#354A40",
    heroSurface: "#345448",
    heroDivider: "#527063",
    heroSecondaryText: "#BDD0C4", // AA >= 5.18:1 on #345448
    chartTrack: "#527063",
    bgDark: "#141F1B",
    bgSurface: "#202E27",
    cardBg: "#202E27",
    surfaceRaised: "#26362E",
    surfaceMuted: "#294639",
    modalSurface: "#202E27",
    activeSurface: "#294639",
    softAccent: "#294639",
    accentSoft: "#294639",
    accentSoftBorder: "#3F6353",
    emeraldPrimary: "#9CCDB3",
    accentSolid: "#9CCDB3",
    accentHover: "#B2DAC4",
    accentFg: "#9CCDB3",
    accentOnSolid: "#183E2C",
    headingText: "#E3EFE7",
    headerText: "#E3EFE7",
    headerSubText: "#ADC0B4", // AA >= 5.30:1 on #24483D
    headerControlBg: "#202E27",
    textDark: "#E3EFE7",
    textSecondary: "#ADC0B4",
    textMuted: "#ADC0B4",
    glassBorder: "#354A40",
    divider: "#354A40",
    borderControl: "#527063",
    focusRing: "#9CCDB3",
    disabledBg: "#1A2822",
    disabledFg: "#708479",
    overlayBg: "rgba(9, 15, 13, 0.65)",
    condBaik: "#9CCDB3",
    condRusakRingan: "#DFC28E", // AA >= 4.88:1 on #345448
    condRusakBerat: "#F6B2B8", // AA >= 4.78:1 on #345448
    successBg: "#284636",
    successFg: "#9AD6AF",
    successBorder: "#3A634C",
    warningBg: "#443A29",
    warningFg: "#DFC28E",
    warningBorder: "#5E5038",
    dangerSolid: "#F6B2B8",
    dangerBg: "#422D31",
    dangerFg: "#F6B2B8",
    dangerBorder: "#634147",
    infoBg: "#293C52",
    infoFg: "#A3BDE3",
    infoBorder: "#3C5573",
    neutralBg: "#303D49",
    neutralFg: "#ACBCCD",
    neutralBorder: "#455666",
  },
};

export interface BmnPermissionUser {
  role?: string | null;
  is_active?: boolean | null;
  module_roles?: Record<string, string> | null;
  permissions?: string[] | null;
}

/**
 * Checks whether the current user is authorized to review severe-damage / disposal candidates.
 * Matches backend BMN disposal & auction middleware when granular permissions are present,
 * and falls back cleanly for partial legacy session objects.
 */
export function resolveCanManageBmnDisposal(perms: {
  isSuperAdmin?: () => boolean;
  isModuleAdmin?: (module: string) => boolean;
  can?: (permission: string) => boolean;
  user?: BmnPermissionUser | null;
}): boolean {
  const u = perms?.user;
  if (u?.is_active === false) return false;
  if (perms?.isSuperAdmin?.() || u?.role === "superadmin" || u?.role === "super_admin") {
    return true;
  }
  if (perms?.can?.("bmn.auction.view") || perms?.can?.("bmn.asset.dispose")) {
    return true;
  }
  if (Array.isArray(u?.permissions)) {
    return (
      u.permissions.includes("bmn.auction.view") ||
      u.permissions.includes("bmn.asset.dispose")
    );
  }
  if (u?.module_roles && typeof u.module_roles === "object" && "bmn" in u.module_roles) {
    return u.module_roles.bmn === "admin";
  }
  if (typeof perms?.isModuleAdmin === "function") {
    return perms.isModuleAdmin("bmn");
  }
  return u?.role === "admin";
}

const FALLBACK_NAV_CONTEXT = React.createContext<any>(null);
const FALLBACK_SAFE_AREA_CONTEXT = React.createContext({ top: 0, bottom: 0, left: 0, right: 0 });
const STATIC_FALLBACK_METRICS: ResponsivePortalMetrics = {
  width: 390,
  height: 844,
  isCompact: false,
  isExtraNarrow: false,
  isTablet: false,
  fontScale: 0.95,
  spaceScale: 0.94,
  space: { x1: 4, x2: 8, x3: 11, x4: 15, x6: 23, x8: 30, x12: 45 },
  type: { xs: 10.5, sm: 12.5, xl: 19, xxl: 23 },
  lineHeight: { tight: 15, body: 18 },
  radius: { inner: 11, segment: 11, card: 20, pill: 999, bar: 4 },
  size: {
    iconXs: 11,
    iconSm: 13,
    iconMd: 15,
    iconLg: 19,
    iconXl: 26,
    iconEmpty: 36,
    iconBox: 30,
    serviceIconBox: 41,
    profileAvatar: 53,
    fab: 53,
    bottomNavHeight: 60,
    bottomNavBottom: 20,
    bmnPhotoHeight: 90,
    scanBodyHeight: 405,
    modalScrollMaxH: 371,
    maxContentWidth: undefined,
  },
  grid: { quickStatCols: 2, moduleCols: 4, bmnCols: 2 },
};

const FALLBACK_PORTAL_METRICS: ResponsivePortalMetrics =
  typeof ThemeContextModule.getResponsivePortalMetrics === "function"
    ? ThemeContextModule.getResponsivePortalMetrics(390, 844)
    : STATIC_FALLBACK_METRICS;

const useThemeSafe: () => {
  isDark?: boolean;
  toggleTheme?: () => void;
  colors?: ThemeColors;
} | undefined =
  typeof ThemeContextModule.useTheme === "function"
    ? ThemeContextModule.useTheme
    : () => undefined;

const usePortalResponsiveSafe: () => ResponsivePortalMetrics =
  typeof ThemeContextModule.usePortalResponsive === "function"
    ? ThemeContextModule.usePortalResponsive
    : () => FALLBACK_PORTAL_METRICS;

export function useBmnTheme() {
  const theme = useThemeSafe();
  const isDark = Boolean(theme?.isDark);
  const toggleTheme = theme?.toggleTheme ?? (() => {});
  const r = usePortalResponsiveSafe();
  const insets =
    React.useContext(SafeAreaInsetsContext ?? FALLBACK_SAFE_AREA_CONTEXT) ?? {
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
    };

  const colors = React.useMemo<BmnThemeColors>(
    () => BMN_SURFACES[isDark ? "dark" : "light"],
    [isDark]
  );

  const tokens = ThemeContextModule.PORTAL_5_TOKENS;
  const shadowXs =
    typeof tokens?.shadow?.xs === "function"
      ? tokens.shadow.xs(isDark)
      : {
          shadowColor: "#141F1B",
          shadowOffset: { width: 0, height: 1 },
          shadowOpacity: 0.04,
          shadowRadius: 2,
          elevation: 1,
        };
  const shadowLg =
    typeof tokens?.shadow?.lg === "function"
      ? tokens.shadow.lg(isDark)
      : {
          shadowColor: "#141F1B",
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: 0.1,
          shadowRadius: 10,
          elevation: 4,
        };

  const navBottomOffset = Math.max(r.size.bottomNavBottom, insets.bottom + 8);

  return {
    isDark,
    toggleTheme,
    colors,
    r,
    insets,
    navBottomOffset,
    shadowXs,
    shadowLg,
    bottomInset: r.size.bottomNavHeight + navBottomOffset + r.space.x6,
  };
}

interface BmnShellProps {
  title?: string;
  subtitle?: string;
  heroContent?: React.ReactNode;
  onBackPress?: () => void;
  backAccessibilityLabel?: string;
  onNavigatePortal?: () => void;
  headerRightExtra?: React.ReactNode;
  floatingHeader?: React.ReactNode;
  children: React.ReactNode;
}

/** Shared Soft Forest — Asset Health Bento Workspace header (#ADCBBE / #24483D) and 28px rounded canvas (#EDF3EF / #141F1B). */
export function BmnShell({
  title = "BMN & Aset",
  subtitle = "Pengelolaan barang milik negara",
  heroContent,
  onBackPress,
  backAccessibilityLabel = "Kembali",
  onNavigatePortal,
  headerRightExtra,
  floatingHeader,
  children,
}: BmnShellProps) {
  const { isDark, toggleTheme, colors, r, insets } = useBmnTheme();
  const nav = React.useContext(NavigationContext ?? FALLBACK_NAV_CONTEXT);
  const [isFocused, setIsFocused] = React.useState(() =>
    typeof nav?.isFocused === "function" ? nav.isFocused() : true
  );

  React.useEffect(() => {
    if (
      Platform.OS !== "web" ||
      typeof document === "undefined" ||
      typeof document.getElementById !== "function" ||
      typeof document.createElement !== "function" ||
      !document.head
    ) {
      return;
    }
    if (!document.getElementById("bmn-jakarta-font")) {
      const link = document.createElement("link");
      link.id = "bmn-jakarta-font";
      link.rel = "stylesheet";
      link.href =
        "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap";
      document.head.appendChild(link);
    }
  }, []);

  React.useEffect(() => {
    if (!nav?.addListener) return;
    const unsubFocus = nav.addListener("focus", () => setIsFocused(true));
    const unsubBlur = nav.addListener("blur", () => setIsFocused(false));
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [nav]);

  const handleGoPortal = () => {
    if (onNavigatePortal) {
      onNavigatePortal();
      return;
    }
    const parent = nav?.getParent?.();
    if (parent) {
      parent.navigate("Dashboard" as never);
    } else {
      nav?.navigate?.("Dashboard" as never);
    }
  };

  const S = r.space;
  const topPadding = Platform.OS === "web" ? S.x3 : Math.max(S.x4, insets.top + 8);
  const hasExtendedHeader = Boolean(heroContent || floatingHeader);

  return (
    <View
      testID="bmn-surface"
      style={[
        styles.container,
        { backgroundColor: colors.headerBg },
      ]}
    >
      {isFocused && <StatusBar style={isDark ? "light" : "dark"} />}
      <View
        testID="bmn-header"
        style={[
          styles.header,
          {
            backgroundColor: colors.headerBg,
            paddingTop: topPadding,
            paddingBottom: hasExtendedHeader ? 16 : 14,
          },
        ]}
      >
        <View style={[styles.headerInner, { maxWidth: r.size.maxContentWidth }]}>
          <View style={styles.headerTopRow}>
            <View style={styles.headerLeft}>
              {onBackPress ? (
                <TouchableOpacity
                  testID="bmn-back-btn"
                  onPress={onBackPress}
                  style={styles.headerCircleHit}
                  accessibilityRole="button"
                  accessibilityLabel={backAccessibilityLabel}
                  activeOpacity={0.75}
                >
                  <View style={[styles.headerCircleVisual, { backgroundColor: colors.headerControlBg }]}>
                    <Ionicons name="arrow-back" size={18} color={colors.accentFg} />
                  </View>
                </TouchableOpacity>
              ) : null}

              <View style={styles.titleTextWrap}>
                <Text
                  style={[
                    styles.pageTitle,
                    { color: colors.headerText, fontFamily: BMN_FONT_FAMILY },
                  ]}
                >
                  {title}
                </Text>
                {subtitle ? (
                  <Text
                    style={[
                      styles.pageSub,
                      { color: colors.headerSubText, fontFamily: BMN_FONT_FAMILY },
                    ]}
                  >
                    {subtitle}
                  </Text>
                ) : null}
              </View>
            </View>

            <View style={styles.headerRight}>
              {headerRightExtra}

              <TouchableOpacity
                testID="bmn-theme-btn"
                onPress={toggleTheme}
                style={styles.headerCircleHit}
                accessibilityRole="button"
                accessibilityLabel={isDark ? "Aktifkan tema terang" : "Aktifkan tema gelap"}
                activeOpacity={0.75}
              >
                <View style={[styles.headerCircleVisual, { backgroundColor: colors.headerControlBg }]}>
                  <Ionicons
                    name={isDark ? "sunny-outline" : "moon-outline"}
                    size={18}
                    color={colors.accentFg}
                  />
                </View>
              </TouchableOpacity>

              {!onBackPress ? (
                <TouchableOpacity
                  testID="bmn-portal-btn"
                  onPress={handleGoPortal}
                  style={styles.headerCircleHit}
                  accessibilityRole="button"
                  accessibilityLabel="Kembali ke Portal Utama"
                  activeOpacity={0.75}
                >
                  <View style={[styles.headerCircleVisual, { backgroundColor: colors.headerControlBg }]}>
                    <Ionicons name="grid-outline" size={18} color={colors.accentFg} />
                  </View>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>

          {heroContent ? (
            <View style={styles.heroSlot}>{heroContent}</View>
          ) : floatingHeader ? (
            <View testID="bmn-floating-header" style={styles.heroSlot}>
              {floatingHeader}
            </View>
          ) : null}
        </View>
      </View>

      <View
        testID="bmn-body"
        style={[
          styles.bodySheet,
          { backgroundColor: colors.bgDark },
        ]}
      >
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 16,
  },
  headerInner: {
    width: "100%",
    alignSelf: "center",
  },
  headerTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  headerLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  titleTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  pageTitle: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: "600",
    letterSpacing: -0.3,
  },
  pageSub: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "400",
    marginTop: 2,
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flexShrink: 0,
  },
  headerCircleHit: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  headerCircleVisual: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  heroSlot: {
    marginTop: 14,
  },
  bodySheet: {
    flex: 1,
    minHeight: 0,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: "hidden",
  },
});
