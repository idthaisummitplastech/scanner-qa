const API_BASE = '/api';
export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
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
    try {
      const errData = await response.json();
      if (errData.message) errorMsg = errData.message;
    } catch {
      // Fallback
    }
    throw new ApiError(errorMsg, response.status);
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
