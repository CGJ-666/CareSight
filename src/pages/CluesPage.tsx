import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  CircleSlash2,
  EyeOff,
  FilterX,
  ListX,
  RotateCcw,
  Search,
  TimerOff,
} from 'lucide-react';
import { cluesApi, EMPTY_CLUE_FILTERS, type ClueListFilters } from '@/api/endpoints';
import { getErrorMessage } from '@/api/client';
import { useRequest } from '@/hooks/useRequest';
import { useMeta } from '@/state/MetaStore';
import {
  CLUE_TYPE_LABEL,
  CLUE_TYPE_ORDER,
  RECTIFY_LABEL,
  REVIEW_LABEL,
} from '@/domain/catalog';
import { addSecondsToDateTime } from '@/domain/format';
import type {
  ClueCountMap,
  ClueDTO,
  ClueType,
  DispositionAction,
  RectifyStatus,
  ReviewStatus,
} from '@/domain/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Drawer } from '@/components/ui/Drawer';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState, LoadingState } from '@/components/ui/RequestState';
import {
  ClueTypeBadge,
  RectifyBadge,
  ReviewBadge,
} from '@/components/ui/StatusBadge';
import { ClueEvidenceCard } from '@/components/player/ClueEvidenceCard';
import { Pagination, type PageSize } from '@/components/ui/Pagination';

type RectifyFilter = '' | RectifyStatus | 'none';

const EMPTY_COUNTS: ClueCountMap = {
  no_service: 0,
  short_duration: 0,
  missing_action: 0,
  suspected_posing: 0,
};

const TYPE_CARDS: Array<{
  type: ClueType;
  icon: typeof CircleSlash2;
}> = [
  { type: 'no_service', icon: CircleSlash2 },
  { type: 'short_duration', icon: TimerOff },
  { type: 'missing_action', icon: ListX },
  { type: 'suspected_posing', icon: EyeOff },
];

function clueHref(clue: ClueDTO): string {
  const params = new URLSearchParams({ t: String(clue.focusSec), clue: clue.id });
  return `/replay/${clue.clipId}?${params.toString()}`;
}

