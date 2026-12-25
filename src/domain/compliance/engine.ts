import type {
  ActionSegment,
  ClipEvaluation,
  ClueType,
  ComplianceStatus,
  Disposition,
  DispositionMap,
  EffectiveFinding,
  Finding,
  FindingDraft,
  IdleGap,
  ServiceClip,
  ServiceRule,
} from '../types';
import { RULE_MAP } from './rules';

const DURATION_MISSING_THRESHOLD = 1.5;
const EPSILON = 1e-6;

interface Interval {
  start: number;
  end: number;
}

function clampInterval(segment: ActionSegment, duration: number): Interval | null {
  const start = Math.max(0, Math.min(duration, segment.start));
  const end = Math.max(0, Math.min(duration, segment.end));
  if (end - start <= EPSILON) return null;
  return { start, end };
}

export function mergeIntervals(intervals: Interval[]): Interval[] {
  const sorted = [...intervals].sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: Interval[] = [];
  for (const interval of sorted) {
    const last = merged[merged.length - 1];
    if (!last || interval.start > last.end + EPSILON) {
      merged.push({ ...interval });
    } else {
      last.end = Math.max(last.end, interval.end);
    }
  }
  return merged;
}

export function findLargestGap(intervals: Interval[], duration: number): IdleGap {
  const merged = mergeIntervals(intervals.filter((item) => item.end > item.start));
  let cursor = 0;
  let best: IdleGap = { start: 0, end: 0, length: 0 };
  for (const interval of merged) {
    if (interval.start > cursor + EPSILON) {
      const length = interval.start - cursor;
      if (length > best.length) best = { start: cursor, end: interval.start, length };
    }
    cursor = Math.max(cursor, interval.end);
  }
  if (cursor < duration - EPSILON) {
    const length = duration - cursor;
    if (length > best.length) best = { start: cursor, end: duration, length };
  }
  return best;
}

function roundTime(value: number): number {
  return Math.round(value * 10) / 10;
}

function fmt(value: number, digits = 1): string {
  return Number(value.toFixed(digits)).toString();
}

function fmtClock(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const minutes = Math.floor(clamped / 60);
  const rest = clamped - minutes * 60;
  return `${String(minutes).padStart(2, '0')}:${rest.toFixed(1).padStart(4, '0')}`;
}

export function evaluateClip(clip: ServiceClip, rule: ServiceRule): ClipEvaluation {
  const duration = clip.clipDuration;
  const intervals: Interval[] = [];
  const actionSeconds: Record<string, number> = {};

  for (const segment of clip.actions) {
    const interval = clampInterval(segment, duration);
    if (!interval) continue;
    intervals.push(interval);
    actionSeconds[segment.action] = (actionSeconds[segment.action] ?? 0) + (interval.end - interval.start);
  }

  const merged = mergeIntervals(intervals);
  const effectiveSeconds = merged.reduce((sum, item) => sum + (item.end - item.start), 0);
  const effectiveRatio = duration > 0 ? effectiveSeconds / duration : 0;
  const maxIdleGap = findLargestGap(intervals, duration);
  const missingActions = rule.requiredActions
    .filter((item) => (actionSeconds[item.action] ?? 0) < DURATION_MISSING_THRESHOLD)
    .map((item) => item.action);

  return {
    clipId: clip.id,
    effectiveSeconds,
    effectiveRatio,
    maxIdleGap,
    actionSeconds,
    missingActions,
    durationMet: clip.actualMinutes >= rule.minMinutes - EPSILON,
    ratioMet: effectiveRatio >= rule.minEffectiveRatio - EPSILON,
    idleMet: maxIdleGap.length <= rule.maxIdleSec + EPSILON,
  };
}

const CLUE_TYPE_ORDER: ClueType[] = ['no_service', 'short_duration', 'missing_action', 'suspected_posing'];

