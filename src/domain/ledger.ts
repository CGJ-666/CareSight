import {
  CLUE_TYPE_LABEL,
  CLUE_TYPE_ORDER,
  INSTITUTIONS,
} from './catalog';
import { complianceFromFindings } from './compliance/engine';
import { diffDays, formatDateDot, formatShortDate } from './format';
import type { ResolvedPeriod } from './query';
import {
  addDays,
} from './format';
import type {
  ClueType,
  EffectiveFinding,
  Institution,
  RectifyStatus,
  ServiceClip,
} from './types';

export type ClueCountMap = Record<ClueType, number>;

export interface RectificationCounts {
  pending: number;
  in_progress: number;
  closed: number;
}

export interface LedgerMetrics {
  clipCount: number;
  compliantCount: number;
  suspectCount: number;
  violationCount: number;
  complianceRate: number | null;
  activeClueCount: number;
  clueCounts: ClueCountMap;
  pendingReview: number;
  confirmedCount: number;
  rectification: RectificationCounts;
  rectificationTotal: number;
  rectifyRate: number | null;
}

export type RectifyLedgerKey = 'review' | 'pending' | 'in_progress' | 'closed' | 'none';

export interface InstitutionRow extends LedgerMetrics {
  institutionId: string;
  institutionName: string;
  institutionShortName: string;
  district: string;
  rectifyKey: RectifyLedgerKey;
  rectifyLabel: string;
}

export interface TrendPoint {
  key: string;
  label: string;
  from: string;
  to: string;
  clipCount: number;
  compliantCount: number;
  complianceRate: number | null;
  activeClueCount: number;
}

export interface ClueDistributionItem {
  type: ClueType;
  label: string;
  count: number;
  ratio: number;
}

export interface LedgerSnapshot {
  period: ResolvedPeriod;
  clipIds: string[];
  metrics: LedgerMetrics;
  rows: InstitutionRow[];
  trend: TrendPoint[];
  distribution: ClueDistributionItem[];
}

export function emptyClueCounts(): ClueCountMap {
  return { no_service: 0, short_duration: 0, missing_action: 0, suspected_posing: 0 };
}

export function countCluesByType(findings: EffectiveFinding[], includeDismissed = false): ClueCountMap {
  const counts = emptyClueCounts();
  for (const finding of findings) {
    if (!includeDismissed && finding.review === 'dismissed') continue;
    counts[finding.type] += 1;
  }
  return counts;
}

export function computeMetrics(clips: ServiceClip[], effectiveFindings: EffectiveFinding[]): LedgerMetrics {
  const clipIds = new Set(clips.map((clip) => clip.id));
  const relevant = effectiveFindings.filter((finding) => clipIds.has(finding.clipId));
  const active = relevant.filter((finding) => finding.review !== 'dismissed');

  let compliantCount = 0;
  let suspectCount = 0;
  let violationCount = 0;
  for (const clip of clips) {
    const clipActive = active.filter((finding) => finding.clipId === clip.id);
    const status = complianceFromFindings(clipActive);
    if (status === 'compliant') compliantCount += 1;
    else if (status === 'suspect') suspectCount += 1;
    else violationCount += 1;
  }

  const clipCount = clips.length;
  const clueCounts = countCluesByType(active);
  let pendingReview = 0;
  let confirmedCount = 0;
  const rectification: RectificationCounts = { pending: 0, in_progress: 0, closed: 0 };
  for (const finding of active) {
    if (finding.review === 'pending') pendingReview += 1;
    if (finding.review === 'confirmed') {
      confirmedCount += 1;
      const rectify: RectifyStatus | undefined = finding.rectification;
      if (rectify === 'pending') rectification.pending += 1;
      else if (rectify === 'in_progress') rectification.in_progress += 1;
      else if (rectify === 'closed') rectification.closed += 1;
    }
  }
  const rectificationTotal =
    rectification.pending + rectification.in_progress + rectification.closed;

  return {
    clipCount,
    compliantCount,
    suspectCount,
    violationCount,
    complianceRate: clipCount > 0 ? compliantCount / clipCount : null,
    activeClueCount: active.length,
    clueCounts,
    pendingReview,
    confirmedCount,
    rectification,
    rectificationTotal,
    rectifyRate: rectificationTotal > 0 ? rectification.closed / rectificationTotal : null,
  };
}

export function resolveRectifyLedger(metrics: LedgerMetrics): { key: RectifyLedgerKey; label: string } {
  if (metrics.pendingReview > 0) return { key: 'review', label: '待核查' };
  if (metrics.rectification.pending > 0) return { key: 'pending', label: '待整改' };
  if (metrics.rectification.in_progress > 0) return { key: 'in_progress', label: '整改中' };
  if (metrics.rectification.closed > 0) return { key: 'closed', label: '已整改' };
  return { key: 'none', label: '无需整改' };
}

