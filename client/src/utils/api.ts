const API_BASE = '/api';

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return normalized.startsWith('/api') ? normalized : `${API_BASE}${normalized}`;
}

export async function downloadAuthenticatedFile(endpoint: string, fallbackName: string): Promise<void> {
  const token = getToken();
  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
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
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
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
  const token = getToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  // If not FormData, default to application/json
  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  });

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
