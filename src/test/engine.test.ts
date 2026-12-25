import { describe, expect, it } from 'vitest';
import {
  applyDispositions,
  availableDispositionActions,
  complianceFromFindings,
  detectClipFindings,
  detectFindings,
  effectiveStatusOf,
  evaluateClip,
  findLargestGap,
  transitionDisposition,
} from '@/domain/compliance/engine';
import { RULE_MAP } from '@/domain/compliance/rules';
import { buildInitialDispositions, CLIP_RECIPES, SEED_CLIPS } from '@/domain/seed';
import type { ActionSegment, EffectiveFinding, ServiceClip } from '@/domain/types';

function fixtureClip(actions: ActionSegment[], partial: Partial<ServiceClip> = {}): ServiceClip {
  return {
    id: 'T-001',
    institutionId: 'inst-qinghe',
    caregiverId: 'cg-011',
    elderId: 'el-011',
    serviceId: 'feeding',
    sceneType: 'bedside',
    serviceStart: '2026-12-20 09:00',
    actualMinutes: 15,
    clipDuration: 20,
    frames: [],
    actions,
    scene: { width: 1000, height: 620, elements: [] },
    ...partial,
  };
}

const feedingRule = RULE_MAP.feeding;

function findingsOf(actions: ActionSegment[], partial: Partial<ServiceClip> = {}) {
  const clip = fixtureClip(actions, partial);
  return { clip, findings: detectClipFindings(clip, feedingRule), evaluation: evaluateClip(clip, feedingRule) };
}

