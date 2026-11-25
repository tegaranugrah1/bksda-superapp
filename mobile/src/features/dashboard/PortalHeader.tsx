import React from "react";
import { View, Text, TouchableOpacity, Image, Platform, type GestureResponderEvent } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import type { usePortalNotifications } from "./PortalNotifications";
import type { PortalViewProps } from "./portalViewTypes";
import { getPortalInitials } from "./portalHelpers";

export const BKSDA_FOREST = "#214F38";
export const PORTAL_SOFT_SAGE = "#DCE9DF";
export const PORTAL_REFINED_SAGE = "#B4CDBE";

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
  onPressProfile?: () => void;
  profileName?: string;
  profilePhotoUrl?: string | null;
  photoFailed?: boolean;
  onPhotoError?: () => void;
  canEditPhoto?: boolean;
  onEditPhoto?: () => void;
  identifierLabel?: string;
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
  onPressProfile,
  profileName = "",
  profilePhotoUrl = null,
  photoFailed = false,
  onPhotoError,
  canEditPhoto = false,
  onEditPhoto,
  identifierLabel = "NIP / Username",
  identifierText = "",
  unitText = "",
  statusLabel = "",
  statusActive,
}: PortalHeaderProps) {
  const insets = React.useContext(SafeAreaInsetsContext) ?? { top: 0, bottom: 0, left: 0, right: 0 };
  const topPad = Platform.OS === "web" ? 12 : Math.max(12, insets.top + 6);
  const headerText = "headerText" in colors ? colors.headerText : colors.textDark;
  const headerSubText = "headerSubText" in colors ? colors.headerSubText : colors.textSecondary;
  const headerMutedText = "headerMutedText" in colors ? colors.headerMutedText : colors.textMuted;
  const controlBg = "headerControlBg" in colors ? colors.headerControlBg : colors.cardBg;
  const controlBorder = "headerControlBorder" in colors ? colors.headerControlBorder : colors.glassBorder;
  const identityBg = "identityBg" in colors ? (colors as any).identityBg : colors.accentSoft;
  const identityDivider = "identityDivider" in colors ? (colors as any).identityDivider : colors.glassBorder;
  const identityIconBg = "identityIconBg" in colors ? (colors as any).identityIconBg : colors.accentSoft;
  const avatarBg = "avatarBg" in colors ? (colors as any).avatarBg : colors.accentSolid;
  const avatarBorder = "avatarBorder" in colors ? (colors as any).avatarBorder : colors.cardBg;
  const avatarFg = "avatarFg" in colors ? (colors as any).avatarFg : colors.accentOnSolid;

  const controls = (
    <View style={styles.sfHeaderControls}>
      <TouchableOpacity
        testID="portal-theme-toggle"
        style={styles.sfHeaderIconBtn}
        accessibilityRole="button"
        accessibilityLabel={isDark ? "Aktifkan tema terang" : "Aktifkan tema gelap"}
        activeOpacity={0.75}
        onPress={toggleTheme}
      >
        <View style={[styles.sfHeaderIconCircle, { backgroundColor: controlBg, borderColor: controlBorder }]}>
          <Ionicons name={isDark ? "sunny-outline" : "moon-outline"} size={19} color={colors.accentFg} />
        </View>
      </TouchableOpacity>

      <TouchableOpacity
        testID="portal-notifications-btn"
        style={styles.sfHeaderIconBtn}
        accessibilityRole="button"
        accessibilityLabel="Buka notifikasi"
        activeOpacity={0.75}
        onPress={() => {
          setNotificationsVisible(true);
          void notifications.refresh();
        }}
      >
        <View style={[styles.sfHeaderIconCircle, { backgroundColor: controlBg, borderColor: controlBorder }]}>
          <Ionicons name="notifications-outline" size={19} color={colors.accentFg} />
          {notifications.unread > 0 && (
            <View testID="portal-unread-dot" style={[styles.sfNotifDot, { backgroundColor: colors.dangerSolid }]} />
          )}
        </View>
      </TouchableOpacity>
    </View>
  );

  if (variant === "contextual") {
    const stackTitleBelowBack = Boolean(onBack) && title.length > 18 && r.width < 340;
    const titleSize = 20;
    const titleLineHeight = 27;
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
                  style={styles.sfHeaderIconBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Kembali"
                  activeOpacity={0.75}
                  onPress={onBack}
                >
                  <View style={[styles.sfHeaderIconCircle, { backgroundColor: controlBg, borderColor: controlBorder }]}>
                    <Ionicons name="arrow-back" size={19} color={colors.accentFg} />
                  </View>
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
    const avatarSize = r.width < 350 ? 72 : 74;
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
                { color: headerText },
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
            <View style={styles.sfProfileAvatarWrap}>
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
                    backgroundColor: avatarBg,
                    borderWidth: 1.5,
                    borderColor: avatarBorder,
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
                        color: avatarFg,
                        fontSize: 24,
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
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Ubah foto profil"
                  onPress={onEditPhoto}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  style={[
                    styles.sfProfileCameraBadge,
                    { backgroundColor: controlBg, borderColor: controlBorder },
                  ]}
                >
                  <Ionicons name="camera-outline" size={14} color={colors.accentFg} />
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.sfProfileIdentityMain}>
              <Text
                style={[
                  styles.sfProfileName,
                  {
                    color: headerText,
                    fontSize: r.width < 350 ? 17 : 18,
                    lineHeight: r.width < 350 ? 23 : 24,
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

  const resolvedHomeName = displayName || "Pengguna BKSDA";
  const showHomePhoto = Boolean(profilePhotoUrl) && !photoFailed;
  const hasTopIdentityRow = Boolean(identifierText);
  const hasBottomIdentityRow = Boolean(positionText || rankText);
  const showIdentityCard = hasTopIdentityRow || hasBottomIdentityRow;

  const homeAvatarInner = showHomePhoto ? (
    <Image
      testID="portal-home-avatar-img"
      source={{ uri: profilePhotoUrl! }}
      style={styles.sfProfilePhotoImg}
      resizeMode="cover"
      accessibilityLabel={`Foto ${resolvedHomeName}`}
      onError={onPhotoError}
    />
  ) : (
    <Text style={[styles.sfHomeAvatarText, { color: avatarFg }]}>
      {getPortalInitials(resolvedHomeName)}
    </Text>
  );

  const identityCardContent = (
    <>
      {hasTopIdentityRow && (
        <View style={styles.sfHomeIdentityTopRow}>
          <View style={styles.sfHomeIdentityTopCol}>
            <Text style={[styles.sfHomeIdentityLabel, { color: colors.textSecondary }]}>
              {identifierLabel}
            </Text>
            <Text selectable style={[styles.sfHomeIdentityValue, { color: headerText }]}>
              {identifierText}
            </Text>
          </View>
          <View style={[styles.sfHomeIdentityIconBox, { backgroundColor: identityIconBg }]}>
            <Ionicons testID="portal-identity-profile-icon" name="person-outline" size={18} color={colors.accentFg} />
          </View>
        </View>
      )}

      {hasTopIdentityRow && hasBottomIdentityRow && (
        <View style={[styles.sfHomeIdentityDivider, { backgroundColor: identityDivider }]} />
      )}

      {hasBottomIdentityRow && (
        <View style={styles.sfHomeIdentityBottomRow}>
          <View style={styles.sfHomeIdentityBottomCol}>
            {Boolean(positionText) && (
              <Text style={[styles.sfHomeIdentityRole, { color: headerText }]}>
                {positionText}
              </Text>
            )}
            {Boolean(rankText) && (
              <Text style={[styles.sfHomeIdentityRank, { color: colors.textSecondary }]}>
                {rankText}
              </Text>
            )}
          </View>
          {Boolean(onPressProfile) && (
            <Ionicons name="chevron-forward" size={16} color={colors.accentFg} />
          )}
        </View>
      )}
    </>
  );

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

        <View testID="portal-welcome" style={styles.sfHomePersonalRow}>
          {onPressProfile ? (
            <TouchableOpacity
              testID="portal-home-avatar"
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`Buka Profil Saya untuk ${resolvedHomeName}`}
              onPress={onPressProfile}
              style={[
                styles.sfHomeAvatar,
                { backgroundColor: avatarBg, borderColor: avatarBorder },
              ]}
            >
              {homeAvatarInner}
            </TouchableOpacity>
          ) : (
            <View
              testID="portal-home-avatar"
              style={[
                styles.sfHomeAvatar,
                { backgroundColor: avatarBg, borderColor: avatarBorder },
              ]}
            >
              {homeAvatarInner}
            </View>
          )}

          <View style={styles.sfHomePersonalText}>
            {Boolean(greetingText) && (
              <Text style={[styles.sfHomeGreeting, { color: headerSubText }]}>
                {`${greetingText},`}
              </Text>
            )}
            <Text
              style={[
                styles.sfHomeName,
                { color: headerText },
              ]}
            >
              {resolvedHomeName}
            </Text>
          </View>
        </View>

        {showIdentityCard &&
          (onPressProfile ? (
            <TouchableOpacity
              testID="portal-identity-card"
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Buka detail identitas di Profil Saya"
              onPress={onPressProfile}
              style={[styles.sfHomeIdentityCard, { backgroundColor: identityBg }]}
            >
              {identityCardContent}
            </TouchableOpacity>
          ) : (
            <View
              testID="portal-identity-card"
              style={[styles.sfHomeIdentityCard, { backgroundColor: identityBg }]}
            >
              {identityCardContent}
            </View>
          ))}
      </View>
    </View>
  );
}
