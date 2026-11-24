import React from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { NavigationContext } from "@react-navigation/native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import {
  PORTAL_5_TOKENS,
  usePortalResponsive,
  useTheme,
  type ThemeColors,
} from "../../theme/ThemeContext";

/** Official Kepegawaian Soft Forest Native UI + Muted Professional Blue tokens (DESIGN.md). */
export const KEPEGAWAIAN_BLUE_BACKING = "#E8EEF7";
export const KEPEGAWAIAN_DARK_HEADER = "#182536";
export const KEPEGAWAIAN_MODULE_PRIMARY = "#3D6599";
export const KEPEGAWAIAN_MODULE_HEADING = "#263D59";

export const KEPEGAWAIAN_FONT_FAMILY = Platform.select({
  web: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  default: undefined,
});

export type EmployeeCategory = "PNS" | "PPPK" | "MMP";

export function resolveEmployeeCategory(emp: any): EmployeeCategory {
  const rawJenis = String(emp?.jenis_pegawai || emp?.category || "").toUpperCase();
  if (rawJenis === "MMP" || rawJenis === "PPPK" || rawJenis === "PNS") return rawJenis;
  const cleanNip = String(emp?.nip || "").replace(/\s+/g, "").toUpperCase();
  if (emp?.is_mmp || cleanNip.startsWith("MMP-")) return "MMP";
  const gol = String(emp?.pangkat_golongan || emp?.rankGrade || "").toLowerCase();
  const jab = String(emp?.jabatan || emp?.position || "").toLowerCase();
  if (
    emp?.is_pppk ||
    (cleanNip.length >= 14 && cleanNip.slice(12, 14) === "21") ||
    gol.includes("pppk") ||
    gol.includes("p3k") ||
    gol.startsWith("golongan ") ||
    jab.includes("pppk")
  ) {
    return "PPPK";
  }
  return "PNS";
}

export function splitEmployeePlacement(emp: any): { unitName: string; resorName?: string } {
  const rawResor = typeof emp?.resor === "string" ? emp.resor.trim() : "";
  const resorName = emp?.location?.parent
    ? emp.location.name
    : rawResor && rawResor !== "-"
    ? rawResor
    : typeof emp?.resorUnit === "string" && emp.resorUnit.trim()
    ? emp.resorUnit.trim()
    : undefined;
  const unitName =
    emp?.location?.parent?.name ||
    emp?.location?.name ||
    emp?.satuan_kerja ||
    emp?.workUnit ||
    "Balai KSDA Kaltim";
  return { unitName, resorName };
}

export function cleanSuratTugasMaksud(text?: string | null): string {
  if (!text) return "";
  let clean = String(text).split(/\r?\n/)[0].trim();
  clean = clean
    .split(/(?=;?\s*(?:Membuat\s+laporan|Segala\s+biaya|Sumber\s+dana|Biaya\s+yang\s+timbul))/i)[0]
    .trim();
  clean = clean
    .replace(/[,;]?\s*selama\s+\d+.*$/i, "")
    .replace(/[,;]?\s*selama\s+.*$/i, "")
    .replace(/[,;]?\s*(?:terhitung\s+mulai|pada\s+tanggal|mulai\s+tanggal)\b.*$/i, "")
    .replace(/[;,.\s]+$/, "")
    .trim();
  return clean;
}

export function canWriteKepegawaian(
  user?: { role?: string | null; module_roles?: Record<string, string> | null } | null
): boolean {
  if (!user) return false;
  if (user.role === "super_admin" || user.role === "superadmin") return true;
  const modRole = user.module_roles?.kepegawaian;
  if (modRole) return ["admin", "super_admin", "superadmin"].includes(modRole);
  return user.role === "admin";
}

