import React from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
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

/** Official Kepegawaian Soft Forest — Blue Bento Workspace tokens (DESIGN.md, WCAG AA verified). */
export const KEPEGAWAIAN_BLUE_BACKING = "#B4C7DF";
export const KEPEGAWAIAN_DARK_HEADER = "#263E59";
export const KEPEGAWAIAN_MODULE_PRIMARY = "#3D6599";
export const KEPEGAWAIAN_MODULE_HEADING = "#263D59";

export const KEPEGAWAIAN_FONT_FAMILY = Platform.select({
  web: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  default: undefined,
});

export interface KepegawaianThemePalette extends ThemeColors {
  heroSurface: string;
  activeSurface: string;
  headerText: string;
  headerSubText: string;
  headerControlBg: string;
  divider: string;
  modalSurface: string;
  cutiIconBg: string;
  cutiIconFg: string;
  cutiIconOnFg: string;
  fabBackdrop: string;
  fabHandle: string;
}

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

export interface KepegawaianCapabilityUser {
  id?: number | string | null;
  name?: string | null;
  username?: string | null;
  role?: string | null;
  is_active?: boolean | null;
  access_modules?: string[] | null;
  module_roles?: Record<string, string> | null;
  permissions?: string[] | null;
  employee?: {
    id: number | string;
    nip?: string | null;
    name?: string | null;
    nama_lengkap?: string | null;
    position?: string | null;
    jabatan?: string | null;
    department?: string | null;
    satuan_kerja?: string | null;
    is_active?: boolean | null;
    is_mmp?: boolean | null;
    jenis_pegawai?: string | null;
  } | null;
}

export interface LinkedEmployeeIdentity {
  id: string;
  name: string;
  nip: string;
  position: string;
  department: string;
  is_active: boolean;
}

export interface KepegawaianCapabilities {
  isSuperAdmin: boolean;
  isKepegawaianAdmin: boolean;
  hasEmployeeMapping: boolean;
  linkedEmployee: LinkedEmployeeIdentity | null;
  canCreateSuratTugas: boolean;
  canAssignMultipleSuratTugas: boolean;
  canRecordSi: boolean;
  canSelfSubmitLeave: boolean;
  canCreateEmployee: boolean;
}

function resolveModuleAdminStatus(
  user: KepegawaianCapabilityUser | null | undefined,
  module: "kepegawaian" | "surat_tugas"
): boolean {
  if (!user || user.is_active === false) return false;
  if (user.role === "super_admin" || user.role === "superadmin") return true;

  if (Array.isArray(user.access_modules)) {
    const allowedModules = module === "surat_tugas" ? ["surat_tugas", "kepegawaian"] : [module];
    if (!allowedModules.some((m) => user.access_modules!.includes(m))) {
      return false;
    }
  }

  const moduleRoles = user.module_roles;
  if (moduleRoles && typeof moduleRoles === "object" && !Array.isArray(moduleRoles)) {
    const aliases = module === "surat_tugas" ? ["surat_tugas", "kepegawaian", "surat-tugas"] : [module];
    for (const key of aliases) {
      const modRole = moduleRoles[key];
      if (modRole) {
        return ["admin", "super_admin", "superadmin"].includes(modRole);
      }
    }
    if (Object.values(moduleRoles).some((val) => typeof val === "string" && val.length > 0)) {
      return false;
    }
  }

  return user.role === "admin";
}

export function canWriteKepegawaian(
  user?: KepegawaianCapabilityUser | null
): boolean {
  return resolveModuleAdminStatus(user, "kepegawaian");
}

function normalizeLinkedEmployee(
  rawEmployee: KepegawaianCapabilityUser["employee"] | null | undefined
): LinkedEmployeeIdentity | null {
  if (!rawEmployee || rawEmployee.id === undefined || rawEmployee.id === null) {
    return null;
  }
  const name = String(rawEmployee.nama_lengkap || rawEmployee.name || "").trim();
  if (!name) return null;
  return {
    id: String(rawEmployee.id),
    name,
    nip: String(rawEmployee.nip || "").trim(),
    position: String(rawEmployee.jabatan || rawEmployee.position || "").trim(),
    department: String(rawEmployee.satuan_kerja || rawEmployee.department || "").trim(),
    is_active: rawEmployee.is_active !== false,
  };
}

