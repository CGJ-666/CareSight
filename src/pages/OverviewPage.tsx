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
import { overviewApi } from '@/api/endpoints';
import { useRequest } from '@/hooks/useRequest';
import { formatCount, formatPercent } from '@/domain/format';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState, LoadingState } from '@/components/ui/RequestState';
import { ClueTypeBadge } from '@/components/ui/StatusBadge';
import { MetricDelta } from '@/components/ui/MetricDelta';
import { TrendChart } from '@/components/charts/TrendChart';
import { DonutChart } from '@/components/charts/DonutChart';
import { BarList } from '@/components/charts/BarList';

export default function OverviewPage() {
  const { data, loading, error, refetch } = useRequest(
    (signal) => overviewApi.get(signal),
    [],
  );

  const metrics = data?.metrics;
  const momentum = data?.momentum;

  return (
    <>
      <PageHeader
        eyebrow="长护智眼"
        title="监管总览"
        meta={data ? <span className="meta-chip">近 30 天 · {data.period.rangeLabel}</span> : undefined}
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

      {error ? <ErrorState message={error} onRetry={refetch} /> : null}
      {!error && (loading || !data || !metrics || !momentum) ? <LoadingState /> : null}

      {data && metrics && momentum ? (
        <>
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
                {data.institutionCount} 家机构 · {data.serviceTypeCount} 类服务项目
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
              <TrendChart data={data.trend} />
            </section>

            <section className="card chart-card">
              <div className="card-head">
                <h2 className="card-title">疑点类型分布</h2>
              </div>
              <DonutChart items={data.distribution} />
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
              <BarList rows={data.ranking} />
            </section>

            <section className="card pending-card">
              <div className="card-head">
                <h2 className="card-title">最近待核查线索</h2>
                <Link to="/clues" className="text-link">
                  全部线索 <ArrowUpRight size={14} aria-hidden="true" />
                </Link>
              </div>
              {data.recentPendingClues.length === 0 ? (
                <EmptyState compact icon={<ShieldCheck size={24} />} title="待核查线索已清零" />
              ) : (
                <ul className="recent-clues">
                  {data.recentPendingClues.map((clue) => {
                    const params = new URLSearchParams({ t: String(clue.focusSec), clue: clue.id });
                    return (
                      <li key={clue.id}>
                        <Link to={`/replay/${clue.clipId}?${params.toString()}`} className="recent-clue">
                          <div className="recent-clue__main">
                            <div className="recent-clue__top">
                              <ClueTypeBadge type={clue.type} />
                              <span className="recent-clue__time">{clue.clip.serviceStart}</span>
                            </div>
                            <div className="recent-clue__title">{clue.title}</div>
                            <div className="recent-clue__meta">
                              {clue.clip.institutionShortName} · {clue.clip.elderName} · {clue.clip.serviceShortName}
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
      ) : null}
    </>
  );
}
