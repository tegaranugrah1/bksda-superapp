import React from "react";
import {
  Image,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { NavigationContext } from "@react-navigation/native";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import * as ThemeContextModule from "../../theme/ThemeContext";
import type { ResponsivePortalMetrics, ThemeColors } from "../../theme/ThemeContext";
import {
  KepegawaianTransitionView,
  type KepegawaianMotionVariant,
} from "../kepegawaian/KepegawaianShell";

export const BmnTransitionView = KepegawaianTransitionView;
export type BmnMotionVariant = KepegawaianMotionVariant;

/** Official BKSDA Portal Forest Green palette applied to BMN Mobile (DESIGN.md, 21 Nov 2026). */
export const BMN_FOREST_BACKING = "#1e5433";

const FALLBACK_LIGHT_BASE: ThemeColors = {
  bgDark: "#f1f6f0",
  bgSurface: "#ffffff",
  textDark: "#0f172a",
  textSecondary: "#334155",
  textMuted: "#475569",
  glassBorder: "#d4e2d3",
  borderControl: "#71836f",
  cardBg: "#ffffff",
  surfaceRaised: "#ffffff",
  surfaceMuted: "#eaf1e8",
  headerBg: BMN_FOREST_BACKING,
  headerBorder: "#164227",
  emeraldPrimary: "#1e5433",
  accentSolid: "#1e5433",
  accentHover: "#164227",
  accentFg: "#1e5433",
  accentOnSolid: "#ffffff",
  accentSoft: "#edf3ee",
  accentSoftBorder: "#dce8dd",
  successBg: "#ecfdf5",
  successFg: "#047857",
  successBorder: "#a7f3d0",
  warningBg: "#fffbeb",
  warningFg: "#92400e",
  warningBorder: "#fde68a",
  dangerSolid: "#be123c",
  dangerBg: "#fff1f2",
  dangerFg: "#be123c",
  dangerBorder: "#fecdd3",
  infoBg: "#eff6ff",
  infoFg: "#1d4ed8",
  infoBorder: "#bfdbfe",
  neutralBg: "#f1f5f9",
  neutralFg: "#475569",
  neutralBorder: "#e2e8f0",
};

const FALLBACK_DARK_BASE: ThemeColors = {
  bgDark: "#101813",
  bgSurface: "#1b2820",
  textDark: "#f8fafc",
  textSecondary: "#d4d4d8",
  textMuted: "#a1a1aa",
  glassBorder: "#3b5242",
  borderControl: "#849387",
  cardBg: "#1b2820",
  surfaceRaised: "#25362b",
  surfaceMuted: "#25362b",
  headerBg: BMN_FOREST_BACKING,
  headerBorder: "#164227",
  emeraldPrimary: "#86efac",
  accentSolid: "#86efac",
  accentHover: "#bbf7d0",
  accentFg: "#86efac",
  accentOnSolid: "#0f172a",
  accentSoft: "#0d281a",
  accentSoftBorder: "#24583a",
  successBg: "#022c22",
  successFg: "#6ee7b7",
  successBorder: "#065f46",
  warningBg: "#451a03",
  warningFg: "#fcd34d",
  warningBorder: "#92400e",
  dangerSolid: "#fb7185",
  dangerBg: "#4c0519",
  dangerFg: "#fda4af",
  dangerBorder: "#9f1239",
  infoBg: "#172554",
  infoFg: "#93c5fd",
  infoBorder: "#1e40af",
  neutralBg: "#27272a",
  neutralFg: "#d4d4d8",
  neutralBorder: "#52525b",
};

const BMN_PORTAL_SURFACES: Record<"light" | "dark", Partial<ThemeColors>> = {
  light: {
    bgDark: "#f1f6f0",
    cardBg: "#ffffff",
    bgSurface: "#ffffff",
    surfaceRaised: "#ffffff",
    surfaceMuted: "#eaf1e8",
    glassBorder: "#d4e2d3",
    borderControl: "#71836f",
    headerBg: BMN_FOREST_BACKING,
    headerBorder: "#164227",
    emeraldPrimary: "#1e5433",
    accentSolid: "#1e5433",
    accentHover: "#164227",
    accentFg: "#1e5433",
    accentOnSolid: "#ffffff",
    accentSoft: "#edf3ee",
    accentSoftBorder: "#dce8dd",
  },
  dark: {
    bgDark: "#101813",
    cardBg: "#1b2820",
    bgSurface: "#1b2820",
    surfaceRaised: "#25362b",
    surfaceMuted: "#25362b",
    glassBorder: "#3b5242",
    borderControl: "#849387",
    headerBg: BMN_FOREST_BACKING,
    headerBorder: "#164227",
    emeraldPrimary: "#86efac",
    accentSolid: "#86efac",
    accentHover: "#bbf7d0",
    accentFg: "#86efac",
    accentOnSolid: "#0f172a",
    accentSoft: "#0d281a",
    accentSoftBorder: "#24583a",
  },
};

const FALLBACK_NAV_CONTEXT = React.createContext<any>(null);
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
  const themeColors = theme?.colors;
  const r = usePortalResponsiveSafe();

  const colors = React.useMemo<ThemeColors>(() => {
    const base = isDark ? FALLBACK_DARK_BASE : FALLBACK_LIGHT_BASE;
    return {
      ...base,
      ...(themeColors || {}),
      ...BMN_PORTAL_SURFACES[isDark ? "dark" : "light"],
    };
  }, [isDark, themeColors]);

  const tokens = ThemeContextModule.PORTAL_5_TOKENS;
  const shadowXs =
    typeof tokens?.shadow?.xs === "function"
      ? tokens.shadow.xs(isDark)
      : { shadowColor: "#0f172a", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 2, elevation: 1 };
  const shadowLg =
    typeof tokens?.shadow?.lg === "function"
      ? tokens.shadow.lg(isDark)
      : { shadowColor: "#0f172a", shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.14, shadowRadius: 16, elevation: 8 };

  return {
    isDark,
    toggleTheme,
    colors,
    r,
    shadowXs,
    shadowLg,
    bottomInset: r.size.bottomNavHeight + r.size.bottomNavBottom + r.space.x6,
  };
}

