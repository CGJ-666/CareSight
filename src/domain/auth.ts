export const LEGACY_AUTH_STORAGE_KEY = 'changhu-zhiyan:v1:auth';
export const LEGACY_DISPOSITION_STORAGE_KEY = 'changhu-zhiyan:v1:dispositions';

export interface AuthSession {
  username: string;
  displayName: string;
  role: string;
  /** ISO 时间，仅用于记录，不在界面展示。 */
  loginAt: string;
}

export type LoginResult = { ok: true } | { ok: false; message: string };

/** 提交前的本地非空校验；账号密码是否正确由后端认证接口判定。 */
export function validateLogin(username: string, password: string): LoginResult {
  if (!username.trim()) return { ok: false, message: '请输入用户名 / 手机号' };
  if (!password) return { ok: false, message: '请输入密码' };
  return { ok: true };
}

export function isAuthSession(value: unknown): value is AuthSession {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.username === 'string' &&
    record.username.trim() !== '' &&
    typeof record.displayName === 'string' &&
    record.displayName.trim() !== '' &&
    typeof record.role === 'string' &&
    record.role.trim() !== '' &&
    typeof record.loginAt === 'string' &&
    record.loginAt.trim() !== ''
  );
}

/** 登录后仅允许回到站内路径，避免开放重定向与循环跳回登录页。 */
export function sanitizeRedirect(value: unknown): string {
  if (typeof value !== 'string') return '/';
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/';
  if (value === '/login' || value.startsWith('/login?') || value.startsWith('/login#')) return '/';
  return value;
}

export function clearLegacyAuthStorage(): void {
  try {
    window.localStorage.removeItem(LEGACY_AUTH_STORAGE_KEY);
    window.sessionStorage.removeItem(LEGACY_AUTH_STORAGE_KEY);
    window.localStorage.removeItem(LEGACY_DISPOSITION_STORAGE_KEY);
    window.sessionStorage.removeItem(LEGACY_DISPOSITION_STORAGE_KEY);
  } catch {
    // 浏览器禁用本地存储时无需清理。
  }
}