export function detectClipFindings(clip: ServiceClip, rule: ServiceRule): Finding[] {
  const evaluation = evaluateClip(clip, rule);
  const duration = clip.clipDuration;
  const drafts: FindingDraft[] = [];

  // 1. 未服务：不再重复定性其他三类问题。
  if (evaluation.effectiveSeconds < DURATION_MISSING_THRESHOLD - EPSILON) {
    drafts.push({
      clipId: clip.id,
      type: 'no_service',
      severity: 'high',
      title: '未识别到约定服务动作',
      ruleClause: rule.clause,
      evidence: `全片识别到的有效服务动作仅 ${fmt(evaluation.effectiveSeconds)} 秒，低于 1.5 秒的识别下限，服务过程未体现“${rule.requiredActions.map((item) => item.label).join('、')}”等约定动作。`,
      evidenceStart: 0,
      evidenceEnd: duration,
      focusSec: 0,
      metrics: {
        有效动作秒数: roundTime(evaluation.effectiveSeconds),
        实际服务时长: clip.actualMinutes,
      },
    });
  } else {
    // 2. 服务时长不足
    if (!evaluation.durationMet) {
      const gap = rule.minMinutes - clip.actualMinutes;
      const high = clip.actualMinutes < rule.minMinutes * 0.7 - EPSILON;
      drafts.push({
        clipId: clip.id,
        type: 'short_duration',
        severity: high ? 'high' : 'medium',
        title: '实际服务时长不足',
        ruleClause: rule.clause,
        evidence: `实际服务时长 ${fmt(clip.actualMinutes)} 分钟，低于规则要求的 ${fmt(rule.minMinutes)} 分钟，缺口 ${fmt(gap)} 分钟。`,
        evidenceStart: 0,
        evidenceEnd: duration,
        focusSec: 0,
        metrics: {
          实际服务时长: clip.actualMinutes,
          规则最低时长: rule.minMinutes,
          时长缺口: roundTime(gap),
        },
      });
    }

    // 3. 动作缺失
    for (const item of rule.requiredActions) {
      const seconds = evaluation.actionSeconds[item.action] ?? 0;
      if (seconds < DURATION_MISSING_THRESHOLD - EPSILON) {
        drafts.push({
          clipId: clip.id,
          type: 'missing_action',
          severity: item.core ? 'high' : 'medium',
          title: `${item.core ? '核心动作' : '必备动作'}「${item.label}」缺失`,
          ruleClause: rule.clause,
          evidence: `规则要求的${item.core ? '核心' : ''}动作「${item.label}」需累计持续不少于 1.5 秒，本片段实际识别 ${fmt(seconds)} 秒，未形成有效动作。`,
          evidenceStart: 0,
          evidenceEnd: duration,
          focusSec: 0,
          idSuffix: item.action,
          metrics: {
            缺失动作: item.label,
            是否核心动作: item.core ? '是' : '否',
            实际识别秒数: roundTime(seconds),
          },
        });
      }
    }

    // 4. 疑似摆拍
    const ratioLow = evaluation.effectiveRatio < rule.minEffectiveRatio - EPSILON;
    const idleLong = evaluation.maxIdleGap.length > rule.maxIdleSec + EPSILON;
    if (ratioLow || idleLong) {
      const high =
        evaluation.effectiveRatio < rule.minEffectiveRatio * 0.5 - EPSILON ||
        evaluation.maxIdleGap.length > rule.maxIdleSec * 2 + EPSILON;
      const useGapEvidence = idleLong && evaluation.maxIdleGap.length > 0;
      const evidenceStart = useGapEvidence ? roundTime(evaluation.maxIdleGap.start) : 0;
      const evidenceEnd = useGapEvidence ? roundTime(evaluation.maxIdleGap.end) : duration;
      const ratioPct = Math.round(evaluation.effectiveRatio * 100);
      const thresholdPct = Math.round(rule.minEffectiveRatio * 100);
      let evidence: string;
      if (useGapEvidence) {
        evidence = `连续 ${fmt(evaluation.maxIdleGap.length)} 秒（${fmtClock(evaluation.maxIdleGap.start)}–${fmtClock(evaluation.maxIdleGap.end)}）未识别到有效服务动作，超过 ${rule.maxIdleSec} 秒空档上限；全片有效动作占比 ${ratioPct}%，规则下限 ${thresholdPct}%。`;
      } else {
        evidence = `全片有效服务动作 ${fmt(evaluation.effectiveSeconds)} 秒，占比 ${ratioPct}%，低于规则要求的 ${thresholdPct}%，服务过程呈现长时间摆位或空站特征。`;
      }
      drafts.push({
        clipId: clip.id,
        type: 'suspected_posing',
        severity: high ? 'high' : 'medium',
        title: useGapEvidence ? '疑似摆拍：长时间无有效动作' : '疑似摆拍：有效动作覆盖不足',
        ruleClause: rule.clause,
        evidence,
        evidenceStart,
        evidenceEnd,
        focusSec: evidenceStart,
        metrics: {
          有效动作占比: `${ratioPct}%`,
          规则占比下限: `${thresholdPct}%`,
          最长连续空档: roundTime(evaluation.maxIdleGap.length),
          空档上限: rule.maxIdleSec,
        },
      });
    }
  }

  return drafts.map((draft, index) => ({
    ...draft,
    id: String(index),
  }));
}

