import React from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/theme/ThemeContext';
import { PORTAL_SOFT_FOREST_COLORS } from '@/features/dashboard/portalHelpers';
import { PORTAL_FONT_FAMILY } from '@/features/dashboard/portalStyles';

export function ProfileSheet({
  visible,
  title,
  subtitle,
  busy,
  onClose,
  children,
  closable = true,
  variant = 'dialog',
  softForest = false,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  busy: boolean;
  closable?: boolean;
  variant?: 'dialog' | 'bottom-sheet';
  softForest?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { colors: c, isDark } = useTheme();
  const insets = React.useContext(SafeAreaInsetsContext) ?? { top: 0, bottom: 0, left: 0, right: 0 };
  const activeColors = softForest ? PORTAL_SOFT_FOREST_COLORS[isDark ? 'dark' : 'light'] : c;

  if (variant === 'bottom-sheet') {
    const sf = PORTAL_SOFT_FOREST_COLORS[isDark ? 'dark' : 'light'];
    return (
      <Modal
        visible={visible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!busy && closable) onClose();
        }}
      >
        <KeyboardAvoidingView
          style={profileStyles.bottomSheetOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            disabled={!closable || busy}
            onPress={() => {
              if (!busy && closable) onClose();
            }}
          />
          <View
            style={[
              profileStyles.bottomSheetCard,
              {
                backgroundColor: sf.cardBg,
                borderColor: sf.glassBorder,
                paddingBottom: Math.max(20, insets.bottom + 14),
              },
            ]}
          >
            <View style={[profileStyles.dragHandle, { backgroundColor: sf.borderControl }]} />
            <View style={profileStyles.bottomSheetHeading}>
              <View style={profileStyles.bottomSheetTitleCol}>
                <Text
                  accessibilityRole="header"
                  style={[profileStyles.bottomSheetTitle, { color: sf.textDark }]}
                >
                  {title}
                </Text>
                {Boolean(subtitle) && (
                  <Text style={[profileStyles.bottomSheetSubtitle, { color: sf.textSecondary }]}>
                    {subtitle}
                  </Text>
                )}
              </View>
              {closable && (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`Tutup ${title}`}
                  disabled={busy}
                  onPress={onClose}
                  style={[profileStyles.bottomSheetCloseBtn, { backgroundColor: sf.surfaceMuted }]}
                >
                  <Ionicons name="close" size={20} color={sf.textSecondary} />
                </TouchableOpacity>
              )}
            </View>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={profileStyles.bottomSheetContent}
            >
              {children}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!busy && closable) onClose();
      }}
    >
      <KeyboardAvoidingView
        style={[
          profileStyles.overlay,
          softForest && { backgroundColor: 'rgba(15, 23, 20, 0.45)' },
        ]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View
          style={[
            profileStyles.sheet,
            { backgroundColor: activeColors.cardBg, borderColor: activeColors.glassBorder },
          ]}
        >
          <View style={profileStyles.heading}>
            <Text
              accessibilityRole="header"
              style={[
                profileStyles.title,
                { color: activeColors.textDark },
                softForest && { fontFamily: PORTAL_FONT_FAMILY, fontSize: 19, fontWeight: '600' },
              ]}
            >
              {title}
            </Text>
            {closable && (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`Tutup ${title}`}
                disabled={busy}
                onPress={onClose}
                style={profileStyles.iconButton}
              >
                <Ionicons name="close" size={22} color={activeColors.textMuted} />
              </TouchableOpacity>
            )}
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={profileStyles.content}>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function ProfileSaveButton({
  label,
  busy,
  onPress,
  softForest = false,
  style,
}: {
  label: string;
  busy: boolean;
  onPress: () => void;
  softForest?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors: c, isDark } = useTheme();
  const sf = PORTAL_SOFT_FOREST_COLORS[isDark ? 'dark' : 'light'];
  const bg = softForest ? sf.accentSolid : c.accentSolid;
  const fg = softForest ? sf.accentOnSolid : c.accentOnSolid;

  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={busy}
      onPress={onPress}
      activeOpacity={0.85}
      style={[
        softForest ? profileStyles.sfPrimaryBtn : profileStyles.button,
        { backgroundColor: bg, opacity: busy ? 0.65 : 1 },
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Text
          style={[
            softForest ? profileStyles.sfBtnText : profileStyles.buttonText,
            { color: fg },
          ]}
        >
          {label}
        </Text>
      )}
    </TouchableOpacity>
  );
}

