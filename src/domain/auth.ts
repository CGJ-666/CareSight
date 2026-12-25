export const AUTH_STORAGE_KEY = 'changhu-zhiyan:v1:auth';

export const DEFAULT_IDENTITY = {
  displayName: '医保监管员',
  role: '医保监管员',
} as const;

export interface AuthSession {
  username: string;
  displayName: string;
  role: string;
  /** ISO 时间，仅用于记录，不在界面展示。 */
  loginAt: string;
}

export type LoginResult = { ok: true } | { ok: false; message: string };

/** 演示环境登录校验：仅要求账号与密码非空，输入任意内容均可登录。 */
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
