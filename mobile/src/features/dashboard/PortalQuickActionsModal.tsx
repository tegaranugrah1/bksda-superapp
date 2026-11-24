import React from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { PORTAL_FAB_ACTION_TOKENS } from "./portalHelpers";
import type { PortalLoadStatus } from "./usePortalData";
import type { PortalModalViewProps } from "./portalViewTypes";

interface PortalQuickActionsModalProps extends PortalModalViewProps {
  isDark: boolean;
  fabModalVisible: boolean;
  setFabModalVisible: (value: boolean) => void;
  setCutiModalVisible: (value: boolean) => void;
  resolvedSisaCuti: number | null;
  leaveBalanceStatus?: PortalLoadStatus;
  canSubmitAssignment?: boolean;
  canSubmitLeave?: boolean;
  fabReturnFocusRef?: React.RefObject<any>;
  onNavigateToModule?: (moduleKey: string) => void;
}

function getInitialReduceMotion(): boolean {
  if (
    Platform.OS === "web" &&
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function"
  ) {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  return false;
}

export function PortalQuickActionsModal({
  isDark,
  styles,
  colors,
  fabModalVisible,
  setFabModalVisible,
  setCutiModalVisible,
  resolvedSisaCuti,
  leaveBalanceStatus = "ready",
  canSubmitAssignment,
  canSubmitLeave,
  fabReturnFocusRef,
  onNavigateToModule,
}: PortalQuickActionsModalProps) {
  const insets = React.useContext(SafeAreaInsetsContext) ?? { top: 0, bottom: 0, left: 0, right: 0 };
  const fabTokens = PORTAL_FAB_ACTION_TOKENS[isDark ? "dark" : "light"];
  const showAssignment = canSubmitAssignment ?? Boolean(onNavigateToModule);
  const showLeave = canSubmitLeave ?? true;

  const [reduceMotion, setReduceMotion] = React.useState(getInitialReduceMotion);
  const [exiting, setExiting] = React.useState(false);
  const rendered = fabModalVisible || exiting;

  const [backdropOpacity] = React.useState(() => new Animated.Value(0));
  const [sheetTranslateY] = React.useState(() => new Animated.Value(320));
  const mountedRef = React.useRef(true);
  const closingRef = React.useRef(false);
  const actionLockRef = React.useRef(false);
  const previousFocusRef = React.useRef<HTMLElement | null>(null);
  const closeBtnRef = React.useRef<any>(null);
  const dragStartRef = React.useRef<{ x: number; y: number } | null>(null);

  React.useEffect(() => {
    mountedRef.current = true;
    void AccessibilityInfo.isReduceMotionEnabled?.()
      .then((enabled) => {
        if (mountedRef.current) setReduceMotion(Boolean(enabled));
      })
      .catch(() => {});

    const sub = AccessibilityInfo.addEventListener?.("reduceMotionChanged", (enabled) => {
      if (mountedRef.current) setReduceMotion(Boolean(enabled));
    });

    let mediaQuery: MediaQueryList | null = null;
    const onMediaChange = (e: MediaQueryListEvent) => {
      if (mountedRef.current) setReduceMotion(e.matches);
    };
    if (
      Platform.OS === "web" &&
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function"
    ) {
      mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
      mediaQuery.addEventListener?.("change", onMediaChange);
    }

    return () => {
      mountedRef.current = false;
      sub?.remove?.();
      mediaQuery?.removeEventListener?.("change", onMediaChange);
      backdropOpacity.stopAnimation();
      sheetTranslateY.stopAnimation();
    };
  }, [backdropOpacity, sheetTranslateY]);

  const completeClose = React.useCallback(
    (queuedAction: "spt" | "cuti" | null, restoreFocus: boolean) => {
      if (!mountedRef.current) return;
      closingRef.current = false;
      setExiting(false);

      if (queuedAction === "spt") {
        if (Platform.OS === "web" && typeof document !== "undefined") {
          (document.activeElement as HTMLElement | null)?.blur?.();
        }
        onNavigateToModule?.("buat-surat-tugas");
        return;
      }
      if (queuedAction === "cuti") {
        if (Platform.OS === "web" && typeof document !== "undefined") {
          (document.activeElement as HTMLElement | null)?.blur?.();
        }
        setCutiModalVisible(true);
        return;
      }

      if (Platform.OS === "web" && restoreFocus) {
        const target = fabReturnFocusRef?.current || previousFocusRef.current;
        previousFocusRef.current = null;
        if (typeof target?.focus === "function") {
          requestAnimationFrame(() => target.focus());
        }
      }
    },
    [fabReturnFocusRef, onNavigateToModule, setCutiModalVisible]
  );

  const requestClose = React.useCallback(
    (action: "spt" | "cuti" | null = null, restoreFocus = true) => {
      if (closingRef.current) return;
      closingRef.current = true;
      setExiting(true);
      setFabModalVisible(false);

      backdropOpacity.stopAnimation();
      sheetTranslateY.stopAnimation();
      if (reduceMotion) {
        backdropOpacity.setValue(0);
        sheetTranslateY.setValue(320);
        completeClose(action, restoreFocus);
      } else {
        Animated.parallel([
          Animated.timing(backdropOpacity, {
            toValue: 0,
            duration: 190,
            easing: Easing.in(Easing.cubic),
            useNativeDriver: Platform.OS !== "web",
          }),
          Animated.timing(sheetTranslateY, {
            toValue: 320,
            duration: 200,
            easing: Easing.in(Easing.cubic),
            useNativeDriver: Platform.OS !== "web",
          }),
        ]).start(({ finished }) => {
          if (finished !== false) completeClose(action, restoreFocus);
        });
      }
    },
    [backdropOpacity, completeClose, reduceMotion, setFabModalVisible, sheetTranslateY]
  );

  const snapSheetBack = React.useCallback(() => {
    if (reduceMotion) {
      sheetTranslateY.setValue(0);
      backdropOpacity.setValue(1);
    } else {
      Animated.parallel([
        Animated.timing(sheetTranslateY, {
          toValue: 0,
          duration: 160,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: Platform.OS !== "web",
        }),
        Animated.timing(backdropOpacity, {
          toValue: 1,
          duration: 160,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: Platform.OS !== "web",
        }),
      ]).start();
    }
  }, [backdropOpacity, reduceMotion, sheetTranslateY]);

  React.useEffect(() => {
    if (!fabModalVisible) return;
    closingRef.current = false;
    actionLockRef.current = false;
    if (Platform.OS === "web" && typeof document !== "undefined") {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
    }

    backdropOpacity.stopAnimation();
    sheetTranslateY.stopAnimation();
    if (reduceMotion) {
      backdropOpacity.setValue(1);
      sheetTranslateY.setValue(0);
    } else {
      backdropOpacity.setValue(0);
      sheetTranslateY.setValue(320);
      Animated.parallel([
        Animated.timing(backdropOpacity, {
          toValue: 1,
          duration: 220,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: Platform.OS !== "web",
        }),
        Animated.timing(sheetTranslateY, {
          toValue: 0,
          duration: 230,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: Platform.OS !== "web",
        }),
      ]).start();
    }
  }, [fabModalVisible, reduceMotion, backdropOpacity, sheetTranslateY]);

  React.useEffect(() => {
    if (!rendered || Platform.OS !== "web" || typeof document === "undefined") return;

    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    const focusTimer = requestAnimationFrame(() => {
      closeBtnRef.current?.focus?.();
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        requestClose();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = document.querySelector('[data-testid="portal-fab-sheet"]');
      if (!dialog) return;
      const focusables = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [role="button"]:not([aria-disabled="true"]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.offsetParent !== null);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (
        event.shiftKey &&
        (document.activeElement === first || !dialog.contains(document.activeElement))
      ) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(focusTimer);
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, [rendered, requestClose]);

  if (!rendered) return null;

  const quotaDisplay =
    leaveBalanceStatus === "loading"
      ? "Memuat saldo..."
      : leaveBalanceStatus === "error"
      ? "Gagal memuat saldo"
      : resolvedSisaCuti != null
      ? `${resolvedSisaCuti} Hari Kerja`
      : "Belum tersedia";

  const sheetWebDialogProps: any =
    Platform.OS === "web"
      ? {
          role: "dialog",
          "aria-modal": true,
          "aria-labelledby": "portal-fab-sheet-title",
          "aria-describedby": "portal-fab-sheet-desc",
        }
      : {};

  return (
    <Modal
      visible={rendered}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={() => requestClose()}
    >
      <View style={styles.sfFabSheetOverlay} accessibilityViewIsModal>
        <Animated.View
          style={[
            styles.sfFabSheetBackdrop,
            { backgroundColor: fabTokens.backdrop, opacity: backdropOpacity },
          ]}
        >
          <Pressable
            testID="portal-fab-backdrop"
            style={styles.sfFabSheetBackdrop}
            accessible={false}
            onPress={() => requestClose()}
          />
        </Animated.View>

        <Animated.View
          testID="portal-fab-sheet"
          accessibilityViewIsModal
          {...sheetWebDialogProps}
          style={[
            styles.sfFabSheetContainer,
            {
              backgroundColor: colors.cardBg,
              paddingBottom: Math.max(20, insets.bottom + 16),
              transform: [{ translateY: sheetTranslateY }],
            },
          ]}
        >
          <View
            onStartShouldSetResponder={() => false}
            onMoveShouldSetResponder={(e) => {
              const { pageX, pageY } = e.nativeEvent;
              if (!dragStartRef.current) {
                dragStartRef.current = { x: pageX, y: pageY };
                return false;
              }
              const dy = pageY - dragStartRef.current.y;
              const dx = Math.abs(pageX - dragStartRef.current.x);
              return dy > 6 && dy > dx * 1.2;
            }}
            onResponderGrant={(e) => {
              dragStartRef.current = {
                x: e.nativeEvent.pageX,
                y: e.nativeEvent.pageY,
              };
            }}
            onResponderMove={(e) => {
              const dy = e.nativeEvent.pageY - (dragStartRef.current?.y ?? e.nativeEvent.pageY);
              if (dy > 0) {
                sheetTranslateY.setValue(dy);
                backdropOpacity.setValue(Math.max(0.15, 1 - dy / 300));
              }
            }}
            onResponderRelease={(e) => {
              const dy = e.nativeEvent.pageY - (dragStartRef.current?.y ?? e.nativeEvent.pageY);
              dragStartRef.current = null;
              if (dy > 64) {
                requestClose();
              } else {
                snapSheetBack();
              }
            }}
            onResponderTerminate={() => {
              dragStartRef.current = null;
              snapSheetBack();
            }}
            style={styles.sfFabSheetDragZone}
          >
            <View
              testID="portal-fab-sheet-handle"
              style={[styles.sfFabSheetHandle, { backgroundColor: fabTokens.dragHandle }]}
            />
            <View style={styles.sfFabSheetHeader}>
              <View style={styles.sfFabSheetTitleCol}>
                <Text
                  nativeID="portal-fab-sheet-title"
                  accessibilityRole="header"
                  style={[styles.sfFabSheetTitle, { color: colors.textDark }]}
                >
                  Buat Pengajuan Baru
                </Text>
                <Text
                  nativeID="portal-fab-sheet-desc"
                  style={[styles.sfFabSheetSubtitle, { color: colors.textSecondary }]}
                >
                  Pilih jenis pengajuan kedinasan.
                </Text>
              </View>
              <TouchableOpacity
                ref={closeBtnRef}
                testID="portal-fab-sheet-close"
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel="Tutup menu pengajuan"
                onPress={() => requestClose()}
                style={[
                  styles.sfFabSheetCloseBtn,
                  { backgroundColor: colors.bgDark, borderColor: colors.glassBorder },
                ]}
              >
                <Ionicons name="close" size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView
            bounces={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.sfFabSheetCards}
          >
            {showAssignment && (
              <TouchableOpacity
                testID="portal-fab-action-spt"
                activeOpacity={0.82}
                accessibilityRole="button"
                accessibilityLabel="Buat Surat Tugas (SPT) Baru"
                onPress={() => {
                  if (actionLockRef.current) return;
                  actionLockRef.current = true;
                  requestClose("spt", false);
                }}
                style={[styles.sfFabActionCard, { backgroundColor: fabTokens.spt.surface }]}
              >
                <View style={styles.sfFabActionMainRow}>
                  <View
                    style={[styles.sfFabActionIconBox, { backgroundColor: fabTokens.spt.iconBg }]}
                  >
                    <Ionicons
                      name="document-text-outline"
                      size={23}
                      color={fabTokens.spt.iconFg}
                    />
                  </View>
                  <View style={styles.sfFabActionBody}>
                    <Text style={[styles.sfFabActionTitle, { color: fabTokens.spt.title }]}>
                      Buat Surat Tugas (SPT) Baru
                    </Text>
                    <Text style={[styles.sfFabActionDesc, { color: fabTokens.spt.desc }]}>
                      Pengajuan penugasan dinas, rute, jadwal, dan pembebanan anggaran DIPA.
                    </Text>
                  </View>
                  <Ionicons
                    name="chevron-forward"
                    size={18}
                    color={fabTokens.spt.chevron}
                  />
                </View>
              </TouchableOpacity>
            )}

            {showLeave && (
              <TouchableOpacity
                testID="portal-fab-action-cuti"
                activeOpacity={0.82}
                accessibilityRole="button"
                accessibilityLabel={`Pengajuan Cuti Online, Sisa kuota cuti ${quotaDisplay}`}
                onPress={() => {
                  if (actionLockRef.current) return;
                  actionLockRef.current = true;
                  requestClose("cuti", false);
                }}
                style={[styles.sfFabActionCard, { backgroundColor: fabTokens.cuti.surface }]}
              >
                <View style={styles.sfFabActionMainRow}>
                  <View
                    style={[styles.sfFabActionIconBox, { backgroundColor: fabTokens.cuti.iconBg }]}
                  >
                    <Ionicons name="calendar-outline" size={23} color={fabTokens.cuti.iconFg} />
                  </View>
                  <View style={styles.sfFabActionBody}>
                    <Text style={[styles.sfFabActionTitle, { color: fabTokens.cuti.title }]}>
                      Pengajuan Cuti Online
                    </Text>
                    <Text style={[styles.sfFabActionDesc, { color: fabTokens.cuti.desc }]}>
                      Cuti tahunan, sakit, melahirkan, atau alasan penting.
                    </Text>
                  </View>
                  <Ionicons
                    name="chevron-forward"
                    size={18}
                    color={fabTokens.cuti.chevron}
                  />
                </View>

                <View
                  style={[styles.sfFabQuotaDivider, { backgroundColor: fabTokens.cuti.divider }]}
                />

                <View testID="portal-fab-leave-quota" style={styles.sfFabQuotaRow}>
                  <View style={styles.sfFabQuotaLeft}>
                    <Ionicons
                      name="calendar-outline"
                      size={15}
                      color={fabTokens.cuti.quotaIcon}
                    />
                    <Text
                      style={[styles.sfFabQuotaLabel, { color: fabTokens.cuti.quotaLabel }]}
                    >
                      Sisa kuota cuti
                    </Text>
                  </View>
                  <Text
                    testID="portal-fab-leave-quota-value"
                    style={[styles.sfFabQuotaValue, { color: fabTokens.cuti.quotaValue }]}
                  >
                    {quotaDisplay}
                  </Text>
                </View>
              </TouchableOpacity>
            )}

            {!showAssignment && !showLeave && (
              <View
                testID="portal-fab-empty"
                style={[
                  styles.sfFabEmptyBox,
                  { backgroundColor: colors.bgDark, borderColor: colors.glassBorder },
                ]}
              >
                <Ionicons
                  name="information-circle-outline"
                  size={18}
                  color={colors.textSecondary}
                />
                <Text style={[styles.sfFabActionDesc, { color: colors.textSecondary, flex: 1 }]}>
                  Belum ada layanan pengajuan baru yang tersedia untuk akun Anda.
                </Text>
              </View>
            )}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}
