import { Capacitor } from '@capacitor/core';

export const SERVER_URL_STORAGE_KEY = 'qgate_server_url';
export const REMOTE_CONFIG_STORAGE_KEY = 'qgate_remote_server_config_v1';
export const SERVER_ORIGIN_MIGRATION_KEY = 'qgate_server_migrated_v205';
export const LAN_DEV_SERVER_ORIGIN = 'http://192.168.2.10:3011';
export const DEFAULT_APK_SERVER_ORIGIN = LAN_DEV_SERVER_ORIGIN;

export interface ServerOriginValidation {
  valid: boolean;
  normalized: string;
  isLanHttp: boolean;
  error?: string;
}

export interface RemoteServerConfigCache {
  primary_server_url: string;
  public_internet_url: string;
  fallback_server_urls: string[];
  active_mode: 'lan_dev' | 'internet' | 'auto';
  effective_url: string;
  failover_candidates: string[];
  force_switch_clients: boolean;
  apk_version_label: string;
  updated_at: string;
  synced_at: string;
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
      error: 'URL server wajib diisi (contoh: http://192.168.2.10:3011 atau https://qgate.perusahaan.com).',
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
      error: 'Hanya protokol http:// (Wi-Fi lokal) atau https:// (internet publik) yang didukung.',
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
      error: 'Masukkan origin server saja tanpa path tambahan (contoh: http://192.168.2.10:3011).',
    };
  }

  const isHttp = parsed.protocol === 'http:';
  if (isHttp && !isPrivateOrLocalHost(parsed.hostname)) {
    return {
      valid: false,
      normalized: '',
      isLanHttp: false,
      error: 'Domain publik atau internet wajib menggunakan HTTPS (https://...). HTTP hanya diizinkan untuk IP Wi-Fi lokal.',
    };
  }

  return {
    valid: true,
    normalized: parsed.origin,
    isLanHttp: isHttp,
  };
}

export function parseServerQrPayload(raw: string): string | null {
  const text = (raw || '').trim();
  if (!text) return null;
  const stripped = text.startsWith('QGATE_SERVER::') ? text.slice('QGATE_SERVER::'.length).trim() : text;
  const check = validateServerOrigin(stripped);
  return check.valid ? check.normalized : null;
}

export function getServerOrigin(): string {
  if (!isNativeAndroid()) {
    return '';
  }

  try {
    const saved = localStorage.getItem(SERVER_URL_STORAGE_KEY);
    if (saved) {
      const check = validateServerOrigin(saved);
      if (check.valid) {
        // One-time auto-migration from expired quick tunnel to LAN Dev origin only when explicitly using default LAN build
        if (
          check.normalized === LAN_DEV_SERVER_ORIGIN &&
          localStorage.getItem(SERVER_ORIGIN_MIGRATION_KEY) !== '1'
        ) {
          localStorage.setItem(SERVER_ORIGIN_MIGRATION_KEY, '1');
        }
        return check.normalized;
      }
    }
  } catch {
    // Ignore storage access failures
  }

  const envOrigin = import.meta.env?.VITE_API_ORIGIN;
  if (typeof envOrigin === 'string' && envOrigin.trim()) {
    const check = validateServerOrigin(envOrigin);
    if (check.valid) return check.normalized;
  }

  return DEFAULT_APK_SERVER_ORIGIN;
}

export function setServerOrigin(rawInput: string): string {
  const check = validateServerOrigin(rawInput);
  if (!check.valid) {
    throw new Error(check.error || 'URL server tidak valid.');
  }
  localStorage.setItem(SERVER_ORIGIN_MIGRATION_KEY, '1');
  localStorage.setItem(SERVER_URL_STORAGE_KEY, check.normalized);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('qgate:server-switched', { detail: { origin: check.normalized } }));
  }
  return check.normalized;
}

export function getCachedRemoteServerConfig(): RemoteServerConfigCache | null {
  try {
    const raw = localStorage.getItem(REMOTE_CONFIG_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as RemoteServerConfigCache;
  } catch {
    return null;
  }
}

export async function testServerConnection(rawInput: string, timeoutMs = 5500): Promise<{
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
  const timer = setTimeout(() => controller.abort(), timeoutMs);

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
        ? 'Koneksi timeout. Pastikan HP terhubung ke Wi-Fi pabrik atau internet.'
        : 'Tidak dapat menjangkau server. Periksa IP/port, firewall, atau jaringan HP Anda.',
    };
  } finally {
    clearTimeout(timer);
  }
}

