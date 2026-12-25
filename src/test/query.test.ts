import { describe, expect, it } from 'vitest';
import {
  applyDispositions,
  detectFindings,
} from '@/domain/compliance/engine';
import {
  buildInitialDispositions,
  SEED_CLIPS,
} from '@/domain/seed';
import {
  DEFAULT_PERIOD,
  EMPTY_SEARCH_FILTERS,
  caregiversForInstitution,
  describeSearchFilters,
  filterClips,
  filterClipsByPeriod,
  locateClipHref,
  normalizeSearchFilters,
  parsePeriodParams,
  parseSearchFilters,
  periodToParams,
  resolvePeriod,
  searchFiltersToParams,
  validateSearchDateRange,
} from '@/domain/query';
import { ELDER_MAP } from '@/domain/catalog';
import type { EffectiveFinding, ServiceClip } from '@/domain/types';

const findings = detectFindings(SEED_CLIPS);
const dispositions = buildInitialDispositions(findings, SEED_CLIPS);
const effective: EffectiveFinding[] = applyDispositions(findings, dispositions);

describe('服务片段组合检索', () => {
  const clip = SEED_CLIPS.find((item) => item.id === 'KP-001')!;

  it('六个条件取交集并可唯一定位', () => {
    const filters = normalizeSearchFilters({
      institutionId: clip.institutionId,
      caregiverId: clip.caregiverId,
      elder: ELDER_MAP[clip.elderId].name,
      dateFrom: clip.serviceStart.slice(0, 10),
      dateTo: clip.serviceStart.slice(0, 10),
      serviceId: clip.serviceId,
      status: 'compliant',
    });
    const result = filterClips(SEED_CLIPS, effective, filters);
    expect(result.map((item) => item.id)).toEqual([clip.id]);
    expect(validateSearchDateRange(filters)).toBeNull();

    expect(filterClips(SEED_CLIPS, effective, { ...filters, status: 'violation' })).toHaveLength(0);
    expect(filterClips(SEED_CLIPS, effective, { ...filters, elder: '不存在' })).toHaveLength(0);
  });

  it('机构变化后不属于该机构的护理员被清空', () => {
    const normalized = normalizeSearchFilters({ institutionId: 'inst-qinghe', caregiverId: 'cg-021' });
    expect(normalized.caregiverId).toBe('');
    const valid = normalizeSearchFilters({ institutionId: 'inst-qinghe', caregiverId: 'cg-011' });
    expect(valid.caregiverId).toBe('cg-011');
  });

  it('护理员下拉随机构过滤', () => {
    const list = caregiversForInstitution('inst-songlan');
    expect(list).toHaveLength(3);
    expect(list.every((item) => item.institutionId === 'inst-songlan')).toBe(true);
    expect(caregiversForInstitution('')).toHaveLength(18);
  });

  it('日期区间为闭区间，开始晚于结束时校验失败', () => {
    const date = clip.serviceStart.slice(0, 10);
    const filters = normalizeSearchFilters({ dateFrom: date, dateTo: date });
    expect(filterClips(SEED_CLIPS, effective, filters).some((item) => item.id === clip.id)).toBe(true);
    const invalid = { dateFrom: '2026-12-25', dateTo: '2026-12-01' };
    expect(validateSearchDateRange(invalid)).toBe('开始日期不能晚于结束日期');
  });

  it('URL 查询参数往返一致，非法值回退', () => {
    const params = searchFiltersToParams({
      institutionId: 'inst-qinghe',
      caregiverId: 'cg-011',
      elder: '周',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-25',
      serviceId: 'feeding',
      status: 'suspect',
    });
    const parsed = parseSearchFilters(params);
    expect(parsed).toEqual({
      institutionId: 'inst-qinghe',
      caregiverId: 'cg-011',
      elder: '周',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-25',
      serviceId: 'feeding',
      status: 'suspect',
    });

    const invalid = parseSearchFilters(
      new URLSearchParams({ inst: 'bad', cg: 'bad', svc: 'bad', status: 'bad', from: '2026-13-40' }),
    );
    expect(invalid).toEqual(EMPTY_SEARCH_FILTERS);
  });

  it('定位回放链接包含首个有效疑点的聚焦时间与线索 ID', () => {
    const target = effective.find((finding) => finding.review !== 'dismissed');
    expect(target).toBeDefined();
    const href = locateClipHref(target!.clipId, effective);
    expect(href).toContain(`/replay/${target!.clipId}?`);
    expect(href).toContain(`t=${target!.focusSec}`);
    expect(href).toContain(`clue=${encodeURIComponent(target!.id)}`);
    expect(locateClipHref('KP-001', effective)).toBe('/replay/KP-001');
    expect(describeSearchFilters(normalizeSearchFilters({ institutionId: 'inst-qinghe', status: 'violation' })).join('|')).toContain('不合规');
  });
});

describe('监管周期口径', () => {
  it('默认近 30 天为 2026-11-26 至 2026-12-25', () => {
    const period = parsePeriodParams(new URLSearchParams());
    expect(period.preset).toBe('30d');
    expect(period.from).toBe('2026-11-26');
    expect(period.to).toBe('2026-12-25');
    expect(period.label).toBe('近 30 天');
    expect(resolvePeriod(DEFAULT_PERIOD).rangeLabel).toBe('2026-11-26 至 2026-12-25');
  });

  it('近 7 天、本月、本周边界正确', () => {
    expect(resolvePeriod({ preset: '7d', from: '', to: '' })).toMatchObject({ from: '2026-12-19', to: '2026-12-25' });
    expect(resolvePeriod({ preset: 'month', from: '', to: '' })).toMatchObject({ from: '2026-12-01', to: '2026-12-25' });
    expect(resolvePeriod({ preset: 'week', from: '', to: '' })).toMatchObject({ from: '2026-12-21', to: '2026-12-25' });
  });

  it('自定义周期校验失败时回退默认周期', () => {
    const invalid = parsePeriodParams(new URLSearchParams({ period: 'custom', from: '2026-12-25', to: '2026-12-01' }));
    expect(invalid.preset).toBe('30d');
    const malformed = parsePeriodParams(new URLSearchParams({ period: 'custom', from: 'bad', to: '2026-12-01' }));
    expect(malformed.preset).toBe('30d');
    const valid = parsePeriodParams(new URLSearchParams({ period: 'custom', from: '2026-12-02', to: '2026-12-10' }));
    expect(valid).toMatchObject({ preset: 'custom', from: '2026-12-02', to: '2026-12-10' });
  });

  it('周期参数写入 URL 后可还原', () => {
    for (const selection of [
      { preset: '30d' as const, from: '', to: '' },
      { preset: '7d' as const, from: '', to: '' },
      { preset: 'custom' as const, from: '2026-12-02', to: '2026-12-10' },
    ]) {
      const roundtrip = parsePeriodParams(periodToParams(selection));
      expect(roundtrip.preset).toBe(selection.preset);
      if (selection.preset === 'custom') {
        expect(roundtrip.from).toBe(selection.from);
        expect(roundtrip.to).toBe(selection.to);
      }
    }
  });

  it('按周期过滤服务片段并包含边界日期', () => {
    const week = filterClipsByPeriod(SEED_CLIPS, '2026-12-21', '2026-12-25');
    expect(week).toHaveLength(12);
    expect(week.every((clip: ServiceClip) => clip.serviceStart.slice(0, 10) >= '2026-12-21')).toBe(true);
    expect(filterClipsByPeriod(SEED_CLIPS, '2020-01-01', '2020-01-02')).toHaveLength(0);
  });
});