const KEPEGAWAIAN_SURFACES: Record<"light" | "dark", Partial<ThemeColors>> = {
  light: {
    bgDark: "#F5F7F4",
    cardBg: "#FFFFFF",
    bgSurface: "#FFFFFF",
    surfaceRaised: "#FFFFFF",
    surfaceMuted: "#EEF2EC",
    textDark: "#202923",
    textSecondary: "#4D5A51",
    textMuted: "#58655C",
    glassBorder: "#E0E6DE",
    borderControl: "#7A867D",
    headerBg: KEPEGAWAIAN_BLUE_BACKING,
    headerBorder: "#C4D4EA",
    emeraldPrimary: KEPEGAWAIAN_MODULE_PRIMARY,
    accentSolid: KEPEGAWAIAN_MODULE_PRIMARY,
    accentHover: "#304F78",
    accentFg: KEPEGAWAIAN_MODULE_PRIMARY,
    accentOnSolid: "#FFFFFF",
    accentSoft: KEPEGAWAIAN_BLUE_BACKING,
    accentSoftBorder: "#C4D4EA",
    successBg: "#E8F3EA",
    successFg: "#216643",
    successBorder: "#BFE0C7",
    warningBg: "#FCF4E3",
    warningFg: "#85520B",
    warningBorder: "#EBD49E",
    dangerSolid: "#B83E49",
    dangerBg: "#FBEEEF",
    dangerFg: "#9D303A",
    dangerBorder: "#ECC3C7",
    infoBg: "#EDF3FB",
    infoFg: "#285187",
    infoBorder: "#C4D7EE",
    neutralBg: "#EEF2EC",
    neutralFg: "#4D5A51",
    neutralBorder: "#E0E6DE",
  },
  dark: {
    bgDark: "#0F1411",
    cardBg: "#161D19",
    bgSurface: "#161D19",
    surfaceRaised: "#1D2621",
    surfaceMuted: "#1D2621",
    textDark: "#F1F5F2",
    textSecondary: "#C5D1C8",
    textMuted: "#98A99D",
    glassBorder: "#27352D",
    borderControl: "#607367",
    headerBg: KEPEGAWAIAN_DARK_HEADER,
    headerBorder: "#2D4563",
    emeraldPrimary: "#84ADE3",
    accentSolid: "#84ADE3",
    accentHover: "#A0C1EC",
    accentFg: "#93B8E8",
    accentOnSolid: "#0F1411",
    accentSoft: KEPEGAWAIAN_DARK_HEADER,
    accentSoftBorder: "#2D4563",
    successBg: "#102B1E",
    successFg: "#6EE7B7",
    successBorder: "#1C4D36",
    warningBg: "#2D210B",
    warningFg: "#FCD34D",
    warningBorder: "#5E4312",
    dangerSolid: "#FDA4AF",
    dangerBg: "#36151B",
    dangerFg: "#FDA4AF",
    dangerBorder: "#6B232F",
    infoBg: "#14243B",
    infoFg: "#93C5FD",
    infoBorder: "#25426B",
    neutralBg: "#1D2621",
    neutralFg: "#C5D1C8",
    neutralBorder: "#27352D",
  },
};

export function useKepegawaianTheme() {
  const { isDark, toggleTheme, colors: themeColors } = useTheme();
  const r = usePortalResponsive();
  const insets = React.useContext(SafeAreaInsetsContext) ?? { top: 0, bottom: 0, left: 0, right: 0 };
  const colors = React.useMemo<ThemeColors>(
    () => ({
      ...themeColors,
      ...KEPEGAWAIAN_SURFACES[isDark ? "dark" : "light"],
    }),
    [isDark, themeColors]
  );

  const navBottomOffset = Math.max(r.size.bottomNavBottom, insets.bottom + 8);

  return {
    isDark,
    toggleTheme,
    colors,
    r,
    insets,
    navBottomOffset,
    shadowXs: PORTAL_5_TOKENS.shadow.xs(isDark),
    shadowLg: PORTAL_5_TOKENS.shadow.lg(isDark),
    bottomInset: r.size.bottomNavHeight + navBottomOffset + r.space.x6,
  };
}

export type KepegawaianMotionVariant = "tab" | "open";

const KEPEGAWAIAN_MOTION: Record<
  KepegawaianMotionVariant,
  { duration: number; startOpacity: number; startY: number }
> = {
  tab: { duration: 300, startOpacity: 0.35, startY: 8 },
  open: { duration: 280, startOpacity: 0.25, startY: 28 },
};

