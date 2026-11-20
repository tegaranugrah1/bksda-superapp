import React from "react";
import { View, Text, TouchableOpacity, Image, Platform, StyleSheet } from "react-native";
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
    bgDark: "#0b1322",
    cardBg: "#131f35",
    bgSurface: "#131f35",
    surfaceRaised: "#1a2947",
    surfaceMuted: "#172554",
    glassBorder: "#1e40af",
    borderControl: "#64748b",
    headerBg: KEPEGAWAIAN_BLUE_BACKING,
    headerBorder: "#1d4ed8",
    emeraldPrimary: "#60a5fa",
    accentSolid: "#60a5fa",
    accentHover: "#93c5fd",
    accentFg: "#93c5fd",
    accentOnSolid: "#0f172a",
    accentSoft: "#172554",
    accentSoftBorder: "#1e40af",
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

interface KepegawaianShellProps {
  title?: string;
  subtitle?: string;
  onBackPress?: () => void;
  onNavigatePortal?: () => void;
  children: React.ReactNode;
}

/** Shared Kemenhut-branded Kepegawaian app bar and curved soft-blue canvas modeled on PortalDashboardScreen. */
export function KepegawaianShell({
  title,
  subtitle = "Kepegawaian • BKSDA Kaltim",
  onBackPress,
  onNavigatePortal,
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

  return (
    <View testID="kepegawaian-surface" style={[styles.container, { backgroundColor: KEPEGAWAIAN_BLUE_BACKING }]}>
      {isFocused && <StatusBar style="light" />}
      <View
        testID="kepegawaian-header"
        style={[
          styles.header,
          {
            backgroundColor: KEPEGAWAIAN_BLUE_BACKING,
            paddingTop: Platform.OS === "web" ? S.x3 : S.x12,
            paddingBottom: S.x3,
          },
        ]}
      >
        <View style={[styles.headerInner, { maxWidth: r.size.maxContentWidth, gap: 6 }]}>
          <View style={styles.headerLeft}>
            {onBackPress ? (
              <TouchableOpacity
                testID="kepegawaian-back-btn"
                onPress={onBackPress}
                style={[styles.headerCircleBtn, styles.backControlBtn]}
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
                {onBackPress && title ? title : "Kementerian Kehutanan"}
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
              accessibilityRole="button"
              accessibilityLabel={isDark ? "Aktifkan tema terang" : "Aktifkan tema gelap"}
              activeOpacity={0.75}
            >
              <Ionicons name={isDark ? "sunny" : "moon-outline"} size={r.size.iconMd} color="#ffffff" />
            </TouchableOpacity>

            {!onBackPress ? (
              <TouchableOpacity
                testID="kepegawaian-portal-btn"
                onPress={handleGoPortal}
                style={styles.headerCircleBtn}
                accessibilityRole="button"
                accessibilityLabel="Kembali ke Portal Utama"
                activeOpacity={0.75}
              >
                <Ionicons name="apps-outline" size={r.size.iconMd} color="#ffffff" />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </View>

      <View
        testID="kepegawaian-body"
        style={[
          styles.bodySheet,
          {
            backgroundColor: colors.bgDark,
            borderTopLeftRadius: R.card + S.x2,
            borderTopRightRadius: R.card + S.x2,
            marginTop: Platform.OS === "web" ? -1 : 0,
            paddingTop: Platform.OS === "web" ? 1 : 0,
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
    paddingHorizontal: 12,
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
    gap: 8,
  },
  logoBadge: {
    backgroundColor: "#ffffff",
    padding: 4,
  },
  logoImage: {
    width: 40,
    height: 40,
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
    gap: 6,
  },
  headerCircleBtn: {
    width: 48,
    height: 48,
    borderRadius: 9999,
    borderWidth: 1,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderColor: "rgba(255,255,255,0.24)",
    alignItems: "center",
    justifyContent: "center",
  },
  backControlBtn: {
    width: 44,
    height: 44,
  },
  bodySheet: {
    flex: 1,
    minHeight: 0,
    overflow: "hidden",
  },
});
