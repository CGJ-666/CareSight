import {
  CAREGIVER_MAP,
  CAREGIVERS,
  CLUE_TYPE_ORDER,
  COMPLIANCE_LABEL,
  ELDER_MAP,
  INSTITUTION_MAP,
  INSTITUTIONS,
  SERVICE_MAP,
  SERVICE_ITEMS,
} from './catalog';
import { effectiveStatusOf } from './compliance/engine';
import { addDays, isValidDateString } from './format';
import {
  DEMO_TODAY,
  type ComplianceStatus,
  type EffectiveFinding,
  type ServiceClip,
} from './types';

export interface SearchFilters {
  institutionId: string;
  caregiverId: string;
  elder: string;
  dateFrom: string;
  dateTo: string;
  serviceId: string;
  status: ComplianceStatus | '';
}

export const EMPTY_SEARCH_FILTERS: SearchFilters = {
  institutionId: '',
  caregiverId: '',
  elder: '',
  dateFrom: '',
  dateTo: '',
  serviceId: '',
  status: '',
};

const STATUS_VALUES: ComplianceStatus[] = ['compliant', 'suspect', 'violation'];

export function normalizeSearchFilters(input: Partial<SearchFilters>): SearchFilters {
  const filters: SearchFilters = { ...EMPTY_SEARCH_FILTERS };
  if (input.institutionId && INSTITUTION_MAP[input.institutionId]) {
    filters.institutionId = input.institutionId;
  }
  if (input.caregiverId && CAREGIVER_MAP[input.caregiverId]) {
    const caregiver = CAREGIVER_MAP[input.caregiverId];
    if (!filters.institutionId || caregiver.institutionId === filters.institutionId) {
      filters.caregiverId = input.caregiverId;
    }
  }
  filters.elder = (input.elder ?? '').trim().slice(0, 30);
  filters.dateFrom = isValidDateString(input.dateFrom) ? input.dateFrom : '';
  filters.dateTo = isValidDateString(input.dateTo) ? input.dateTo : '';
  if (input.serviceId && SERVICE_MAP[input.serviceId as keyof typeof SERVICE_MAP]) {
    filters.serviceId = input.serviceId;
  }
  if (input.status && STATUS_VALUES.includes(input.status)) {
    filters.status = input.status;
  }
  return filters;
}

export function parseSearchFilters(params: URLSearchParams): SearchFilters {
  return normalizeSearchFilters({
    institutionId: params.get('inst') ?? '',
    caregiverId: params.get('cg') ?? '',
    elder: params.get('elder') ?? '',
    dateFrom: params.get('from') ?? '',
    dateTo: params.get('to') ?? '',
    serviceId: params.get('svc') ?? '',
    status: (params.get('status') as ComplianceStatus | null) ?? '',
  });
}

export function searchFiltersToParams(filters: SearchFilters): URLSearchParams {
  const normalized = normalizeSearchFilters(filters);
  const params = new URLSearchParams();
  if (normalized.institutionId) params.set('inst', normalized.institutionId);
  if (normalized.caregiverId) params.set('cg', normalized.caregiverId);
  if (normalized.elder) params.set('elder', normalized.elder);
  if (normalized.dateFrom) params.set('from', normalized.dateFrom);
  if (normalized.dateTo) params.set('to', normalized.dateTo);
  if (normalized.serviceId) params.set('svc', normalized.serviceId);
  if (normalized.status) params.set('status', normalized.status);
  return params;
}

export function validateSearchDateRange(filters: Pick<SearchFilters, 'dateFrom' | 'dateTo'>): string | null {
  if (filters.dateFrom && !isValidDateString(filters.dateFrom)) return '开始日期格式不正确';
  if (filters.dateTo && !isValidDateString(filters.dateTo)) return '结束日期格式不正确';
  if (filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo) {
    return '开始日期不能晚于结束日期';
  }
  return null;
}

export function caregiversForInstitution(institutionId: string) {
  const list = institutionId
    ? CAREGIVERS.filter((item) => item.institutionId === institutionId)
    : CAREGIVERS;
  return [...list].sort((a, b) => {
    const instA = INSTITUTIONS.findIndex((inst) => inst.id === a.institutionId);
    const instB = INSTITUTIONS.findIndex((inst) => inst.id === b.institutionId);
    return instA - instB || a.name.localeCompare(b.name, 'zh-CN');
  });
}

export function hasActiveSearchFilters(filters: SearchFilters): boolean {
  const normalized = normalizeSearchFilters(filters);
  return Object.values(normalized).some((value) => value !== '');
}

export function filterClips(
  clips: ServiceClip[],
  effectiveFindings: EffectiveFinding[],
  input: SearchFilters,
): ServiceClip[] {
  const filters = normalizeSearchFilters(input);
  const elderKeyword = filters.elder.toLowerCase();
  return clips.filter((clip) => {
    if (filters.institutionId && clip.institutionId !== filters.institutionId) return false;
    if (filters.caregiverId && clip.caregiverId !== filters.caregiverId) return false;
    if (filters.serviceId && clip.serviceId !== filters.serviceId) return false;
    if (elderKeyword) {
      const elder = ELDER_MAP[clip.elderId];
      if (!elder || !elder.name.toLowerCase().includes(elderKeyword)) return false;
    }
    const serviceDate = clip.serviceStart.slice(0, 10);
    if (filters.dateFrom && serviceDate < filters.dateFrom) return false;
    if (filters.dateTo && serviceDate > filters.dateTo) return false;
    if (filters.status && effectiveStatusOf(clip.id, effectiveFindings) !== filters.status) return false;
    return true;
  });
}

