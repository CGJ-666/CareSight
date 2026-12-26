import { COMPLIANCE_LABEL } from './catalog';
import { isValidDateString } from './format';
import type { ComplianceStatus, PeriodPreset, PeriodSelection } from './types';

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

export interface FilterCatalog {
  institutionIds: Set<string>;
  caregivers: Map<string, { id: string; name: string; institutionId: string }>;
  serviceItemIds: Set<string>;
  institutions: Map<string, { id: string; name: string }>;
  serviceItems: Map<string, { id: string; name: string }>;
}

export function normalizeSearchFilters(
  input: Partial<SearchFilters>,
  catalog?: FilterCatalog,
): SearchFilters {
  const filters: SearchFilters = { ...EMPTY_SEARCH_FILTERS };
  if (input.institutionId) {
    if (!catalog || catalog.institutionIds.has(input.institutionId)) {
      filters.institutionId = input.institutionId;
    }
  }
  if (input.caregiverId) {
    if (catalog) {
      const caregiver = catalog.caregivers.get(input.caregiverId);
      if (caregiver && (!filters.institutionId || caregiver.institutionId === filters.institutionId)) {
        filters.caregiverId = input.caregiverId;
      }
    } else {
      filters.caregiverId = input.caregiverId;
    }
  }
  filters.elder = (input.elder ?? '').trim().slice(0, 30);
  filters.dateFrom = isValidDateString(input.dateFrom) ? input.dateFrom : '';
  filters.dateTo = isValidDateString(input.dateTo) ? input.dateTo : '';
  if (input.serviceId) {
    if (!catalog || catalog.serviceItemIds.has(input.serviceId)) {
      filters.serviceId = input.serviceId;
    }
  }
  if (input.status && STATUS_VALUES.includes(input.status)) {
    filters.status = input.status;
  }
  return filters;
}

export function parseSearchFilters(params: URLSearchParams, catalog?: FilterCatalog): SearchFilters {
  return normalizeSearchFilters(
    {
      institutionId: params.get('inst') ?? '',
      caregiverId: params.get('cg') ?? '',
      elder: params.get('elder') ?? '',
      dateFrom: params.get('from') ?? '',
      dateTo: params.get('to') ?? '',
      serviceId: params.get('svc') ?? '',
      status: (params.get('status') as ComplianceStatus | null) ?? '',
    },
    catalog,
  );
}

export function searchFiltersToParams(filters: SearchFilters, catalog?: FilterCatalog): URLSearchParams {
  const normalized = normalizeSearchFilters(filters, catalog);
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

export function hasActiveSearchFilters(filters: SearchFilters, catalog?: FilterCatalog): boolean {
  const normalized = normalizeSearchFilters(filters, catalog);
  return Object.values(normalized).some((value) => value !== '');
}

export function locateClipHref(clip: { id: string; activeClues: Array<{ id: string; focusSec: number }> }): string {
  if (clip.activeClues.length === 0) return `/replay/${clip.id}`;
  const target = clip.activeClues[0];
  const params = new URLSearchParams({ t: String(target.focusSec), clue: target.id });
  return `/replay/${clip.id}?${params.toString()}`;
}

export function describeSearchFilters(input: SearchFilters, catalog?: FilterCatalog): string[] {
  if (!catalog) return [];
  const filters = normalizeSearchFilters(input, catalog);
  const tokens: string[] = [];
  if (filters.institutionId) tokens.push(`机构：${catalog.institutions.get(filters.institutionId)?.name ?? ''}`);
  if (filters.caregiverId) tokens.push(`护理员：${catalog.caregivers.get(filters.caregiverId)?.name ?? ''}`);
  if (filters.elder) tokens.push(`老人：${filters.elder}`);
  if (filters.dateFrom || filters.dateTo) {
    tokens.push(`日期：${filters.dateFrom || '不限'} 至 ${filters.dateTo || '不限'}`);
  }
  if (filters.serviceId) {
    tokens.push(`项目：${catalog.serviceItems.get(filters.serviceId)?.name ?? ''}`);
  }
  if (filters.status) tokens.push(`达标状态：${COMPLIANCE_LABEL[filters.status]}`);
  return tokens;
}

export const PERIOD_PRESET_LABEL: Record<PeriodPreset, string> = {
  '7d': '近 7 天',
  '30d': '近 30 天',
  month: '本月',
  week: '本周',
  custom: '自定义',
};

const PRESETS: PeriodPreset[] = ['7d', '30d', 'month', 'week', 'custom'];
const DEFAULT_SELECTION: PeriodSelection = { preset: '30d', from: '', to: '' };

export function parsePeriodParams(params: URLSearchParams): PeriodSelection {
  const raw = params.get('period') as PeriodPreset | null;
  const preset = raw && PRESETS.includes(raw) ? raw : '30d';
  if (preset === 'custom') {
    const from = params.get('from') ?? '';
    const to = params.get('to') ?? '';
    if (!isValidDateString(from) || !isValidDateString(to) || from > to) {
      return { ...DEFAULT_SELECTION };
    }
    return { preset: 'custom', from, to };
  }
  return { preset, from: '', to: '' };
}

export function periodToParams(selection: PeriodSelection): URLSearchParams {
  const params = new URLSearchParams();
  if (selection.preset === 'custom') {
    params.set('period', 'custom');
    params.set('from', selection.from);
    params.set('to', selection.to);
  } else {
    params.set('period', selection.preset);
  }
  return params;
}
