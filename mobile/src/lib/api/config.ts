import { NativeModules, Platform } from 'react-native';

const APP_ENV = process.env.EXPO_PUBLIC_APP_ENV || (__DEV__ ? 'development' : 'production');
const REQUIRE_HTTPS = !__DEV__ || APP_ENV === 'production';
function resolveDevHost(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined') return window.location.hostname || '127.0.0.1';
  const script = NativeModules.SourceCode?.scriptURL;
  try {
    if (script) return new URL(script).hostname || '127.0.0.1';
  } catch { /* Local development fallback. */ }
  return '127.0.0.1';
}

function getApiUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  let value = configured;
  if (!value && Platform.OS === 'web' && typeof window !== 'undefined' && (window.location.protocol === 'https:' || REQUIRE_HTTPS)) {
    value = `${window.location.origin}/api`;
  }
  if (!value && !REQUIRE_HTTPS) {
    value = `http://${resolveDevHost()}:8000/api`;
  }
  if (!value) throw new Error('EXPO_PUBLIC_API_URL HTTPS wajib disetel untuk build produksi.');
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('Konfigurasi alamat API tidak valid.');
  if (url.protocol !== 'https:' && (REQUIRE_HTTPS || (Platform.OS === 'web' && typeof window !== 'undefined' && window.location.protocol === 'https:'))) throw new Error('Koneksi API wajib menggunakan HTTPS.');
  if (!REQUIRE_HTTPS && (url.hostname === '127.0.0.1' || url.hostname === 'localhost')) {
    url.hostname = resolveDevHost();
    return url.toString().replace(/\/$/, '');
  }
  return value.replace(/\/$/, '');
}

export const config = { apiUrl: getApiUrl(), appEnv: APP_ENV, isDev: APP_ENV === 'development', isProd: APP_ENV === 'production' };