export function buildInstitutionRows(clips: ServiceClip[], effectiveFindings: EffectiveFinding[]): InstitutionRow[] {
  const rows: InstitutionRow[] = [];
  for (const institution of INSTITUTIONS) {
    const institutionClips = clips.filter((clip) => clip.institutionId === institution.id);
    if (institutionClips.length === 0) continue;
    const metrics = computeMetrics(institutionClips, effectiveFindings);
    const ledger = resolveRectifyLedger(metrics);
    rows.push({
      institutionId: institution.id,
      institutionName: institution.name,
      institutionShortName: institution.shortName,
      district: institution.district,
      rectifyKey: ledger.key,
      rectifyLabel: ledger.label,
      ...metrics,
    });
  }
  return rows;
}

export function buildTrend(
  clips: ServiceClip[],
  effectiveFindings: EffectiveFinding[],
  from: string,
  to: string,
  buckets = 7,
): TrendPoint[] {
  const totalDays = diffDays(from, to) + 1;
  if (totalDays <= 0) return [];
  const bucketCount = Math.max(1, Math.min(buckets, totalDays));
  const points: TrendPoint[] = [];
  for (let i = 0; i < bucketCount; i += 1) {
    const startOffset = Math.floor((i * totalDays) / bucketCount);
    const endOffset = Math.floor(((i + 1) * totalDays) / bucketCount) - 1;
    const bucketFrom = addDays(from, startOffset);
    const bucketTo = addDays(from, endOffset);
    const bucketClips = clips.filter((clip) => {
      const date = clip.serviceStart.slice(0, 10);
      return date >= bucketFrom && date <= bucketTo;
    });
    const metrics = computeMetrics(bucketClips, effectiveFindings);
    points.push({
      key: `${bucketFrom}_${bucketTo}`,
      label: bucketCount <= 7 && totalDays <= 7 ? formatShortDate(bucketFrom) : formatDateDot(formatShortDate(bucketFrom)),
      from: bucketFrom,
      to: bucketTo,
      clipCount: metrics.clipCount,
      compliantCount: metrics.compliantCount,
      complianceRate: metrics.complianceRate,
      activeClueCount: metrics.activeClueCount,
    });
  }
  return points;
}

export function buildDistribution(metrics: LedgerMetrics): ClueDistributionItem[] {
  const total = metrics.activeClueCount;
  return CLUE_TYPE_ORDER.map((type) => ({
    type,
    label: CLUE_TYPE_LABEL[type],
    count: metrics.clueCounts[type],
    ratio: total > 0 ? metrics.clueCounts[type] / total : 0,
  }));
}

function clipsBetween(clips: ServiceClip[], from: string, to: string): ServiceClip[] {
  return clips.filter((clip) => {
    const date = clip.serviceStart.slice(0, 10);
    return date >= from && date <= to;
  });
}

export function buildLedgerSnapshot(
  clips: ServiceClip[],
  effectiveFindings: EffectiveFinding[],
  period: ResolvedPeriod,
): LedgerSnapshot {
  const periodClips = clipsBetween(clips, period.from, period.to);
  const metrics = computeMetrics(periodClips, effectiveFindings);
  return {
    period,
    clipIds: periodClips.map((clip) => clip.id),
    metrics,
    rows: buildInstitutionRows(periodClips, effectiveFindings),
    trend: buildTrend(periodClips, effectiveFindings, period.from, period.to, 7),
    distribution: buildDistribution(metrics),
  };
}

export interface PeriodComparison {
  from: string;
  to: string;
  current: LedgerMetrics;
  previousFrom: string;
  previousTo: string;
  previous: LedgerMetrics;
}

/** 与给定区间等长且紧邻其前的上一周期。 */
export function comparePeriodMetrics(
  clips: ServiceClip[],
  effectiveFindings: EffectiveFinding[],
  from: string,
  to: string,
): PeriodComparison {
  const spanDays = Math.max(1, diffDays(from, to) + 1);
  const previousTo = addDays(from, -1);
  const previousFrom = addDays(previousTo, -(spanDays - 1));
  return {
    from,
    to,
    current: computeMetrics(clipsBetween(clips, from, to), effectiveFindings),
    previousFrom,
    previousTo,
    previous: computeMetrics(clipsBetween(clips, previousFrom, previousTo), effectiveFindings),
  };
}

export function rankInstitutionRows(rows: InstitutionRow[]): InstitutionRow[] {
  return [...rows].sort((a, b) => {
    const rateA = a.complianceRate ?? -1;
    const rateB = b.complianceRate ?? -1;
    if (rateB !== rateA) return rateB - rateA;
    return b.clipCount - a.clipCount || a.institutionName.localeCompare(b.institutionName, 'zh-CN');
  });
}

export function recentPendingClues(
  effectiveFindings: EffectiveFinding[],
  clips: ServiceClip[],
  limit = 6,
): EffectiveFinding[] {
  const clipMap = new Map(clips.map((clip) => [clip.id, clip]));
  return effectiveFindings
    .filter((finding) => finding.review === 'pending')
    .sort((a, b) => {
      const startA = clipMap.get(a.clipId)?.serviceStart ?? '';
      const startB = clipMap.get(b.clipId)?.serviceStart ?? '';
      if (startA !== startB) return startB.localeCompare(startA);
      return CLUE_TYPE_ORDER.indexOf(a.type) - CLUE_TYPE_ORDER.indexOf(b.type);
    })
    .slice(0, limit);
}

export function findInstitution(institutionId: string): Institution | undefined {
  return INSTITUTIONS.find((item) => item.id === institutionId);
}
