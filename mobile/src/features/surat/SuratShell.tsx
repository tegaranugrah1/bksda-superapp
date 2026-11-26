import React from "react";
import {
  Platform,
  RefreshControl,
  ScrollView,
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

export const SuratTransitionView = KepegawaianTransitionView;
export type SuratMotionVariant = KepegawaianMotionVariant;
export const SURAT_FONT_FAMILY = KEPEGAWAIAN_FONT_FAMILY;

/** Soft Forest — Refined Teal Workspace header token (Persuratan Mobile). */
export const SURAT_TEAL_HEADER = "#ABCBD0";

export interface SuratThemeColors extends ThemeColors {
  heroSurface: string;
  heroDivider: string;
  heroSecondaryText: string;
  heroSuccessFg: string;
  headingText: string;
  headerText: string;
  headerSubText: string;
  headerControlBg: string;
  activeSurface: string;
  softAccent: string;
  divider: string;
  modalSurface: string;
  overlayBg: string;
  fabBackdrop: string;
  fabHandle: string;
  masukSurface: string;
  masukIconBg: string;
  masukIconFg: string;
  masukBorder: string;
  keluarSurface: string;
  keluarIconBg: string;
  keluarIconFg: string;
  keluarBorder: string;
  naskahSurface: string;
  naskahIconBg: string;
  naskahIconFg: string;
  naskahBorder: string;
}

/**
 * Centralized Soft Forest — Refined Teal (Light) & Deep Teal (Dark) tokens for Persuratan Mobile.
 * Small-text foreground pairs adjusted minimally where needed to preserve >= 4.5:1 WCAG AA contrast.
 */
export const SURAT_SURFACES: Record<"light" | "dark", SuratThemeColors> = {
  light: {
    headerBg: "#ABCBD0",
    headerBorder: "#D4E2E5",
    heroSurface: "#E4EEF0",
    heroDivider: "#CBDDE0",
    heroSecondaryText: "#526D74", // 4.68:1 AA on #E4EEF0
    heroSuccessFg: "#25724A", // Adjusted slightly from #287A50 (4.46:1) for 4.95:1 AA on #E4EEF0
    bgDark: "#EDF3F4",
    bgSurface: "#FFFFFF",
    cardBg: "#FFFFFF",
    surfaceRaised: "#FFFFFF",
    surfaceMuted: "#E4EEF0",
    modalSurface: "#FFFFFF",
    activeSurface: "#E4EEF0",
    softAccent: "#E4EEF0",
    accentSoft: "#E4EEF0",
    accentSoftBorder: "#CBDDE0",
    emeraldPrimary: "#326F78",
    accentSolid: "#326F78",
    accentHover: "#285760",
    accentFg: "#326F78",
    accentOnSolid: "#FFFFFF",
    headingText: "#244B54",
    headerText: "#244B54",
    headerSubText: "#314F56", // Adjusted from #526D74 (3.21:1) for 5.11:1 AA on #ABCBD0
    headerControlBg: "#FFFFFF",
    textDark: "#202923",
    textSecondary: "#526D74",
    textMuted: "#526D74",
    glassBorder: "#D4E2E5",
    divider: "#D4E2E5",
    borderControl: "#8AA5AC",
    overlayBg: "rgba(20, 31, 36, 0.45)",
    fabBackdrop: "rgba(20, 31, 36, 0.42)",
    fabHandle: "#B8CDD1",
    successBg: "#E8F3EA",
    successFg: "#287A50",
    successBorder: "#C5E2CE",
    warningBg: "#FCF4E3",
    warningFg: "#8C5810", // Adjusted from #A46B19 for 5.45:1 AA on #FCF4E3 and 5.06:1 AA on #E4EEF0
    warningBorder: "#EED7AB",
    dangerSolid: "#B83E49",
    dangerBg: "#FBEEEF",
    dangerFg: "#B83E49",
    dangerBorder: "#ECC2C6",
    infoBg: "#EDF3FB",
    infoFg: "#315E9A",
    infoBorder: "#C8DCF2",
    neutralBg: "#E8EDF2",
    neutralFg: "#536779",
    neutralBorder: "#D4E2E5",
    masukSurface: "#E4EEF0",
    masukIconBg: "#326F78",
    masukIconFg: "#FFFFFF",
    masukBorder: "#CBDDE0",
    keluarSurface: "#EDF3FB",
    keluarIconBg: "#315E9A",
    keluarIconFg: "#FFFFFF",
    keluarBorder: "#C8DCF2",
    naskahSurface: "#F3ECDF",
    naskahIconBg: "#8C5810",
    naskahIconFg: "#FFFFFF",
    naskahBorder: "#E6D8C0",
  },
  dark: {
    headerBg: "#23434B",
    headerBorder: "#354A52",
    heroSurface: "#304E57",
    heroDivider: "#4B6870",
    heroSecondaryText: "#AABFC5", // 4.66:1 AA on #304E57
    heroSuccessFg: "#9AD6AF", // 5.36:1 AA on #304E57
    bgDark: "#141F24",
    bgSurface: "#202E35",
    cardBg: "#202E35",
    surfaceRaised: "#263840",
    surfaceMuted: "#293F47",
    modalSurface: "#202E35",
    activeSurface: "#293F47",
    softAccent: "#293F47",
    accentSoft: "#293F47",
    accentSoftBorder: "#3E5B65",
    emeraldPrimary: "#9CCBD2",
    accentSolid: "#9CCBD2",
    accentHover: "#B2D8DE",
    accentFg: "#9CCBD2",
    accentOnSolid: "#193D45",
    headingText: "#E0EDF0",
    headerText: "#E0EDF0",
    headerSubText: "#AABFC5", // 5.55:1 AA on #23434B
    headerControlBg: "#202E35",
    textDark: "#E0EDF0",
    textSecondary: "#AABFC5",
    textMuted: "#AABFC5",
    glassBorder: "#354A52",
    divider: "#354A52",
    borderControl: "#4B6870",
    overlayBg: "rgba(8, 14, 17, 0.65)",
    fabBackdrop: "rgba(8, 14, 17, 0.62)",
    fabHandle: "#4B6870",
    successBg: "#284636",
    successFg: "#9AD6AF",
    successBorder: "#3A634C",
    warningBg: "#443A29",
    warningFg: "#D7B67F",
    warningBorder: "#5E5038",
    dangerSolid: "#F3A7AD",
    dangerBg: "#422D31",
    dangerFg: "#F3A7AD",
    dangerBorder: "#634147",
    infoBg: "#293C52",
    infoFg: "#A3BDE3",
    infoBorder: "#3C5573",
    neutralBg: "#2C3B44",
    neutralFg: "#AABFC5",
    neutralBorder: "#41545E",
    masukSurface: "#293F47",
    masukIconBg: "#9CCBD2",
    masukIconFg: "#193D45",
    masukBorder: "#3E5B65",
    keluarSurface: "#293C52",
    keluarIconBg: "#A3BDE3",
    keluarIconFg: "#1C3049",
    keluarBorder: "#3C5573",
    naskahSurface: "#443A29",
    naskahIconBg: "#D7B67F",
    naskahIconFg: "#382A15",
    naskahBorder: "#5E5038",
  },
};

export interface SuratPermissionUser {
  role?: string | null;
  is_active?: boolean | null;
  access_modules?: string[] | null;
  module_roles?: Record<string, string> | null;
  permissions?: string[] | null;
}

export interface SuratCapabilities {
  isSuratAdmin: boolean;
  canViewSuratMasuk: boolean;
  canCreateSuratMasuk: boolean;
  canUpdateSuratMasuk: boolean;
  canDeleteSuratMasuk: boolean;
  canCreateSuratKeluar: boolean;
  canUpdateSuratKeluar: boolean;
  canDeleteSuratKeluar: boolean;
  canCreateNaskahDinas: boolean;
  canViewTemplates: boolean;
  canViewRekapitulasi: boolean;
}

/**
 * Resolves Persuratan permissions matching backend `backend/app/Modules/Surat/Routes/api.php`:
 * - `/surat-masuk/*` requires `role:admin,super_admin` (`isModuleAdmin("surat")`) + `surat.view`/`surat.create`/`surat.update`/`surat.delete`
 * - `/surat/surat-keluar` & `/surat/templates` require `surat.view` for read and `surat.create`/`surat.update`/`surat.delete` for write
 * Fails closed for inactive users and explicit permission lists.
 */
export function resolveSuratCapabilities(perms: {
  isSuperAdmin?: () => boolean;
  isAdmin?: () => boolean;
  isModuleAdmin?: (module: string) => boolean;
  can?: (permission: string) => boolean;
  user?: SuratPermissionUser | null;
}): SuratCapabilities {
  const u = perms?.user;
  const isActive = u?.is_active !== false;
  if (!isActive) {
    return {
      isSuratAdmin: false,
      canViewSuratMasuk: false,
      canCreateSuratMasuk: false,
      canUpdateSuratMasuk: false,
      canDeleteSuratMasuk: false,
      canCreateSuratKeluar: false,
      canUpdateSuratKeluar: false,
      canDeleteSuratKeluar: false,
      canCreateNaskahDinas: false,
      canViewTemplates: false,
      canViewRekapitulasi: false,
    };
  }

  const isSuper = Boolean(
    perms?.isSuperAdmin?.() || u?.role === "superadmin" || u?.role === "super_admin"
  );
  const isSuratAdmin =
    isSuper ||
    (typeof perms?.isModuleAdmin === "function"
      ? perms.isModuleAdmin("surat")
      : u?.module_roles && typeof u.module_roles === "object" && "surat" in u.module_roles
      ? u.module_roles.surat === "admin"
      : Boolean(perms?.isAdmin?.() || u?.role === "admin"));

  const hasPermsList = Array.isArray(u?.permissions);
  const hasViewerModuleRole = u?.module_roles?.surat === "viewer";

  const checkPerm = (perm: string, fallback: boolean): boolean =>
    isSuper ||
    Boolean(perms?.can?.(perm)) ||
    (hasPermsList ? u!.permissions!.includes(perm) : fallback);

  const canViewSurat = checkPerm("surat.view", true);
  const canCreateSurat = checkPerm("surat.create", isSuratAdmin || !hasViewerModuleRole);
  const canUpdateSurat = checkPerm("surat.update", isSuratAdmin && !hasViewerModuleRole);
  const canDeleteSurat = checkPerm("surat.delete", isSuratAdmin && !hasViewerModuleRole);
  const canUpdateSuratKeluar = checkPerm("surat.update", isSuratAdmin || !hasViewerModuleRole);
  const canDeleteSuratKeluar = checkPerm("surat.delete", isSuratAdmin || !hasViewerModuleRole);

  return {
    isSuratAdmin,
    canViewSuratMasuk: isSuratAdmin && canViewSurat,
    canCreateSuratMasuk: isSuratAdmin && canCreateSurat,
    canUpdateSuratMasuk: isSuratAdmin && canUpdateSurat,
    canDeleteSuratMasuk: isSuratAdmin && canDeleteSurat,
    canCreateSuratKeluar: canCreateSurat,
    canUpdateSuratKeluar,
    canDeleteSuratKeluar,
    canCreateNaskahDinas: canCreateSurat,
    canViewTemplates: canViewSurat,
    canViewRekapitulasi: canViewSurat,
  };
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

const useThemeSafe: () =>
  | {
      isDark?: boolean;
      toggleTheme?: () => void;
      colors?: ThemeColors;
    }
  | undefined =
  typeof ThemeContextModule.useTheme === "function" ? ThemeContextModule.useTheme : () => undefined;

const usePortalResponsiveSafe: () => ResponsivePortalMetrics =
  typeof ThemeContextModule.usePortalResponsive === "function"
    ? ThemeContextModule.usePortalResponsive
    : () => FALLBACK_PORTAL_METRICS;

export function useSuratTheme() {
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

  const colors = React.useMemo<SuratThemeColors>(
    () => SURAT_SURFACES[isDark ? "dark" : "light"],
    [isDark]
  );

  const tokens = ThemeContextModule.PORTAL_5_TOKENS;
  const shadowXs =
    typeof tokens?.shadow?.xs === "function"
      ? tokens.shadow.xs(isDark)
      : {
          shadowColor: "#141F24",
          shadowOffset: { width: 0, height: 1 },
          shadowOpacity: 0.04,
          shadowRadius: 2,
          elevation: 1,
        };
  const shadowLg =
    typeof tokens?.shadow?.lg === "function"
      ? tokens.shadow.lg(isDark)
      : {
          shadowColor: "#141F24",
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

interface SuratShellProps {
  title?: string;
  subtitle?: string;
  scrollableHeroContent?: React.ReactNode;
  refreshControl?: React.ReactElement<React.ComponentProps<typeof RefreshControl>>;
  onBackPress?: () => void;
  backAccessibilityLabel?: string;
  onNavigatePortal?: () => void;
  headerActions?: React.ReactNode;
  floatingHeader?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Shared Soft Forest — Refined/Deep Teal shell for Persuratan Mobile.
 * Matches KepegawaianShell's Compact Contextual Header sizing and supports Sticky Contextual Header
 * with a scrollable Hero Card via `scrollableHeroContent`.
 */
export function SuratShell({
  title = "Persuratan",
  subtitle = "Agenda surat & tata naskah dinas",
  scrollableHeroContent,
  refreshControl,
  onBackPress,
  backAccessibilityLabel = "Kembali",
  onNavigatePortal,
  headerActions,
  floatingHeader,
  children,
}: SuratShellProps) {
  const { isDark, toggleTheme, colors, r, insets } = useSuratTheme();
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
    if (!document.getElementById("surat-jakarta-font")) {
      const link = document.createElement("link");
      link.id = "surat-jakarta-font";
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
  const isScrollableHeroLayout = Boolean(scrollableHeroContent);

  return (
    <View
      testID="surat-surface"
      style={[
        styles.container,
        { backgroundColor: colors.headerBg },
      ]}
    >
      {isFocused && <StatusBar style={isDark ? "light" : "dark"} />}

      <View
        testID="surat-header"
        style={[
          styles.header,
          {
            backgroundColor: colors.headerBg,
            paddingTop: topPadding,
            paddingBottom: isScrollableHeroLayout ? 12 : floatingHeader ? 16 : 14,
          },
        ]}
      >
        <View style={[styles.headerInner, { maxWidth: r.size.maxContentWidth }]}>
          <View style={styles.headerTopRow}>
            <View style={styles.headerLeft}>
              {onBackPress ? (
                <TouchableOpacity
                  testID="surat-back-btn"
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
                    { color: colors.headerText, fontFamily: SURAT_FONT_FAMILY },
                  ]}
                >
                  {title}
                </Text>
                {subtitle ? (
                  <Text
                    style={[
                      styles.pageSub,
                      { color: colors.headerSubText, fontFamily: SURAT_FONT_FAMILY },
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
                testID="surat-theme-btn"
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
                  testID="surat-portal-btn"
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

          {floatingHeader ? (
            <View testID="surat-floating-header" style={styles.heroSlot}>
              {floatingHeader}
            </View>
          ) : null}
        </View>
      </View>

      {isScrollableHeroLayout ? (
        <ScrollView
          testID="surat-dashboard-scroll"
          style={[styles.primaryScroll, { backgroundColor: colors.headerBg }]}
          contentContainerStyle={styles.primaryScrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={refreshControl}
        >
          <View style={styles.scrollableHeroOuter}>
            <View style={[styles.headerInner, { maxWidth: r.size.maxContentWidth }]}>
              {scrollableHeroContent}
            </View>
          </View>
          <View
            testID="surat-body"
            style={[
              styles.scrollableBodySheet,
              { backgroundColor: colors.bgDark },
            ]}
          >
            {children}
          </View>
        </ScrollView>
      ) : (
        <View
          testID="surat-body"
          style={[
            styles.bodySheet,
            { backgroundColor: colors.bgDark },
          ]}
        >
          {children}
        </View>
      )}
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
  primaryScroll: {
    flex: 1,
  },
  primaryScrollContent: {
    flexGrow: 1,
  },
  scrollableHeroOuter: {
    paddingHorizontal: 16,
    paddingTop: 2,
    paddingBottom: 16,
  },
  scrollableBodySheet: {
    flexGrow: 1,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: "hidden",
  },
  bodySheet: {
    flex: 1,
    minHeight: 0,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: "hidden",
  },
});
