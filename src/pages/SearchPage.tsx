import { useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, RotateCcw, Search, SearchX } from 'lucide-react';
import {
  CAREGIVER_MAP,
  COMPLIANCE_LABEL,
  ELDER_MAP,
  INSTITUTION_MAP,
  INSTITUTIONS,
  SERVICE_ITEMS,
  SERVICE_MAP,
} from '@/domain/catalog';
import { effectiveStatusOf } from '@/domain/compliance/engine';
import {
  activeFindingsForClip,
  caregiversForInstitution,
  describeSearchFilters,
  EMPTY_SEARCH_FILTERS,
  filterClips,
  hasActiveSearchFilters,
  locateClipHref,
  normalizeSearchFilters,
  parseSearchFilters,
  searchFiltersToParams,
  validateSearchDateRange,
  type SearchFilters,
} from '@/domain/query';
import { formatMinutes } from '@/domain/format';
import { useRegulation } from '@/state/RegulationStore';
import type { ComplianceStatus } from '@/domain/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { EmptyState } from '@/components/ui/EmptyState';
import { ClueTypeBadge, ComplianceBadge } from '@/components/ui/StatusBadge';

export default function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { clips, effectiveFindings } = useRegulation();
  const [initial] = useState<SearchFilters>(() => parseSearchFilters(searchParams));
  const [draft, setDraft] = useState<SearchFilters>(initial);
  const [applied, setApplied] = useState<SearchFilters>(initial);
  const [dateError, setDateError] = useState<string | null>(() => validateSearchDateRange(initial));

  const caregiverOptions = useMemo(() => caregiversForInstitution(draft.institutionId), [draft.institutionId]);
  const results = useMemo(() => {
    const filtered = filterClips(clips, effectiveFindings, applied);
    return [...filtered].sort((a, b) => b.serviceStart.localeCompare(a.serviceStart));
  }, [clips, effectiveFindings, applied]);

  const activeTokens = describeSearchFilters(applied);
  const filteredNow = hasActiveSearchFilters(applied);

  const updateDraft = (patch: Partial<SearchFilters>) => {
    setDraft((current) => normalizeSearchFilters({ ...current, ...patch }));
    setDateError(null);
  };

  const handleInstitutionChange = (institutionId: string) => {
    setDraft((current) => {
      const caregiver = current.caregiverId ? CAREGIVER_MAP[current.caregiverId] : undefined;
      const keepCaregiver = caregiver && (!institutionId || caregiver.institutionId === institutionId);
      return normalizeSearchFilters({
        ...current,
        institutionId,
        caregiverId: keepCaregiver ? current.caregiverId : '',
      });
    });
    setDateError(null);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const error = validateSearchDateRange(draft);
    if (error) {
      setDateError(error);
      return;
    }
    const normalized = normalizeSearchFilters(draft);
    setApplied(normalized);
    setSearchParams(searchFiltersToParams(normalized), { replace: true });
  };

  const handleReset = () => {
    setDraft(EMPTY_SEARCH_FILTERS);
    setApplied(EMPTY_SEARCH_FILTERS);
    setDateError(null);
    setSearchParams(new URLSearchParams(), { replace: true });
  };

  const resultHref = (clipId: string) => locateClipHref(clipId, effectiveFindings);
  const totalActiveClues = (clipId: string) => activeFindingsForClip(clipId, effectiveFindings).length;

  return (
    <>
      <PageHeader
        eyebrow="服务检索 · 片段精准定位"
        title="服务检索"
        description="按机构、护理员、服务对象、日期、服务项目与达标状态组合检索，一键定位到骨架回放片段及疑点发生时刻。"
        meta={
          <>
            <span className="meta-chip">共收录 {clips.length} 条服务片段</span>
            <span className="meta-chip">检索条件同步至地址栏</span>
          </>
        }
      />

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
                {INSTITUTIONS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </span>
          </Field>

          <Field label="护理员" htmlFor="filter-caregiver" hint={draft.institutionId ? '仅列出所选机构的护理员' : undefined}>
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
              placeholder="输入老人姓名，支持模糊匹配"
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
                {SERVICE_ITEMS.map((item) => (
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
            ) : (
              <span className="field__hint">按服务开始日期闭区间匹配，可仅填写一端</span>
            )}
          </div>
        </div>

        <div className="search-form__footer">
          <div className="search-form__live">
            {dateError ? (
              <span className="text-danger">请先修正日期范围后再查询</span>
            ) : (
              <span>当前数据范围：2026-11-26 至 2026-12-25</span>
            )}
          </div>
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
              检索结果 <span className="section-count">{results.length}</span>
            </h2>
            <div className="results-tokens">
              {filteredNow ? (
                activeTokens.map((token) => (
                  <span key={token} className="filter-token">
                    {token}
                  </span>
                ))
              ) : (
                <span className="text-muted">未设置筛选条件，展示全部服务片段</span>
              )}
            </div>
          </div>
          <div className="results-head__hint">
            <ArrowUpRight size={14} aria-hidden="true" />
            点击“定位回放”将自动跳转到疑点发生时刻
          </div>
        </div>

        {results.length === 0 ? (
          <EmptyState
            icon={<SearchX size={26} />}
            title="没有符合条件的服务片段"
            description="当前组合条件过窄，建议放宽日期区间、更换机构或清空部分条件后重试。"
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
                  {results.map((clip) => {
                    const clues = activeFindingsForClip(clip.id, effectiveFindings);
                    const status = effectiveStatusOf(clip.id, effectiveFindings);
                    return (
                      <tr key={clip.id}>
                        <td>
                          <div className="cell-primary">{SERVICE_MAP[clip.serviceId].name}</div>
                          <div className="cell-sub mono">{clip.id}</div>
                        </td>
                        <td>
                          <div className="cell-primary">{ELDER_MAP[clip.elderId].name}</div>
                          <div className="cell-sub">{ELDER_MAP[clip.elderId].careLevel}</div>
                        </td>
                        <td>
                          <div className="cell-text">{INSTITUTION_MAP[clip.institutionId].name}</div>
                        </td>
                        <td>
                          <div className="cell-text">{CAREGIVER_MAP[clip.caregiverId].name}</div>
                        </td>
                        <td className="nowrap cell-time">{clip.serviceStart}</td>
                        <td className="num nowrap">{formatMinutes(clip.actualMinutes)}</td>
                        <td>
                          <ComplianceBadge status={status} />
                        </td>
                        <td>
                          {clues.length === 0 ? (
                            <span className="text-muted">无</span>
                          ) : (
                            <div className="clue-tags">
                              {clues.slice(0, 2).map((finding) => (
                                <ClueTypeBadge key={finding.id} type={finding.type} />
                              ))}
                              {clues.length > 2 ? <span className="clue-tags__more">+{clues.length - 2}</span> : null}
                            </div>
                          )}
                        </td>
                        <td className="actions-col">
                          <Link to={resultHref(clip.id)} className="btn btn--subtle btn--sm">
                            定位回放
                            <ArrowUpRight size={14} aria-hidden="true" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="search-cards">
              {results.map((clip) => {
                const clues = activeFindingsForClip(clip.id, effectiveFindings);
                const status = effectiveStatusOf(clip.id, effectiveFindings);
                return (
                  <article className="search-card" key={clip.id}>
                    <div className="search-card__head">
                      <div>
                        <div className="search-card__title">{SERVICE_MAP[clip.serviceId].name}</div>
                        <div className="cell-sub mono">{clip.id}</div>
                      </div>
                      <ComplianceBadge status={status} />
                    </div>
                    <dl className="search-card__meta">
                      <div><dt>对象</dt><dd>{ELDER_MAP[clip.elderId].name} · {ELDER_MAP[clip.elderId].careLevel}</dd></div>
                      <div><dt>机构</dt><dd>{INSTITUTION_MAP[clip.institutionId].name}</dd></div>
                      <div><dt>时间</dt><dd>{clip.serviceStart} · {formatMinutes(clip.actualMinutes)}</dd></div>
                      <div><dt>护理员</dt><dd>{CAREGIVER_MAP[clip.caregiverId].name}</dd></div>
                    </dl>
                    {clues.length > 0 ? (
                      <div className="clue-tags">
                        {clues.map((finding) => (
                          <ClueTypeBadge key={finding.id} type={finding.type} />
                        ))}
                      </div>
                    ) : null}
                    <Link to={resultHref(clip.id)} className="btn btn--primary btn--sm btn--block">
                      定位回放{totalActiveClues(clip.id) > 0 ? '并查看证据' : ''}
                    </Link>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </section>
    </>
  );
}