export default function CluesPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { institutions } = useMeta();

  const [filters, setFilters] = useState<ClueListFilters>(() => ({
    ...EMPTY_CLUE_FILTERS,
    keyword: searchParams.get('keyword') ?? '',
  }));
  const [selectedClue, setSelectedClue] = useState<ClueDTO | null>(null);
  const [processing, setProcessing] = useState(false);
  const [processError, setProcessError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(10);
  const clipFilter = searchParams.get('clip') ?? '';

  const dateInvalid = Boolean(filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo);

  const hasFilters =
    filters.type !== '' ||
    filters.institutionId !== '' ||
    filters.review !== '' ||
    filters.rectify !== '' ||
    filters.dateFrom !== '' ||
    filters.dateTo !== '' ||
    filters.keyword.trim() !== '' ||
    clipFilter !== '';

  useEffect(() => {
    setPage(1);
  }, [filters, clipFilter, pageSize]);

  const queryFilters = useMemo<ClueListFilters>(
    () => ({ ...filters, clipId: clipFilter }),
    [filters, clipFilter],
  );

  const { data, loading, error, refetch } = useRequest(
    (signal) => cluesApi.list({ filters: queryFilters, page, pageSize }, signal),
    [queryFilters, page, pageSize, dateInvalid],
    { enabled: !dateInvalid },
  );

  const patch = (value: Partial<ClueListFilters>) => {
    setFilters((current) => ({ ...current, ...value }));
    setProcessError(null);
  };

  const toggleTypeCard = (type: ClueType) => {
    patch({ type: filters.type === type ? '' : type });
  };

  const resetFilters = () => {
    setFilters(EMPTY_CLUE_FILTERS);
    setProcessError(null);
    if (searchParams.has('keyword') || searchParams.has('clip')) {
      const next = new URLSearchParams(searchParams);
      next.delete('keyword');
      next.delete('clip');
      setSearchParams(next, { replace: true });
    }
  };

  const handleProcess = async (action: DispositionAction) => {
    if (!selectedClue || processing) return;
    setProcessing(true);
    setProcessError(null);
    try {
      const updated = await cluesApi.dispose(selectedClue.id, action);
      setSelectedClue(updated);
      refetch();
    } catch (reason) {
      setProcessError(getErrorMessage(reason));
    } finally {
      setProcessing(false);
    }
  };

  const counts = data?.counts ?? EMPTY_COUNTS;
  const totalCount = data?.count ?? 0;
  const showLoading = !dateInvalid && (loading || (!data && !error));

  return (
    <>
      <PageHeader eyebrow="长护智眼" title="疑点线索" />

      <div className="clue-stats" role="group" aria-label="按疑点类型筛选">
        {TYPE_CARDS.map((card) => {
          const Icon = card.icon;
          const count = counts[card.type];
          const active = filters.type === card.type;
          return (
            <button
              key={card.type}
              type="button"
              className={`clue-stat clue-stat--${card.type} ${active ? 'is-active' : ''}`}
              aria-pressed={active}
              onClick={() => toggleTypeCard(card.type)}
            >
              <span className="clue-stat__icon" aria-hidden="true">
                <Icon size={20} />
              </span>
              <span className="clue-stat__main">
                <span className="clue-stat__label">{CLUE_TYPE_LABEL[card.type]}</span>
              </span>
              <span className="clue-stat__value">
                <strong>{count}</strong>
                <small>条有效</small>
              </span>
            </button>
          );
        })}
      </div>

      <section className="card clue-filter-card" aria-label="线索筛选">
        <div className="clue-filter-grid">
          <Field label="疑点类型" htmlFor="clue-filter-type">
            <span className="select-wrap">
              <select
                id="clue-filter-type"
                className="input-control"
                value={filters.type}
                onChange={(event) => patch({ type: event.target.value as ClueType | '' })}
              >
                <option value="">全部类型</option>
                {CLUE_TYPE_ORDER.map((type) => (
                  <option key={type} value={type}>
                    {CLUE_TYPE_LABEL[type]}
                  </option>
                ))}
              </select>
            </span>
          </Field>
          <Field label="服务机构" htmlFor="clue-filter-inst">
            <span className="select-wrap">
              <select
                id="clue-filter-inst"
                className="input-control"
                value={filters.institutionId}
                onChange={(event) => patch({ institutionId: event.target.value })}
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
          <Field label="核查状态" htmlFor="clue-filter-review">
            <span className="select-wrap">
              <select
                id="clue-filter-review"
                className="input-control"
                value={filters.review}
                onChange={(event) => patch({ review: event.target.value as ReviewStatus | '' })}
              >
                <option value="">全部核查状态</option>
                {(['pending', 'confirmed', 'dismissed'] as ReviewStatus[]).map((status) => (
                  <option key={status} value={status}>
                    {REVIEW_LABEL[status]}
                  </option>
                ))}
              </select>
            </span>
          </Field>
          <Field label="整改状态" htmlFor="clue-filter-rectify">
            <span className="select-wrap">
              <select
                id="clue-filter-rectify"
                className="input-control"
                value={filters.rectify}
                onChange={(event) => patch({ rectify: event.target.value as RectifyFilter })}
              >
                <option value="">全部整改状态</option>
                <option value="pending">{RECTIFY_LABEL.pending}</option>
                <option value="in_progress">{RECTIFY_LABEL.in_progress}</option>
                <option value="closed">{RECTIFY_LABEL.closed}</option>
                <option value="none">未进入整改</option>
              </select>
            </span>
          </Field>
          <Field label="线索编号 / 老人姓名" htmlFor="clue-filter-keyword" className="clue-filter-keyword">
            <span className="input-with-icon">
              <Search size={15} aria-hidden="true" />
              <input
                id="clue-filter-keyword"
                className="input-control"
                type="text"
                value={filters.keyword}
                maxLength={40}
                placeholder="输入线索编号或老人姓名"
                autoComplete="off"
                onChange={(event) => patch({ keyword: event.target.value })}
              />
            </span>
          </Field>
          <div className={`field ${dateInvalid ? 'field--error' : ''}`}>
            <span className="field__label" id="clue-date-label">
              服务日期
            </span>
            <div className="date-range" role="group" aria-labelledby="clue-date-label">
              <input
                className="input-control"
                type="date"
                aria-label="线索服务开始日期"
                value={filters.dateFrom}
                onChange={(event) => patch({ dateFrom: event.target.value })}
              />
              <span className="date-range__sep">至</span>
              <input
                className="input-control"
                type="date"
                aria-label="线索服务结束日期"
                value={filters.dateTo}
                onChange={(event) => patch({ dateTo: event.target.value })}
              />
            </div>
            {dateInvalid ? (
              <span className="field__error" role="alert">
                开始日期不能晚于结束日期
              </span>
            ) : null}
          </div>
        </div>
        <div className="clue-filter-foot">
          <span>
            {hasFilters ? `筛选命中 ${totalCount} 条线索` : `当前共 ${totalCount} 条线索`}
          </span>
          {hasFilters ? (
            <Button variant="ghost" size="sm" icon={<RotateCcw size={14} />} onClick={resetFilters}>
              重置筛选
            </Button>
          ) : null}
        </div>
      </section>

      <section className="card clue-table-card">
        {dateInvalid ? (
          <EmptyState
            icon={<FilterX size={26} />}
            title="日期范围有误"
            action={
              <Button variant="primary" onClick={resetFilters}>
                清空筛选
              </Button>
            }
          />
        ) : error ? (
          <ErrorState message={error} onRetry={refetch} />
        ) : showLoading ? (
          <LoadingState label="正在加载疑点线索…" />
        ) : !data || data.results.length === 0 ? (
          <EmptyState
            icon={<FilterX size={26} />}
            title="没有符合条件的线索"
            action={
              <Button variant="primary" onClick={resetFilters}>
                清空筛选
              </Button>
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table clue-table">
                <thead>
                  <tr>
                    <th>线索编号</th>
                    <th>疑点类型</th>
                    <th>机构 / 护理员 / 服务对象</th>
                    <th>服务项目</th>
                    <th>发生时间</th>
                    <th>证据摘要</th>
                    <th>核查状态</th>
                    <th>整改状态</th>
                    <th className="actions-col">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {data.results.map((clue) => (
                    <tr key={clue.id} className={clue.review === 'dismissed' ? 'is-dismissed' : ''}>
                      <td className="mono nowrap cell-id">{clue.id}</td>
                      <td>
                        <div className="clue-type-stack">
                          <ClueTypeBadge type={clue.type} />
                        </div>
                      </td>
                      <td>
                        <div className="cell-primary">{clue.clip.institutionShortName}</div>
                        <div className="cell-sub">
                          {clue.clip.caregiverName} · 服务对象 {clue.clip.elderName}
                        </div>
                      </td>
                      <td>
                        <div className="cell-text">{clue.clip.serviceName}</div>
                      </td>
                      <td className="nowrap cell-time">
                        {addSecondsToDateTime(clue.clip.serviceStart, clue.focusSec)}
                      </td>
                      <td className="evidence-cell">
                        <p className="evidence-cell__text" title={clue.evidence}>
                          {clue.evidence}
                        </p>
                        <span className="evidence-cell__clause">{clue.ruleClause}</span>
                      </td>
                      <td>
                        <ReviewBadge status={clue.review} />
                      </td>
                      <td>
                        <RectifyBadge status={clue.rectification ?? undefined} />
                      </td>
                      <td className="actions-col">
                        <div className="row-actions">
                          <Link to={clueHref(clue)} className="btn btn--subtle btn--sm">
                            查看证据
                            <ArrowUpRight size={13} aria-hidden="true" />
                          </Link>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setSelectedClue(clue);
                              setProcessError(null);
                            }}
                          >
                            处理
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              total={data.count}
              page={data.page}
              pageSize={data.page_size as PageSize}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
              itemLabel="条线索"
            />
          </>
        )}
      </section>

      <Drawer
        open={Boolean(selectedClue)}
        onClose={() => {
          setSelectedClue(null);
          setProcessError(null);
        }}
        eyebrow={selectedClue ? `线索处理 · ${selectedClue.id}` : '线索处理'}
        title={selectedClue?.title ?? ''}
        width={500}
      >
        {selectedClue ? (
          <div className="clue-drawer">
            <div className="clue-drawer__context">
              <div>
                <span>服务机构</span>
                <strong>{selectedClue.clip.institutionName}</strong>
              </div>
              <div>
                <span>服务对象 / 护理员</span>
                <strong>
                  {selectedClue.clip.elderName} / {selectedClue.clip.caregiverName}
                </strong>
              </div>
              <div>
                <span>服务项目与时间</span>
                <strong>
                  {selectedClue.clip.serviceName} · {selectedClue.clip.serviceStart}
                </strong>
              </div>
              <div>
                <span>当前核查 / 整改</span>
                <strong className="clue-drawer__badges">
                  <ReviewBadge status={selectedClue.review} />
                  {selectedClue.rectification ? <RectifyBadge status={selectedClue.rectification} /> : null}
                </strong>
              </div>
            </div>

            {processError ? (
              <div className="login-error" role="alert">
                <span>{processError}</span>
              </div>
            ) : null}

            <ClueEvidenceCard
              key={selectedClue.id + selectedClue.review + (selectedClue.rectification ?? '')}
              finding={selectedClue}
              clip={selectedClue.clip}
              defaultOpen
              processing={processing}
              seekLabel="查看回放证据"
              onSeek={() => navigate(clueHref(selectedClue))}
              onProcess={handleProcess}
            />
          </div>
        ) : null}
      </Drawer>
    </>
  );
}
