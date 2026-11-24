import React, { useRef, useState } from 'react';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { usePortalResponsive, useTheme } from '@/theme/ThemeContext';
import { PORTAL_SOFT_FOREST_COLORS } from '@/features/dashboard/portalHelpers';
import { PORTAL_FONT_FAMILY } from '@/features/dashboard/portalStyles';
import { apiClient } from '@/lib/api/client';
import type { ApiError } from '@/types/api';
import {
  ProfileSaveButton,
  ProfileSecondaryButton,
  ProfileSheet,
  profileStyles as s,
} from './ProfileSheet';

export function ChangePasswordModal({
  visible,
  onClose,
  onSuccessLogout,
  mandatory = false,
}: {
  visible: boolean;
  mandatory?: boolean;
  onClose: () => void;
  onSuccessLogout: () => void;
}) {
  const { isDark } = useTheme();
  const r = usePortalResponsive();
  const c = PORTAL_SOFT_FOREST_COLORS[isDark ? 'dark' : 'light'];

  const [values, setValues] = useState(['', '', '']);
  const [shown, setShown] = useState([false, false, false]);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [focusedIdx, setFocusedIdx] = useState<number | null>(null);

  const stackActions = r.width < 340;
  const focusColor = isDark ? c.accentFg : c.accentSolid;

  const close = () => {
    if (lock.current) return;
    setValues(['', '', '']);
    setShown([false, false, false]);
    setError('');
    setSuccess(false);
    onClose();
    if (success) onSuccessLogout();
  };

  const save = async () => {
    if (lock.current) return;
    const [current, next, confirm] = values;
    if (!current) {
      setError('Kata sandi saat ini wajib diisi.');
      return;
    }
    if (next.length < 8) {
      setError('Kata sandi baru minimal 8 karakter.');
      return;
    }
    if (next === current) {
      setError('Kata sandi baru harus berbeda dari kata sandi saat ini.');
      return;
    }
    if (next !== confirm) {
      setError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await apiClient.post('/me/change-password', {
        current_password: current,
        new_password: next,
        new_password_confirmation: confirm,
      });
      setValues(['', '', '']);
      setSuccess(true);
    } catch (failure) {
      const e = failure as ApiError;
      setError(
        Object.values(e.fieldErrors || {}).flat().join('\n') ||
          e.message ||
          'Kata sandi belum dapat diperbarui. Coba lagi.'
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  return (
    <ProfileSheet
      visible={visible}
      variant="bottom-sheet"
      title="Ubah kata sandi"
      subtitle={
        success
          ? undefined
          : 'Minimal 8 karakter. Setelah disimpan, Anda perlu login kembali.'
      }
      closable={!mandatory || success}
      busy={busy}
      onClose={close}
    >
      {success ? (
        <>
          <View
            style={[
              s.sfAlertBox,
              { backgroundColor: c.successBg, borderColor: c.successBorder },
            ]}
          >
            <Ionicons name="checkmark-circle-outline" size={18} color={c.successFg} />
            <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
              <Text
                style={{
                  fontFamily: PORTAL_FONT_FAMILY,
                  fontSize: 14,
                  fontWeight: '600',
                  color: c.successFg,
                }}
              >
                Kata sandi berhasil diperbarui
              </Text>
              <Text style={[s.sfHintText, { color: c.textSecondary }]}>
                Silakan masuk kembali menggunakan kata sandi baru. Seluruh sesi sebelumnya telah diakhiri.
              </Text>
            </View>
          </View>
          <ProfileSaveButton
            label="Login ulang sekarang"
            busy={false}
            softForest
            onPress={close}
          />
        </>
      ) : (
        <>
          {!!error && (
            <View
              accessibilityRole="alert"
              style={[s.sfAlertBox, { backgroundColor: c.dangerBg, borderColor: c.dangerBorder }]}
            >
              <Ionicons name="alert-circle-outline" size={18} color={c.dangerFg} />
              <Text style={[s.sfAlertText, { color: c.dangerFg }]}>{error}</Text>
            </View>
          )}

          {['Kata sandi saat ini', 'Kata sandi baru', 'Konfirmasi kata sandi baru'].map(
            (label, i) => {
              const isFocused = focusedIdx === i;
              return (
                <View key={label} style={s.group}>
                  <Text style={[s.sfLabel, { color: c.textDark }]}>{label}</Text>
                  <View
                    style={[
                      s.sfInputRow,
                      {
                        backgroundColor: c.cardBg,
                        borderColor: isFocused ? focusColor : c.borderControl,
                        borderWidth: isFocused ? 1.5 : 1,
                        paddingRight: 4,
                      },
                    ]}
                  >
                    <Ionicons
                      name="lock-closed-outline"
                      size={18}
                      color={isFocused ? focusColor : c.textMuted}
                    />
                    <TextInput
                      accessibilityLabel={label}
                      value={values[i]}
                      onChangeText={(value) =>
                        setValues((prev) => prev.map((v, index) => (index === i ? value : v)))
                      }
                      onFocus={() => setFocusedIdx(i)}
                      onBlur={() => setFocusedIdx((prev) => (prev === i ? null : prev))}
                      editable={!busy}
                      secureTextEntry={!shown[i]}
                      autoCapitalize="none"
                      autoCorrect={false}
                      placeholder="Masukkan kata sandi"
                      placeholderTextColor={c.textMuted}
                      style={[s.sfInputField, { color: c.textDark }]}
                    />
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={`${shown[i] ? 'Sembunyikan' : 'Tampilkan'} ${label.toLowerCase()}`}
                      style={s.iconButton}
                      onPress={() =>
                        setShown((prev) => prev.map((v, index) => (index === i ? !v : v)))
                      }
                    >
                      <Ionicons
                        name={shown[i] ? 'eye-off-outline' : 'eye-outline'}
                        size={19}
                        color={c.textMuted}
                      />
                    </TouchableOpacity>
                  </View>
                </View>
              );
            }
          )}

          <View style={[s.sfFooterDivider, { backgroundColor: c.divider }]} />
          {mandatory ? (
            <View style={{ gap: 10 }}>
              <ProfileSaveButton
                label="Simpan kata sandi"
                busy={busy}
                softForest
                onPress={() => void save()}
              />
              <ProfileSecondaryButton
                label="Keluar akun"
                disabled={busy}
                onPress={() => {
                  setValues(['', '', '']);
                  onSuccessLogout();
                }}
              />
            </View>
          ) : (
            <View
              style={[
                s.sfFooterActions,
                { flexDirection: stackActions ? 'column-reverse' : 'row' },
              ]}
            >
              <ProfileSecondaryButton
                label="Batal"
                disabled={busy}
                onPress={close}
                style={!stackActions ? { flex: 1 } : undefined}
              />
              <ProfileSaveButton
                label="Simpan kata sandi"
                busy={busy}
                softForest
                onPress={() => void save()}
                style={!stackActions ? { flex: 1.4 } : undefined}
              />
            </View>
          )}
        </>
      )}
    </ProfileSheet>
  );
}
