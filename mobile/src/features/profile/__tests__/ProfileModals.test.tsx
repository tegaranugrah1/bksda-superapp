/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Text, TextInput } from 'react-native';
import { ThemeProvider } from '@/theme/ThemeContext';
import { useAuth } from '@/features/auth/AuthProvider';
import { apiClient } from '@/lib/api/client';
import { ProfileSettingsModal } from '../ProfileSettingsModal';
import { ChangePasswordModal } from '../ChangePasswordModal';
import { ProfileSheet } from '../ProfileSheet';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: (props: any) => require('react').createElement('Ionicons', props),
}));

jest.mock('@/features/auth/AuthProvider', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/lib/api/client', () => ({
  apiClient: {
    post: jest.fn(),
  },
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn().mockResolvedValue({ canceled: true }),
}));

function collectText(node: any): string {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  if (node.children) return node.children.map(collectText).join(' ');
  return '';
}

describe('Profile support modals visual alignment & functional integrity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 1,
        name: 'Tegar Anugrah, A.Md.Kom.',
        username: '199907072025061004',
        email: 'tegar@example.test',
        role: 'user',
        employee: {
          id: 10,
          name: 'Tegar Anugrah, A.Md.Kom.',
          nip: '199907072025061004',
          rank: 'Pengatur (II/c)',
          position: 'Pranata Komputer Terampil',
          department: 'Kantor Balai KSDA Kalimantan Timur',
          email: 'tegar@example.test',
          phone: '081234567890',
          is_active: true,
        },
      },
      employee: {
        id: 10,
        name: 'Tegar Anugrah, A.Md.Kom.',
        nip: '199907072025061004',
        rank: 'Pengatur (II/c)',
        position: 'Pranata Komputer Terampil',
        department: 'Kantor Balai KSDA Kalimantan Timur',
        email: 'tegar@example.test',
        phone: '081234567890',
        is_active: true,
      },
      refreshUser: jest.fn().mockResolvedValue(undefined),
    });
  });

  it('keeps ProfileSheet default dialog variant isolated while supporting bottom-sheet contact edit with validation', async () => {
    let dialogTree!: renderer.ReactTestRenderer;
    act(() => {
      dialogTree = renderer.create(
        <ThemeProvider>
          <ProfileSheet visible title="Dialog Standar" busy={false} onClose={jest.fn()}>
            <Text>Konten dialog</Text>
          </ProfileSheet>
        </ThemeProvider>
      );
    });
    expect(collectText(dialogTree.toJSON())).toContain('Dialog Standar');
    act(() => dialogTree.unmount());

    const onClose = jest.fn();
    const onSaved = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <ThemeProvider>
          <ProfileSettingsModal mode="contact" onClose={onClose} onSaved={onSaved} />
        </ThemeProvider>
      );
    });

    const text = collectText(tree.toJSON());
    expect(text).toContain('Edit informasi kontak');
    expect(text).toContain('Perbarui informasi kontak akun Anda.');
    expect(text).toContain('Batal');
    expect(text).toContain('Simpan perubahan');

    // Reject .local emails client-side without hitting API
    const emailInput = tree.root.findByProps({ accessibilityLabel: 'Email profil' });
    act(() => {
      emailInput.props.onChangeText('pegawai@bksda.local');
    });
    const saveBtn = tree.root.findByProps({ accessibilityLabel: 'Simpan perubahan' });
    await act(async () => {
      saveBtn.props.onPress();
    });
    expect(collectText(tree.toJSON())).toContain('Gunakan alamat email aktif yang valid.');
    expect(apiClient.post).not.toHaveBeenCalled();

    // Valid new email requires current password confirmation before posting
    act(() => {
      emailInput.props.onChangeText('baru@example.test');
    });
    await act(async () => {
      saveBtn.props.onPress();
    });
    expect(collectText(tree.toJSON())).toContain(
      'Isi kata sandi saat ini untuk mengonfirmasi perubahan email.'
    );
    expect(tree.root.findByProps({ accessibilityLabel: 'Kata sandi konfirmasi email' })).toBeTruthy();

    // Valid update posts cleanly
    const passInput = tree.root.findByProps({ accessibilityLabel: 'Kata sandi konfirmasi email' });
    act(() => {
      passInput.props.onChangeText('Secret123!');
    });
    (apiClient.post as jest.Mock).mockResolvedValueOnce({
      data: { message: 'Informasi kontak diperbarui.' },
    });
    await act(async () => {
      saveBtn.props.onPress();
    });
    expect(apiClient.post).toHaveBeenCalledWith('/me/update-profile', {
      email: 'baru@example.test',
      phone: '081234567890',
      current_password: 'Secret123!',
    });
    expect(onSaved).toHaveBeenCalledWith('Informasi kontak diperbarui.');

    act(() => tree.unmount());
  });

  it('keeps employment modal strictly read-only and preserves password policy & mandatory lock in ChangePasswordModal', async () => {
    let empTree!: renderer.ReactTestRenderer;
    act(() => {
      empTree = renderer.create(
        <ThemeProvider>
          <ProfileSettingsModal mode="employment" onClose={jest.fn()} onSaved={jest.fn()} />
        </ThemeProvider>
      );
    });
    expect(empTree.root.findAllByType(TextInput)).toHaveLength(0);
    const empText = collectText(empTree.toJSON());
    expect(empText).toContain('Data kepegawaian');
    expect(empText).toContain('199907072025061004');
    expect(empText).toContain('Tutup');
    act(() => empTree.unmount());

    const onClose = jest.fn();
    const onSuccessLogout = jest.fn();
    let passTree!: renderer.ReactTestRenderer;
    act(() => {
      passTree = renderer.create(
        <ThemeProvider>
          <ChangePasswordModal
            visible
            mandatory
            onClose={onClose}
            onSuccessLogout={onSuccessLogout}
          />
        </ThemeProvider>
      );
    });

    const passText = collectText(passTree.toJSON());
    expect(passText).toContain('Ubah kata sandi');
    expect(passText).toContain('Keluar akun');
    expect(passTree.root.findAllByProps({ accessibilityLabel: 'Tutup Ubah kata sandi' })).toHaveLength(0);

    // Enforces 8-char policy
    act(() => {
      passTree.root.findByProps({ accessibilityLabel: 'Kata sandi saat ini' }).props.onChangeText('OldPass1!');
      passTree.root.findByProps({ accessibilityLabel: 'Kata sandi baru' }).props.onChangeText('short');
    });
    await act(async () => {
      passTree.root.findByProps({ accessibilityLabel: 'Simpan kata sandi' }).props.onPress();
    });
    expect(collectText(passTree.toJSON())).toContain('Kata sandi baru minimal 8 karakter.');
    expect(apiClient.post).not.toHaveBeenCalled();

    act(() => passTree.unmount());
  });
});
