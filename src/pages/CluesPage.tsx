import { useMemo, useState } from 'react';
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
import {
  CAREGIVER_MAP,
  CLUE_TYPE_LABEL,
  CLUE_TYPE_ORDER,
  ELDER_MAP,
  INSTITUTION_MAP,
  INSTITUTIONS,
  RECTIFY_LABEL,
  REVIEW_LABEL,
  SERVICE_MAP,
} from '@/domain/catalog';
import {
  addSecondsToDateTime,
  formatCount,
} from '@/domain/format';
import { countCluesByType } from '@/domain/ledger';
import { useRegulation } from '@/state/RegulationStore';
import type {
  ClueType,
  EffectiveFinding,
  RectifyStatus,
  ReviewStatus,
  ServiceClip,
} from '@/domain/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Drawer } from '@/components/ui/Drawer';
import { EmptyState } from '@/components/ui/EmptyState';
import {
  ClueTypeBadge,
  RectifyBadge,
  ReviewBadge,
  SeverityBadge,
} from '@/components/ui/StatusBadge';
import { ClueEvidenceCard } from '@/components/player/ClueEvidenceCard';

type RectifyFilter = '' | RectifyStatus | 'none';

interface ClueFilters {
  type: ClueType | '';
  institutionId: string;
  review: ReviewStatus | '';
  rectify: RectifyFilter;
  dateFrom: string;
  dateTo: string;
  keyword: string;
}

const EMPTY_FILTERS: ClueFilters = {
  type: '',
  institutionId: '',
  review: '',
  rectify: '',
  dateFrom: '',
  dateTo: '',
  keyword: '',
};

const TYPE_CARDS: Array<{
  type: ClueType;
  icon: typeof CircleSlash2;
  caption: string;
}> = [
  { type: 'no_service', icon: CircleSlash2, caption: '全片无可识别服务动作' },
  { type: 'short_duration', icon: TimerOff, caption: '实际时长低于规则要求' },
  { type: 'missing_action', icon: ListX, caption: '约定动作未形成有效记录' },
  { type: 'suspected_posing', icon: EyeOff, caption: '有效覆盖不足或空档超限' },
];

function clueHref(finding: EffectiveFinding): string {
  const params = new URLSearchParams({ t: String(finding.focusSec), clue: finding.id });
  return `/replay/${finding.clipId}?${params.toString()}`;
}