export function ProfileSecondaryButton({
  label,
  disabled = false,
  onPress,
  style,
}: {
  label: string;
  disabled?: boolean;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { isDark } = useTheme();
  const sf = PORTAL_SOFT_FOREST_COLORS[isDark ? 'dark' : 'light'];
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      activeOpacity={0.75}
      style={[
        profileStyles.sfSecondaryBtn,
        {
          backgroundColor: sf.cardBg,
          borderColor: sf.glassBorder,
          opacity: disabled ? 0.55 : 1,
        },
        style,
      ]}
    >
      <Text style={[profileStyles.sfBtnText, { color: sf.textDark }]}>{label}</Text>
    </TouchableOpacity>
  );
}

export const profileStyles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', alignItems: 'center', padding: 16 },
  sheet: { width: '100%', maxWidth: 480, maxHeight: '92%', borderRadius: 20, borderWidth: 1, padding: 16 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  title: { fontSize: 18, fontWeight: '700', flex: 1 },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { gap: 16, paddingBottom: 8 },
  group: { gap: 6 },
  label: { fontSize: 14, fontWeight: '600' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 12, fontSize: 16 },
  text: { fontSize: 14, lineHeight: 21 },
  button: { minHeight: 48, borderRadius: 12, padding: 12, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 15, fontWeight: '700' },
  preview: { width: 144, height: 144, borderRadius: 72, alignSelf: 'center' },

  // Soft Forest bottom-sheet styles (Profil Saya supporting modals only)
  bottomSheetOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 20, 0.45)',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  bottomSheetCard: {
    width: '100%',
    maxWidth: 640,
    maxHeight: '90%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  dragHandle: {
    width: 40,
    height: 4,
    borderRadius: 9999,
    alignSelf: 'center',
    marginBottom: 14,
  },
  bottomSheetHeading: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 16,
  },
  bottomSheetTitleCol: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  bottomSheetTitle: {
    fontFamily: PORTAL_FONT_FAMILY,
    fontSize: 19,
    lineHeight: 25,
    fontWeight: '600',
  },
  bottomSheetSubtitle: {
    fontFamily: PORTAL_FONT_FAMILY,
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '400',
  },
  bottomSheetCloseBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  bottomSheetContent: {
    gap: 14,
    paddingBottom: 4,
  },
  sfLabel: {
    fontFamily: PORTAL_FONT_FAMILY,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
  sfHintText: {
    fontFamily: PORTAL_FONT_FAMILY,
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '400',
  },
  sfInputRow: {
    minHeight: 46,
    borderRadius: 10,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sfInputField: {
    flex: 1,
    minWidth: 0,
    fontFamily: PORTAL_FONT_FAMILY,
    fontSize: Platform.OS === 'web' ? 16 : 14,
    lineHeight: 20,
    paddingVertical: 10,
    fontVariant: ['tabular-nums'],
  },
  sfAlertBox: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  sfAlertText: {
    flex: 1,
    minWidth: 0,
    fontFamily: PORTAL_FONT_FAMILY,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
  sfFooterDivider: {
    height: 1,
    marginTop: 4,
  },
  sfFooterActions: {
    gap: 10,
  },
  sfPrimaryBtn: {
    minHeight: 46,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sfSecondaryBtn: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sfBtnText: {
    fontFamily: PORTAL_FONT_FAMILY,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
  },
});
