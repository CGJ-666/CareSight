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
  CAREGIVER_MAP,
  ELDER_MAP,
  INSTITUTION_MAP,
  SERVICE_MAP,
} from '@/domain/catalog';
import {
  buildLedgerSnapshot,
  rankInstitutionRows,
  recentPendingClues,
} from '@/domain/ledger';
import { formatCount, formatPercent } from '@/domain/format';
import { resolvePeriod } from '@/domain/query';
import { useRegulation } from '@/state/RegulationStore';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { ClueTypeBadge } from '@/components/ui/StatusBadge';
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
  const recent = useMemo(() => recentPendingClues(effectiveFindings, clips, 5), [effectiveFindings, clips]);
  const clipMap = useMemo(() => new Map(clips.map((clip) => [clip.id, clip])), [clips]);
  const metrics = snapshot.metrics;

  return (
    <>
      <PageHeader
        eyebrow="监管总览 · 长护智眼"
        title="长护险服务过程监管态势"
        description="以脱敏火柴人骨架回放还原服务过程，规则引擎持续比对动作序列与服务时长，形成“发现—核查—整改—归档”的监管闭环。"
        meta={
          <>
            <span className="meta-chip">统计周期 近 30 天</span>
            <span className="meta-chip">{OVERVIEW_PERIOD.rangeLabel}</span>
            <span className="meta-chip meta-chip--soft">{snapshot.rows.length} 家机构纳入监管</span>
          </>
        }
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
            {snapshot.rows.length} 家机构纳入监管 · 覆盖 {new Set(snapshot.clipIds.map((id) => clipMap.get(id)?.serviceId)).size} 类服务项目
          </div>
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
          <div className="kpi-card__rule" aria-hidden="true" />
        </article>

        <article className="kpi-card kpi-card--slate">
          <div className="kpi-card__head">
            <span className="kpi-card__label">整改销号率</span>
            <span className="kpi-card__icon" aria-hidden="true"><ClipboardCheck size={19} /></span>
          </div>
          <div className="kpi-card__value">
            {formatPercent(metrics.rectifyRate)}
          </div>
          <div className="kpi-card__note">
            已销号 {metrics.rectification.closed} 条 / 已确认需整改 {metrics.rectificationTotal} 条
          </div>
          <div className="kpi-card__rule" aria-hidden="true" />
        </article>
      </section>

      <div className="overview-analytics">
        <section className="card chart-card">
          <div className="card-head">
            <div>
              <h2 className="card-title">服务量与合规走势</h2>
              <p className="card-subtitle">近 30 天按 7 个时间段聚合，条形表示服务片段数，折线表示当前有效达标率。</p>
            </div>
            <span className="card-head__tag">趋势分析</span>
          </div>
          <TrendChart data={snapshot.trend} />
        </section>

        <section className="card chart-card">
          <div className="card-head">
            <div>
              <h2 className="card-title">疑点类型分布</h2>
              <p className="card-subtitle">仅统计尚未排除的有效疑点，已排除线索不计入。</p>
            </div>
            <span className="card-head__tag card-head__tag--amber">有效 {metrics.activeClueCount} 条</span>
          </div>
          <DonutChart items={snapshot.distribution} />
        </section>
      </div>

      <div className="overview-lower">
        <section className="card ranking-card">
          <div className="card-head">
            <div>
              <h2 className="card-title">机构合规率排行</h2>
              <p className="card-subtitle">按有效达标率由高到低排列，便于快速识别需要重点关注的机构。</p>
            </div>
            <Link to="/ledger" className="text-link">
              查看监管台账 <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          </div>
          <BarList rows={ranking} />
        </section>

        <section className="card pending-card">
          <div className="card-head">
            <div>
              <h2 className="card-title">最近待核查线索</h2>
              <p className="card-subtitle">按服务时间倒序展示，点击即可定位到回放中的证据时刻。</p>
            </div>
            <Link to="/clues" className="text-link">
              全部线索 <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          </div>
          {recent.length === 0 ? (
            <EmptyState
              compact
              icon={<ShieldCheck size={24} />}
              title="待核查线索已清零"
              description="当前周期内所有线索均已完成核查定性。"
            />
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
                          {INSTITUTION_MAP[clip.institutionId]?.shortName} · 服务对象 {ELDER_MAP[clip.elderId]?.name} · 护理员 {CAREGIVER_MAP[clip.caregiverId]?.name} · {SERVICE_MAP[clip.serviceId]?.shortName}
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
