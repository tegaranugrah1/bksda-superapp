import React from "react";
import { StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from "react-native";
import type { ThemeColors } from "@/theme/ThemeContext";
import { PORTAL_FONT_FAMILY } from "./portalStyles";

export interface PortalSegmentItem {
  key: string;
  label: string;
  count?: number;
  testID?: string;
  disabled?: boolean;
}

interface PortalSegmentedControlProps {
  items: PortalSegmentItem[];
  value: string;
  onChange: (key: string) => void;
  colors: ThemeColors;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/** Reusable two-line segmented control enforcing actual counts above filter labels across all Mobile viewports. */
export function PortalSegmentedControl({
  items,
  value,
  onChange,
  colors,
  testID,
  style,
}: PortalSegmentedControlProps) {
  const inactiveLabelColor =
    "headerSubText" in colors ? (colors as { headerSubText: string }).headerSubText : colors.textSecondary;
  const wrapSegments = items.length > 4;

  return (
    <View
      testID={testID}
      accessibilityRole="tablist"
      style={[
        segStyles.container,
        { backgroundColor: colors.accentSoft },
        wrapSegments && segStyles.containerWrap,
        style,
      ]}
    >
      {items.map((item) => {
        const isActive = value === item.key;
        const hasCount = item.count !== undefined;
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
              isActive && { backgroundColor: colors.accentSolid },
              item.disabled && segStyles.segmentDisabled,
            ]}
          >
            {hasCount && (
              <Text
                style={[
                  segStyles.count,
                  { color: isActive ? colors.accentOnSolid : colors.accentFg },
                ]}
              >
                {String(item.count)}
              </Text>
            )}
            <Text
              style={[
                segStyles.label,
                {
                  color: isActive ? colors.accentOnSolid : inactiveLabelColor,
                  fontWeight: isActive ? "600" : "500",
                },
              ]}
            >
              {item.label}
            </Text>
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
    borderRadius: 12,
    padding: 4,
    gap: 4,
    marginBottom: 14,
  },
  containerWrap: {
    flexWrap: "wrap",
  },
  segment: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    borderRadius: 8,
    paddingHorizontal: 4,
    paddingVertical: 7,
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
  count: {
    fontFamily: PORTAL_FONT_FAMILY,
    fontSize: 14,
    lineHeight: 17,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
    textAlign: "center",
  },
  label: {
    fontFamily: PORTAL_FONT_FAMILY,
    fontSize: 11.5,
    lineHeight: 15,
    textAlign: "center",
  },
});
