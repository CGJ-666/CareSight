import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  BadgeCheck,
  Clapperboard,
  ClipboardCheck,
  Play,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  ELDER_MAP,
  INSTITUTION_MAP,
  SERVICE_MAP,
} from '@/domain/catalog';
import {
  buildLedgerSnapshot,
  comparePeriodMetrics,
  rankInstitutionRows,
  recentPendingClues,
} from '@/domain/ledger';
import { addDays, formatCount, formatPercent } from '@/domain/format';
import { resolvePeriod } from '@/domain/query';
import { useRegulation } from '@/state/RegulationStore';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { ClueTypeBadge } from '@/components/ui/StatusBadge';
import { MetricDelta } from '@/components/ui/MetricDelta';
import { TrendChart } from '@/components/charts/TrendChart';
import { DonutChart } from '@/components/charts/DonutChart';
import { BarList } from '@/components/charts/BarList';

const OVERVIEW_PERIOD = resolvePeriod({ preset: '30d', from: '', to: '' });

export default function OverviewPage() {
  const { clips, effectiveFindings } = useRegulation();

  const snapshot = useMemo(
    () => buildLedgerSnapshot(clips, effectiveFindings, OVERVIEW_PERIOD),
    [clips, effectiveFindings],
  );
  const ranking = useMemo(() => rankInstitutionRows(snapshot.rows), [snapshot.rows]);
  const momentum = useMemo(
    () =>
      comparePeriodMetrics(
        clips,
        effectiveFindings,
        addDays(OVERVIEW_PERIOD.to, -6),
        OVERVIEW_PERIOD.to,
      ),
    [clips, effectiveFindings],
  );
  const recent = useMemo(() => recentPendingClues(effectiveFindings, clips, 5), [effectiveFindings, clips]);
  const clipMap = useMemo(() => new Map(clips.map((clip) => [clip.id, clip])), [clips]);
  const metrics = snapshot.metrics;

  return (
    <>
      <PageHeader
        eyebrow="长护智眼"
        title="监管总览"
        meta={<span className="meta-chip">近 30 天 · {OVERVIEW_PERIOD.rangeLabel}</span>}
        actions={
          <div className="overview-actions">
            <Link to="/replay" className="btn btn--primary">
              <Play size={15} aria-hidden="true" />
              进入服务回放
            </Link>
            <Link to="/clues" className="btn btn--secondary">
              <ShieldAlert size={15} aria-hidden="true" />
              处理疑点线索
            </Link>
          </div>
        }
      />

      <section className="kpi-grid" aria-label="近 30 天核心监管指标">
        <article className="kpi-card kpi-card--teal">
          <div className="kpi-card__head">
            <span className="kpi-card__label">服务片段数</span>
            <span className="kpi-card__icon" aria-hidden="true"><Clapperboard size={19} /></span>
          </div>
          <div className="kpi-card__value">
            {formatCount(metrics.clipCount)}
            <small>条</small>
          </div>
          <div className="kpi-card__note">
            {snapshot.rows.length} 家机构 · {new Set(snapshot.clipIds.map((id) => clipMap.get(id)?.serviceId)).size} 类服务项目
          </div>
          <MetricDelta
            label="近 7 天环比"
            kind="count"
            current={momentum.current.clipCount}
            previous={momentum.previous.clipCount}
            positiveIsGood={null}
            title={`对比区间 ${momentum.previousFrom} 至 ${momentum.previousTo}`}
          />
          <div className="kpi-card__rule" aria-hidden="true" />
        </article>

        <article className="kpi-card kpi-card--green">
          <div className="kpi-card__head">
            <span className="kpi-card__label">有效合规率</span>
            <span className="kpi-card__icon" aria-hidden="true"><BadgeCheck size={19} /></span>
          </div>
          <div className="kpi-card__value">
            {formatPercent(metrics.complianceRate)}
          </div>
          <div className="kpi-card__note">
            合规 {metrics.compliantCount} 条 · 存疑 {metrics.suspectCount} 条 · 不合规 {metrics.violationCount} 条
          </div>
          <MetricDelta
            label="近 7 天环比"
            kind="rate"
            current={momentum.current.complianceRate}
            previous={momentum.previous.complianceRate}
            title={`对比区间 ${momentum.previousFrom} 至 ${momentum.previousTo}`}
          />
          <div className="kpi-card__rule" aria-hidden="true" />
        </article>

        <article className="kpi-card kpi-card--amber">
          <div className="kpi-card__head">
            <span className="kpi-card__label">待核查线索</span>
            <span className="kpi-card__icon" aria-hidden="true"><ShieldAlert size={19} /></span>
          </div>
          <div className="kpi-card__value">
            {formatCount(metrics.pendingReview)}
            <small>条</small>
          </div>
          <div className="kpi-card__note">
            未排除疑点共 {metrics.activeClueCount} 条 · 已确认需整改 {metrics.rectificationTotal} 条
          </div>
          <MetricDelta
            label="近 7 天环比"
            kind="count"
            current={momentum.current.pendingReview}
            previous={momentum.previous.pendingReview}
            positiveIsGood={false}
            title={`对比区间 ${momentum.previousFrom} 至 ${momentum.previousTo}`}
          />
          <div className="kpi-card__rule" aria-hidden="true" />
        </article>

        <article className="kpi-card kpi-card--slate">
          <div className="kpi-card__head">
            <span className="kpi-card__label">整改完成率</span>
            <span className="kpi-card__icon" aria-hidden="true"><ClipboardCheck size={19} /></span>
          </div>
          <div className="kpi-card__value">
            {formatPercent(metrics.rectifyRate)}
          </div>
          <div className="kpi-card__note">
            已整改 {metrics.rectification.closed} 条 / 已确认需整改 {metrics.rectificationTotal} 条
          </div>
          <MetricDelta
            label="近 7 天环比"
            kind="rate"
            current={momentum.current.rectifyRate}
            previous={momentum.previous.rectifyRate}
            title={`对比区间 ${momentum.previousFrom} 至 ${momentum.previousTo}`}
          />
          <div className="kpi-card__rule" aria-hidden="true" />
        </article>
      </section>

      <div className="overview-analytics">
        <section className="card chart-card">
          <div className="card-head">
            <h2 className="card-title">服务量与合规走势</h2>
          </div>
          <TrendChart data={snapshot.trend} />
        </section>

        <section className="card chart-card">
          <div className="card-head">
            <h2 className="card-title">疑点类型分布</h2>
          </div>
          <DonutChart items={snapshot.distribution} />
        </section>
      </div>

      <div className="overview-lower">
        <section className="card ranking-card">
          <div className="card-head">
            <h2 className="card-title">机构合规率排行</h2>
            <Link to="/ledger?period=30d" className="text-link">
              查看监管台账 <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          </div>
          <BarList rows={ranking} />
        </section>

        <section className="card pending-card">
          <div className="card-head">
            <h2 className="card-title">最近待核查线索</h2>
            <Link to="/clues" className="text-link">
              全部线索 <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          </div>
          {recent.length === 0 ? (
            <EmptyState compact icon={<ShieldCheck size={24} />} title="待核查线索已清零" />
          ) : (
            <ul className="recent-clues">
              {recent.map((finding) => {
                const clip = clipMap.get(finding.clipId);
                if (!clip) return null;
                const params = new URLSearchParams({ t: String(finding.focusSec), clue: finding.id });
                return (
                  <li key={finding.id}>
                    <Link to={`/replay/${clip.id}?${params.toString()}`} className="recent-clue">
                      <div className="recent-clue__main">
                        <div className="recent-clue__top">
                          <ClueTypeBadge type={finding.type} />
                          <span className="recent-clue__time">{clip.serviceStart}</span>
                        </div>
                        <div className="recent-clue__title">{finding.title}</div>
                        <div className="recent-clue__meta">
                          {INSTITUTION_MAP[clip.institutionId]?.shortName} · {ELDER_MAP[clip.elderId]?.name} · {SERVICE_MAP[clip.serviceId]?.shortName}
                        </div>
                      </div>
                      <span className="recent-clue__go" aria-hidden="true">
                        <ArrowUpRight size={16} />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
