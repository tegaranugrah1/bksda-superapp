import React from "react";
import { View, Text, StyleSheet, Modal, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { RADIUS, SHADOWS } from "../../theme";
import { useTheme, type ThemeColors } from "../../theme/ThemeContext";
import { PORTAL_SOFT_FOREST_COLORS } from "../../features/dashboard/portalHelpers";
import { PORTAL_FONT_FAMILY } from "../../features/dashboard/portalStyles";

interface ConfirmModalProps {
  visible: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  iconName?: keyof typeof Ionicons.glyphMap;
  variant?: "danger" | "warning" | "info";
  softForest?: boolean;
  customColors?: ThemeColors;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  visible,
  title,
  message,
  confirmText = "Ya, Keluar",
  cancelText = "Batal",
  iconName = "log-out-outline",
  variant = "danger",
  softForest = false,
  customColors,
  onConfirm,
  onCancel,
}) => {
  const { isDark, colors: themeColors } = useTheme();
  const colors = customColors ?? (softForest ? PORTAL_SOFT_FOREST_COLORS[isDark ? "dark" : "light"] : themeColors);
  const useThemedStyle = Boolean(softForest || customColors);

  const isDanger = variant === "danger";
  const isWarning = variant === "warning";
  const accentColor = isDanger
    ? colors.dangerSolid
    : isWarning
    ? useThemedStyle
      ? colors.warningFg
      : "#d97706"
    : useThemedStyle
    ? colors.accentSolid
    : "#059669";
  const badgeBg = isDanger
    ? colors.dangerBg
    : isWarning
    ? useThemedStyle
      ? colors.warningBg
      : "#fffbe8"
    : useThemedStyle
    ? colors.accentSoft
    : "#ecfdf5";
  const confirmFg = useThemedStyle
    ? isDark
      ? colors.accentOnSolid
      : "#FFFFFF"
    : isDanger && isDark
    ? colors.bgDark
    : "#ffffff";

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onCancel}>
      <View style={styles.overlay}>
        <TouchableOpacity accessible={false} focusable={false} style={styles.backdrop} activeOpacity={1} onPress={onCancel} />

        <View
          style={[
            styles.card,
            SHADOWS.cardGlass,
            {
              backgroundColor: colors.cardBg,
              borderColor: colors.glassBorder,
            },
          ]}
        >
          {/* Circular Badge Icon */}
          <View style={[styles.iconCircle, { backgroundColor: badgeBg }]}>
            <Ionicons name={iconName} size={28} color={isDanger ? colors.dangerFg : accentColor} />
          </View>

          {/* Title & Message */}
          <Text
            style={[
              styles.title,
              { color: colors.textDark },
              softForest && { fontFamily: PORTAL_FONT_FAMILY, fontSize: 18, lineHeight: 24, fontWeight: "600" },
            ]}
          >
            {title}
          </Text>
          <Text
            style={[
              styles.message,
              { color: colors.textMuted },
              softForest && { fontFamily: PORTAL_FONT_FAMILY, fontSize: 13, lineHeight: 19 },
            ]}
          >
            {message}
          </Text>

          {/* Buttons Row */}
          <View style={styles.btnRow}>
            <TouchableOpacity
              style={[
                styles.cancelBtn,
                {
                  borderColor: softForest
                    ? colors.glassBorder
                    : isDark
                    ? "rgba(255,255,255,0.15)"
                    : "#cbd5e1",
                  backgroundColor: softForest ? colors.surfaceMuted : "transparent",
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel={cancelText}
              onPress={onCancel}
              activeOpacity={0.7}
            >
              <Text
                style={[
                  styles.cancelText,
                  { color: softForest ? colors.textSecondary : colors.textDark },
                  softForest && { fontFamily: PORTAL_FONT_FAMILY, fontWeight: "600" },
                ]}
              >
                {cancelText}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.confirmBtn, { backgroundColor: accentColor }]}
              accessibilityRole="button"
              accessibilityLabel={confirmText}
              onPress={onConfirm}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.confirmText,
                  { color: confirmFg },
                  softForest && { fontFamily: PORTAL_FONT_FAMILY, fontWeight: "600" },
                ]}
              >
                {confirmText}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.65)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 24,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
  },
  card: {
    width: "100%",
    maxWidth: 420,
    borderRadius: 22,
    borderWidth: 1,
    padding: 24,
    alignItems: "center",
    elevation: 10,
  },
  iconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  title: {
    fontSize: 19,
    fontWeight: "800",
    textAlign: "center",
    marginBottom: 8,
  },
  message: {
    fontSize: 13.5,
    textAlign: "center",
    lineHeight: 19,
    marginBottom: 24,
  },
  btnRow: {
    flexDirection: "row",
    gap: 12,
    width: "100%",
  },
  cancelBtn: {
    flex: 1,
    height: 46,
    borderRadius: RADIUS.button,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelText: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  confirmBtn: {
    flex: 1,
    height: 46,
    borderRadius: RADIUS.button,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmText: {
    color: "#ffffff",
    fontSize: 13.5,
    fontWeight: "800",
  },
});