export function resolveKepegawaianCapabilities(
  user?: KepegawaianCapabilityUser | null,
  employeeOverride?: KepegawaianCapabilityUser["employee"] | null
): KepegawaianCapabilities {
  const rawLinked = employeeOverride ?? user?.employee ?? null;
  const linkedEmployee = normalizeLinkedEmployee(rawLinked);
  const isActiveAccount = Boolean(user) && user?.is_active !== false;
  const isSuperAdmin = Boolean(user) && (user?.role === "super_admin" || user?.role === "superadmin");

  const accessModules = Array.isArray(user?.access_modules) ? user!.access_modules : null;
  const hasKpgModule = isSuperAdmin || !accessModules || accessModules.includes("kepegawaian");
  const hasStOrKpgModule =
    isSuperAdmin ||
    !accessModules ||
    accessModules.includes("kepegawaian") ||
    accessModules.includes("surat_tugas");

  const isKepegawaianAdmin = resolveModuleAdminStatus(user, "kepegawaian");
  const isSuratTugasAdmin = resolveModuleAdminStatus(user, "surat_tugas");

  const perms = Array.isArray(user?.permissions) ? user!.permissions : [];
  const hasDelegatedStApprove = isActiveAccount && hasStOrKpgModule && perms.includes("surat_tugas.approve");
  const hasExplicitStCreate =
    isActiveAccount &&
    hasStOrKpgModule &&
    (perms.includes("surat_tugas.create") || perms.includes("create-assignments"));

  const isExplicitViewer = user?.module_roles?.kepegawaian === "viewer";
  const isReadOnlyPermsOnly =
    !isSuperAdmin &&
    !isKepegawaianAdmin &&
    !isSuratTugasAdmin &&
    !hasDelegatedStApprove &&
    !hasExplicitStCreate &&
    perms.length > 0 &&
    perms.every((p) => p.endsWith(".view"));

  const isLinkedEmployeeMmp = Boolean(rawLinked) && resolveEmployeeCategory(rawLinked) === "MMP";
  const isLinkedEmployeeInactive = Boolean(rawLinked) && rawLinked?.is_active === false;

  const canAssignMultipleSuratTugas =
    isActiveAccount && (isSuperAdmin || isKepegawaianAdmin || isSuratTugasAdmin || hasDelegatedStApprove);

  const canCreateSuratTugas =
    isActiveAccount &&
    hasStOrKpgModule &&
    (isSuperAdmin ||
      isKepegawaianAdmin ||
      isSuratTugasAdmin ||
      hasDelegatedStApprove ||
      hasExplicitStCreate ||
      (!isExplicitViewer && !isReadOnlyPermsOnly && !isLinkedEmployeeInactive));

  const canSelfSubmitLeave =
    isActiveAccount &&
    hasKpgModule &&
    !isKepegawaianAdmin &&
    !isExplicitViewer &&
    !isReadOnlyPermsOnly &&
    !isLinkedEmployeeMmp &&
    !isLinkedEmployeeInactive;

  return {
    isSuperAdmin,
    isKepegawaianAdmin,
    hasEmployeeMapping: Boolean(linkedEmployee),
    linkedEmployee,
    canCreateSuratTugas,
    canAssignMultipleSuratTugas,
    canRecordSi: isKepegawaianAdmin,
    canSelfSubmitLeave,
    canCreateEmployee: isKepegawaianAdmin,
  };
}

