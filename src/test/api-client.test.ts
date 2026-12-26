import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  apiDownload,
  apiFetch,
  ApiError,
  API_PREFIX,
  getCookie,
  parseFilenameFromDisposition,
  UNAUTHORIZED_EVENT,
} from '@/api/client';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Cookie 与文件名解析', () => {
  it('读取指定 Cookie 并解码', () => {
    vi.stubGlobal('document', { cookie: 'foo=1; csrftoken=abc%3D123; bar=2' });
    expect(getCookie('csrftoken')).toBe('abc=123');
    expect(getCookie('missing')).toBeNull();
  });

  it('解析 UTF-8 与普通 Content-Disposition 文件名', () => {
    expect(
      parseFilenameFromDisposition(
        "attachment; filename*=UTF-8''%E9%95%BF%E6%8A%A4%E6%99%BA%E7%9C%BC_%E6%98%8E%E7%BB%86.csv",
      ),
    ).toBe('长护智眼_明细.csv');
    expect(parseFilenameFromDisposition('attachment; filename="detail.csv"')).toBe('detail.csv');
    expect(parseFilenameFromDisposition(null, 'fallback.csv')).toBe('fallback.csv');
  });
});

describe('apiFetch 请求适配', () => {
  it('GET 请求拼接统一前缀并解析 JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(apiFetch<{ ok: boolean }>('/meta/')).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${API_PREFIX}/meta/`);
    expect(init.method).toBe('GET');
    expect(init.credentials).toBe('same-origin');
  });

  it('写请求携带 JSON 与 CSRF 请求头', async () => {
    vi.stubGlobal('document', { cookie: 'csrftoken=token-1' });
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ session: { username: 'admin' } }));
    vi.stubGlobal('fetch', fetchMock);
    await apiFetch('/auth/login/', {
      method: 'POST',
      body: { username: 'admin', password: 'x', remember: true },
    });
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers.get('Content-Type')).toBe('application/json');
    expect(init.headers.get('X-CSRFToken')).toBe('token-1');
    expect(init.body).toBe(JSON.stringify({ username: 'admin', password: 'x', remember: true }));
  });

  it('非 2xx 响应转换为 ApiError 并保留消息与字段错误', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ message: '开始日期不能晚于结束日期', errors: { from: ['bad'] } }, 400),
    );
    vi.stubGlobal('fetch', fetchMock);
    await expect(apiFetch('/clips/?from=bad')).rejects.toMatchObject({
      name: 'ApiError',
      message: '开始日期不能晚于结束日期',
      status: 400,
      errors: { from: ['bad'] },
    });
    const error = await apiFetch('/clips/').catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ApiError);
  });

  it('CSRF 校验失败时刷新令牌并自动重试一次', async () => {
    vi.stubGlobal('document', { cookie: 'csrftoken=fresh' });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ message: 'CSRF 校验失败，请刷新页面后重试' }, 403))
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
      .mockResolvedValueOnce(jsonResponse({ saved: true }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiFetch('/clues/1/disposition/', { method: 'POST', body: { action: 'confirm' } }))
      .resolves.toEqual({ saved: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0][0]).toBe(`${API_PREFIX}/clues/1/disposition/`);
    expect(fetchMock.mock.calls[1][0]).toBe(`${API_PREFIX}/auth/csrf/`);
    expect(fetchMock.mock.calls[2][0]).toBe(`${API_PREFIX}/clues/1/disposition/`);
  });

  it('非登录接口 401 触发认证失效事件，登录接口 401 不触发', async () => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal('window', { dispatchEvent });
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => jsonResponse({ message: '未登录或登录已过期' }, 401)));

    await apiFetch('/overview/').catch(() => null);
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
    expect(dispatchEvent.mock.calls[0][0].type).toBe(UNAUTHORIZED_EVENT);

    dispatchEvent.mockClear();
    await apiFetch('/auth/login/', { method: 'POST', body: {} }).catch(() => null);
    expect(dispatchEvent).not.toHaveBeenCalled();
  });
});

describe('apiDownload 下载适配', () => {
  it('返回二进制内容并解析响应头文件名', async () => {
    const filename = encodeURIComponent('长护智眼_服务明细清单_2026-12-25.csv');
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('\ufeff序号,机构\r\n1,青禾\r\n', {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename*=UTF-8''${filename}`,
        },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const result = await apiDownload('/ledger/export/?period=30d');
    expect(result.filename).toBe('长护智眼_服务明细清单_2026-12-25.csv');
    expect(result.blob.size).toBeGreaterThan(0);
    expect(fetchMock.mock.calls[0][0]).toBe(`${API_PREFIX}/ledger/export/?period=30d`);
  });

  it('下载失败时抛出 API 错误', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ message: '未登录或登录已过期' }, 401)));
    await expect(apiDownload('/ledger/export/')).rejects.toMatchObject({ status: 401 });
  });
});
