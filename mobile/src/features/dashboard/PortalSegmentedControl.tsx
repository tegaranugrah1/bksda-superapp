import React from "react";
import { StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { ThemeColors } from "@/theme/ThemeContext";
import { PORTAL_FONT_FAMILY } from "./portalStyles";

export type SegmentTone = "primary" | "neutral" | "warning" | "info" | "success" | "danger";

export interface PortalSegmentItem {
  key: string;
  label: string;
  count?: number | string;
  tone?: SegmentTone;
  activeTone?: "primary" | "danger";
  icon?: keyof typeof Ionicons.glyphMap;
  accessibilityLabel?: string;
  testID?: string;
  disabled?: boolean;
}

interface PortalSegmentedControlProps {
  items: PortalSegmentItem[];
  value: string;
  onChange: (key: string) => void;
  colors: ThemeColors;
  variant?: "primary" | "secondary";
  wrap?: boolean;
  fontFamily?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

function resolveSegmentToneColor(colors: ThemeColors, tone: SegmentTone = "primary"): string {
  switch (tone) {
    case "warning":
      return colors.warningFg;
    case "info":
      return colors.infoFg;
    case "success":
      return colors.successFg;
    case "danger":
      return colors.dangerFg;
    case "neutral":
      return colors.textSecondary;
    case "primary":
    default:
      return colors.accentFg;
  }
}

/** Reusable Priority & Individual Metric Segments control: Variant A (vertical label + count) & Variant B (compact horizontal icon + label + count). */
export function PortalSegmentedControl({
  items,
  value,
  onChange,
  colors,
  variant = "primary",
  wrap,
  fontFamily = PORTAL_FONT_FAMILY,
  testID,
  style,
}: PortalSegmentedControlProps) {
  const isSecondary = variant === "secondary";
  const wrapSegments = wrap ?? (!isSecondary && items.length > 4);

  return (
    <View
      testID={testID}
      accessibilityRole="tablist"
      style={[
        segStyles.container,
        wrapSegments && segStyles.containerWrap,
        style,
      ]}
    >
      {items.map((item) => {
        const isActive = value === item.key;
        const hasCount = item.count !== undefined;
        const isDangerActive = item.activeTone === "danger";
        const activeBg = isDangerActive ? colors.dangerSolid : colors.accentSolid;
        const activeFg = colors.accentOnSolid;
        const inactiveSemanticColor = resolveSegmentToneColor(colors, item.tone);
        const a11yLabel =
          item.accessibilityLabel ?? (hasCount ? `${item.label}, ${item.count}` : item.label);

        return (
          <TouchableOpacity
            key={item.key}
            testID={item.testID}
            disabled={item.disabled}
            activeOpacity={0.82}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive, disabled: Boolean(item.disabled) }}
            accessibilityLabel={a11yLabel}
            onPress={() => onChange(item.key)}
            style={[
              segStyles.segment,
              isSecondary ? segStyles.segmentSecondary : segStyles.segmentPrimary,
              wrapSegments && segStyles.segmentWrap,
              {
                backgroundColor: isActive ? activeBg : colors.cardBg,
                borderColor: isActive ? activeBg : colors.glassBorder,
              },
              item.disabled && segStyles.segmentDisabled,
            ]}
          >
            {isSecondary ? (
              <>
                <View style={segStyles.secondaryLeft}>
                  {item.icon ? (
                    <Ionicons
                      name={item.icon}
                      size={14}
                      color={isActive ? activeFg : inactiveSemanticColor}
                      style={segStyles.secondaryIcon}
                    />
                  ) : null}
                  <Text
                    style={[
                      segStyles.secondaryLabel,
                      {
                        fontFamily,
                        color: isActive ? activeFg : colors.textDark,
                        fontWeight: isActive ? "600" : "500",
                      },
                    ]}
                  >
                    {item.label}
                  </Text>
                </View>
                {hasCount && (
                  <Text
                    style={[
                      segStyles.secondaryCount,
                      {
                        fontFamily,
                        color: isActive ? activeFg : inactiveSemanticColor,
                      },
                    ]}
                  >
                    {String(item.count)}
                  </Text>
                )}
              </>
            ) : (
              <>
                <Text
                  style={[
                    segStyles.label,
                    {
                      fontFamily,
                      color: isActive ? activeFg : colors.textDark,
                      fontWeight: isActive ? "600" : "500",
                    },
                  ]}
                >
                  {item.label}
                </Text>
                {hasCount && (
                  <Text
                    style={[
                      segStyles.count,
                      {
                        fontFamily,
                        color: isActive ? activeFg : inactiveSemanticColor,
                      },
                    ]}
                  >
                    {String(item.count)}
                  </Text>
                )}
              </>
            )}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const segStyles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 6,
    marginBottom: 14,
  },
  containerWrap: {
    flexWrap: "wrap",
  },
  segment: {
    flex: 1,
    minWidth: 0,
    borderRadius: 10,
    borderWidth: 1,
  },
  segmentPrimary: {
    minHeight: 50,
    paddingHorizontal: 5,
    paddingVertical: 8,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  segmentSecondary: {
    minHeight: 44,
    paddingHorizontal: 7,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 5,
  },
  segmentWrap: {
    flexGrow: 1,
    flexBasis: "30%",
  },
  segmentDisabled: {
    opacity: 0.55,
  },
  label: {
    fontSize: 11.5,
    lineHeight: 15,
    textAlign: "center",
  },
  count: {
    fontSize: 16,
    lineHeight: 20,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
    textAlign: "center",
  },
  secondaryLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    flex: 1,
    minWidth: 0,
  },
  secondaryIcon: {
    flexShrink: 0,
  },
  secondaryLabel: {
    fontSize: 11.5,
    lineHeight: 15,
    flexShrink: 1,
  },
  secondaryCount: {
    fontSize: 13.5,
    lineHeight: 17,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
    flexShrink: 0,
    textAlign: "right",
  },
});