interface BmnShellProps {
  title?: string;
  subtitle?: string;
  onBackPress?: () => void;
  backAccessibilityLabel?: string;
  onNavigatePortal?: () => void;
  headerRightExtra?: React.ReactNode;
  floatingHeader?: React.ReactNode;
  children: React.ReactNode;
}

/** Shared Kemenhut-branded BMN app bar and curved Portal Forest Green canvas modeled on KepegawaianShell. */
export function BmnShell({
  title,
  subtitle = "BMN • BKSDA Kaltim",
  onBackPress,
  backAccessibilityLabel = "Kembali",
  onNavigatePortal,
  headerRightExtra,
  floatingHeader,
  children,
}: BmnShellProps) {
  const { isDark, toggleTheme, colors, r } = useBmnTheme();
  const nav = React.useContext(NavigationContext ?? FALLBACK_NAV_CONTEXT);
  const [isFocused, setIsFocused] = React.useState(() =>
    typeof nav?.isFocused === "function" ? nav.isFocused() : true
  );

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

  const R = r.radius;
  const S = r.space;
  const hasFloatingHeader = Boolean(floatingHeader);

  return (
    <View
      testID="bmn-surface"
      style={[
        styles.container,
        { backgroundColor: hasFloatingHeader ? colors.bgDark : BMN_FOREST_BACKING },
      ]}
    >
      {isFocused && <StatusBar style="light" />}
      <View
        testID="bmn-header"
        style={[
          styles.header,
          {
            backgroundColor: BMN_FOREST_BACKING,
            paddingTop: Platform.OS === "web" ? S.x3 : S.x12,
            paddingBottom: hasFloatingHeader ? S.x8 : S.x3,
            borderBottomLeftRadius: hasFloatingHeader ? R.card + S.x2 : 0,
            borderBottomRightRadius: hasFloatingHeader ? R.card + S.x2 : 0,
          },
          hasFloatingHeader && styles.floatingHeaderBase,
        ]}
      >
        <View style={[styles.headerInner, { maxWidth: r.size.maxContentWidth, gap: 8 }]}>
          <View style={styles.headerLeft}>
            {onBackPress ? (
              <TouchableOpacity
                testID="bmn-back-btn"
                onPress={onBackPress}
                style={[styles.headerCircleBtn, styles.backControlBtn]}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityLabel={backAccessibilityLabel}
                activeOpacity={0.75}
              >
                <Ionicons name="arrow-back" size={r.size.iconMd} color="#ffffff" />
              </TouchableOpacity>
            ) : null}

            <View style={[styles.logoBadge, { borderRadius: R.inner }]}>
              <Image
                source={require("../../../assets/kemenhutlogo.png")}
                style={onBackPress ? styles.logoImageCompact : styles.logoImage}
                resizeMode="contain"
                accessibilityLabel="Logo Kementerian Kehutanan"
              />
            </View>

            <View style={styles.brandTextWrap}>
              <Text style={styles.brandTitle} numberOfLines={1}>
                {onBackPress && title && !hasFloatingHeader ? title : "Kementerian Kehutanan"}
              </Text>
              <Text style={styles.brandSub} numberOfLines={1}>
                {subtitle}
              </Text>
            </View>
          </View>

          <View style={styles.headerRight}>
            {headerRightExtra}
            <TouchableOpacity
              testID="bmn-theme-btn"
              onPress={toggleTheme}
              style={styles.headerCircleBtn}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel={isDark ? "Aktifkan tema terang" : "Aktifkan tema gelap"}
              activeOpacity={0.75}
            >
              <Ionicons name={isDark ? "sunny-outline" : "moon-outline"} size={r.size.iconMd} color="#ffffff" />
            </TouchableOpacity>

            {!onBackPress ? (
              <TouchableOpacity
                testID="bmn-portal-btn"
                onPress={handleGoPortal}
                style={styles.headerCircleBtn}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityLabel="Kembali ke Portal Utama"
                activeOpacity={0.75}
              >
                <Ionicons name="apps" size={r.size.iconMd} color="#ffffff" />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </View>

      {floatingHeader ? (
        <View
          testID="bmn-floating-header"
          style={[styles.floatingHeaderWrap, { maxWidth: r.size.maxContentWidth }]}
        >
          {floatingHeader}
        </View>
      ) : null}

      <View
        testID="bmn-body"
        style={[
          styles.bodySheet,
          {
            backgroundColor: colors.bgDark,
            borderTopLeftRadius: hasFloatingHeader ? 0 : R.card + S.x2,
            borderTopRightRadius: hasFloatingHeader ? 0 : R.card + S.x2,
            marginTop: !hasFloatingHeader && Platform.OS === "web" ? -1 : 0,
            paddingTop: !hasFloatingHeader && Platform.OS === "web" ? 1 : 0,
          },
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
    paddingHorizontal: 14,
  },
  floatingHeaderBase: {
    zIndex: 1,
  },
  floatingHeaderWrap: {
    width: "100%",
    alignSelf: "center",
    paddingHorizontal: 16,
    marginTop: -22,
    marginBottom: 4,
    zIndex: 2,
  },
  headerInner: {
    width: "100%",
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  logoBadge: {
    backgroundColor: "rgba(255,255,255,0.94)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.32)",
    padding: 4,
  },
  logoImage: {
    width: 38,
    height: 38,
  },
  logoImageCompact: {
    width: 32,
    height: 32,
  },
  brandTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  brandTitle: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "700",
    color: "#ffffff",
  },
  brandSub: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
    color: "#dcfce7",
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  headerCircleBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderColor: "rgba(255,255,255,0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  backControlBtn: {
    width: 38,
    height: 38,
  },
  bodySheet: {
    flex: 1,
    minHeight: 0,
    overflow: "hidden",
  },
});