export function activeFindingsForClip(clipId: string, effectiveFindings: EffectiveFinding[]): EffectiveFinding[] {
  return effectiveFindings
    .filter((finding) => finding.clipId === clipId && finding.review !== 'dismissed')
    .sort(
      (a, b) =>
        CLUE_TYPE_ORDER.indexOf(a.type) - CLUE_TYPE_ORDER.indexOf(b.type) || a.id.localeCompare(b.id),
    );
}

export function locateClipHref(clipId: string, effectiveFindings: EffectiveFinding[]): string {
  const active = activeFindingsForClip(clipId, effectiveFindings);
  if (active.length === 0) return `/replay/${clipId}`;
  const target = active[0];
  const params = new URLSearchParams({ t: String(target.focusSec), clue: target.id });
  return `/replay/${clipId}?${params.toString()}`;
}

export function describeSearchFilters(input: SearchFilters): string[] {
  const filters = normalizeSearchFilters(input);
  const tokens: string[] = [];
  if (filters.institutionId) tokens.push(`机构：${INSTITUTION_MAP[filters.institutionId]?.name ?? ''}`);
  if (filters.caregiverId) tokens.push(`护理员：${CAREGIVER_MAP[filters.caregiverId]?.name ?? ''}`);
  if (filters.elder) tokens.push(`老人：${filters.elder}`);
  if (filters.dateFrom || filters.dateTo) {
    tokens.push(`日期：${filters.dateFrom || '不限'} 至 ${filters.dateTo || '不限'}`);
  }
  if (filters.serviceId) {
    tokens.push(`项目：${SERVICE_ITEMS.find((item) => item.id === filters.serviceId)?.name ?? ''}`);
  }
  if (filters.status) tokens.push(`达标状态：${COMPLIANCE_LABEL[filters.status]}`);
  return tokens;
}

export type PeriodPreset = '7d' | '30d' | 'month' | 'week' | 'custom';

export interface PeriodSelection {
  preset: PeriodPreset;
  from: string;
  to: string;
}

export interface ResolvedPeriod extends PeriodSelection {
  label: string;
  rangeLabel: string;
}

export const DEFAULT_PERIOD: PeriodSelection = {
  preset: '30d',
  from: addDays(DEMO_TODAY, -29),
  to: DEMO_TODAY,
};

export const PERIOD_PRESET_LABEL: Record<PeriodPreset, string> = {
  '7d': '近 7 天',
  '30d': '近 30 天',
  month: '本月',
  week: '本周',
  custom: '自定义',
};

const PRESETS: PeriodPreset[] = ['7d', '30d', 'month', 'week', 'custom'];

export function resolvePeriod(selection: PeriodSelection): ResolvedPeriod {
  if (selection.preset === 'custom') {
    const valid =
      isValidDateString(selection.from) &&
      isValidDateString(selection.to) &&
      selection.from <= selection.to;
    if (!valid) return resolvePeriod(DEFAULT_PERIOD);
    return {
      preset: 'custom',
      from: selection.from,
      to: selection.to,
      label: '自定义周期',
      rangeLabel: `${selection.from} 至 ${selection.to}`,
    };
  }
  let from = addDays(DEMO_TODAY, -29);
  let to = DEMO_TODAY;
  if (selection.preset === '7d') from = addDays(DEMO_TODAY, -6);
  if (selection.preset === 'month') from = '2026-12-01';
  if (selection.preset === 'week') from = '2026-12-21';
  return {
    preset: selection.preset,
    from,
    to,
    label: PERIOD_PRESET_LABEL[selection.preset],
    rangeLabel: `${from} 至 ${to}`,
  };
}

export function parsePeriodParams(params: URLSearchParams): ResolvedPeriod {
  const preset = (params.get('period') ?? '30d') as PeriodPreset;
  if (!PRESETS.includes(preset)) return resolvePeriod(DEFAULT_PERIOD);
  if (preset === 'custom') {
    const from = params.get('from') ?? '';
    const to = params.get('to') ?? '';
    if (!isValidDateString(from) || !isValidDateString(to) || from > to) {
      return resolvePeriod(DEFAULT_PERIOD);
    }
    return resolvePeriod({ preset: 'custom', from, to });
  }
  return resolvePeriod({ preset, from: '', to: '' });
}

export function periodToParams(selection: PeriodSelection): URLSearchParams {
  const params = new URLSearchParams();
  if (selection.preset === 'custom') {
    params.set('period', 'custom');
    params.set('from', selection.from);
    params.set('to', selection.to);
  } else if (selection.preset !== '30d') {
    params.set('period', selection.preset);
  } else {
    params.set('period', '30d');
  }
  return params;
}

export function filterClipsByPeriod(clips: ServiceClip[], from: string, to: string): ServiceClip[] {
  return clips.filter((clip) => {
    const date = clip.serviceStart.slice(0, 10);
    return date >= from && date <= to;
  });
}
