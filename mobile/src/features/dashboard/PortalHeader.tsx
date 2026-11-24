import React from "react";
import { View, Text, TouchableOpacity, Image, Platform, type GestureResponderEvent } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import type { usePortalNotifications } from "./PortalNotifications";
import type { PortalViewProps } from "./portalViewTypes";
import { getPortalInitials } from "./portalHelpers";

export const BKSDA_FOREST = "#214F38";
export const PORTAL_SOFT_SAGE = "#DCE9DF";

interface PortalHeaderProps extends Pick<PortalViewProps, "styles" | "colors" | "r"> {
  isDark: boolean;
  toggleTheme: (event?: GestureResponderEvent) => void;
  notifications: ReturnType<typeof usePortalNotifications>;
  setNotificationsVisible: React.Dispatch<React.SetStateAction<boolean>>;
  variant?: "home" | "contextual" | "profile";
  todayText?: string;
  greetingText?: string;
  displayName?: string;
  positionText?: string;
  rankText?: string;
  title?: string;
  subtitle?: string;
  onBack?: () => void;
  profileName?: string;
  profilePhotoUrl?: string | null;
  photoFailed?: boolean;
  onPhotoError?: () => void;
  canEditPhoto?: boolean;
  onEditPhoto?: () => void;
  identifierText?: string;
  unitText?: string;
  statusLabel?: string;
  statusActive?: boolean;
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
  profileName = "",
  profilePhotoUrl = null,
  photoFailed = false,
  onPhotoError,
  canEditPhoto = false,
  onEditPhoto,
  identifierText = "",
  unitText = "",
  statusLabel = "",
  statusActive,
}: PortalHeaderProps) {
  const insets = React.useContext(SafeAreaInsetsContext) ?? { top: 0, bottom: 0, left: 0, right: 0 };
  const topPad = Platform.OS === "web" ? 16 : Math.max(16, insets.top + 8);
  const headerText = "headerText" in colors ? colors.headerText : colors.textDark;
  const headerSubText = "headerSubText" in colors ? colors.headerSubText : colors.textSecondary;
  const headerMutedText = "headerMutedText" in colors ? colors.headerMutedText : colors.textMuted;
  const controlBg = "headerControlBg" in colors ? colors.headerControlBg : colors.cardBg;
  const controlBorder = "headerControlBorder" in colors ? colors.headerControlBorder : colors.glassBorder;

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

  if (variant === "contextual") {
    const stackTitleBelowBack = Boolean(onBack) && (title.length > 14 || r.width < 360);
    const titleSize = r.isCompact ? 22 : 24;
    const titleLineHeight = r.isCompact ? 28 : 30;
    return (
      <View
        testID="portal-header"
        style={[styles.sfContextualHeader, { backgroundColor: colors.headerBg, paddingTop: topPad }]}
      >
        <View style={[styles.contentWidthWrap, styles.sfContextualInner]}>
          <View style={styles.sfContextualTopRow}>
            <View style={styles.sfContextualLeftCluster}>
              {onBack && (
                <TouchableOpacity
                  testID="portal-header-back"
                  style={[styles.sfHeaderIconBtn, { backgroundColor: controlBg, borderColor: controlBorder }]}
                  accessibilityRole="button"
                  accessibilityLabel="Kembali"
                  activeOpacity={0.75}
                  onPress={onBack}
                >
                  <Ionicons name="arrow-back" size={20} color={colors.textDark} />
                </TouchableOpacity>
              )}
              {!stackTitleBelowBack && (
                <Text
                  style={[
                    styles.sfContextualTitle,
                    { color: headerText, fontSize: titleSize, lineHeight: titleLineHeight },
                  ]}
                >
                  {title}
                </Text>
              )}
            </View>
            {controls}
          </View>

          {stackTitleBelowBack && (
            <Text
              style={[
                styles.sfContextualTitleStacked,
                { color: headerText, fontSize: titleSize, lineHeight: titleLineHeight },
              ]}
            >
              {title}
            </Text>
          )}

          {Boolean(subtitle) && (
            <Text style={[styles.sfContextualSubtitle, { color: headerSubText }]}>
              {subtitle}
            </Text>
          )}
        </View>
      </View>
    );
  }

  if (variant === "profile") {
    const avatarSize = r.width < 350 ? 62 : 72;
    const resolvedProfileName = profileName || displayName || "Pengguna BKSDA";
    const showRealPhoto = Boolean(profilePhotoUrl) && !photoFailed;
    const dotColor = statusActive ? colors.successFg : colors.neutralFg;
    const statusTextColor = statusActive ? colors.accentFg : headerMutedText;

    return (
      <View
        testID="portal-header"
        style={[styles.sfProfileHeader, { backgroundColor: colors.headerBg, paddingTop: topPad }]}
      >
        <View style={styles.contentWidthWrap}>
          <View style={styles.sfContextualTopRow}>
            <Text
              accessibilityRole="header"
              style={[
                styles.sfProfilePageTitle,
                {
                  color: headerText,
                  fontSize: r.isCompact ? 22 : 24,
                  lineHeight: r.isCompact ? 28 : 30,
                },
              ]}
            >
              {title || "Profil Saya"}
            </Text>
            {controls}
          </View>

          <View
            testID="portal-profile-identity"
            style={[styles.sfProfileIdentityRow, { gap: r.width < 350 ? 12 : 14 }]}
          >
            <View style={styles.sfProfileAvatarCol}>
              <TouchableOpacity
                testID="portal-profile-avatar-btn"
                activeOpacity={0.8}
                disabled={!canEditPhoto}
                onPress={onEditPhoto}
                accessibilityRole={canEditPhoto ? "button" : undefined}
                accessibilityLabel={
                  canEditPhoto ? "Ubah foto profil" : `Foto profil ${resolvedProfileName}`
                }
                style={[
                  styles.sfProfileAvatar,
                  {
                    width: avatarSize,
                    height: avatarSize,
                    backgroundColor: colors.accentSolid,
                  },
                ]}
              >
                {showRealPhoto ? (
                  <Image
                    source={{ uri: profilePhotoUrl! }}
                    style={styles.sfProfilePhotoImg}
                    resizeMode="cover"
                    accessibilityLabel={`Foto ${resolvedProfileName}`}
                    onError={onPhotoError}
                  />
                ) : (
                  <Text
                    style={[
                      styles.sfProfileAvatarText,
                      {
                        color: colors.accentOnSolid,
                        fontSize: r.width < 350 ? 22 : 25,
                      },
                    ]}
                  >
                    {getPortalInitials(resolvedProfileName)}
                  </Text>
                )}
              </TouchableOpacity>

              {canEditPhoto && (
                <TouchableOpacity
                  testID="portal-profile-change-photo"
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel="Ubah foto"
                  onPress={onEditPhoto}
                  hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
                  style={styles.sfProfileChangePhotoBtn}
                >
                  <Ionicons name="camera-outline" size={13} color={colors.accentFg} />
                  <Text style={[styles.sfProfileChangePhotoText, { color: colors.accentFg }]}>
                    Ubah foto
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.sfProfileIdentityMain}>
              <Text
                style={[
                  styles.sfProfileName,
                  {
                    color: headerText,
                    fontSize: r.width < 350 ? 18 : 19.5,
                    lineHeight: r.width < 350 ? 24 : 26,
                  },
                ]}
              >
                {resolvedProfileName}
              </Text>
              {Boolean(identifierText) && (
                <Text selectable style={[styles.sfProfileNip, { color: headerSubText }]}>
                  {identifierText}
                </Text>
              )}
              {Boolean(positionText) && (
                <Text style={[styles.sfProfileRole, { color: colors.accentFg }]}>
                  {positionText}
                </Text>
              )}
              {Boolean(rankText) && (
                <Text style={[styles.sfProfileSub, { color: headerMutedText }]}>
                  {rankText}
                </Text>
              )}
              {Boolean(unitText) && (
                <Text style={[styles.sfProfileSub, { color: headerMutedText }]}>
                  {unitText}
                </Text>
              )}
              {Boolean(statusLabel) && (
                <View testID="portal-profile-status" style={styles.sfProfileStatusRow}>
                  <View style={[styles.sfProfileStatusDot, { backgroundColor: dotColor }]} />
                  <Text style={[styles.sfProfileStatusText, { color: statusTextColor }]}>
                    {statusLabel}
                  </Text>
                </View>
              )}
            </View>
          </View>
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