let failoverInFlight: Promise<string | null> | null = null;

/**
 * When the current server origin fails on Android APK (e.g. operator moved from
 * factory Wi-Fi LAN to mobile internet, or server migrated to public domain),
 * automatically probe cached failover candidates and promote the first healthy server.
 */
export async function tryFailoverServerOrigin(failedOrigin: string): Promise<string | null> {
  if (!isNativeAndroid()) return null;
  if (failoverInFlight) return failoverInFlight;

  failoverInFlight = (async () => {
    const cached = getCachedRemoteServerConfig();
    const candidates = Array.from(
      new Set(
        [
          cached?.effective_url || '',
          cached?.public_internet_url || '',
          cached?.primary_server_url || '',
          ...(cached?.failover_candidates || []),
          DEFAULT_APK_SERVER_ORIGIN,
          LAN_DEV_SERVER_ORIGIN,
          'https://medal-scroll-columbus-edges.trycloudflare.com',
        ].filter((u) => Boolean(u) && u !== failedOrigin)
      )
    );

    for (const candidate of candidates) {
      const check = await testServerConnection(candidate, 3000);
      if (check.ok && check.normalized) {
        setServerOrigin(check.normalized);
        return check.normalized;
      }
    }
    return null;
  })().finally(() => {
    failoverInFlight = null;
  });

  return failoverInFlight;
}

/**
 * Syncs remote server configuration published by Super Admin (/api/app-config/endpoint).
 * If Super Admin switched active server to an Internet URL and enabled force_switch_clients,
 * verifies reachability first and smoothly migrates this APK without manual reconfiguration.
 */
export async function syncRemoteServerEndpoint(): Promise<{
  switched: boolean;
  newOrigin?: string;
  config?: RemoteServerConfigCache;
}> {
  if (!isNativeAndroid()) return { switched: false };

  const currentOrigin = getServerOrigin();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);

  try {
    const res = await fetch(`${currentOrigin}/api/app-config/endpoint`, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'X-QGate-Client': 'capacitor-android',
      },
    });
    if (!res.ok) return { switched: false };
    const data = (await res.json().catch(() => null)) as
      | (Omit<RemoteServerConfigCache, 'synced_at'> & { success?: boolean })
      | null;
    if (!data?.success || !data.effective_url) return { switched: false };

    const cachePayload: RemoteServerConfigCache = {
      primary_server_url: data.primary_server_url || DEFAULT_APK_SERVER_ORIGIN,
      public_internet_url: data.public_internet_url || '',
      fallback_server_urls: Array.isArray(data.fallback_server_urls) ? data.fallback_server_urls : [],
      active_mode: data.active_mode || 'lan_dev',
      effective_url: data.effective_url,
      failover_candidates: Array.isArray(data.failover_candidates) ? data.failover_candidates : [],
      force_switch_clients: Boolean(data.force_switch_clients),
      apk_version_label: data.apk_version_label || '2.0.0',
      updated_at: data.updated_at || new Date().toISOString(),
      synced_at: new Date().toISOString(),
    };
    localStorage.setItem(REMOTE_CONFIG_STORAGE_KEY, JSON.stringify(cachePayload));

    if (cachePayload.force_switch_clients && cachePayload.effective_url !== currentOrigin) {
      const targetCheck = await testServerConnection(cachePayload.effective_url, 4000);
      if (targetCheck.ok && targetCheck.normalized) {
        setServerOrigin(targetCheck.normalized);
        return { switched: true, newOrigin: targetCheck.normalized, config: cachePayload };
      }
    }

    return { switched: false, config: cachePayload };
  } catch {
    // Current origin unreachable -> attempt automatic failover to cached internet/fallback URL
    const failoverOrigin = await tryFailoverServerOrigin(currentOrigin);
    if (failoverOrigin) {
      return { switched: true, newOrigin: failoverOrigin };
    }
    return { switched: false };
  } finally {
    clearTimeout(timer);
  }
}