export function detectFindings(clips: ServiceClip[], rules: ServiceRule[] = Object.values(RULE_MAP)): Finding[] {
  const ruleMap = new Map(rules.map((rule) => [rule.serviceId, rule]));
  const startByClip = new Map(clips.map((clip) => [clip.id, clip.serviceStart]));
  const findings: Finding[] = [];
  for (const clip of clips) {
    const rule = ruleMap.get(clip.serviceId);
    if (!rule) continue;
    findings.push(...detectClipFindings(clip, rule));
  }
  // 按列表默认顺序（服务时间倒序、定位秒数、疑点类型）从 0 递增编号，使线索列表编号连续
  return findings
    .sort((a, b) => {
      const startA = startByClip.get(a.clipId) ?? '';
      const startB = startByClip.get(b.clipId) ?? '';
      if (startA !== startB) return startB.localeCompare(startA);
      if (a.focusSec !== b.focusSec) return a.focusSec - b.focusSec;
      return CLUE_TYPE_ORDER.indexOf(a.type) - CLUE_TYPE_ORDER.indexOf(b.type);
    })
    .map((finding, index) => ({ ...finding, id: String(index) }));
}

export function applyDispositions(findings: Finding[], dispositions: DispositionMap): EffectiveFinding[] {
  return findings.map((finding) => {
    const disposition = dispositions[finding.id];
    if (!disposition) {
      return { ...finding, review: 'pending' as const };
    }
    return {
      ...finding,
      review: disposition.review,
      rectification: disposition.rectification,
      updatedAt: disposition.updatedAt,
    };
  });
}

export function activeFindingsOf(findings: EffectiveFinding[], clipId?: string): EffectiveFinding[] {
  return findings.filter(
    (finding) => finding.review !== 'dismissed' && (clipId === undefined || finding.clipId === clipId),
  );
}

export function complianceFromFindings(findings: EffectiveFinding[]): ComplianceStatus {
  const active = findings.filter((finding) => finding.review !== 'dismissed');
  if (active.some((finding) => finding.severity === 'high')) return 'violation';
  if (active.length > 0) return 'suspect';
  return 'compliant';
}

export function effectiveStatusOf(clipId: string, findings: EffectiveFinding[]): ComplianceStatus {
  return complianceFromFindings(findings.filter((finding) => finding.clipId === clipId));
}

export type DispositionAction = 'confirm' | 'dismiss' | 'start_rectify' | 'close_rectify';

export const DISPOSITION_ACTION_LABEL: Record<DispositionAction, string> = {
  confirm: '确认疑点',
  dismiss: '排除疑点',
  start_rectify: '开始整改',
  close_rectify: '完成整改',
};

export function normalizeDisposition(current: Disposition | undefined): Disposition {
  return current ?? { review: 'pending', updatedAt: '' };
}

/** 状态机：非法流转返回 null。 */
export function transitionDisposition(
  current: Disposition | undefined,
  action: DispositionAction,
  now: string,
): Disposition | null {
  const state = normalizeDisposition(current);
  if (state.review === 'pending') {
    if (action === 'confirm') return { review: 'confirmed', rectification: 'pending', updatedAt: now };
    if (action === 'dismiss') return { review: 'dismissed', updatedAt: now };
    return null;
  }
  if (state.review === 'confirmed') {
    if (action === 'start_rectify' && state.rectification === 'pending') {
      return { review: 'confirmed', rectification: 'in_progress', updatedAt: now };
    }
    if (action === 'close_rectify' && state.rectification === 'in_progress') {
      return { review: 'confirmed', rectification: 'closed', updatedAt: now };
    }
    return null;
  }
  return null;
}

export function availableDispositionActions(disposition: Disposition | undefined): DispositionAction[] {
  const state = normalizeDisposition(disposition);
  if (state.review === 'pending') return ['confirm', 'dismiss'];
  if (state.review === 'confirmed' && state.rectification === 'pending') return ['start_rectify'];
  if (state.review === 'confirmed' && state.rectification === 'in_progress') return ['close_rectify'];
  return [];
}

export function isRectifiable(disposition: Disposition | undefined): boolean {
  const state = normalizeDisposition(disposition);
  return state.review === 'confirmed' && state.rectification !== undefined;
}
