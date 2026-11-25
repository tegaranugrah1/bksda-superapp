import React from "react";
import { StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from "react-native";
import type { ThemeColors } from "@/theme/ThemeContext";
import { PORTAL_FONT_FAMILY } from "./portalStyles";

export type SegmentTone = "primary" | "neutral" | "warning" | "info" | "success" | "danger";

export interface PortalSegmentItem {
  key: string;
  label: string;
  count?: number | string;
  tone?: SegmentTone;
  activeTone?: "primary" | "danger";
  testID?: string;
  disabled?: boolean;
}

interface PortalSegmentedControlProps {
  items: PortalSegmentItem[];
  value: string;
  onChange: (key: string) => void;
  colors: ThemeColors;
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

/** Reusable Individual Metric Segments control: separate cards, label above, semantic tabular count below. */
export function PortalSegmentedControl({
  items,
  value,
  onChange,
  colors,
  fontFamily = PORTAL_FONT_FAMILY,
  testID,
  style,
}: PortalSegmentedControlProps) {
  const wrapSegments = items.length > 4;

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
        const inactiveCountColor = resolveSegmentToneColor(colors, item.tone);

        return (
          <TouchableOpacity
            key={item.key}
            testID={item.testID}
            disabled={item.disabled}
            activeOpacity={0.82}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive, disabled: Boolean(item.disabled) }}
            accessibilityLabel={hasCount ? `${item.label}, ${item.count}` : item.label}
            onPress={() => onChange(item.key)}
            style={[
              segStyles.segment,
              wrapSegments && segStyles.segmentWrap,
              {
                backgroundColor: isActive ? activeBg : colors.cardBg,
                borderColor: isActive ? activeBg : colors.glassBorder,
              },
              item.disabled && segStyles.segmentDisabled,
            ]}
          >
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
                    color: isActive ? activeFg : inactiveCountColor,
                  },
                ]}
              >
                {String(item.count)}
              </Text>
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
    minHeight: 52,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 8,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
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
});
