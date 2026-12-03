import { Capacitor } from '@capacitor/core';

export const SERVER_URL_STORAGE_KEY = 'qgate_server_url';

export interface ServerOriginValidation {
  valid: boolean;
  normalized: string;
  isLanHttp: boolean;
  error?: string;
}

export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isPrivateOrLocalHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return false;
  if (host === 'localhost' || host === '::1') return true;
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  const match172 = host.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (match172) {
    const second = Number(match172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  if (!host.includes('.') && /^[a-z0-9-]+$/i.test(host)) return true;
  return /\.(local|lan|internal)$/i.test(host);
}

export function validateServerOrigin(rawInput: string): ServerOriginValidation {
  const trimmed = (rawInput || '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    return {
      valid: false,
      normalized: '',
      isLanHttp: false,
      error: 'URL server wajib diisi (contoh: http://192.168.x.x:3011 atau https://qgate.perusahaan.com).',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      normalized: '',
      isLanHttp: false,
      error: 'Format URL server tidak valid. Sertakan http:// atau https://.',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalized: '',
      isLanHttp: false,
      error: 'Hanya protokol http:// (Wi-Fi lokal) atau https:// (Cloudflare) yang didukung.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      normalized: '',
      isLanHttp: false,
      error: 'URL server tidak boleh berisi kredensial username/password.',
    };
  }

  if ((parsed.pathname && parsed.pathname !== '/') || parsed.search || parsed.hash) {
    return {
      valid: false,
      normalized: '',
      isLanHttp: false,
      error: 'Masukkan origin server saja tanpa path tambahan (contoh: http://192.168.1.10:3011).',
    };
  }

  const isHttp = parsed.protocol === 'http:';
  if (isHttp && !isPrivateOrLocalHost(parsed.hostname)) {
    return {
      valid: false,
      normalized: '',
      isLanHttp: false,
      error: 'Domain publik atau Cloudflare wajib menggunakan HTTPS (https://...). HTTP hanya diizinkan untuk IP Wi-Fi lokal.',
    };
  }

  return {
    valid: true,
    normalized: parsed.origin,
    isLanHttp: isHttp,
  };
}

export function getServerOrigin(): string {
  if (!isNativeAndroid()) {
    return '';
  }

  try {
    const saved = localStorage.getItem(SERVER_URL_STORAGE_KEY);
    if (saved) {
      const check = validateServerOrigin(saved);
      if (check.valid) return check.normalized;
    }
  } catch {
    // Ignore storage access failures in non-browser contexts
  }

  const envOrigin = import.meta.env?.VITE_API_ORIGIN;
  if (typeof envOrigin === 'string' && envOrigin.trim()) {
    const check = validateServerOrigin(envOrigin);
    if (check.valid) return check.normalized;
  }

  return '';
}

export function setServerOrigin(rawInput: string): string {
  const check = validateServerOrigin(rawInput);
  if (!check.valid) {
    throw new Error(check.error || 'URL server tidak valid.');
  }
  localStorage.setItem(SERVER_URL_STORAGE_KEY, check.normalized);
  return check.normalized;
}

export async function testServerConnection(rawInput: string): Promise<{
  ok: boolean;
  normalized: string;
  latencyMs: number;
  message: string;
}> {
  const check = validateServerOrigin(rawInput);
  if (!check.valid) {
    return {
      ok: false,
      normalized: '',
      latencyMs: 0,
      message: check.error || 'URL server tidak valid.',
    };
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch(`${check.normalized}/api/health`, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...(isNativeAndroid() ? { 'X-QGate-Client': 'capacitor-android' } : {}),
      },
    });
    const latencyMs = Math.max(1, Date.now() - startedAt);
    if (!res.ok) {
      return {
        ok: false,
        normalized: check.normalized,
        latencyMs,
        message: `Server merespons HTTP ${res.status}. Pastikan alamat API System-QGate benar.`,
      };
    }
    const data = (await res.json().catch(() => null)) as { status?: string; app?: string } | null;
    if (data?.status !== 'online') {
      return {
        ok: false,
        normalized: check.normalized,
        latencyMs,
        message: 'Endpoint merespons tetapi bukan backend System-QGate yang valid.',
      };
    }
    return {
      ok: true,
      normalized: check.normalized,
      latencyMs,
      message: `Terhubung ke ${data.app || 'System-QGate'} (${latencyMs} ms).`,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - startedAt);
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      normalized: check.normalized,
      latencyMs,
      message: isAbort
        ? 'Koneksi timeout (>6 detik). Pastikan HP terhubung ke Wi-Fi pabrik atau internet Cloudflare.'
        : 'Tidak dapat menjangkau server. Periksa IP/port, firewall, atau jaringan HP Anda.',
    };
  } finally {
    clearTimeout(timer);
  }
}
