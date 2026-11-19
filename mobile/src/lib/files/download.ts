import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import { apiClient } from '@/lib/api/client';
import { notifySession } from '@/lib/auth/sessionEvents';
import { getToken, clearToken, getSessionVersion } from '@/lib/auth/tokenStorage';
import { config } from '@/lib/api/config';
import { resolveBmnMediaUrl } from './bmnMedia';
import { AssignmentListMode } from '@/features/surat-tugas/types';

export type DownloadStorage = 'cache' | 'document';

export type DownloadFileOptions = {
  assignmentId: string | number;
  mode?: AssignmentListMode;
  filename?: string | null;
  storage?: DownloadStorage;
};

export type DownloadedFile = {
  sessionVersion: number;
  localUri: string;
  filename: string;
  mimeType?: string | null;
  status: number;
};

let downloadId = 0;
function assertDownloadSession(version: number) {
  if (version !== getSessionVersion()) throw new FileDownloadError('auth', 'Sesi berubah. Silakan unduh kembali berkas.');
}

export type FileDownloadErrorKind =
  | 'auth'
  | 'forbidden'
  | 'not_found'
  | 'server'
  | 'network'
  | 'unavailable';

export class FileDownloadError extends Error {
  kind: FileDownloadErrorKind;
  status?: number;

  constructor(kind: FileDownloadErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'FileDownloadError';
    this.kind = kind;
    this.status = status;
  }
}

function getAssignmentDownloadEndpoint(assignmentId: string | number, mode: AssignmentListMode) {
  const encodedId = encodeURIComponent(String(assignmentId));
  return mode === 'personal'
    ? `/surat-tugas/my/${encodedId}/download`
    : `/surat-tugas/${encodedId}/download`;
}

function buildApiUrl(endpoint: string) {
  return `${config.apiUrl.replace(/\/$/, '')}${endpoint}`;
}

function sanitizeFilename(filename?: string | null) {
  const fallback = 'surat-tugas.pdf';
  const cleaned = (filename || fallback)
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ');

  return cleaned || fallback;
}

function getBaseDirectory(storage: DownloadStorage) {
  const baseDirectory = storage === 'document' ? FileSystem.documentDirectory : FileSystem.cacheDirectory;

  if (!baseDirectory) {
    throw new FileDownloadError('unavailable', 'Penyimpanan file tidak tersedia di perangkat ini.');
  }

  return baseDirectory;
}

function getDownloadError(status: number) {
  if (status === 401) {
    return new FileDownloadError('auth', 'Sesi Anda telah berakhir. Silakan login kembali.', status);
  }

  if (status === 403) {
    return new FileDownloadError('forbidden', 'Anda tidak memiliki akses untuk mengunduh file ini.', status);
  }

  if (status === 404) {
    return new FileDownloadError('not_found', 'File Surat Tugas tidak ditemukan atau belum tersedia.', status);
  }

  if (status >= 500) {
    return new FileDownloadError('server', 'Server gagal menyiapkan file. Silakan coba lagi nanti.', status);
  }

  return new FileDownloadError('network', 'Gagal mengunduh file Surat Tugas.', status);
}

export async function downloadAssignmentFile({
  assignmentId,
  mode = 'personal',
  filename,
  storage = 'cache',
}: DownloadFileOptions): Promise<DownloadedFile> {
  return downloadApiFile(getAssignmentDownloadEndpoint(assignmentId, mode), filename, storage, 'surat-tugas');
}

export async function downloadBmnMediaFile(url: string, filename?: string | null): Promise<DownloadedFile> {
  const resolved = resolveBmnMediaUrl(url);
  if (!resolved) throw new FileDownloadError('forbidden', 'Alamat berkas BMN tidak diizinkan.');
  const target = new URL(resolved);
  const prefix = new URL(config.apiUrl).pathname.replace(/\/$/, '');
  return downloadApiFile(target.pathname.slice(prefix.length) + target.search, filename || 'Dokumen_BMN.pdf', 'cache', 'bmn');
}

async function downloadApiFile(endpoint: string, filename: string | null | undefined, storage: DownloadStorage, folder: string): Promise<DownloadedFile> {
  const safeFilename = sanitizeFilename(filename);
  const version = getSessionVersion();
  if (Platform.OS === 'web') {
    const response = await apiClient.get<Blob>(endpoint, { responseType: 'blob' });
    assertDownloadSession(version);
    return { sessionVersion: version, localUri: URL.createObjectURL(response.data), filename: safeFilename, mimeType: response.data.type, status: response.status };
  }
  const token = await getToken();
  assertDownloadSession(version);
  if (!token) {
    if (version === getSessionVersion()) notifySession({ type: 'expired' });
    throw new FileDownloadError('auth', 'Sesi Anda telah berakhir. Silakan login kembali.', 401);
  }

  const directory = `${getBaseDirectory(storage)}${folder}/${Date.now()}-${++downloadId}/`;
  const localUri = `${directory}${safeFilename}`;
  const downloadUrl = buildApiUrl(endpoint);

  try {
    await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
    assertDownloadSession(version);

    const result = await FileSystem.downloadAsync(downloadUrl, localUri, {
      headers: {
        Accept: 'application/pdf,application/octet-stream',
        Authorization: `Bearer ${token}`,
        'X-Client': 'mobile',
      },
    });

    assertDownloadSession(version);

    if (result.status < 200 || result.status >= 300) {
      if (result.status === 401 && version === getSessionVersion()) {
        try { await clearToken(); } finally { notifySession({ type: 'expired' }); }
      }
      throw getDownloadError(result.status);
    }

    return {
      sessionVersion: version,
      localUri: result.uri,
      filename: safeFilename,
      mimeType: result.mimeType,
      status: result.status,
    };
  } catch (error) {
    try { await FileSystem.deleteAsync(localUri, { idempotent: true }); }
    catch { /* Cache cleanup must not mask the download error. */ }
    if (error instanceof FileDownloadError) {
      throw error;
    }

    throw new FileDownloadError(
      'network',
      'Koneksi internet terganggu. Silakan periksa koneksi Anda dan coba lagi.'
    );
  }
}