describe('规则引擎：四类疑点', () => {
  it('未识别到任何服务动作时只生成“未服务”高风险线索', () => {
    const { findings } = findingsOf([], { actualMinutes: 0 });
    expect(findings).toHaveLength(1);
    expect(findings[0].type).toBe('no_service');
    expect(findings[0].severity).toBe('high');
    expect(findings[0].evidenceStart).toBe(0);
    expect(findings[0].evidenceEnd).toBe(20);
    expect(findings[0].id).toBe('0');
  });

  it('动作总时长不足 1.5 秒仍按未服务处理', () => {
    const { findings } = findingsOf([
      { action: 'sit_prepare', label: '坐位准备', start: 0, end: 0.6 },
      { action: 'feeding_assist', label: '辅助进食', start: 1, end: 1.4 },
    ]);
    expect(findings.map((item) => item.type)).toEqual(['no_service']);
  });

  it('服务时长低于最低要求 30% 以内为中风险，超过 30% 为高风险', () => {
    const actions: ActionSegment[] = [
      { action: 'sit_prepare', label: '坐位准备', start: 0, end: 2 },
      { action: 'feeding_assist', label: '辅助进食', start: 2, end: 20 },
    ];
    expect(findingsOf(actions, { actualMinutes: 10 }).findings.map((item) => [item.type, item.severity])).toEqual([
      ['short_duration', 'medium'],
    ]);
    // 12 × 0.7 = 8.4，恰好等于阈值仍为一般不足
    expect(findingsOf(actions, { actualMinutes: 8.4 }).findings[0].severity).toBe('medium');
    expect(findingsOf(actions, { actualMinutes: 8.39 }).findings[0].severity).toBe('high');
    expect(findingsOf(actions, { actualMinutes: 12 }).findings).toHaveLength(0);
  });

  it('缺失核心动作与缺失非核心动作的严重度不同', () => {
    const coreMissing = findingsOf([
      { action: 'sit_prepare', label: '坐位准备', start: 0, end: 18 },
    ]);
    expect(coreMissing.findings).toHaveLength(1);
    expect(coreMissing.findings[0].type).toBe('missing_action');
    expect(coreMissing.findings[0].severity).toBe('high');
    expect(coreMissing.findings[0].id).toBe('0');

    const nonCoreMissing = findingsOf([
      { action: 'feeding_assist', label: '辅助进食', start: 0, end: 18 },
    ]);
    expect(nonCoreMissing.findings).toHaveLength(1);
    expect(nonCoreMissing.findings[0].type).toBe('missing_action');
    expect(nonCoreMissing.findings[0].severity).toBe('medium');
    expect(nonCoreMissing.findings[0].id).toBe('0');
  });

  it('有效动作占比恰好等于下限、空档恰好等于上限时不触发摆拍', () => {
    // 20 秒 × 45% = 9 秒；中间空档恰好 8 秒，首尾无空档
    const { findings, evaluation } = findingsOf([
      { action: 'sit_prepare', label: '坐位准备', start: 0, end: 3 },
      { action: 'feeding_assist', label: '辅助进食', start: 11, end: 14 },
      { action: 'feeding_assist', label: '辅助进食', start: 17, end: 20 },
    ]);
    expect(evaluation.effectiveSeconds).toBeCloseTo(9, 6);
    expect(evaluation.effectiveRatio).toBeCloseTo(0.45, 6);
    expect(evaluation.maxIdleGap.length).toBeCloseTo(8, 6);
    expect(findings).toHaveLength(0);
  });

  it('空档超限且占比略低为中风险摆拍，并定位到最长空档', () => {
    const { findings, evaluation } = findingsOf([
      { action: 'sit_prepare', label: '坐位准备', start: 0, end: 2 },
      { action: 'feeding_assist', label: '辅助进食', start: 2, end: 6 },
    ]);
    expect(evaluation.maxIdleGap).toEqual({ start: 6, end: 20, length: 14 });
    expect(findings).toHaveLength(1);
    expect(findings[0].type).toBe('suspected_posing');
    expect(findings[0].severity).toBe('medium');
    expect(findings[0].evidenceStart).toBe(6);
    expect(findings[0].evidenceEnd).toBe(20);
    expect(findings[0].focusSec).toBe(6);
    expect(findings[0].id).toBe('0');
  });

  it('占比低于下限一半时升为高风险摆拍', () => {
    const { findings } = findingsOf([
      { action: 'sit_prepare', label: '坐位准备', start: 0, end: 2 },
      { action: 'feeding_assist', label: '辅助进食', start: 2, end: 4 },
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0].type).toBe('suspected_posing');
    expect(findings[0].severity).toBe('high');
  });

  it('仅整体占比不足但没有超限空档时，证据覆盖全片段并定位到 0', () => {
    const { findings, evaluation } = findingsOf([
      { action: 'sit_prepare', label: '坐位准备', start: 0, end: 2 },
      { action: 'feeding_assist', label: '辅助进食', start: 8, end: 10 },
      { action: 'feeding_assist', label: '辅助进食', start: 16, end: 18 },
    ]);
    expect(evaluation.effectiveRatio).toBeCloseTo(0.3, 6);
    expect(evaluation.maxIdleGap.length).toBeCloseTo(6, 6);
    expect(findings).toHaveLength(1);
    expect(findings[0].type).toBe('suspected_posing');
    expect(findings[0].severity).toBe('medium');
    expect(findings[0].evidenceStart).toBe(0);
    expect(findings[0].evidenceEnd).toBe(20);
    expect(findings[0].focusSec).toBe(0);
  });

  it('同时存在时长不足与动作缺失时分别生成线索', () => {
    const { findings } = findingsOf(
      [{ action: 'sit_prepare', label: '坐位准备', start: 0, end: 18 }],
      { actualMinutes: 6 },
    );
    expect(findings.map((item) => item.type).sort()).toEqual(['missing_action', 'short_duration']);
    expect(findings.every((item) => item.severity === 'high')).toBe(true);
  });

  it('有效动作占比等指标按合并区间计算，重叠动作不重复计时', () => {
    const evaluation = evaluateClip(
      fixtureClip([
        { action: 'sit_prepare', label: '坐位准备', start: 0, end: 5 },
        { action: 'feeding_assist', label: '辅助进食', start: 3, end: 9 },
        { action: 'feeding_assist', label: '辅助进食', start: 17, end: 25 },
      ]),
      feedingRule,
    );
    expect(evaluation.effectiveSeconds).toBeCloseTo(12, 6);
    expect(evaluation.actionSeconds.feeding_assist).toBeCloseTo(9, 6);
    expect(evaluation.maxIdleGap).toEqual({ start: 9, end: 17, length: 8 });
    expect(findLargestGap([{ start: 0, end: 20 }], 20).length).toBe(0);
  });
});

