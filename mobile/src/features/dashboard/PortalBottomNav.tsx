import React from "react";
import { View, Text, TouchableOpacity, type ViewStyle } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import type { PortalServiceScreen, PortalViewProps } from "./portalViewTypes";

interface PortalBottomNavProps extends Pick<PortalViewProps, "styles" | "colors" | "r"> {
  shadowLg?: ViewStyle;
  activeTab: string;
  stBadgeCount: number;
  assetsBadgeCount: number;
  setActiveTab: React.Dispatch<React.SetStateAction<string>>;
  setLayananSubScreen: React.Dispatch<React.SetStateAction<PortalServiceScreen>>;
  setFabModalVisible: React.Dispatch<React.SetStateAction<boolean>>;
  fabRef?: React.RefObject<any>;
}

export function PortalBottomNav({
  styles,
  colors,
  r,
  activeTab,
  stBadgeCount,
  assetsBadgeCount,
  setActiveTab,
  setLayananSubScreen,
  setFabModalVisible,
  fabRef,
}: PortalBottomNavProps) {
  const insets = React.useContext(SafeAreaInsetsContext) ?? { top: 0, bottom: 0, left: 0, right: 0 };
  const bottomOffset = Math.max(12, insets.bottom + 8);
  const compactLabel = r.width < 340 ? 10.5 : 11.5;

  const renderTab = ({
    keyName,
    label,
    icon,
    activeIcon,
    badgeCount = 0,
    onPress,
  }: {
    keyName: string;
    label: string;
    icon: string;
    activeIcon: string;
    badgeCount?: number;
    onPress: () => void;
  }) => {
    const selected = activeTab === keyName;
    const fg = selected ? colors.accentFg : colors.textSecondary;
    return (
      <TouchableOpacity
        key={keyName}
        testID={`portal-nav-${keyName}`}
        style={styles.sfBottomNavItem}
        onPress={onPress}
        accessibilityRole="tab"
        accessibilityState={{ selected }}
        accessibilityLabel={badgeCount > 0 ? `${label} (${badgeCount})` : label}
        activeOpacity={0.8}
      >
        <View
          style={[
            styles.sfBottomNavIconPill,
            selected && { backgroundColor: colors.accentSoft },
          ]}
        >
          <Ionicons name={(selected ? activeIcon : icon) as any} size={20} color={fg} />
          {badgeCount > 0 && (
            <View style={[styles.sfBottomNavDot, { backgroundColor: colors.dangerSolid }]} />
          )}
        </View>
        <Text
          numberOfLines={1}
          style={[
            styles.sfBottomNavLabel,
            {
              color: fg,
              fontSize: compactLabel,
              fontWeight: selected ? "600" : "500",
            },
          ]}
        >
          {label}
        </Text>
      </TouchableOpacity>
    );
  };

  return (
    <View
      testID="portal-bottom-nav-wrap"
      pointerEvents="box-none"
      style={[styles.sfBottomNavWrap, { bottom: bottomOffset }]}
    >
      <View
        testID="portal-bottom-nav"
        accessibilityRole="tablist"
        style={[
          styles.sfBottomNavCapsule,
          {
            backgroundColor: colors.cardBg,
            borderColor: colors.glassBorder,
          },
        ]}
      >
        {renderTab({
          keyName: "dashboard",
          label: "Beranda",
          icon: "home-outline",
          activeIcon: "home",
          onPress: () => setActiveTab("dashboard"),
        })}

        {renderTab({
          keyName: "surattugas",
          label: "Tugas",
          icon: "document-text-outline",
          activeIcon: "document-text",
          badgeCount: stBadgeCount,
          onPress: () => setActiveTab("surattugas"),
        })}

        <View style={styles.sfBottomNavFabSlot}>
          <TouchableOpacity
            ref={fabRef}
            testID="portal-nav-fab"
            style={[
              styles.sfBottomNavFabBtn,
              {
                width: r.size.fab,
                height: r.size.fab,
                backgroundColor: colors.accentSolid,
                borderColor: colors.cardBg,
              },
            ]}
            onPress={() => setFabModalVisible(true)}
            accessibilityRole="button"
            accessibilityLabel="Buat Pengajuan Baru"
            activeOpacity={0.85}
          >
            <Ionicons name="add" size={r.size.iconXl} color={colors.accentOnSolid} />
          </TouchableOpacity>
        </View>

        {renderTab({
          keyName: "layanan",
          label: "Layanan",
          icon: "grid-outline",
          activeIcon: "grid",
          badgeCount: assetsBadgeCount,
          onPress: () => {
            setActiveTab("layanan");
            setLayananSubScreen("menu");
          },
        })}

        {renderTab({
          keyName: "profile",
          label: "Profil",
          icon: "person-outline",
          activeIcon: "person",
          onPress: () => setActiveTab("profile"),
        })}
      </View>
    </View>
  );
}
