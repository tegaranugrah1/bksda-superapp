export const SAFE_DOCUMENT_DATA_URL_RE =
  /^data:(application\/pdf|image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\r\n]+)$/i;

export function safeBase64DocumentToBlob(dataUrl: string): Blob | null {
  try {
    const match = String(dataUrl || '').match(SAFE_DOCUMENT_DATA_URL_RE);
    if (!match || typeof atob !== 'function' || typeof Blob === 'undefined') return null;
    const mimeType = match[1].toLowerCase();
    const binary = atob(match[2].replace(/\s+/g, ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mimeType });
  } catch {
    return null;
  }
}

export function sanitizeDocumentFilename(
  filename?: string | null,
  fallback = 'dokumen.pdf',
  spaceReplacement = ' ',
): string {
  const noCtrl = Array.from(String(filename || ''))
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 0x20 && code !== 0x7f;
    })
    .join('');
  const cleaned = noCtrl
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, spaceReplacement)
    .replace(/^\.+/, '')
    .trim();
  const normalized = spaceReplacement === '_' ? cleaned.replace(/^_+/, '') : cleaned;
  return normalized || fallback;
}

export function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );
}
