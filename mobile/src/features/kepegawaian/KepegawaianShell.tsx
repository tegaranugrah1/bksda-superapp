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
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import {
  PORTAL_5_TOKENS,
  usePortalResponsive,
  useTheme,
  type ThemeColors,
} from "../../theme/ThemeContext";

/** Official Kepegawaian module palette (docs/DESIGN_SYSTEM_COLORS.md) paired with Portal shell rhythm. */
export const KEPEGAWAIAN_BLUE_BACKING = "#1e40af";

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
    bgDark: "#eff6ff",
    cardBg: "#ffffff",
    bgSurface: "#ffffff",
    surfaceRaised: "#ffffff",
    surfaceMuted: "#e0edff",
    glassBorder: "#bfdbfe",
    borderControl: "#64748b",
    headerBg: KEPEGAWAIAN_BLUE_BACKING,
    headerBorder: "#1d4ed8",
    emeraldPrimary: "#2563eb",
    accentSolid: "#2563eb",
    accentHover: "#1d4ed8",
    accentFg: "#2563eb",
    accentOnSolid: "#ffffff",
    accentSoft: "#eff6ff",
    accentSoftBorder: "#bfdbfe",
  },
  dark: {
    bgDark: "#11161d",
    cardBg: "#1b222c",
    bgSurface: "#1b222c",
    surfaceRaised: "#252f3d",
    surfaceMuted: "#252f3d",
    glassBorder: "#3a4759",
    borderControl: "#8490a2",
    headerBg: KEPEGAWAIAN_BLUE_BACKING,
    headerBorder: "#1d4ed8",
    emeraldPrimary: "#60a5fa",
    accentSolid: "#60a5fa",
    accentHover: "#93c5fd",
    accentFg: "#93c5fd",
    accentOnSolid: "#0f172a",
    accentSoft: "#172740",
    accentSoftBorder: "#2a4570",
  },
};

export function useKepegawaianTheme() {
  const { isDark, toggleTheme, colors: themeColors } = useTheme();
  const r = usePortalResponsive();
  const colors = React.useMemo<ThemeColors>(
    () => ({
      ...themeColors,
      ...KEPEGAWAIAN_SURFACES[isDark ? "dark" : "light"],
    }),
    [isDark, themeColors]
  );

  return {
    isDark,
    toggleTheme,
    colors,
    r,
    shadowXs: PORTAL_5_TOKENS.shadow.xs(isDark),
    shadowLg: PORTAL_5_TOKENS.shadow.lg(isDark),
    bottomInset: r.size.bottomNavHeight + r.size.bottomNavBottom + r.space.x6,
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
  children: React.ReactNode;
}

/** Shared Kemenhut-branded Kepegawaian app bar and curved soft-blue canvas modeled on PortalDashboardScreen. */
export function KepegawaianShell({
  title,
  subtitle = "Kepegawaian • BKSDA Kaltim",
  onBackPress,
  onNavigatePortal,
  floatingHeader,
  children,
}: KepegawaianShellProps) {
  const { isDark, toggleTheme, colors, r } = useKepegawaianTheme();
  const nav = React.useContext(NavigationContext);
  const [isFocused, setIsFocused] = React.useState(() => (nav ? nav.isFocused() : true));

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

  return (
    <View
      testID="kepegawaian-surface"
      style={[
        styles.container,
        { backgroundColor: hasFloatingHeader ? colors.bgDark : KEPEGAWAIAN_BLUE_BACKING },
      ]}
    >
      {isFocused && <StatusBar style="light" />}
      <View
        testID="kepegawaian-header"
        style={[
          styles.header,
          {
            backgroundColor: KEPEGAWAIAN_BLUE_BACKING,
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
                testID="kepegawaian-back-btn"
                onPress={onBackPress}
                style={[styles.headerCircleBtn, styles.backControlBtn]}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityLabel="Kembali"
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
            <TouchableOpacity
              testID="kepegawaian-theme-btn"
              onPress={toggleTheme}
              style={styles.headerCircleBtn}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel={isDark ? "Aktifkan tema terang" : "Aktifkan tema gelap"}
              activeOpacity={0.75}
            >
              <Ionicons name={isDark ? "sunny-outline" : "moon-outline"} size={r.size.iconMd} color="#e2e8f0" />
            </TouchableOpacity>

            {!onBackPress ? (
              <TouchableOpacity
                testID="kepegawaian-portal-btn"
                onPress={handleGoPortal}
                style={styles.headerCircleBtn}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityLabel="Kembali ke Portal Utama"
                activeOpacity={0.75}
              >
                <Ionicons name="apps" size={r.size.iconMd} color="#e2e8f0" />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </View>

      {floatingHeader ? (
        <View
          testID="kepegawaian-floating-header"
          style={[styles.floatingHeaderWrap, { maxWidth: r.size.maxContentWidth }]}
        >
          {floatingHeader}
        </View>
      ) : null}

      <View
        testID="kepegawaian-body"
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
    color: "#dbeafe",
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