export default function CluesPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { clips, effectiveFindings, processFinding } = useRegulation();
  const [filters, setFilters] = useState<ClueFilters>(() => ({
    ...EMPTY_FILTERS,
    keyword: searchParams.get('keyword') ?? '',
  }));
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const clipMap = useMemo(() => new Map(clips.map((clip) => [clip.id, clip])), [clips]);
  const activeCounts = useMemo(() => countCluesByType(effectiveFindings), [effectiveFindings]);
  const activeTotal = effectiveFindings.filter((finding) => finding.review !== 'dismissed').length;

  const dateInvalid = Boolean(filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo);
  const hasFilters =
    filters.type !== '' ||
    filters.institutionId !== '' ||
    filters.review !== '' ||
    filters.rectify !== '' ||
    filters.dateFrom !== '' ||
    filters.dateTo !== '' ||
    filters.keyword.trim() !== '';

  const filtered = useMemo(() => {
    if (dateInvalid) return [];
    const keyword = filters.keyword.trim().toLowerCase();
    return effectiveFindings
      .filter((finding) => {
        const clip = clipMap.get(finding.clipId);
        if (!clip) return false;
        if (filters.type && finding.type !== filters.type) return false;
        if (filters.institutionId && clip.institutionId !== filters.institutionId) return false;
        if (filters.review && finding.review !== filters.review) return false;
        if (filters.rectify === 'none') {
          if (finding.rectification !== undefined) return false;
        } else if (filters.rectify && finding.rectification !== filters.rectify) {
          return false;
        }
        const date = clip.serviceStart.slice(0, 10);
        if (filters.dateFrom && date < filters.dateFrom) return false;
        if (filters.dateTo && date > filters.dateTo) return false;
        if (keyword) {
          const elderName = ELDER_MAP[clip.elderId]?.name ?? '';
          if (!finding.id.toLowerCase().includes(keyword) && !elderName.toLowerCase().includes(keyword)) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        const clipA = clipMap.get(a.clipId) as ServiceClip;
        const clipB = clipMap.get(b.clipId) as ServiceClip;
        if (clipA.serviceStart !== clipB.serviceStart) return clipB.serviceStart.localeCompare(clipA.serviceStart);
        if (a.focusSec !== b.focusSec) return a.focusSec - b.focusSec;
        return CLUE_TYPE_ORDER.indexOf(a.type) - CLUE_TYPE_ORDER.indexOf(b.type);
      });
  }, [effectiveFindings, clipMap, filters, dateInvalid]);

  const selectedFinding = selectedId
    ? effectiveFindings.find((finding) => finding.id === selectedId) ?? null
    : null;
  const selectedClip = selectedFinding ? clipMap.get(selectedFinding.clipId) ?? null : null;

  const patch = (value: Partial<ClueFilters>) => setFilters((current) => ({ ...current, ...value }));

  const toggleTypeCard = (type: ClueType) => {
    setFilters((current) => ({ ...current, type: current.type === type ? '' : type }));
  };

  const resetFilters = () => {
    setFilters(EMPTY_FILTERS);
    if (searchParams.has('keyword')) {
      const next = new URLSearchParams(searchParams);
      next.delete('keyword');
      setSearchParams(next, { replace: true });
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="疑点线索 · 规则驱动识别"
        title="疑点线索"
        description="规则引擎自动比对动作序列、服务时长与有效动作覆盖，线索证据可按秒回溯到骨架回放并完成核查、整改与销号。"
        meta={
          <>
            <span className="meta-chip">线索总数 {formatCount(effectiveFindings.length)} 条</span>
            <span className="meta-chip">未排除 {formatCount(activeTotal)} 条</span>
            <span className="meta-chip">已排除 {formatCount(effectiveFindings.length - activeTotal)} 条</span>
          </>
        }
      />

      <div className="clue-stats" role="group" aria-label="按疑点类型筛选">
        {TYPE_CARDS.map((card) => {
          const Icon = card.icon;
          const count = activeCounts[card.type];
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
                <span className="clue-stat__caption">{card.caption}</span>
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
                {INSTITUTIONS.map((item) => (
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
            {hasFilters ? `筛选命中 ${filtered.length} 条线索` : `当前展示全部 ${effectiveFindings.length} 条线索`}
          </span>
          {hasFilters ? (
            <Button variant="ghost" size="sm" icon={<RotateCcw size={14} />} onClick={resetFilters}>
              重置筛选
            </Button>
          ) : null}
        </div>
      </section>

      <section className="card clue-table-card">
        {filtered.length === 0 ? (
          <EmptyState
            icon={<FilterX size={26} />}
            title={dateInvalid ? '日期范围有误' : '没有符合条件的线索'}
            description={
              dateInvalid
                ? '开始日期晚于结束日期，请调整时间范围后再查看。'
                : '当前筛选组合下没有匹配的疑点线索，可尝试放宽核查、整改状态或清空关键词。'
            }
            action={
              <Button variant="primary" onClick={resetFilters}>
                清空筛选
              </Button>
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table clue-table">
              <thead>
                <tr>
                  <th>线索编号</th>
                  <th>疑点类型与风险</th>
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
                {filtered.map((finding) => {
                  const clip = clipMap.get(finding.clipId);
                  if (!clip) return null;
                  return (
                    <tr key={finding.id} className={finding.review === 'dismissed' ? 'is-dismissed' : ''}>
                      <td className="mono nowrap cell-id">{finding.id}</td>
                      <td>
                        <div className="clue-type-stack">
                          <ClueTypeBadge type={finding.type} />
                          <SeverityBadge severity={finding.severity} />
                        </div>
                      </td>
                      <td>
                        <div className="cell-primary">{INSTITUTION_MAP[clip.institutionId]?.shortName}</div>
                        <div className="cell-sub">
                          {CAREGIVER_MAP[clip.caregiverId]?.name} · 服务对象 {ELDER_MAP[clip.elderId]?.name}
                        </div>
                      </td>
                      <td>
                        <div className="cell-text">{SERVICE_MAP[clip.serviceId]?.name}</div>
                        <div className="cell-sub mono">{clip.id}</div>
                      </td>
                      <td className="nowrap cell-time">
                        {addSecondsToDateTime(clip.serviceStart, finding.focusSec)}
                      </td>
                      <td className="evidence-cell">
                        <p className="evidence-cell__text" title={finding.evidence}>
                          {finding.evidence}
                        </p>
                        <span className="evidence-cell__clause">{finding.ruleClause}</span>
                      </td>
                      <td>
                        <ReviewBadge status={finding.review} />
                      </td>
                      <td>
                        <RectifyBadge status={finding.rectification} />
                      </td>
                      <td className="actions-col">
                        <div className="row-actions">
                          <Link to={clueHref(finding)} className="btn btn--subtle btn--sm">
                            查看证据
                            <ArrowUpRight size={13} aria-hidden="true" />
                          </Link>
                          <Button variant="ghost" size="sm" onClick={() => setSelectedId(finding.id)}>
                            处理
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Drawer
        open={Boolean(selectedFinding && selectedClip)}
        onClose={() => setSelectedId(null)}
        eyebrow={selectedFinding ? `线索处理 · ${selectedFinding.id}` : '线索处理'}
        title={selectedFinding?.title ?? ''}
        description={selectedFinding?.ruleClause}
        width={500}
      >
        {selectedFinding && selectedClip ? (
          <div className="clue-drawer">
            <div className="clue-drawer__context">
              <div>
                <span>服务机构</span>
                <strong>{INSTITUTION_MAP[selectedClip.institutionId]?.name}</strong>
              </div>
              <div>
                <span>服务对象 / 护理员</span>
                <strong>
                  {ELDER_MAP[selectedClip.elderId]?.name} / {CAREGIVER_MAP[selectedClip.caregiverId]?.name}
                </strong>
              </div>
              <div>
                <span>服务项目与时间</span>
                <strong>
                  {SERVICE_MAP[selectedClip.serviceId]?.name} · {selectedClip.serviceStart}
                </strong>
              </div>
              <div>
                <span>当前核查 / 整改</span>
                <strong className="clue-drawer__badges">
                  <ReviewBadge status={selectedFinding.review} />
                  {selectedFinding.rectification ? <RectifyBadge status={selectedFinding.rectification} /> : null}
                </strong>
              </div>
            </div>

            <ClueEvidenceCard
              key={selectedFinding.id + selectedFinding.review + (selectedFinding.rectification ?? '')}
              finding={selectedFinding}
              clip={selectedClip}
              defaultOpen
              seekLabel="查看回放证据"
              onSeek={() => navigate(clueHref(selectedFinding))}
              onProcess={(action) => processFinding(selectedFinding.id, action)}
            />

            <div className="clue-drawer__note">
              <ClueTypeBadge type={selectedFinding.type} />
              <p>
                排除线索后，该疑点不再计入有效达标状态；确认、整改与销号记录会保留在监管台账和明细清单中。
              </p>
            </div>
          </div>
        ) : null}
      </Drawer>
    </>
  );
}
