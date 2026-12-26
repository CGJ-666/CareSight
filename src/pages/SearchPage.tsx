import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, RotateCcw, Search, SearchX } from 'lucide-react';
import { clipsApi } from '@/api/endpoints';
import { useRequest } from '@/hooks/useRequest';
import { useMeta } from '@/state/MetaStore';
import { COMPLIANCE_LABEL } from '@/domain/catalog';
import {
  describeSearchFilters,
  EMPTY_SEARCH_FILTERS,
  hasActiveSearchFilters,
  locateClipHref,
  normalizeSearchFilters,
  parseSearchFilters,
  searchFiltersToParams,
  validateSearchDateRange,
  type SearchFilters,
} from '@/domain/query';
import { formatMinutes } from '@/domain/format';
import type { ComplianceStatus } from '@/domain/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState, LoadingState } from '@/components/ui/RequestState';
import { ClueTypeBadge, ComplianceBadge } from '@/components/ui/StatusBadge';
import { Pagination, type PageSize } from '@/components/ui/Pagination';

export default function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    institutions,
    serviceItems,
    caregiverMap,
    filterCatalog,
    caregiversForInstitution,
  } = useMeta();
  const [initial] = useState<SearchFilters>(() => parseSearchFilters(searchParams));
  const [draft, setDraft] = useState<SearchFilters>(initial);
  const [applied, setApplied] = useState<SearchFilters>(initial);
  const [dateError, setDateError] = useState<string | null>(() => validateSearchDateRange(initial));
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(10);

  useEffect(() => {
    if (!filterCatalog) return;
    setDraft((current) => normalizeSearchFilters(current, filterCatalog));
    setApplied((current) => normalizeSearchFilters(current, filterCatalog));
  }, [filterCatalog]);

  const normalizedApplied = useMemo(
    () => normalizeSearchFilters(applied, filterCatalog ?? undefined),
    [applied, filterCatalog],
  );

  useEffect(() => {
    setPage(1);
  }, [normalizedApplied, pageSize]);

  const { data: results, loading, error, refetch } = useRequest(
    (signal) =>
      clipsApi.search(
        {
          filters: normalizedApplied,
          page,
          pageSize,
          catalog: filterCatalog ?? undefined,
        },
        signal,
      ),
    [normalizedApplied, page, pageSize, filterCatalog],
  );

  const caregiverOptions = useMemo(
    () => caregiversForInstitution(draft.institutionId),
    [draft.institutionId, caregiversForInstitution],
  );
  const activeTokens = describeSearchFilters(normalizedApplied, filterCatalog ?? undefined);
  const filteredNow = hasActiveSearchFilters(normalizedApplied, filterCatalog ?? undefined);

  const updateDraft = (patch: Partial<SearchFilters>) => {
    setDraft((current) => normalizeSearchFilters({ ...current, ...patch }, filterCatalog ?? undefined));
    setDateError(null);
  };

  const handleInstitutionChange = (institutionId: string) => {
    setDraft((current) => {
      const caregiver = current.caregiverId ? caregiverMap.get(current.caregiverId) : undefined;
      const keepCaregiver = caregiver && (!institutionId || caregiver.institutionId === institutionId);
      return normalizeSearchFilters(
        {
          ...current,
          institutionId,
          caregiverId: keepCaregiver ? current.caregiverId : '',
        },
        filterCatalog ?? undefined,
      );
    });
    setDateError(null);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const errorMessage = validateSearchDateRange(draft);
    if (errorMessage) {
      setDateError(errorMessage);
      return;
    }
    const normalized = normalizeSearchFilters(draft, filterCatalog ?? undefined);
    setApplied(normalized);
    setPage(1);
    setSearchParams(searchFiltersToParams(normalized, filterCatalog ?? undefined), { replace: true });
  };

  const handleReset = () => {
    setDraft(EMPTY_SEARCH_FILTERS);
    setApplied(EMPTY_SEARCH_FILTERS);
    setDateError(null);
    setPage(1);
    setSearchParams(new URLSearchParams(), { replace: true });
  };

  const filteredCount = results?.count ?? 0;

  return (
    <>
      <PageHeader eyebrow="长护智眼" title="服务检索" />

      <form className="card search-form" onSubmit={handleSubmit} noValidate>
        <div className="search-form__grid">
          <Field label="服务机构" htmlFor="filter-institution">
            <span className="select-wrap">
              <select
                id="filter-institution"
                className="input-control"
                value={draft.institutionId}
                onChange={(event) => handleInstitutionChange(event.target.value)}
              >
                <option value="">全部机构</option>
                {institutions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </span>
          </Field>

          <Field label="护理员" htmlFor="filter-caregiver">
            <span className="select-wrap">
              <select
                id="filter-caregiver"
                className="input-control"
                value={draft.caregiverId}
                onChange={(event) => updateDraft({ caregiverId: event.target.value })}
              >
                <option value="">全部护理员</option>
                {caregiverOptions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}（{item.title}）
                  </option>
                ))}
              </select>
            </span>
          </Field>

          <Field label="服务对象" htmlFor="filter-elder">
            <input
              id="filter-elder"
              className="input-control"
              type="text"
              value={draft.elder}
              maxLength={30}
              placeholder="输入老人姓名"
              autoComplete="off"
              onChange={(event) => updateDraft({ elder: event.target.value })}
            />
          </Field>

          <Field label="服务项目" htmlFor="filter-service">
            <span className="select-wrap">
              <select
                id="filter-service"
                className="input-control"
                value={draft.serviceId}
                onChange={(event) => updateDraft({ serviceId: event.target.value })}
              >
                <option value="">全部服务项目</option>
                {serviceItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </span>
          </Field>

          <Field label="达标状态" htmlFor="filter-status">
            <span className="select-wrap">
              <select
                id="filter-status"
                className="input-control"
                value={draft.status}
                onChange={(event) => updateDraft({ status: event.target.value as ComplianceStatus | '' })}
              >
                <option value="">全部状态</option>
                {(['compliant', 'suspect', 'violation'] as ComplianceStatus[]).map((status) => (
                  <option key={status} value={status}>
                    {COMPLIANCE_LABEL[status]}
                  </option>
                ))}
              </select>
            </span>
          </Field>

          <div className={`field field--span2 ${dateError ? 'field--error' : ''}`}>
            <span className="field__label" id="filter-date-label">
              服务日期
            </span>
            <div className="date-range" role="group" aria-labelledby="filter-date-label">
              <input
                id="filter-date-from"
                className="input-control"
                type="date"
                aria-label="开始日期"
                value={draft.dateFrom}
                onChange={(event) => updateDraft({ dateFrom: event.target.value })}
              />
              <span className="date-range__sep">至</span>
              <input
                id="filter-date-to"
                className="input-control"
                type="date"
                aria-label="结束日期"
                value={draft.dateTo}
                onChange={(event) => updateDraft({ dateTo: event.target.value })}
              />
            </div>
            {dateError ? (
              <span className="field__error" role="alert">
                {dateError}
              </span>
            ) : null}
          </div>
        </div>

        <div className="search-form__footer">
          {dateError ? <span className="text-danger">请先修正日期范围后再查询</span> : null}
          <div className="search-form__buttons">
            <Button variant="ghost" icon={<RotateCcw size={15} />} onClick={handleReset}>
              重置条件
            </Button>
            <Button type="submit" variant="primary" icon={<Search size={15} />}>
              查询片段
            </Button>
          </div>
        </div>
      </form>

      <section className="card results-card" aria-live="polite">
        <div className="results-head">
          <div>
            <h2 className="section-title">
              检索结果 <span className="section-count">{filteredCount}</span>
            </h2>
            {filteredNow && activeTokens.length > 0 ? (
              <div className="results-tokens">
                {activeTokens.map((token) => (
                  <span key={token} className="filter-token">
                    {token}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        {error ? (
          <ErrorState message={error} onRetry={refetch} />
        ) : loading || !results ? (
          <LoadingState label="正在检索服务片段…" />
        ) : results.results.length === 0 ? (
          <EmptyState
            icon={<SearchX size={26} />}
            title="没有符合条件的服务片段"
            action={
              <Button variant="primary" onClick={handleReset}>
                清空筛选条件
              </Button>
            }
          />
        ) : (
          <>
            <div className="table-wrap search-table-wrap">
              <table className="data-table search-table">
                <thead>
                  <tr>
                    <th>服务项目</th>
                    <th>服务对象</th>
                    <th>服务机构</th>
                    <th>护理员</th>
                    <th>服务时间</th>
                    <th className="num">实际时长</th>
                    <th>达标状态</th>
                    <th>有效疑点</th>
                    <th className="actions-col">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {results.results.map((clip) => (
                    <tr key={clip.id}>
                      <td>
                        <div className="cell-primary">{clip.serviceName}</div>
                      </td>
                      <td>
                        <div className="cell-primary">{clip.elderName}</div>
                        <div className="cell-sub">{clip.elderCareLevel}</div>
                      </td>
                      <td>
                        <div className="cell-text">{clip.institutionName}</div>
                      </td>
                      <td>
                        <div className="cell-text">{clip.caregiverName}</div>
                      </td>
                      <td className="nowrap cell-time">{clip.serviceStart}</td>
                      <td className="num nowrap">{formatMinutes(clip.actualMinutes)}</td>
                      <td>
                        <ComplianceBadge status={clip.effectiveStatus} />
                      </td>
                      <td>
                        {clip.activeClues.length === 0 ? (
                          <span className="text-muted">无</span>
                        ) : (
                          <div className="clue-tags">
                            {clip.activeClues.slice(0, 2).map((clue) => (
                              <ClueTypeBadge key={clue.id} type={clue.type} />
                            ))}
                            {clip.activeClues.length > 2 ? (
                              <span className="clue-tags__more">+{clip.activeClues.length - 2}</span>
                            ) : null}
                          </div>
                        )}
                      </td>
                      <td className="actions-col">
                        <Link to={locateClipHref(clip)} className="btn btn--subtle btn--sm">
                          定位回放
                          <ArrowUpRight size={14} aria-hidden="true" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="search-cards">
              {results.results.map((clip) => (
                <article className="search-card" key={clip.id}>
                  <div className="search-card__head">
                    <div>
                      <div className="search-card__title">{clip.serviceName}</div>
                    </div>
                    <ComplianceBadge status={clip.effectiveStatus} />
                  </div>
                  <dl className="search-card__meta">
                    <div><dt>对象</dt><dd>{clip.elderName} · {clip.elderCareLevel}</dd></div>
                    <div><dt>机构</dt><dd>{clip.institutionName}</dd></div>
                    <div><dt>时间</dt><dd>{clip.serviceStart} · {formatMinutes(clip.actualMinutes)}</dd></div>
                    <div><dt>护理员</dt><dd>{clip.caregiverName}</dd></div>
                  </dl>
                  {clip.activeClues.length > 0 ? (
                    <div className="clue-tags">
                      {clip.activeClues.map((clue) => (
                        <ClueTypeBadge key={clue.id} type={clue.type} />
                      ))}
                    </div>
                  ) : null}
                  <Link to={locateClipHref(clip)} className="btn btn--primary btn--sm btn--block">
                    定位回放{clip.activeClues.length > 0 ? '并查看证据' : ''}
                  </Link>
                </article>
              ))}
            </div>

            <Pagination
              total={results.count}
              page={results.page}
              pageSize={results.page_size as PageSize}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
              itemLabel="条服务片段"
            />
          </>
        )}
      </section>
    </>
  );
}
