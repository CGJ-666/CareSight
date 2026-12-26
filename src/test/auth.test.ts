import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearLegacyAuthStorage,
  isAuthSession,
  LEGACY_AUTH_STORAGE_KEY,
  LEGACY_DISPOSITION_STORAGE_KEY,
  sanitizeRedirect,
  validateLogin,
  type AuthSession,
} from '@/domain/auth';

const VALID_SESSION: AuthSession = {
  username: 'admin',
  displayName: '医保监管员',
  role: '医保监管员',
  loginAt: '2026-12-25T10:00:00.000Z',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('登录本地校验', () => {
  it('仅校验账号密码非空，不替代后端认证', () => {
    expect(validateLogin('', '')).toEqual({ ok: false, message: '请输入用户名 / 手机号' });
    expect(validateLogin('   ', '任意密码')).toEqual({ ok: false, message: '请输入用户名 / 手机号' });
    expect(validateLogin('admin', '')).toEqual({ ok: false, message: '请输入密码' });
    expect(validateLogin('admin', 'CareSight@2026')).toEqual({ ok: true });
  });
});

describe('会话结构校验', () => {
  it('合法会话通过校验', () => {
    expect(isAuthSession(VALID_SESSION)).toBe(true);
  });

  it('非法结构或空字段被拒绝', () => {
    expect(isAuthSession(null)).toBe(false);
    expect(isAuthSession([])).toBe(false);
    expect(isAuthSession({ ...VALID_SESSION, username: '' })).toBe(false);
    expect(isAuthSession({ ...VALID_SESSION, username: '   ' })).toBe(false);
    expect(isAuthSession({ ...VALID_SESSION, displayName: '   ' })).toBe(false);
    expect(isAuthSession({ ...VALID_SESSION, role: '' })).toBe(false);
    expect(isAuthSession({ ...VALID_SESSION, loginAt: 123 })).toBe(false);
    expect(isAuthSession({ username: 'admin' })).toBe(false);
  });
});

describe('登录后跳转地址清洗', () => {
  it('保留站内深链与查询参数', () => {
    expect(sanitizeRedirect('/replay/KP-025?t=12&clue=7')).toBe('/replay/KP-025?t=12&clue=7');
    expect(sanitizeRedirect('/search?inst=inst-qinghe')).toBe('/search?inst=inst-qinghe');
    expect(sanitizeRedirect('/ledger?period=7d')).toBe('/ledger?period=7d');
  });

  it('拒绝外部地址、循环登录页与非字符串', () => {
    expect(sanitizeRedirect(undefined)).toBe('/');
    expect(sanitizeRedirect(null)).toBe('/');
    expect(sanitizeRedirect('')).toBe('/');
    expect(sanitizeRedirect('//evil.example')).toBe('/');
    expect(sanitizeRedirect('https://evil.example')).toBe('/');
    expect(sanitizeRedirect('/\\evil.example')).toBe('/');
    expect(sanitizeRedirect('/login')).toBe('/');
    expect(sanitizeRedirect('/login?foo=1')).toBe('/');
    expect(sanitizeRedirect('/login#top')).toBe('/');
  });
});

describe('旧本地存储清理', () => {
  it('清理旧登录与处置键，不影响其他本地数据', () => {
    const localStore = new Map<string, string>([
      [LEGACY_AUTH_STORAGE_KEY, '{"username":"demo"}'],
      [LEGACY_DISPOSITION_STORAGE_KEY, '{"0":{"review":"dismissed"}}'],
      ['unrelated', 'keep'],
    ]);
    const sessionStore = new Map<string, string>([[LEGACY_AUTH_STORAGE_KEY, 'demo']]);
    const makeStorage = (store: Map<string, string>) => ({
      removeItem: (key: string) => store.delete(key),
      getItem: (key: string) => store.get(key) ?? null,
    });
    vi.stubGlobal('window', {
      localStorage: makeStorage(localStore),
      sessionStorage: makeStorage(sessionStore),
    });

    clearLegacyAuthStorage();

    expect(localStore.has(LEGACY_AUTH_STORAGE_KEY)).toBe(false);
    expect(localStore.has(LEGACY_DISPOSITION_STORAGE_KEY)).toBe(false);
    expect(localStore.get('unrelated')).toBe('keep');
    expect(sessionStore.has(LEGACY_AUTH_STORAGE_KEY)).toBe(false);
  });

  it('无浏览器环境时不抛错', () => {
    expect(() => clearLegacyAuthStorage()).not.toThrow();
  });
});
