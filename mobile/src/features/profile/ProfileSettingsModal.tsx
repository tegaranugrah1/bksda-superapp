import React, { useRef, useState } from 'react';
import { Image, Platform, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { apiClient } from '@/lib/api/client';
import { useAuth } from '@/features/auth/AuthProvider';
import { usePortalResponsive, useTheme } from '@/theme/ThemeContext';
import { PORTAL_SOFT_FOREST_COLORS } from '@/features/dashboard/portalHelpers';
import { PORTAL_FONT_FAMILY } from '@/features/dashboard/portalStyles';
import {
  ProfileSaveButton,
  ProfileSecondaryButton,
  ProfileSheet,
  profileStyles as s,
} from './ProfileSheet';
import type { ApiError } from '@/types/api';

export type ProfileSetting = 'contact' | 'photo' | 'employment';

export function ProfileSettingsModal({
  mode,
  onClose,
  onSaved,
}: {
  mode: ProfileSetting;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { user, employee, refreshUser } = useAuth();
  const { isDark } = useTheme();
  const r = usePortalResponsive();
  const c = PORTAL_SOFT_FOREST_COLORS[isDark ? 'dark' : 'light'];

  const person = employee || user?.employee;
  const [email, setEmail] = useState(person?.email || user?.email || '');
  const [phone, setPhone] = useState(person?.phone || '');
  const [password, setPassword] = useState('');
  const [photo, setPhoto] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const [focusedField, setFocusedField] = useState<'email' | 'phone' | 'password' | null>(null);

  const changingEmail =
    !!email.trim() && email.trim().toLowerCase() !== (user?.email || '').trim().toLowerCase();

  const title =
    mode === 'contact'
      ? 'Edit informasi kontak'
      : mode === 'photo'
      ? 'Ubah foto profil'
      : 'Data kepegawaian';

  const subtitle =
    mode === 'contact'
      ? 'Perbarui informasi kontak akun Anda.'
      : mode === 'photo'
      ? 'Gunakan foto JPG, PNG, atau WebP maksimal 10 MB.'
      : 'Informasi pangkat, jabatan, dan unit kerja resmi.';

  const stackActions = r.width < 340;
  const focusColor = isDark ? c.accentFg : c.accentSolid;

  const inputRowStyle = (field: 'email' | 'phone' | 'password') => [
    s.sfInputRow,
    {
      backgroundColor: c.cardBg,
      borderColor: focusedField === field ? focusColor : c.borderControl,
      borderWidth: focusedField === field ? 1.5 : 1,
    },
  ];

  const choosePhoto = async () => {
    setError('');
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['image/jpeg', 'image/png', 'image/webp'],
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const file = result.assets[0];
      if (
        !/\.(jpe?g|png|webp)$/i.test(file.name) ||
        (file.mimeType && !['image/jpeg', 'image/png', 'image/webp'].includes(file.mimeType))
      ) {
        setError('Pilih foto JPG, PNG atau WebP.');
        return;
      }
      if ((file.size || 0) > 10 * 1024 * 1024) {
        setError('Ukuran foto maksimal 10 MB.');
        return;
      }
      setPhoto(file);
    } catch {
      setError('Foto belum dapat dibuka. Silakan pilih kembali.');
    }
  };

  const save = async () => {
    if (lock.current) return;
    setError('');
    if (mode === 'contact') {
      if (
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
        email.trim().toLowerCase().endsWith('.local')
      ) {
        setError('Gunakan alamat email aktif yang valid.');
        return;
      }
      if (
        person &&
        (phone.trim().length > 20 ||
          (phone.trim() && !/^[0-9+\-\s()]+$/.test(phone.trim())))
      ) {
        setError('Nomor telepon maksimal 20 karakter: angka, +, -, spasi atau tanda kurung.');
        return;
      }
      if (changingEmail && !password) {
        setError('Isi kata sandi saat ini untuk mengonfirmasi perubahan email.');
        return;
      }
    } else if (!photo || !person) {
      setError('Pilih foto profil terlebih dahulu.');
      return;
    }

    lock.current = true;
    setBusy(true);
    try {
      let response;
      if (mode === 'contact') {
        response = await apiClient.post('/me/update-profile', {
          email: email.trim(),
          ...(person ? { phone: phone.trim() } : {}),
          ...(changingEmail ? { current_password: password } : {}),
        });
      } else {
        const body = new FormData();
        if (Platform.OS === 'web') {
          const blob = photo!.file || (await fetch(photo!.uri).then((res) => res.blob()));
          if (
            !blob ||
            blob.size > 10 * 1024 * 1024 ||
            !['image/jpeg', 'image/png', 'image/webp'].includes(blob.type)
          ) {
            throw new Error('Pilih foto JPG, PNG atau WebP maksimal 10 MB.');
          }
          body.append('foto', blob, photo!.name);
        } else {
          body.append('foto', {
            uri: photo!.uri,
            name: photo!.name,
            type: photo!.mimeType || 'image/jpeg',
          } as any);
        }
        response = await apiClient.post('/me/update-photo', body, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
      }
      setPassword('');
      await refreshUser();
      onSaved(
        response.data?.message || response.data?.data?.message || 'Profil berhasil diperbarui.'
      );
    } catch (failure) {
      const e = failure as ApiError;
      setError(
        Object.values(e.fieldErrors || {}).flat().join('\n') ||
          e.message ||
          'Profil belum dapat disimpan. Coba lagi.'
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const employmentRows: [string, string | null | undefined][] = person
    ? [
        ['Nama', person.name],
        ['NIP / Identitas pegawai', person.nip],
        ['Pangkat / Golongan', person.rank],
        ['Jabatan', person.position],
        ['Unit kerja', person.department],
        ['Status pegawai', person.is_active ? 'Aktif' : 'Nonaktif'],
      ]
    : [];

  return (
    <ProfileSheet visible variant="bottom-sheet" title={title} subtitle={subtitle} busy={busy} onClose={onClose}>
      {!!error && (
        <View
          accessibilityRole="alert"
          style={[s.sfAlertBox, { backgroundColor: c.dangerBg, borderColor: c.dangerBorder }]}
        >
          <Ionicons name="alert-circle-outline" size={18} color={c.dangerFg} />
          <Text style={[s.sfAlertText, { color: c.dangerFg }]}>{error}</Text>
        </View>
      )}

      {mode === 'contact' && (
        <>
          <View style={s.group}>
            <Text style={[s.sfLabel, { color: c.textDark }]}>Email</Text>
            <View style={inputRowStyle('email')}>
              <Ionicons
                name="mail-outline"
                size={18}
                color={focusedField === 'email' ? focusColor : c.textMuted}
              />
              <TextInput
                accessibilityLabel="Email profil"
                value={email}
                onChangeText={setEmail}
                onFocus={() => setFocusedField('email')}
                onBlur={() => setFocusedField((prev) => (prev === 'email' ? null : prev))}
                editable={!busy}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={254}
                placeholder="nama@instansi.go.id"
                placeholderTextColor={c.textMuted}
                style={[s.sfInputField, { color: c.textDark }]}
              />
            </View>
          </View>

          {!!person && (
            <View style={s.group}>
              <Text style={[s.sfLabel, { color: c.textDark }]}>Nomor telepon</Text>
              <View style={inputRowStyle('phone')}>
                <Ionicons
                  name="call-outline"
                  size={18}
                  color={focusedField === 'phone' ? focusColor : c.textMuted}
                />
                <TextInput
                  accessibilityLabel="Nomor telepon profil"
                  value={phone}
                  onChangeText={setPhone}
                  onFocus={() => setFocusedField('phone')}
                  onBlur={() => setFocusedField((prev) => (prev === 'phone' ? null : prev))}
                  editable={!busy}
                  keyboardType="phone-pad"
                  maxLength={20}
                  placeholder="08xxxxxxxxxx"
                  placeholderTextColor={c.textMuted}
                  style={[s.sfInputField, { color: c.textDark }]}
                />
              </View>
            </View>
          )}

          {changingEmail && (
            <View style={s.group}>
              <Text style={[s.sfHintText, { color: c.textSecondary }]}>
                Perubahan email memerlukan kata sandi akun. Tautan verifikasi akan dikirim ke alamat baru.
              </Text>
              <View style={inputRowStyle('password')}>
                <Ionicons
                  name="lock-closed-outline"
                  size={18}
                  color={focusedField === 'password' ? focusColor : c.textMuted}
                />
                <TextInput
                  accessibilityLabel="Kata sandi konfirmasi email"
                  placeholder="Kata sandi saat ini"
                  placeholderTextColor={c.textMuted}
                  value={password}
                  onChangeText={setPassword}
                  onFocus={() => setFocusedField('password')}
                  onBlur={() => setFocusedField((prev) => (prev === 'password' ? null : prev))}
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!busy}
                  style={[s.sfInputField, { color: c.textDark }]}
                />
              </View>
            </View>
          )}

          <View style={[s.sfFooterDivider, { backgroundColor: c.divider }]} />
          <View
            style={[
              s.sfFooterActions,
              { flexDirection: stackActions ? 'column-reverse' : 'row' },
            ]}
          >
            <ProfileSecondaryButton
              label="Batal"
              disabled={busy}
              onPress={onClose}
              style={!stackActions ? { flex: 1 } : undefined}
            />
            <ProfileSaveButton
              label="Simpan perubahan"
              busy={busy}
              softForest
              onPress={() => void save()}
              style={!stackActions ? { flex: 1.4 } : undefined}
            />
          </View>
        </>
      )}

      {mode === 'photo' && (
        <>
          {photo ? (
            <View style={{ alignItems: 'center', gap: 10 }}>
              <Image
                source={{ uri: photo.uri }}
                style={[s.preview, { borderWidth: 1, borderColor: c.glassBorder }]}
                resizeMode="cover"
                accessibilityLabel="Pratinjau foto profil"
              />
              <Text
                style={{
                  fontFamily: PORTAL_FONT_FAMILY,
                  fontSize: 13,
                  color: c.textSecondary,
                  textAlign: 'center',
                }}
              >
                {photo.name}
              </Text>
            </View>
          ) : (
            <View
              style={{
                borderRadius: 14,
                borderWidth: 1,
                borderColor: c.glassBorder,
                backgroundColor: c.bgDark,
                padding: 16,
                alignItems: 'center',
                gap: 6,
              }}
            >
              <Ionicons name="image-outline" size={28} color={c.textMuted} />
              <Text style={[s.sfHintText, { color: c.textSecondary, textAlign: 'center' }]}>
                Pilih foto terbaru dari galeri atau penyimpanan perangkat Anda.
              </Text>
            </View>
          )}

          <View style={[s.sfFooterDivider, { backgroundColor: c.divider }]} />
          <View
            style={[
              s.sfFooterActions,
              { flexDirection: stackActions ? 'column-reverse' : 'row' },
            ]}
          >
            <ProfileSecondaryButton
              label="Batal"
              disabled={busy}
              onPress={onClose}
              style={!stackActions ? { flex: 1 } : undefined}
            />
            {photo ? (
              <ProfileSecondaryButton
                label="Pilih foto lain"
                disabled={busy}
                onPress={() => void choosePhoto()}
                style={!stackActions ? { flex: 1.2 } : undefined}
              />
            ) : (
              <ProfileSaveButton
                label="Pilih foto profil"
                busy={busy}
                softForest
                onPress={() => void choosePhoto()}
                style={!stackActions ? { flex: 1.4 } : undefined}
              />
            )}
          </View>
          {!!photo && (
            <ProfileSaveButton
              label="Simpan foto profil"
              busy={busy}
              softForest
              onPress={() => void save()}
            />
          )}
        </>
      )}

      {mode === 'employment' && (
        <>
          {!person ? (
            <Text style={[s.sfHintText, { color: c.textSecondary }]}>
              Akun ini belum terhubung dengan data pegawai.
            </Text>
          ) : (
            <>
              <View
                style={{
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: c.glassBorder,
                  backgroundColor: c.bgDark,
                  overflow: 'hidden',
                }}
              >
                {employmentRows.map(([label, value], idx) => (
                  <View
                    key={label}
                    style={[
                      { paddingHorizontal: 14, paddingVertical: 11, gap: 2 },
                      idx > 0 && { borderTopWidth: 1, borderTopColor: c.divider },
                    ]}
                  >
                    <Text
                      style={{
                        fontFamily: PORTAL_FONT_FAMILY,
                        fontSize: 12,
                        lineHeight: 16,
                        color: c.textSecondary,
                      }}
                    >
                      {label}
                    </Text>
                    <Text
                      selectable
                      style={{
                        fontFamily: PORTAL_FONT_FAMILY,
                        fontSize: 14,
                        lineHeight: 20,
                        fontWeight: '500',
                        fontVariant: ['tabular-nums'],
                        color: c.textDark,
                      }}
                    >
                      {value || 'Belum diisi'}
                    </Text>
                  </View>
                ))}
              </View>
              <Text style={[s.sfHintText, { color: c.textSecondary }]}>
                Perubahan pangkat, jabatan dan unit kerja dikelola melalui Kepegawaian. Hubungi admin kepegawaian bila data perlu dikoreksi.
              </Text>
            </>
          )}
          <ProfileSecondaryButton label="Tutup" onPress={onClose} />
        </>
      )}
    </ProfileSheet>
  );
}
