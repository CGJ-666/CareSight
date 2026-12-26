import type { AuthSession, LoginResult } from '@/domain/auth';
import type {
  ClueDTO,
  CluesListResponse,
  ClipDetail,
  ClipSummary,
  ClipsOptionsResponse,
  DispositionAction,
  InstitutionClipsResponse,
  LedgerResponse,
  MetaResponse,
  OverviewResponse,
  Paged,
  PeriodSelection,
  RectifyStatus,
  ReportSnapshot,
  ReviewStatus,
  ClueType,
} from '@/domain/types';
import {
  periodToParams,
  searchFiltersToParams,
  type FilterCatalog,
  type SearchFilters,
} from '@/domain/query';
import { apiDownload, apiFetch, type DownloadResult } from './client';

export { getCookie } from './client';

export interface ClueListFilters {
  keyword: string;
  type: ClueType | '';
  institutionId: string;
  clipId: string;
  review: ReviewStatus | '';
  rectify: RectifyStatus | 'none' | '';
  dateFrom: string;
  dateTo: string;
}

export const EMPTY_CLUE_FILTERS: ClueListFilters = {
  keyword: '',
  type: '',
  institutionId: '',
  clipId: '',
  review: '',
  rectify: '',
  dateFrom: '',
  dateTo: '',
};

function queryString(params: URLSearchParams): string {
  const text = params.toString();
  return text ? `?${text}` : '';
}

export const authApi = {
  csrf: () => apiFetch<{ ok: true }>('/auth/csrf/'),
  login: (payload: { username: string; password: string; remember: boolean }) =>
    apiFetch<{ session: AuthSession }>('/auth/login/', { method: 'POST', body: payload }),
  me: () => apiFetch<{ session: AuthSession }>('/auth/me/'),
  logout: () => apiFetch<{ ok: true }>('/auth/logout/', { method: 'POST', body: {} }),
};

export const metaApi = {
  get: (signal?: AbortSignal) => apiFetch<MetaResponse>('/meta/', { signal }),
};

export const overviewApi = {
  get: (signal?: AbortSignal) => apiFetch<OverviewResponse>('/overview/', { signal }),
};

export const ledgerApi = {
  get: (
    params: { period: PeriodSelection; page: number; pageSize: number },
    signal?: AbortSignal,
  ) => {
    const query = periodToParams(params.period);
    query.set('page', String(params.page));
    query.set('page_size', String(params.pageSize));
    return apiFetch<LedgerResponse>(`/ledger/${queryString(query)}`, { signal });
  },
  institutionClips: (institutionId: string, period: PeriodSelection, signal?: AbortSignal) =>
    apiFetch<InstitutionClipsResponse>(
      `/ledger/institutions/${encodeURIComponent(institutionId)}/clips/${queryString(periodToParams(period))}`,
      { signal },
    ),
  exportCsv: (period: PeriodSelection): Promise<DownloadResult> =>
    apiDownload(`/ledger/export/${queryString(periodToParams(period))}`),
};

export const reportsApi = {
  ledger: (period: PeriodSelection, signal?: AbortSignal) =>
    apiFetch<ReportSnapshot>(`/reports/ledger/${queryString(periodToParams(period))}`, { signal }),
};

export const clipsApi = {
  search: (
    params: {
      filters: SearchFilters;
      page: number;
      pageSize: number;
      catalog?: FilterCatalog;
    },
    signal?: AbortSignal,
  ) => {
    const query = searchFiltersToParams(params.filters, params.catalog);
    query.set('page', String(params.page));
    query.set('page_size', String(params.pageSize));
    return apiFetch<Paged<ClipSummary>>(`/clips/${queryString(query)}`, { signal });
  },
  options: (signal?: AbortSignal) =>
    apiFetch<ClipsOptionsResponse>('/clips/options/', { signal }),
  detail: (clipId: string, signal?: AbortSignal) =>
    apiFetch<ClipDetail>(`/clips/${encodeURIComponent(clipId)}/`, { signal }),
};

export const cluesApi = {
  list: (
    params: { filters: ClueListFilters; page: number; pageSize: number },
    signal?: AbortSignal,
  ) => {
    const { filters } = params;
    const query = new URLSearchParams();
    if (filters.keyword.trim()) query.set('keyword', filters.keyword.trim());
    if (filters.type) query.set('type', filters.type);
    if (filters.institutionId) query.set('institution', filters.institutionId);
    if (filters.clipId) query.set('clip', filters.clipId);
    if (filters.review) query.set('review', filters.review);
    if (filters.rectify) query.set('rectify', filters.rectify);
    if (filters.dateFrom) query.set('from', filters.dateFrom);
    if (filters.dateTo) query.set('to', filters.dateTo);
    query.set('page', String(params.page));
    query.set('page_size', String(params.pageSize));
    return apiFetch<CluesListResponse>(`/clues/${queryString(query)}`, { signal });
  },
  dispose: (clueId: string, action: DispositionAction) =>
    apiFetch<ClueDTO>(`/clues/${encodeURIComponent(clueId)}/disposition/`, {
      method: 'POST',
      body: { action },
    }),
};

export type LoginApiResult = LoginResult;
