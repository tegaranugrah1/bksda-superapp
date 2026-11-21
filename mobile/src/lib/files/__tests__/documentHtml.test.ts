import {
  escapeDocumentData,
  protectDocumentHtml,
  printDocument,
  safeBase64DocumentToBlob,
  safeDocumentImage,
  sanitizeDocumentFilename,
} from '../documentHtml';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import { getSessionVersion } from '@/lib/auth/tokenStorage';
import { Platform } from 'react-native';
jest.mock('expo-print', () => ({ printToFileAsync: jest.fn() }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));
jest.mock('expo-file-system/legacy', () => ({ deleteAsync: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/lib/auth/tokenStorage', () => ({ getSessionVersion: jest.fn(() => 1) }));
beforeEach(() => { jest.clearAllMocks(); (getSessionVersion as jest.Mock).mockReturnValue(1); });
it('keeps document text as text and rejects executable image URLs', () => {
  const data = escapeDocumentData({ name: '<img src=x onerror="alert(1)">', items: ['A & B'], count: 0 });
  expect(data.name).toBe('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
  expect(data.items).toEqual(['A &amp; B']); expect(data.count).toBe(0);
  expect(safeDocumentImage('javascript:alert(1)')).toBe('');
  expect(safeDocumentImage('data:image/svg+xml,<svg onload="alert(1)"/>')).toBe('');
  expect(safeDocumentImage('https://images.example.test/photo.png')).toBe('https://images.example.test/photo.png');
  expect(protectDocumentHtml('<html><head></head></html>')).toContain("default-src 'none'");
  expect(safeBase64DocumentToBlob('data:text/html;base64,PHNjcmlwdD4=')).toBeNull();
  expect(safeBase64DocumentToBlob('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull();
  const validPdfBlob = safeBase64DocumentToBlob('data:application/pdf;base64,JVBERi0xLjQ=');
  expect(validPdfBlob).toBeInstanceOf(Blob);
  expect(validPdfBlob?.type).toBe('application/pdf');
  expect(sanitizeDocumentFilename('../evil\n.pdf')).toBe('-evil.pdf');
  expect(sanitizeDocumentFilename('../evil  name\n.pdf')).toBe('-evil name.pdf');
  expect(sanitizeDocumentFilename('..', 'fallback.pdf')).toBe('fallback.pdf');
});
it('exports a real native PDF with a matching MIME type', async () => {
  (Print.printToFileAsync as jest.Mock).mockResolvedValue({ uri: 'file:///cache/dummy.pdf' });
  (Sharing.isAvailableAsync as jest.Mock).mockResolvedValue(true);
  await printDocument('<html><head></head><body>Dummy document</body></html>');
  expect(Sharing.shareAsync).toHaveBeenCalledWith('file:///cache/dummy.pdf', { UTI: '.pdf', mimeType: 'application/pdf' });
});

it.each(['generate', 'availability'])('does not share a PDF if the session changes during %s', async stage => {
  (Print.printToFileAsync as jest.Mock).mockImplementation(async () => {
    if (stage === 'generate') (getSessionVersion as jest.Mock).mockReturnValue(2);
    return { uri: 'file:///cache/dummy-A.pdf' };
  });
  (Sharing.isAvailableAsync as jest.Mock).mockImplementation(async () => {
    if (stage === 'availability') (getSessionVersion as jest.Mock).mockReturnValue(2);
    return true;
  });
  await expect(printDocument('<html><head></head><body>Dummy A</body></html>')).rejects.toMatchObject({ kind: 'session' });
  expect(Sharing.shareAsync).not.toHaveBeenCalled();
  expect(FileSystem.deleteAsync).toHaveBeenCalledWith('file:///cache/dummy-A.pdf', { idempotent: true });
});

it('removes an old browser print frame before it can print in another session', async () => {
  const platform = Object.getOwnPropertyDescriptor(Platform, 'OS')!;
  const documentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const frame: any = { style: {}, setAttribute: jest.fn(), remove: jest.fn(), contentWindow: { focus: jest.fn(), print: jest.fn() } };
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => frame, body: { appendChild: jest.fn() } } });
  try {
    const pending = printDocument('<html><head></head><body>Dummy A</body></html>');
    (getSessionVersion as jest.Mock).mockReturnValue(2);
    frame.onload();
    await expect(pending).rejects.toMatchObject({ kind: 'session' });
    expect(frame.contentWindow.print).not.toHaveBeenCalled();
    expect(frame.remove).toHaveBeenCalled();
  } finally {
    Object.defineProperty(Platform, 'OS', platform);
    if (documentDescriptor) Object.defineProperty(globalThis, 'document', documentDescriptor);
    else delete (globalThis as any).document;
  }
});
