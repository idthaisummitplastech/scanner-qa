import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  getServerOrigin,
  isNativeAndroid,
  tryFailoverServerOrigin,
} from './serverOrigin';

const API_BASE = '/api';

export {
  DEFAULT_APK_SERVER_ORIGIN,
  getCachedRemoteServerConfig,
  getServerOrigin,
  isNativeAndroid,
  parseServerQrPayload,
  setServerOrigin,
  syncRemoteServerEndpoint,
  testServerConnection,
  tryFailoverServerOrigin,
  validateServerOrigin,
} from './serverOrigin';

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const apiPath = normalized.startsWith('/api') ? normalized : `${API_BASE}${normalized}`;
  const origin = getServerOrigin();
  return origin ? `${origin}${apiPath}` : apiPath;
}

export function buildClientHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getToken();
  const headers: Record<string, string> = {
    ...(extra || {}),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (isNativeAndroid()) {
    headers['X-QGate-Client'] = 'capacitor-android';
  }
  return headers;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Gagal membaca file unduhan.'));
    reader.readAsDataURL(blob);
  });
}

export async function saveOrDownloadBlob(blob: Blob, filename: string): Promise<void> {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_') || 'download.bin';

  if (isNativeAndroid()) {
    const base64 = await blobToBase64(blob);
    const written = await Filesystem.writeFile({
      path: `${Date.now()}_${safeName}`,
      data: base64,
      directory: Directory.Cache,
    });
    await Share.share({
      title: safeName,
      url: written.uri,
      dialogTitle: `Simpan / Bagikan ${safeName}`,
    });
    return;
  }

  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Delay revoke so mobile Chrome/Safari PWA finishes reading the blob asynchronously
  window.setTimeout(() => window.URL.revokeObjectURL(url), 60_000);
}

export async function downloadAuthenticatedFile(endpoint: string, fallbackName: string): Promise<void> {
  const headers = buildClientHeaders();
  const response = await fetch(resolveApiUrl(endpoint), { headers });
  if (!response.ok) {
    let msg = 'Gagal mengunduh file dari server.';
    try {
      const data = await response.json();
      if (typeof data?.message === 'string' && data.message) msg = data.message;
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(msg, response.status);
  }
  const disposition = response.headers.get('Content-Disposition');
  let filename = fallbackName;
  if (disposition && disposition.indexOf('filename=') !== -1) {
    const matches = /filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/.exec(disposition);
    if (matches && matches[1]) filename = matches[1].replace(/['"]/g, '');
  }
  const blob = await response.blob();
  await saveOrDownloadBlob(blob, filename);
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public data?: Record<string, unknown>
  ) {
    super(message);
  }

  get fieldErrors(): { field: string; message: string; lineIndex?: number; defectIndex?: number }[] {
    const raw = this.data?.fieldErrors;
    return Array.isArray(raw) ? raw : [];
  }
}

export function getToken(): string | null {
  return localStorage.getItem('qgate_token');
}

export function setToken(token: string) {
  localStorage.setItem('qgate_token', token);
}

export function removeToken() {
  localStorage.removeItem('qgate_token');
}

export async function apiRequest<T = unknown>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  if (isNativeAndroid() && !getServerOrigin()) {
    throw new ApiError(
      'Alamat server belum diatur. Hubungi Super Admin untuk konfigurasi server aplikasi.',
      0
    );
  }

  const token = getToken();
  const headers = buildClientHeaders(options.headers as Record<string, string>);

  // If not FormData, default to application/json
  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  let response: Response;
  const initialOrigin = getServerOrigin();
  try {
    response = await fetch(resolveApiUrl(endpoint), {
      ...options,
      headers,
    });
  } catch {
    // On Android APK, try automatic failover to cached Internet/Fallback server URL before failing
    const failoverOrigin = isNativeAndroid()
      ? await tryFailoverServerOrigin(initialOrigin)
      : null;
    if (failoverOrigin) {
      try {
        response = await fetch(resolveApiUrl(endpoint), {
          ...options,
          headers,
        });
      } catch {
        throw new ApiError(
          'Gagal terhubung ke server Wi-Fi pabrik maupun cadangan internet. Periksa jaringan HP atau hubungi Super Admin.',
          0
        );
      }
    } else {
      throw new ApiError(
        isNativeAndroid()
          ? 'Gagal terhubung ke server. Periksa koneksi Wi-Fi pabrik atau internet.'
          : 'Gagal terhubung ke server backend.',
        0
      );
    }
  }

  if (!response.ok) {
    if (response.status === 401 && getToken() === token) {
      removeToken();
      if (typeof window !== 'undefined' && window.location && window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }

    let errorMsg = 'An error occurred while processing the server request.';
    let errorData: Record<string, unknown> | undefined;
    try {
      const errData = await response.json();
      errorData = errData && typeof errData === 'object' ? (errData as Record<string, unknown>) : undefined;
      if (typeof errData?.message === 'string' && errData.message) errorMsg = errData.message;
    } catch {
      // Fallback
    }
    throw new ApiError(errorMsg, response.status, errorData);
  }

  return response.json();
}

export function formatBytes(bytes: number, decimals = 2): string {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}
