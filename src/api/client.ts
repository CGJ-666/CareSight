export const API_PREFIX = '/api/v1';
export const UNAUTHORIZED_EVENT = 'caresight:unauthorized';

export class ApiError extends Error {
  status: number;
  errors?: unknown;

  constructor(message: string, status: number, errors?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.errors = errors;
  }
}

export interface ApiRequestOptions {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
}

function isLoginRequest(path: string): boolean {
  return path.startsWith('/auth/login/');
}

export function getCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const parts = document.cookie ? document.cookie.split(';') : [];
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${name}=`)) {
      return decodeURIComponent(trimmed.slice(name.length + 1));
    }
  }
  return null;
}

function notifyUnauthorized(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  }
}

async function parseErrorPayload(response: Response): Promise<{ message: string; errors?: unknown }> {
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    const data = await response.json().catch(() => null);
    if (data && typeof data === 'object') {
      const record = data as Record<string, unknown>;
      if (typeof record.message === 'string' && record.message) {
        return { message: record.message, errors: record.errors };
      }
      if (typeof record.detail === 'string' && record.detail) {
        return { message: record.detail };
      }
    }
    return { message: `请求失败（${response.status}）` };
  }
  const text = await response.text().catch(() => '');
  if (text && text.length < 200) return { message: text };
  return { message: `请求失败（${response.status}）` };
}

export async function apiFetch<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const method = (options.method ?? (options.body !== undefined ? 'POST' : 'GET')).toUpperCase();
  const unsafe = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
  const bodyText = options.body !== undefined ? JSON.stringify(options.body) : undefined;

  const send = () => {
    const headers = new Headers();
    headers.set('Accept', 'application/json');
    if (bodyText !== undefined) headers.set('Content-Type', 'application/json');
    if (unsafe) {
      const token = getCookie('csrftoken');
      if (token) headers.set('X-CSRFToken', token);
    }
    return fetch(`${API_PREFIX}${path}`, {
      method,
      headers,
      body: bodyText,
      credentials: 'same-origin',
      signal: options.signal,
    });
  };

  let response = await send();
  if (response.status === 403 && unsafe) {
    const probe = await parseErrorPayload(response.clone());
    if (/csrf/i.test(probe.message)) {
      await fetch(`${API_PREFIX}/auth/csrf/`, { credentials: 'same-origin', signal: options.signal });
      response = await send();
    }
  }

  if (response.status === 401 && !isLoginRequest(path)) {
    notifyUnauthorized();
  }

  if (!response.ok) {
    const { message, errors } = await parseErrorPayload(response);
    throw new ApiError(message, response.status, errors);
  }

  if (response.status === 204) return undefined as T;
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    return (await response.json()) as T;
  }
  return (await response.text()) as unknown as T;
}

export interface DownloadResult {
  blob: Blob;
  filename: string;
}

export function parseFilenameFromDisposition(disposition: string | null, fallback = 'download'): string {
  if (!disposition) return fallback;
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      // 忽略非法编码并继续尝试普通 filename。
    }
  }
  const plainMatch = /filename="?([^";]+)"?/i.exec(disposition);
  if (plainMatch?.[1]) return plainMatch[1].trim();
  return fallback;
}

export async function apiDownload(path: string, fallbackFilename?: string): Promise<DownloadResult> {
  const headers = new Headers();
  headers.set('Accept', '*/*');
  const response = await fetch(`${API_PREFIX}${path}`, {
    method: 'GET',
    headers,
    credentials: 'same-origin',
  });
  if (response.status === 401) notifyUnauthorized();
  if (!response.ok) {
    const { message, errors } = await parseErrorPayload(response);
    throw new ApiError(message, response.status, errors);
  }
  const blob = await response.blob();
  const filename = parseFilenameFromDisposition(
    response.headers.get('content-disposition'),
    fallbackFilename ?? 'download',
  );
  return { blob, filename };
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof DOMException && error.name === 'AbortError') return '';
  if (error && typeof error === 'object' && 'name' in error && (error as { name?: string }).name === 'AbortError') {
    return '';
  }
  if (error instanceof Error && error.message) return error.message;
  return '请求失败，请检查网络连接或稍后重试';
}

export function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 500);
}
