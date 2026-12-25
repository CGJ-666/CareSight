import { describe, expect, it } from 'vitest';
import {
  DEFAULT_IDENTITY,
  isAuthSession,
  sanitizeRedirect,
  validateLogin,
  type AuthSession,
} from '@/domain/auth';

const VALID_SESSION: AuthSession = {
  username: '监管员01',
  displayName: DEFAULT_IDENTITY.displayName,
  role: DEFAULT_IDENTITY.role,
  loginAt: '2026-12-25T10:00:00.000Z',
};

describe('登录校验', () => {
  it('账号或密码为空时给出明确提示', () => {
    expect(validateLogin('', '')).toEqual({ ok: false, message: '请输入用户名 / 手机号' });
    expect(validateLogin('   ', '任意密码')).toEqual({ ok: false, message: '请输入用户名 / 手机号' });
    expect(validateLogin('任意账号', '')).toEqual({ ok: false, message: '请输入密码' });
  });

  it('填写任意非空账号与密码均可登录', () => {
    expect(validateLogin('chzy', '123456')).toEqual({ ok: true });
    expect(validateLogin('张三', 'abc')).toEqual({ ok: true });
    expect(validateLogin('13800000000', '手机号登录')).toEqual({ ok: true });
    expect(validateLogin('  test-user  ', 'p')).toEqual({ ok: true });
  });
});

describe('会话结构校验', () => {
  it('合法会话通过校验', () => {
    expect(isAuthSession(VALID_SESSION)).toBe(true);
    expect(isAuthSession({ ...VALID_SESSION, username: 'anyone' })).toBe(true);
  });

  it('非法结构或空用户名被拒绝', () => {
    expect(isAuthSession(null)).toBe(false);
    expect(isAuthSession([])).toBe(false);
    expect(isAuthSession({ ...VALID_SESSION, username: '' })).toBe(false);
    expect(isAuthSession({ ...VALID_SESSION, username: '   ' })).toBe(false);
    expect(isAuthSession({ ...VALID_SESSION, displayName: '   ' })).toBe(false);
    expect(isAuthSession({ ...VALID_SESSION, role: '' })).toBe(false);
    expect(isAuthSession({ ...VALID_SESSION, loginAt: 123 })).toBe(false);
    expect(isAuthSession({ username: 'anyone' })).toBe(false);
  });
});

describe('登录后跳转地址清洗', () => {
  it('保留站内深链与查询参数', () => {
    expect(sanitizeRedirect('/replay/KP-025?t=12&clue=CL-KP-025-SD')).toBe('/replay/KP-025?t=12&clue=CL-KP-025-SD');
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
