import { describe, expect, it } from 'vitest';
import {
  describeSearchFilters,
  EMPTY_SEARCH_FILTERS,
  hasActiveSearchFilters,
  locateClipHref,
  normalizeSearchFilters,
  parsePeriodParams,
  parseSearchFilters,
  periodToParams,
  searchFiltersToParams,
  validateSearchDateRange,
  type FilterCatalog,
  type SearchFilters,
} from '@/domain/query';

const CATALOG: FilterCatalog = {
  institutionIds: new Set(['inst-qinghe', 'inst-songlan']),
  caregivers: new Map([
    ['cg-011', { id: 'cg-011', name: '周秀兰', institutionId: 'inst-qinghe' }],
    ['cg-021', { id: 'cg-021', name: '陈桂芳', institutionId: 'inst-songlan' }],
  ]),
  serviceItemIds: new Set(['feeding', 'bath']),
  institutions: new Map([
    ['inst-qinghe', { id: 'inst-qinghe', name: '青禾社区长者照护中心' }],
    ['inst-songlan', { id: 'inst-songlan', name: '松岚护理院' }],
  ]),
  serviceItems: new Map([
    ['feeding', { id: 'feeding', name: '进食照护' }],
    ['bath', { id: 'bath', name: '擦浴照护' }],
  ]),
};

describe('搜索条件归一化', () => {
  it('无效枚举与跨机构护理员被清理', () => {
    const normalized = normalizeSearchFilters(
      {
        institutionId: 'inst-qinghe',
        caregiverId: 'cg-021',
        serviceId: 'unknown',
        status: 'bad' as SearchFilters['status'],
        dateFrom: '2026-02-30',
        dateTo: '2026-12-25',
      },
      CATALOG,
    );
    expect(normalized.institutionId).toBe('inst-qinghe');
    expect(normalized.caregiverId).toBe('');
    expect(normalized.serviceId).toBe('');
    expect(normalized.status).toBe('');
    expect(normalized.dateFrom).toBe('');
    expect(normalized.dateTo).toBe('2026-12-25');
  });

  it('保留同日期的合法条件并裁剪老人姓名', () => {
    const elder = ` ${'王'.repeat(35)} `;
    const normalized = normalizeSearchFilters(
      {
        institutionId: 'inst-songlan',
        caregiverId: 'cg-021',
        elder,
        serviceId: 'bath',
        status: 'violation',
        dateFrom: '2026-12-25',
        dateTo: '2026-12-25',
      },
      CATALOG,
    );
    expect(normalized.caregiverId).toBe('cg-021');
    expect(normalized.elder).toHaveLength(30);
    expect(normalized.serviceId).toBe('bath');
    expect(normalized.status).toBe('violation');
    expect(normalized.dateFrom).toBe('2026-12-25');
  });

  it('不传目录时保留非空 ID，交由后端兜底校验', () => {
    const normalized = normalizeSearchFilters({
      institutionId: 'inst-custom',
      caregiverId: 'cg-custom',
      serviceId: 'svc-custom',
      status: 'suspect',
    });
    expect(normalized).toEqual({
      ...EMPTY_SEARCH_FILTERS,
      institutionId: 'inst-custom',
      caregiverId: 'cg-custom',
      serviceId: 'svc-custom',
      status: 'suspect',
    });
  });
});

