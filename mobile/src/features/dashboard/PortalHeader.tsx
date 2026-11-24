import React from "react";
import { View, Text, TouchableOpacity, Platform, type GestureResponderEvent } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import type { usePortalNotifications } from "./PortalNotifications";
import type { PortalViewProps } from "./portalViewTypes";

export const BKSDA_FOREST = "#214F38";
export const PORTAL_SOFT_SAGE = "#DCE9DF";

interface PortalHeaderProps extends Pick<PortalViewProps, "styles" | "colors" | "r"> {
  isDark: boolean;
  toggleTheme: (event?: GestureResponderEvent) => void;
  notifications: ReturnType<typeof usePortalNotifications>;
  setNotificationsVisible: React.Dispatch<React.SetStateAction<boolean>>;
  variant?: "home" | "minimal";
  todayText?: string;
  greetingText?: string;
  displayName?: string;
  positionText?: string;
  rankText?: string;
  title?: string;
  subtitle?: string;
  onBack?: () => void;
}

export function PortalHeader({
  styles,
  colors,
  r,
  isDark,
  toggleTheme,
  notifications,
  setNotificationsVisible,
  variant = "home",
  todayText = "",
  greetingText = "",
  displayName = "",
  positionText = "",
  rankText = "",
  title = "",
  subtitle = "",
  onBack,
}: PortalHeaderProps) {
  const insets = React.useContext(SafeAreaInsetsContext) ?? { top: 0, bottom: 0, left: 0, right: 0 };
  const topPad = Platform.OS === "web" ? 16 : Math.max(16, insets.top + 8);
  const headerText = "headerText" in colors ? colors.headerText : colors.textDark;
  const headerSubText = "headerSubText" in colors ? colors.headerSubText : colors.textSecondary;
  const headerMutedText = "headerMutedText" in colors ? colors.headerMutedText : colors.textMuted;
  const controlBg =
    variant === "home" && "headerControlBg" in colors ? colors.headerControlBg : colors.cardBg;
  const controlBorder =
    variant === "home" && "headerControlBorder" in colors ? colors.headerControlBorder : colors.glassBorder;

  const controls = (
    <View style={styles.sfHeaderControls}>
      <TouchableOpacity
        testID="portal-theme-toggle"
        style={[styles.sfHeaderIconBtn, { backgroundColor: controlBg, borderColor: controlBorder }]}
        accessibilityRole="button"
        accessibilityLabel={isDark ? "Aktifkan tema terang" : "Aktifkan tema gelap"}
        activeOpacity={0.75}
        onPress={toggleTheme}
      >
        <Ionicons name={isDark ? "sunny-outline" : "moon-outline"} size={20} color={colors.textDark} />
      </TouchableOpacity>

      <TouchableOpacity
        testID="portal-notifications-btn"
        style={[styles.sfHeaderIconBtn, { backgroundColor: controlBg, borderColor: controlBorder }]}
        accessibilityRole="button"
        accessibilityLabel="Buka notifikasi"
        activeOpacity={0.75}
        onPress={() => {
          setNotificationsVisible(true);
          void notifications.refresh();
        }}
      >
        <Ionicons name="notifications-outline" size={20} color={colors.textDark} />
        {notifications.unread > 0 && (
          <View testID="portal-unread-dot" style={[styles.sfNotifDot, { backgroundColor: colors.dangerSolid }]} />
        )}
      </TouchableOpacity>
    </View>
  );

  if (variant === "minimal") {
    return (
      <View
        testID="portal-header"
        style={[styles.sfMinimalHeader, { backgroundColor: colors.bgDark, paddingTop: topPad }]}
      >
        <View style={[styles.contentWidthWrap, styles.sfMinimalHeaderRow]}>
          <View style={styles.sfMinimalLeft}>
            {onBack && (
              <TouchableOpacity
                testID="portal-header-back"
                style={[styles.sfHeaderIconBtn, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
                accessibilityRole="button"
                accessibilityLabel="Kembali"
                activeOpacity={0.75}
                onPress={onBack}
              >
                <Ionicons name="arrow-back" size={20} color={colors.textDark} />
              </TouchableOpacity>
            )}
            <View style={styles.sfMinimalTitleWrap}>
              <Text style={[styles.sfMinimalTitle, { color: colors.textDark, fontSize: r.isCompact ? 22 : 24 }]}>
                {title}
              </Text>
              {Boolean(subtitle) && (
                <Text style={[styles.sfMinimalSubtitle, { color: colors.textSecondary }]}>
                  {subtitle}
                </Text>
              )}
            </View>
          </View>
          {controls}
        </View>
      </View>
    );
  }

  return (
    <View
      testID="portal-header"
      style={[styles.sfHomeHeader, { backgroundColor: colors.headerBg, paddingTop: topPad }]}
    >
      <View style={styles.contentWidthWrap}>
        <View style={styles.sfHomeTopRow}>
          <Text style={[styles.sfHomeDate, { color: headerSubText }]}>{todayText}</Text>
          {controls}
        </View>

        <View testID="portal-welcome" style={styles.sfHomeIdentity}>
          {Boolean(greetingText) && (
            <Text style={[styles.sfHomeGreeting, { color: headerSubText }]}>
              {`${greetingText},`}
            </Text>
          )}
          <Text
            style={[
              styles.sfHomeName,
              {
                color: headerText,
                fontSize: r.width < 350 ? 22 : 25,
                lineHeight: r.width < 350 ? 28 : 31,
              },
            ]}
          >
            {displayName ? `${displayName}!` : "Pengguna BKSDA!"}
          </Text>
          {Boolean(positionText) && (
            <Text style={[styles.sfHomeRole, { color: headerSubText }]}>
              {positionText}
            </Text>
          )}
          {Boolean(rankText) && (
            <Text style={[styles.sfHomeRank, { color: headerMutedText }]}>
              {rankText}
            </Text>
          )}
        </View>
      </View>
    </View>
  );
}
