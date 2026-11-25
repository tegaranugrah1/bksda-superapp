import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '@/hooks/useAppTheme';
import type { ThemeColors } from '@/theme/ThemeContext';

export type CustomSectionCardColors = ThemeColors & {
  headingText?: string;
};

export type SectionCardProps = {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children?: React.ReactNode;
  customColors?: CustomSectionCardColors;
};

export function SectionCard({
  title,
  subtitle,
  action,
  children,
  customColors,
}: SectionCardProps) {
  const { colors, spacing, radius, typography, shadows } = useAppTheme();
  const cardBg = customColors?.cardBg ?? colors.card;
  const borderCol = customColors?.glassBorder ?? colors.border;
  const titleCol = customColors?.headingText ?? customColors?.textDark ?? colors.foreground;
  const subtitleCol = customColors?.textSecondary ?? colors.mutedForeground;

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: cardBg,
          borderRadius: radius.lg,
          padding: spacing.lg,
          borderColor: borderCol,
          borderWidth: 1,
          ...shadows.sm, // Using a clean, subtle shadow
        },
      ]}
    >
      {/* Header Container */}
      <View style={[styles.header, { marginBottom: spacing.md }]}>
        <View accessibilityRole="header" style={styles.titleContainer}>
          <Text
            style={[
              styles.title,
              {
                color: titleCol,
                fontSize: typography.fontSizes.lg,
                fontWeight: typography.fontWeights.bold,
              },
            ]}
          >
            {title}
          </Text>
          {subtitle && (
            <Text
              style={[
                styles.subtitle,
                {
                  color: subtitleCol,
                  fontSize: typography.fontSizes.xs,
                  marginTop: spacing.xs,
                },
              ]}
            >
              {subtitle}
            </Text>
          )}
        </View>
        {action && <View style={styles.actionContainer}>{action}</View>}
      </View>

      {/* Content Container */}
      <View style={styles.content}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    marginBottom: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  titleContainer: {
    flex: 1,
    paddingRight: 8,
  },
  title: {
    flexShrink: 1,
  },
  subtitle: {
    flexShrink: 1,
  },
  actionContainer: {
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  content: {
    width: '100%',
  },
});
