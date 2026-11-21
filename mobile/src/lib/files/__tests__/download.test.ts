import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import { apiClient } from '@/lib/api/client';
import { notifySession } from '@/lib/auth/sessionEvents';
import { getToken, getSessionVersion, clearToken } from '@/lib/auth/tokenStorage';
import { downloadAssignmentFile, downloadBmnMediaFile, FileDownloadError } from '../download';

jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  documentDirectory: 'file:///documents/',
  makeDirectoryAsync: jest.fn(),
  downloadAsync: jest.fn(),
  deleteAsync: jest.fn(),
}));

jest.mock('@/lib/auth/sessionEvents', () => ({ notifySession: jest.fn() }));

jest.mock('@/lib/auth/tokenStorage', () => ({
  getToken: jest.fn(),
  getSessionVersion: jest.fn(() => 1),
  clearToken: jest.fn(),
}));

jest.mock('@/lib/api/client', () => ({ apiClient: { defaults: { baseURL: "https://api.test.com/api" }, get: jest.fn() } }));

jest.mock('@/lib/api/config', () => ({
  config: {
    apiUrl: 'https://api.test.com/api',
  },
}));

beforeEach(() => { (getSessionVersion as jest.Mock).mockReturnValue(1); (FileSystem.deleteAsync as jest.Mock).mockResolvedValue(undefined); });

describe('downloadAssignmentFile', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getToken as jest.Mock).mockResolvedValue('secure-token');
    (FileSystem.downloadAsync as jest.Mock).mockResolvedValue({
      uri: 'file:///cache/surat-tugas/surat-tugas.pdf',
      status: 200,
      mimeType: 'application/pdf',
      headers: {},
    });
  });

  it('downloads personal assignment files through an authenticated API endpoint', async () => {
    const result = await downloadAssignmentFile({
      assignmentId: 'st-1',
      mode: 'personal',
      filename: 'ST.001/BKSDA/2026.pdf',
    });

    expect(FileSystem.makeDirectoryAsync).toHaveBeenCalledWith(expect.stringMatching(/^file:\/\/\/cache\/surat-tugas\/\d+-\d+\/$/), {
      intermediates: true,
    });
    expect(FileSystem.downloadAsync).toHaveBeenCalledWith(
      'https://api.test.com/api/surat-tugas/my/st-1/download',
      expect.stringMatching(/^file:\/\/\/cache\/surat-tugas\/\d+-\d+\/ST.001-BKSDA-2026\.pdf$/),
      {
        headers: {
          Accept: 'application/pdf,application/octet-stream',
          Authorization: 'Bearer secure-token',
          'X-Client': 'mobile',
        },
      }
    );
    expect(result).toEqual({
      sessionVersion: 1,
      localUri: 'file:///cache/surat-tugas/surat-tugas.pdf',
      filename: 'ST.001-BKSDA-2026.pdf',
      mimeType: 'application/pdf',
      status: 200,
    });
  });

  it('downloads management assignment files to document storage when requested', async () => {
    await downloadAssignmentFile({
      assignmentId: 42,
      mode: 'management',
      filename: 'surat tugas.pdf',
      storage: 'document',
    });

    expect(FileSystem.downloadAsync).toHaveBeenCalledWith(
      'https://api.test.com/api/surat-tugas/42/download',
      expect.stringMatching(/^file:\/\/\/documents\/surat-tugas\/\d+-\d+\/surat tugas\.pdf$/),
      expect.any(Object)
    );
  });

  it('strips traversal and control chars from downloaded filenames', async () => {
    const res = await downloadAssignmentFile({
      assignmentId: 42,
      mode: 'management',
      filename: "..\x07../evil\n.pdf",
    });
    expect(res.filename).toBe('-evil.pdf');
    expect((FileSystem.downloadAsync as jest.Mock).mock.calls[0][1]).toMatch(
      /^file:\/\/\/cache\/surat-tugas\/\d+-\d+\/-evil\.pdf$/
    );

    const fallbackRes = await downloadAssignmentFile({
      assignmentId: 42,
      filename: '...',
    });
    expect(fallbackRes.filename).toBe('surat-tugas.pdf');
  });

  it('rejects before downloading when no auth token is available', async () => {
    (getToken as jest.Mock).mockResolvedValue(null);

    await expect(downloadAssignmentFile({ assignmentId: 'st-1' })).rejects.toMatchObject({
      kind: 'auth',
      status: 401,
      message: 'Sesi Anda telah berakhir. Silakan login kembali.',
    });
    expect(FileSystem.downloadAsync).not.toHaveBeenCalled();
  });

  it('deletes failed downloads and returns a user-friendly not found error', async () => {
    (FileSystem.downloadAsync as jest.Mock).mockResolvedValue({
      uri: 'file:///cache/surat-tugas/surat-tugas.pdf',
      status: 404,
      mimeType: null,
      headers: {},
    });

    await expect(downloadAssignmentFile({ assignmentId: 'st-missing' })).rejects.toMatchObject({
      kind: 'not_found',
      status: 404,
      message: 'File Surat Tugas tidak ditemukan atau belum tersedia.',
    });
    expect(FileSystem.deleteAsync).toHaveBeenCalledWith((FileSystem.downloadAsync as jest.Mock).mock.calls[0][1], {
      idempotent: true,
    });
  });

  it('wraps filesystem failures as network download errors', async () => {
    (FileSystem.downloadAsync as jest.Mock).mockRejectedValue(new Error('native failure'));

    await expect(downloadAssignmentFile({ assignmentId: 'st-1' })).rejects.toBeInstanceOf(FileDownloadError);
    await expect(downloadAssignmentFile({ assignmentId: 'st-1' })).rejects.toMatchObject({
      kind: 'network',
      message: 'Koneksi internet terganggu. Silakan periksa koneksi Anda dan coba lagi.',
    });
  });
  it('expires the session on 401 even when deleting the partial file fails', async () => {
    (FileSystem.downloadAsync as jest.Mock).mockResolvedValue({ status: 401 });
    (FileSystem.deleteAsync as jest.Mock).mockRejectedValue(new Error('Dummy cache failure'));
    await expect(downloadAssignmentFile({ assignmentId: 'dummy-expired' })).rejects.toMatchObject({ status: 401, kind: 'auth' });
    expect(notifySession).toHaveBeenCalledWith({ type: 'expired' });
  });

});


