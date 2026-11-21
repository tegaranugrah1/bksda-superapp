import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { getSessionVersion } from '@/lib/auth/tokenStorage';
import { Linking, Platform } from 'react-native';
import { FileShareError, openFile, shareFile } from '../share';

jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: jest.fn(),
  cacheDirectory: 'file:///cache/',
  makeDirectoryAsync: jest.fn(),
  copyAsync: jest.fn(),
  deleteAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(),
  shareAsync: jest.fn(),
}));

jest.mock('@/lib/auth/tokenStorage', () => ({ getSessionVersion: jest.fn(() => 1) }));

describe('file share helpers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getSessionVersion as jest.Mock).mockReturnValue(1);
    (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({
      exists: true,
      isDirectory: false,
      uri: 'file:///cache/surat-tugas.pdf',
      size: 1024,
      modificationTime: 1,
    });
    (Sharing.isAvailableAsync as jest.Mock).mockResolvedValue(true);
    (Sharing.shareAsync as jest.Mock).mockResolvedValue(undefined);
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true);
    jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  });

  it('opens a share sheet for an existing local file', async () => {
    await shareFile({
      localUri: 'file:///cache/surat-tugas.pdf',
      mimeType: 'application/pdf',
      dialogTitle: 'Bagikan Surat Tugas',
      uti: 'com.adobe.pdf',
    });

    expect(FileSystem.getInfoAsync).toHaveBeenCalledWith('file:///cache/surat-tugas.pdf');
    expect(Sharing.shareAsync).toHaveBeenCalledWith(expect.stringMatching(/^file:\/\/\/cache\/share\/surat-tugas-\d+-\d+\.pdf$/), {
      dialogTitle: 'Bagikan Surat Tugas',
      mimeType: 'application/pdf',
      UTI: 'com.adobe.pdf',
    });
  });

  it('strips leading dot-traversal and control characters from shared filenames', async () => {
    await shareFile({
      localUri: 'file:///cache/surat-tugas.pdf',
      filename: '...',
    });
    expect(Sharing.shareAsync).toHaveBeenCalledWith(
      expect.stringMatching(/^file:\/\/\/cache\/share\/surat-tugas-\d+-\d+\.pdf$/),
      expect.any(Object)
    );
  });

  it('throws a friendly missing-file error before sharing', async () => {
    (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({
      exists: false,
      isDirectory: false,
    });

    await expect(shareFile({ localUri: 'file:///cache/missing.pdf' })).rejects.toMatchObject({
      kind: 'missing',
      message: 'File tidak ditemukan atau sudah dihapus dari perangkat.',
    });
    expect(Sharing.shareAsync).not.toHaveBeenCalled();
  });

  it('throws a friendly error when share sheet is unavailable', async () => {
    (Sharing.isAvailableAsync as jest.Mock).mockResolvedValue(false);

    await expect(shareFile({ localUri: 'file:///cache/surat-tugas.pdf' })).rejects.toMatchObject({
      kind: 'share_unavailable',
      message: 'Fitur berbagi file tidak tersedia di perangkat ini.',
    });
  });

  it('opens an existing file with the device viewer when available', async () => {
    await openFile({ localUri: 'file:///cache/surat-tugas.pdf' });

    expect(Linking.canOpenURL).toHaveBeenCalledWith('file:///cache/surat-tugas.pdf');
    expect(Linking.openURL).toHaveBeenCalledWith('file:///cache/surat-tugas.pdf');
    expect(Sharing.shareAsync).not.toHaveBeenCalled();
  });

  it('falls back to share sheet when no direct viewer can open the file', async () => {
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(false);

    await openFile({ localUri: 'file:///cache/surat-tugas.pdf' });

    expect(Sharing.shareAsync).toHaveBeenCalledWith(expect.stringMatching(/^file:\/\/\/cache\/share\/surat-tugas-\d+-\d+\.pdf$/), {
      dialogTitle: 'Bagikan File',
      mimeType: undefined,
      UTI: undefined,
    });
  });

  it('maps unavailable viewer and share sheet to a friendly open error', async () => {
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(false);
    (Sharing.isAvailableAsync as jest.Mock).mockResolvedValue(false);

    await expect(openFile({ localUri: 'file:///cache/surat-tugas.pdf' })).rejects.toBeInstanceOf(
      FileShareError
    );
    await expect(openFile({ localUri: 'file:///cache/surat-tugas.pdf' })).rejects.toMatchObject({
      kind: 'open_unavailable',
      message: 'Tidak ada aplikasi yang dapat membuka file ini di perangkat.',
    });
  });

  it('rejects a file from an old session before touching the viewer', async () => {
    (getSessionVersion as jest.Mock).mockReturnValue(2);
    await expect(openFile({ localUri: 'file:///cache/dummy-A.pdf', sessionVersion: 1 })).rejects.toMatchObject({ kind: 'session' });
    expect(Linking.openURL).not.toHaveBeenCalled();
    expect(Sharing.shareAsync).not.toHaveBeenCalled();
    expect(FileSystem.deleteAsync).toHaveBeenCalledWith('file:///cache/dummy-A.pdf', { idempotent: true });
  });

  it('revokes a stale browser blob without triggering a download', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(Platform, 'OS')!;
    const original = URL.revokeObjectURL;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    URL.revokeObjectURL = jest.fn();
    try {
      (getSessionVersion as jest.Mock).mockReturnValue(2);
      await expect(shareFile({ localUri: 'blob:dummy-A', sessionVersion: 1 })).rejects.toMatchObject({ kind: 'session' });
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:dummy-A');
    } finally { Object.defineProperty(Platform, 'OS', descriptor); URL.revokeObjectURL = original; }
  });

  it('checks the session again after waiting for the viewer', async () => {
    jest.spyOn(Linking, 'canOpenURL').mockImplementation(async () => { (getSessionVersion as jest.Mock).mockReturnValue(2); return true; });
    await expect(openFile({ localUri: 'file:///cache/dummy-A.pdf', sessionVersion: 1 })).rejects.toMatchObject({ kind: 'session' });
    expect(Linking.openURL).not.toHaveBeenCalled();
    expect(Sharing.shareAsync).not.toHaveBeenCalled();
  });

  it('does not open the share sheet after a session change and removes both copies', async () => {
    (Sharing.isAvailableAsync as jest.Mock).mockImplementation(async () => { (getSessionVersion as jest.Mock).mockReturnValue(2); return true; });
    await expect(shareFile({ localUri: 'file:///cache/dummy-A.pdf', sessionVersion: 1 })).rejects.toMatchObject({ kind: 'session' });
    const copy = (FileSystem.copyAsync as jest.Mock).mock.calls[0][0].to;
    expect(Sharing.shareAsync).not.toHaveBeenCalled();
    expect(FileSystem.deleteAsync).toHaveBeenCalledWith(copy, { idempotent: true });
    expect(FileSystem.deleteAsync).toHaveBeenCalledWith('file:///cache/dummy-A.pdf', { idempotent: true });
  });
});
