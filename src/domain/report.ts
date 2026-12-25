import { CLUE_TYPE_LABEL, INSTITUTION_MAP } from './catalog';
import { formatPercent } from './format';
import type {
  ClueDistributionItem,
  InstitutionRow,
  LedgerMetrics,
  LedgerSnapshot,
  RectificationCounts,
} from './ledger';
import type { ResolvedPeriod } from './query';

export interface ReportSnapshot {
  title: string;
  period: ResolvedPeriod;
  generatedAt: string;
  metrics: LedgerMetrics;
  rows: InstitutionRow[];
  distribution: ClueDistributionItem[];
  conclusions: string[];
}

export function buildReportConclusions(snapshot: LedgerSnapshot): string[] {
  const { metrics, rows, distribution, period } = snapshot;
  const conclusions: string[] = [];
  if (metrics.clipCount === 0) {
    return [`统计周期 ${period.rangeLabel} 内未检索到服务片段，本期不形成监管评价结论。`];
  }
  conclusions.push(
    `本期（${period.rangeLabel}）共纳入服务片段 ${metrics.clipCount} 条，当前有效达标率 ${formatPercent(metrics.complianceRate)}，其中合规 ${metrics.compliantCount} 条、存疑 ${metrics.suspectCount} 条、不合规 ${metrics.violationCount} 条。`,
  );
  if (metrics.activeClueCount === 0) {
    conclusions.push('本期未发现未排除的合规疑点，服务过程总体符合项目规范。');
  } else {
    const top = [...distribution].sort((a, b) => b.count - a.count)[0];
    const topRatio = metrics.activeClueCount > 0 ? top.count / metrics.activeClueCount : 0;
    conclusions.push(
      `本期未排除疑点 ${metrics.activeClueCount} 条，其中「${CLUE_TYPE_LABEL[top.type]}」${top.count} 条，占 ${formatPercent(topRatio)}，为当前主要风险类型。`,
    );
  }
  if (metrics.rectificationTotal === 0) {
    conclusions.push('本期暂无已确认的整改事项；待核查线索应尽快完成核查定性。');
  } else if (metrics.rectification.closed === metrics.rectificationTotal) {
    conclusions.push(
      `已确认需整改 ${metrics.rectificationTotal} 条，均已整改销号，整改销号率 ${formatPercent(metrics.rectifyRate)}。`,
    );
  } else {
    conclusions.push(
      `已确认需整改 ${metrics.rectificationTotal} 条，已销号 ${metrics.rectification.closed} 条，整改销号率 ${formatPercent(metrics.rectifyRate)}；仍有 ${metrics.rectification.pending + metrics.rectification.in_progress} 条待整改或整改中。`,
    );
  }
  const ranked = rows
    .filter((row) => row.complianceRate !== null)
    .sort((a, b) => (a.complianceRate ?? 1) - (b.complianceRate ?? 1));
  if (ranked.length > 0) {
    const lowest = ranked[0];
    if ((lowest.complianceRate ?? 1) < 1) {
      conclusions.push(
        `机构维度中，「${lowest.institutionName}」当前有效达标率为 ${formatPercent(lowest.complianceRate)}，处于本期相对低位，建议优先复核其存疑及不合规片段。`,
      );
    }
  }
  return conclusions;
}

export function createReportSnapshot(snapshot: LedgerSnapshot, generatedAt: string): ReportSnapshot {
  return {
    title: '长期护理保险服务过程监管报表',
    period: snapshot.period,
    generatedAt,
    metrics: snapshot.metrics,
    rows: snapshot.rows,
    distribution: snapshot.distribution,
    conclusions: buildReportConclusions(snapshot),
  };
}

export function institutionNameOf(institutionId: string): string {
  return INSTITUTION_MAP[institutionId]?.name ?? institutionId;
}

export function describeRectification(rectification: RectificationCounts): string {
  return `待整改 ${rectification.pending} · 整改中 ${rectification.in_progress} · 已销号 ${rectification.closed}`;
}