describe('处理状态机与有效达标状态', () => {
  const base = detectClipFindings(fixtureClip([], { actualMinutes: 0 }), feedingRule);

  it('合法流转：待核查 → 确认 → 待整改 → 整改中 → 已整改', () => {
    const confirmed = transitionDisposition(undefined, 'confirm', '2026-12-25 10:00');
    expect(confirmed).toEqual({ review: 'confirmed', rectification: 'pending', updatedAt: '2026-12-25 10:00' });
    expect(availableDispositionActions(undefined)).toEqual(['confirm', 'dismiss']);
    const started = transitionDisposition(confirmed ?? undefined, 'start_rectify', '2026-12-25 10:05');
    expect(started?.rectification).toBe('in_progress');
    expect(availableDispositionActions(started ?? undefined)).toEqual(['close_rectify']);
    const closed = transitionDisposition(started ?? undefined, 'close_rectify', '2026-12-25 10:10');
    expect(closed?.rectification).toBe('closed');
    expect(availableDispositionActions(closed ?? undefined)).toEqual([]);
  });

  it('非法流转返回 null', () => {
    const confirmed = transitionDisposition(undefined, 'confirm', '2026-12-25 10:00');
    const inProgress = transitionDisposition(confirmed ?? undefined, 'start_rectify', '2026-12-25 10:05');
    const closed = transitionDisposition(inProgress ?? undefined, 'close_rectify', '2026-12-25 10:10');
    expect(transitionDisposition(undefined, 'start_rectify', 'now')).toBeNull();
    expect(transitionDisposition(undefined, 'close_rectify', 'now')).toBeNull();
    expect(transitionDisposition(confirmed ?? undefined, 'confirm', 'now')).toBeNull();
    expect(transitionDisposition(confirmed ?? undefined, 'close_rectify', 'now')).toBeNull();
    expect(transitionDisposition(inProgress ?? undefined, 'start_rectify', 'now')).toBeNull();
    expect(transitionDisposition(closed ?? undefined, 'start_rectify', 'now')).toBeNull();
  });

  it('待核查 → 排除后，片段恢复合规且线索不再有效', () => {
    const effectiveBefore = applyDispositions(base, {});
    expect(effectiveBefore[0].review).toBe('pending');
    expect(effectiveStatusOf('T-001', effectiveBefore)).toBe('violation');

    const dismissed = transitionDisposition(undefined, 'dismiss', '2026-12-25 10:00');
    const effectiveAfter = applyDispositions(base, { [base[0].id]: dismissed! });
    expect(effectiveStatusOf('T-001', effectiveAfter)).toBe('compliant');
    expect(complianceFromFindings(effectiveAfter)).toBe('compliant');
    expect(effectiveAfter[0].rectification).toBeUndefined();
  });

  it('确认与整改完成不改变有效达标状态', () => {
    const confirmed = transitionDisposition(undefined, 'confirm', '2026-12-25 10:00')!;
    const inProgress = transitionDisposition(confirmed, 'start_rectify', '2026-12-25 10:05')!;
    const closed = transitionDisposition(inProgress, 'close_rectify', '2026-12-25 10:10')!;
    expect(effectiveStatusOf('T-001', applyDispositions(base, { [base[0].id]: confirmed }))).toBe('violation');
    expect(effectiveStatusOf('T-001', applyDispositions(base, { [base[0].id]: closed }))).toBe('violation');
  });

  it('仅中风险有效疑点时片段为存疑', () => {
    const mediumFinding: EffectiveFinding = {
      ...base[0],
      severity: 'medium',
      review: 'pending',
    };
    expect(complianceFromFindings([mediumFinding])).toBe('suspect');
  });
});

describe('种子数据中的规则结论', () => {
  const findings = detectFindings(SEED_CLIPS);
  const byClip = new Map<string, string[]>();
  for (const finding of findings) {
    const list = byClip.get(finding.clipId) ?? [];
    list.push(finding.type);
    byClip.set(finding.clipId, list);
  }

  it('线索编号为从 0 开始连续递增的纯数字', () => {
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.map((finding) => finding.id)).toEqual(findings.map((_, index) => String(index)));
  });

  it('每个造数配方只产生预期疑点类型，不产生额外线索', () => {
    const expectedType: Record<string, string | null> = {
      standard: null,
      short_duration: 'short_duration',
      missing_action: 'missing_action',
      posing: 'suspected_posing',
      no_service: 'no_service',
    };
    for (const recipe of CLIP_RECIPES) {
      const types = byClip.get(recipe.clipId) ?? [];
      const expected = expectedType[recipe.variant];
      if (expected === null) expect(types).toEqual([]);
      else expect(types).toEqual([expected]);
    }
  });

  it('四类疑点、两种严重度均出现，初始处理状态覆盖全部状态', () => {
    expect(new Set(findings.map((item) => item.type))).toEqual(
      new Set(['no_service', 'short_duration', 'missing_action', 'suspected_posing']),
    );
    expect(new Set(findings.map((item) => item.severity))).toEqual(new Set(['medium', 'high']));

    const dispositions = buildInitialDispositions(findings, SEED_CLIPS);
    const states = findings.map((finding) => {
      const item = dispositions[finding.id];
      return `${item.review}:${item.rectification ?? '-'}`;
    });
    expect(states).toContain('dismissed:-');
    expect(states).toContain('confirmed:closed');
    expect(states).toContain('confirmed:in_progress');
    expect(states).toContain('confirmed:pending');
    expect(states).toContain('pending:-');
  });

  it('被预置为已排除的线索不影响有效达标状态', () => {
    const dispositions = buildInitialDispositions(findings, SEED_CLIPS);
    const effective = applyDispositions(findings, dispositions);
    const dismissed = effective.filter((item) => item.review === 'dismissed');
    expect(dismissed.length).toBeGreaterThan(0);
    for (const finding of dismissed) {
      const status = effectiveStatusOf(finding.clipId, effective);
      expect(status).toBe('compliant');
    }
  });
});