describe('downloadBmnMediaFile', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getToken as jest.Mock).mockResolvedValue('dummy-header-only');
    (FileSystem.downloadAsync as jest.Mock).mockResolvedValue({ uri: 'file:///cache/bmn/document.pdf', status: 200, mimeType: 'application/pdf' });
  });
  it('strips legacy query credentials and downloads PDFs with an Authorization header', async () => {
    await downloadBmnMediaFile('/api/bmn/assets/17/document/bpkb/view?%74oken=old&v=9', 'document.pdf');
    expect(FileSystem.downloadAsync).toHaveBeenCalledWith('https://api.test.com/api/bmn/assets/17/document/bpkb/view?v=9', expect.stringMatching(/^file:\/\/\/cache\/bmn\/\d+-\d+\/document\.pdf$/), expect.objectContaining({headers: expect.objectContaining({Authorization:'Bearer dummy-header-only'})}));
  });
  it('rejects external and unrelated endpoints before reading credentials or downloading', async () => {
    for (const url of ['https://external.test/api/bmn/assets/17/document/bpkb/view','https://api.test.com/api/me','//external.test/api/bmn/power-of-attorneys/17/ktp']) {
      await expect(downloadBmnMediaFile(url)).rejects.toMatchObject({kind:'forbidden'});
    }
    expect(getToken).not.toHaveBeenCalled(); expect(FileSystem.downloadAsync).not.toHaveBeenCalled();
  });
});

it.each([200, 401])('rejects a pending native download from a previous session (%s) and preserves the new session', async status => {
  jest.clearAllMocks();
  let finish!: (value: unknown) => void;
  (getToken as jest.Mock).mockResolvedValue('dummy-A');
  (FileSystem.downloadAsync as jest.Mock).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const pending = downloadAssignmentFile({ assignmentId: 'dummy-A' });
  await new Promise(jest.requireActual('timers').setImmediate);
  const uri = (FileSystem.downloadAsync as jest.Mock).mock.calls[0][1];
  (getSessionVersion as jest.Mock).mockReturnValue(2);
  finish({ status, uri, mimeType: 'application/pdf' });
  await expect(pending).rejects.toMatchObject({ kind: 'auth' });
  expect(FileSystem.deleteAsync).toHaveBeenCalledWith(uri, { idempotent: true });
  expect(clearToken).not.toHaveBeenCalled();
  expect(notifySession).not.toHaveBeenCalled();
});

it('gives simultaneous downloads with the same filename distinct destinations', async () => {
  (getToken as jest.Mock).mockResolvedValue('dummy-A');
  (FileSystem.downloadAsync as jest.Mock).mockImplementation(async (_url, uri) => ({ uri, status: 200 }));
  const files = await Promise.all([downloadAssignmentFile({ assignmentId: 1 }), downloadAssignmentFile({ assignmentId: 2 })]);
  expect(files[0].localUri).not.toBe(files[1].localUri);
  expect(files.map(file => file.filename)).toEqual(['surat-tugas.pdf', 'surat-tugas.pdf']);
  expect(files.map(file => file.sessionVersion)).toEqual([1, 1]);
});

it('rejects a stale web response before creating a blob URL', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(Platform, 'OS')!;
  const original = URL.createObjectURL;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
  URL.createObjectURL = jest.fn();
  try {
    let finish!: (value: unknown) => void;
    (apiClient.get as jest.Mock).mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const pending = downloadAssignmentFile({ assignmentId: 'dummy-web-A' });
    (getSessionVersion as jest.Mock).mockReturnValue(2);
    finish({ data: { type: 'application/pdf' }, status: 200 });
    await expect(pending).rejects.toMatchObject({ kind: 'auth' });
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  } finally { Object.defineProperty(Platform, 'OS', descriptor); URL.createObjectURL = original; }
});
