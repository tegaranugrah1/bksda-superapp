import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Linking, Platform } from 'react-native';
import { getSessionVersion } from '@/lib/auth/tokenStorage';
import { sanitizeDocumentFilename } from './documentSanitize';

export type FileShareErrorKind = 'missing' | 'share_unavailable' | 'open_unavailable' | 'unknown' | 'session';

export class FileShareError extends Error {
  kind: FileShareErrorKind;

  constructor(kind: FileShareErrorKind, message: string) {
    super(message);
    this.name = 'FileShareError';
    this.kind = kind;
  }
}

export type ShareFileOptions = {
  sessionVersion?: number;
  localUri: string;
  mimeType?: string | null;
  dialogTitle?: string;
  uti?: string;
  filename?: string;
};

let shareId = 0;
export function assertFileSession(version: number, ...uris: string[]) {
  if (version === getSessionVersion()) return;
  for (const uri of uris) {
    try {
      if (Platform.OS === 'web') URL.revokeObjectURL(uri);
      else void FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
    } catch { /* Cleanup must not allow a stale file action to continue. */ }
  }
  throw new FileShareError('session', 'Sesi berubah. Silakan unduh kembali berkas.');
}

async function ensureLocalFile(localUri: string) {
  const info = await FileSystem.getInfoAsync(localUri);

  if (!info.exists || info.isDirectory) {
    throw new FileShareError('missing', 'File tidak ditemukan atau sudah dihapus dari perangkat.');
  }

  return info;
}

function sanitizeShareFilename(filename: string): string {
  return sanitizeDocumentFilename(filename, `surat-tugas-${Date.now()}-${++shareId}.pdf`, '_');
}

async function copyToShareableFile(localUri: string, filename?: string): Promise<string> {
  const directory = FileSystem.cacheDirectory;
  if (!directory) {
    throw new FileShareError('share_unavailable', 'Penyimpanan sementara perangkat tidak tersedia.');
  }

  const shareDirectory = `${directory}share/`;
  const targetName = filename
    ? sanitizeShareFilename(filename)
    : `surat-tugas-${Date.now()}-${++shareId}.pdf`;
  const shareUri = `${shareDirectory}${targetName}`;
  if (localUri === shareUri) {
    return shareUri;
  }
  await FileSystem.makeDirectoryAsync(shareDirectory, { intermediates: true });
  await FileSystem.copyAsync({ from: localUri, to: shareUri });
  return shareUri;
}

export async function shareFile({
  localUri,
  mimeType,
  dialogTitle = 'Bagikan File',
  uti,
  filename,
  sessionVersion = getSessionVersion(),
}: ShareFileOptions): Promise<void> {
  assertFileSession(sessionVersion, localUri);
  if (Platform.OS === 'web') {
    if (!localUri.startsWith('blob:')) throw new FileShareError('missing', 'File unduhan tidak valid.');
    const anchor = document.createElement('a');
    anchor.href = localUri;
    anchor.download = sanitizeShareFilename(filename || 'surat-tugas.pdf');
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor); anchor.click(); anchor.remove();
    setTimeout(() => URL.revokeObjectURL(localUri), 1000);
    return;
  }
  await ensureLocalFile(localUri);
  assertFileSession(sessionVersion, localUri);
  const shareUri = await copyToShareableFile(localUri, filename);

  const isSharingAvailable = await Sharing.isAvailableAsync();
  assertFileSession(sessionVersion, localUri, shareUri);
  if (!isSharingAvailable) {
    throw new FileShareError('share_unavailable', 'Fitur berbagi file tidak tersedia di perangkat ini.');
  }

  await Sharing.shareAsync(shareUri, {
    dialogTitle,
    mimeType: mimeType || undefined,
    UTI: uti,
  });
}

export async function openFile(options: ShareFileOptions): Promise<void> {
  if (Platform.OS === 'web') return shareFile(options);
  const version = options.sessionVersion ?? getSessionVersion();
  assertFileSession(version, options.localUri);
  await ensureLocalFile(options.localUri);

  try {
    const canOpen = await Linking.canOpenURL(options.localUri);
    assertFileSession(version, options.localUri);
    if (canOpen) {
      await Linking.openURL(options.localUri);
      return;
    }
  } catch (error) {
    if (error instanceof FileShareError && error.kind === 'session') throw error;
    // Fall through to share sheet fallback below.
  }

  try {
    await shareFile({ ...options, sessionVersion: version });
  } catch (error) {
    if (error instanceof FileShareError && error.kind === 'share_unavailable') {
      throw new FileShareError(
        'open_unavailable',
        'Tidak ada aplikasi yang dapat membuka file ini di perangkat.'
      );
    }

    throw error;
  }
}