const KEPEGAWAIAN_SURFACES: Record<"light" | "dark", Partial<KepegawaianThemePalette>> = {
  light: {
    headerBg: KEPEGAWAIAN_BLUE_BACKING,
    headerBorder: "#D8E1EC",
    heroSurface: "#E8EEF7",
    bgDark: "#EDF2F7",
    cardBg: "#FFFFFF",
    bgSurface: "#FFFFFF",
    surfaceRaised: "#FFFFFF",
    surfaceMuted: "#E8EEF7",
    modalSurface: "#FFFFFF",
    activeSurface: "#DFE8F4",
    textDark: "#202923",
    textSecondary: "#536477",
    textMuted: "#536477",
    headerText: "#263D59",
    headerSubText: "#314863",
    headerControlBg: "#FFFFFF",
    glassBorder: "#D8E1EC",
    divider: "#E5EAF0",
    borderControl: "#8EA4BD",
    emeraldPrimary: KEPEGAWAIAN_MODULE_PRIMARY,
    accentSolid: KEPEGAWAIAN_MODULE_PRIMARY,
    accentHover: "#304F78",
    accentFg: KEPEGAWAIAN_MODULE_PRIMARY,
    accentOnSolid: "#FFFFFF",
    accentSoft: "#E8EEF7",
    accentSoftBorder: "#D8E1EC",
    successBg: "#E8F3EA",
    successFg: "#287A50",
    successBorder: "#C5E2CE",
    warningBg: "#FCF4E3",
    warningFg: "#8C5810",
    warningBorder: "#EED7AB",
    dangerSolid: "#B83E49",
    dangerBg: "#FBEEEF",
    dangerFg: "#B83E49",
    dangerBorder: "#ECC2C6",
    infoBg: "#EDF3FB",
    infoFg: "#315E9A",
    infoBorder: "#CADBF0",
    neutralBg: "#E8EEF7",
    neutralFg: "#536477",
    neutralBorder: "#D8E1EC",
    cutiIconBg: "#F3ECDF",
    cutiIconFg: "#926B35",
    cutiIconOnFg: "#FFFFFF",
    fabBackdrop: "rgba(20, 30, 42, 0.42)",
    fabHandle: "#C6D1DE",
  },
  dark: {
    headerBg: KEPEGAWAIAN_DARK_HEADER,
    headerBorder: "#35465A",
    heroSurface: "#354A63",
    bgDark: "#141E2A",
    cardBg: "#202D3C",
    bgSurface: "#202D3C",
    surfaceRaised: "#263547",
    surfaceMuted: "#293C52",
    modalSurface: "#202D3C",
    activeSurface: "#293C52",
    textDark: "#E2EBF6",
    textSecondary: "#ACBCCD",
    textMuted: "#ACBCCD",
    headerText: "#E2EBF6",
    headerSubText: "#ACBCCD",
    headerControlBg: "#202D3C",
    glassBorder: "#35465A",
    divider: "#35465A",
    borderControl: "#4B6178",
    emeraldPrimary: "#A3BDE3",
    accentSolid: "#A3BDE3",
    accentHover: "#BACFE9",
    accentFg: "#A3BDE3",
    accentOnSolid: "#1C3049",
    accentSoft: "#293C52",
    accentSoftBorder: "#35465A",
    successBg: "#284636",
    successFg: "#9AD6AF",
    successBorder: "#39614B",
    warningBg: "#443A29",
    warningFg: "#D7B67F",
    warningBorder: "#5E4F37",
    dangerSolid: "#F3A7AD",
    dangerBg: "#422D31",
    dangerFg: "#F3A7AD",
    dangerBorder: "#634148",
    infoBg: "#293C52",
    infoFg: "#A3BDE3",
    infoBorder: "#3F5874",
    neutralBg: "#293C52",
    neutralFg: "#ACBCCD",
    neutralBorder: "#35465A",
    cutiIconBg: "#443A29",
    cutiIconFg: "#D7B67F",
    cutiIconOnFg: "#382A15",
    fabBackdrop: "rgba(8, 13, 20, 0.62)",
    fabHandle: "#465B73",
  },
};

export function useKepegawaianTheme() {
  const { isDark, toggleTheme, colors: themeColors } = useTheme();
  const r = usePortalResponsive();
  const insets = React.useContext(SafeAreaInsetsContext) ?? { top: 0, bottom: 0, left: 0, right: 0 };
  const colors = React.useMemo<KepegawaianThemePalette>(
    () => ({
      ...themeColors,
      ...(KEPEGAWAIAN_SURFACES[isDark ? "dark" : "light"] as KepegawaianThemePalette),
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
  heroContent?: React.ReactNode;
  headerActions?: React.ReactNode;
  floatingHeader?: React.ReactNode;
  seamlessHeader?: boolean;
  children: React.ReactNode;
}

/** Shared Soft Forest — Blue Bento Workspace header (#B4C7DF / #263E59) and 28px rounded canvas (#EDF2F7 / #141E2A). */
export function KepegawaianShell({
  title = "Kepegawaian",
  subtitle,
  onBackPress,
  onNavigatePortal,
  heroContent,
  headerActions,
  floatingHeader,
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

  const S = r.space;
  const topPadding = Platform.OS === "web" ? S.x3 : Math.max(S.x4, insets.top + 8);
  const hasExtendedHeader = Boolean(heroContent || floatingHeader);

  return (
    <View
      testID="kepegawaian-surface"
      style={[
        styles.container,
        { backgroundColor: colors.headerBg },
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
            paddingBottom: hasExtendedHeader ? 16 : 14,
          },
        ]}
      >
        <View style={[styles.headerInner, { maxWidth: r.size.maxContentWidth }]}>
          <View style={styles.headerTopRow}>
            <View style={styles.headerLeft}>
              {onBackPress ? (
                <TouchableOpacity
                  testID="kepegawaian-back-btn"
                  onPress={onBackPress}
                  style={styles.headerCircleHit}
                  accessibilityRole="button"
                  accessibilityLabel="Kembali"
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
                    { color: colors.headerText, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                  ]}
                >
                  {title}
                </Text>
                {subtitle ? (
                  <Text
                    style={[
                      styles.pageSub,
                      { color: colors.headerSubText, fontFamily: KEPEGAWAIAN_FONT_FAMILY },
                    ]}
                  >
                    {subtitle}
                  </Text>
                ) : null}
              </View>
            </View>

            <View style={styles.headerRight}>
              {headerActions}

              <TouchableOpacity
                testID="kepegawaian-theme-btn"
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
                  testID="kepegawaian-portal-btn"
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
            <View testID="kepegawaian-floating-header" style={styles.heroSlot}>
              {floatingHeader}
            </View>
          ) : null}
        </View>
      </View>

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
