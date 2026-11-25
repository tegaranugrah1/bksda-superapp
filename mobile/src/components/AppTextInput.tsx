import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
} from 'react-native';
import { useAppTheme } from '@/hooks/useAppTheme';
import type { ThemeColors } from '@/theme/ThemeContext';

export type AppTextInputProps = {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  error?: string;
  helperText?: string;
  secureTextEntry?: boolean;
  keyboardType?: 'default' | 'number-pad' | 'email-address';
  multiline?: boolean;
  disabled?: boolean;
  customColors?: ThemeColors;
};

export function AppTextInput({
  label,
  value,
  onChangeText,
  placeholder,
  error,
  helperText,
  secureTextEntry = false,
  keyboardType = 'default',
  multiline = false,
  disabled = false,
  customColors,
}: AppTextInputProps) {
  const { colors, spacing, radius, typography } = useAppTheme();
  const [isFocused, setIsFocused] = useState(false);

  const dangerColor = customColors?.dangerFg ?? customColors?.dangerSolid ?? colors.danger;
  const focusColor = customColors?.accentSolid ?? colors.primary;
  const idleBorderColor = customColors?.borderControl ?? customColors?.glassBorder ?? colors.border;
  const labelColor = customColors?.textDark ?? colors.foreground;
  const mutedColor = customColors?.textSecondary ?? customColors?.textMuted ?? colors.mutedForeground;
  const inputBg = disabled
    ? customColors?.surfaceMuted ?? colors.muted
    : customColors?.bgSurface ?? 'transparent';

  const getBorderColor = () => {
    if (error) {
      return dangerColor;
    }
    if (isFocused) {
      return focusColor;
    }
    return idleBorderColor;
  };

  return (
    <View style={styles.container}>
      {/* Label is always rendered */}
      <Text
        style={[
          styles.label,
          {
            color: error ? dangerColor : labelColor,
            fontSize: typography.fontSizes.sm,
            fontWeight: typography.fontWeights.medium,
            marginBottom: spacing.xs,
          },
        ]}
      >
        {label}
      </Text>

      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={mutedColor}
        secureTextEntry={secureTextEntry}
        keyboardType={keyboardType}
        multiline={multiline}
        editable={!disabled}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        accessibilityLabel={label}
        accessibilityHint={helperText}
        accessibilityState={{
          disabled,
        }}
        // Screen reader custom invalid flag
        aria-invalid={!!error}
        style={[
          styles.input,
          {
            color: labelColor,
            borderColor: getBorderColor(),
            borderRadius: radius.md,
            padding: spacing.md,
            fontSize: typography.fontSizes.md,
            backgroundColor: inputBg,
            minHeight: multiline ? 100 : 48,
          },
        ]}
      />

      {/* Error text is visible below input */}
      {error ? (
        <Text
          accessibilityLiveRegion="assertive"
          style={[
            styles.errorText,
            {
              color: dangerColor,
              fontSize: typography.fontSizes.xs,
              marginTop: spacing.xs,
            },
          ]}
        >
          {error}
        </Text>
      ) : helperText ? (
        <Text
          style={[
            styles.helperText,
            {
              color: mutedColor,
              fontSize: typography.fontSizes.xs,
              marginTop: spacing.xs,
            },
          ]}
        >
          {helperText}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    marginBottom: 16,
  },
  label: {
    alignSelf: 'flex-start',
  },
  input: {
    borderWidth: 1,
    width: '100%',
  },
  errorText: {
    alignSelf: 'flex-start',
  },
  helperText: {
    alignSelf: 'flex-start',
  },
});