describe('搜索 URL 解析与序列化', () => {
  it('解析 URL 参数并按目录归一化', () => {
    const params = new URLSearchParams(
      'inst=inst-qinghe&cg=cg-011&elder=%E5%BC%A0%E5%A4%A7%E7%88%B7&from=2026-12-01&to=2026-12-25&svc=feeding&status=compliant',
    );
    const parsed = parseSearchFilters(params, CATALOG);
    expect(parsed).toEqual({
      institutionId: 'inst-qinghe',
      caregiverId: 'cg-011',
      elder: '张大爷',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-25',
      serviceId: 'feeding',
      status: 'compliant',
    });
    expect(parseSearchFilters(searchFiltersToParams(parsed, CATALOG), CATALOG)).toEqual(parsed);
  });

  it('空条件不产生查询参数', () => {
    expect(searchFiltersToParams(EMPTY_SEARCH_FILTERS).toString()).toBe('');
    expect(hasActiveSearchFilters(EMPTY_SEARCH_FILTERS)).toBe(false);
    expect(hasActiveSearchFilters({ ...EMPTY_SEARCH_FILTERS, keyword: 'x' } as SearchFilters)).toBe(false);
    expect(hasActiveSearchFilters({ ...EMPTY_SEARCH_FILTERS, elder: '王' })).toBe(true);
  });

  it('日期范围校验覆盖格式与先后顺序', () => {
    expect(validateSearchDateRange({ dateFrom: '', dateTo: '' })).toBeNull();
    expect(validateSearchDateRange({ dateFrom: '2026-12-01', dateTo: '2026-12-25' })).toBeNull();
    expect(validateSearchDateRange({ dateFrom: '2026-12-25', dateTo: '2026-12-01' })).toBe('开始日期不能晚于结束日期');
    expect(validateSearchDateRange({ dateFrom: 'bad', dateTo: '' })).toBe('开始日期格式不正确');
    expect(validateSearchDateRange({ dateFrom: '', dateTo: '2026-02-30' })).toBe('结束日期格式不正确');
  });

  it('筛选摘要复用目录文案', () => {
    const tokens = describeSearchFilters(
      {
        institutionId: 'inst-qinghe',
        caregiverId: 'cg-011',
        elder: '张',
        dateFrom: '2026-12-01',
        dateTo: '',
        serviceId: 'feeding',
        status: 'suspect',
      },
      CATALOG,
    );
    expect(tokens).toEqual([
      '机构：青禾社区长者照护中心',
      '护理员：周秀兰',
      '老人：张',
      '日期：2026-12-01 至 不限',
      '项目：进食照护',
      '达标状态：存疑',
    ]);
  });
});

describe('回放定位链接', () => {
  it('有有效疑点时携带时间与线索编号，无有效疑点时不带参数', () => {
    expect(
      locateClipHref({ id: 'KP-001', activeClues: [{ id: '12', focusSec: 6.5 }] }),
    ).toBe('/replay/KP-001?t=6.5&clue=12');
    expect(locateClipHref({ id: 'KP-001', activeClues: [] })).toBe('/replay/KP-001');
  });
});

describe('统计周期 URL 工具', () => {
  it('解析预设与自定义周期到筛选选择', () => {
    expect(parsePeriodParams(new URLSearchParams())).toEqual({ preset: '30d', from: '', to: '' });
    expect(parsePeriodParams(new URLSearchParams('period=week'))).toEqual({ preset: 'week', from: '', to: '' });
    expect(parsePeriodParams(new URLSearchParams('period=unknown'))).toEqual({ preset: '30d', from: '', to: '' });
    expect(parsePeriodParams(new URLSearchParams('period=custom&from=2026-12-02&to=2026-12-10'))).toEqual({
      preset: 'custom',
      from: '2026-12-02',
      to: '2026-12-10',
    });
    expect(parsePeriodParams(new URLSearchParams('period=custom&from=2026-12-25&to=2026-12-01'))).toEqual({
      preset: '30d',
      from: '',
      to: '',
    });
  });

  it('序列化周期参数并与解析互逆', () => {
    expect(periodToParams({ preset: '7d', from: '', to: '' }).toString()).toBe('period=7d');
    const custom = periodToParams({ preset: 'custom', from: '2026-12-02', to: '2026-12-10' });
    expect(custom.toString()).toBe('period=custom&from=2026-12-02&to=2026-12-10');
    expect(parsePeriodParams(custom)).toEqual({ preset: 'custom', from: '2026-12-02', to: '2026-12-10' });
  });
});