// ponytail: skips scroll-height hold from EmployeeDetailModal because top-pinned filter bars start at y=0; add scroll-hold if a mid-page tab bar is added later.
export function KepegawaianTransitionView({
  transitionKey,
  variant = "tab",
  animateOnMount = false,
  style,
  testID,
  children,
}: {
  transitionKey: string | number;
  variant?: KepegawaianMotionVariant;
  animateOnMount?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  children: React.ReactNode;
}) {
  const [anim] = React.useState(() => new Animated.Value(1));
  const prevKeyRef = React.useRef<string | number | null>(animateOnMount ? null : transitionKey);
  const reduceMotionRef = React.useRef(false);
  const rafRef = React.useRef<number | null>(null);
  const safetyRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    let mounted = true;
    const apply = (enabled: boolean) => {
      if (!mounted) return;
      reduceMotionRef.current = Boolean(enabled);
      if (enabled) {
        anim.stopAnimation();
        anim.setValue(1);
      }
    };
    const sub = AccessibilityInfo.addEventListener?.("reduceMotionChanged", apply);
    AccessibilityInfo.isReduceMotionEnabled?.().then(apply).catch(() => {});
    return () => {
      mounted = false;
      sub?.remove?.();
    };
  }, [anim]);

  React.useEffect(() => {
    if (prevKeyRef.current === transitionKey) return;
    prevKeyRef.current = transitionKey;

    if (safetyRef.current) {
      clearTimeout(safetyRef.current);
      safetyRef.current = null;
    }
    if (rafRef.current != null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    anim.stopAnimation();

    if (reduceMotionRef.current) {
      anim.setValue(1);
      return;
    }

    const { duration } = KEPEGAWAIAN_MOTION[variant];
    anim.setValue(0);
    const start = () => {
      rafRef.current = null;
      Animated.timing(anim, {
        toValue: 1,
        duration,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== "web",
      }).start(({ finished }) => {
        if (finished) {
          anim.setValue(1);
          if (safetyRef.current) {
            clearTimeout(safetyRef.current);
            safetyRef.current = null;
          }
        }
      });
    };
    safetyRef.current = setTimeout(() => {
      safetyRef.current = null;
      anim.setValue(1);
    }, duration + 150);

    if (typeof requestAnimationFrame === "function") {
      rafRef.current = requestAnimationFrame(start);
    } else {
      start();
    }
  }, [transitionKey, variant, anim]);

  React.useEffect(
    () => () => {
      if (safetyRef.current) clearTimeout(safetyRef.current);
      if (rafRef.current != null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafRef.current);
      }
      anim.stopAnimation();
    },
    [anim]
  );

  const { startOpacity, startY } = KEPEGAWAIAN_MOTION[variant];
  return (
    <Animated.View
      testID={testID}
      style={[
        style,
        {
          opacity: anim.interpolate({ inputRange: [0, 1], outputRange: [startOpacity, 1] }),
          transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [startY, 0] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

interface KepegawaianShellProps {
  title?: string;
  subtitle?: string;
  onBackPress?: () => void;
  onNavigatePortal?: () => void;
  floatingHeader?: React.ReactNode;
  seamlessHeader?: boolean;
  children: React.ReactNode;
}

/** Shared Soft Forest Native UI Kepegawaian app bar (#E8EEF7) and clean neutral canvas (#F5F7F4). */
export function KepegawaianShell({
  title,
  subtitle = "Kepegawaian • BKSDA Kaltim",
  onBackPress,
  onNavigatePortal,
  floatingHeader,
  seamlessHeader = false,
  children,
}: KepegawaianShellProps) {
  const { isDark, toggleTheme, colors, r, insets } = useKepegawaianTheme();
  const nav = React.useContext(NavigationContext);
  const [isFocused, setIsFocused] = React.useState(() => (nav ? nav.isFocused() : true));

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
    if (!document.getElementById("kepegawaian-jakarta-font")) {
      const link = document.createElement("link");
      link.id = "kepegawaian-jakarta-font";
      link.rel = "stylesheet";
      link.href = "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap";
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
      nav?.navigate("Dashboard" as never);
    }
  };

  const R = r.radius;
  const S = r.space;
  const hasFloatingHeader = Boolean(floatingHeader);
  const topPadding = Platform.OS === "web" ? S.x3 : Math.max(S.x4, insets.top + 8);
  const headingInk = isDark ? colors.textDark : KEPEGAWAIAN_MODULE_HEADING;
  const controlBg = isDark ? colors.surfaceRaised : "#FFFFFF";

  return (
    <View
      testID="kepegawaian-surface"
      style={[
        styles.container,
        { backgroundColor: colors.bgDark },
      ]}
    >
      {isFocused && <StatusBar style={isDark ? "light" : "dark"} />}
      <View
        testID="kepegawaian-header"
        style={[
          styles.header,
          {
            backgroundColor: colors.headerBg,
            paddingTop: topPadding,
            paddingBottom: S.x3,
            borderBottomWidth: seamlessHeader || hasFloatingHeader ? 0 : 1,
            borderBottomColor: colors.headerBorder,
          },
        ]}
      >
        <View style={[styles.headerInner, { maxWidth: r.size.maxContentWidth, gap: 8 }]}>
          <View style={styles.headerLeft}>
            {onBackPress ? (
              <TouchableOpacity
                testID="kepegawaian-back-btn"
                onPress={onBackPress}
                style={[
                  styles.headerCircleBtn,
                  { backgroundColor: controlBg, borderColor: colors.headerBorder },
                ]}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityLabel="Kembali"
                activeOpacity={0.75}
              >
                <Ionicons name="arrow-back" size={r.size.iconMd} color={headingInk} />
              </TouchableOpacity>
            ) : null}

            <View
              style={[
                styles.logoBadge,
                {
                  borderRadius: R.inner,
                  backgroundColor: isDark ? colors.cardBg : "#FFFFFF",
                  borderColor: colors.headerBorder,
                },
              ]}
            >
              <Image
                source={require("../../../assets/kemenhutlogo.png")}
                style={onBackPress ? styles.logoImageCompact : styles.logoImage}
                resizeMode="contain"
                accessibilityLabel="Logo Kementerian Kehutanan"
              />
            </View>

            <View style={styles.brandTextWrap}>
              <Text
                style={[
                  styles.brandTitle,
                  { color: headingInk, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                ]}
                numberOfLines={1}
              >
                {onBackPress && title && !hasFloatingHeader ? title : "Kementerian Kehutanan"}
              </Text>
              <Text
                style={[
                  styles.brandSub,
                  {
                    color: isDark ? colors.accentFg : colors.textSecondary,
                    fontFamily: KEPEGAWAIAN_FONT_FAMILY,
                  },
                ]}
                numberOfLines={1}
              >
                {subtitle}
              </Text>
            </View>
          </View>

          <View style={styles.headerRight}>
            <TouchableOpacity
              testID="kepegawaian-theme-btn"
              onPress={toggleTheme}
              style={[
                styles.headerCircleBtn,
                { backgroundColor: controlBg, borderColor: colors.headerBorder },
              ]}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel={isDark ? "Aktifkan tema terang" : "Aktifkan tema gelap"}
              activeOpacity={0.75}
            >
              <Ionicons
                name={isDark ? "sunny-outline" : "moon-outline"}
                size={r.size.iconMd}
                color={headingInk}
              />
            </TouchableOpacity>

            {!onBackPress ? (
              <TouchableOpacity
                testID="kepegawaian-portal-btn"
                onPress={handleGoPortal}
                style={[
                  styles.headerCircleBtn,
                  { backgroundColor: controlBg, borderColor: colors.headerBorder },
                ]}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityLabel="Kembali ke Portal Utama"
                activeOpacity={0.75}
              >
                <Ionicons name="apps" size={r.size.iconMd} color={headingInk} />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </View>

      {floatingHeader ? (
        <View
          testID="kepegawaian-floating-header"
          style={[
            styles.floatingHeaderWrap,
            { backgroundColor: colors.headerBg, borderBottomColor: colors.headerBorder },
          ]}
        >
          <View style={[styles.floatingHeaderInner, { maxWidth: r.size.maxContentWidth }]}>
            {floatingHeader}
          </View>
        </View>
      ) : null}

      <View
        testID="kepegawaian-body"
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
    paddingHorizontal: 14,
  },
  floatingHeaderWrap: {
    width: "100%",
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 2,
    paddingBottom: 14,
  },
  floatingHeaderInner: {
    width: "100%",
    alignSelf: "center",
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
    borderWidth: 1,
    padding: 4,
  },
  logoImage: {
    width: 34,
    height: 34,
  },
  logoImageCompact: {
    width: 30,
    height: 30,
  },
  brandTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  brandTitle: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "600",
  },
  brandSub: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  headerCircleBtn: {
    minWidth: 44,
    minHeight: 44,
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  bodySheet: {
    flex: 1,
    minHeight: 0,
  },
});
