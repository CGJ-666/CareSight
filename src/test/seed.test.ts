import { describe, expect, it } from 'vitest';
import { CAREGIVERS, ELDERS, INSTITUTIONS } from '@/domain/catalog';
import { RULE_MAP, SERVICE_RULES } from '@/domain/compliance/rules';
import { CLIP_RECIPES, SEED_CLIPS } from '@/domain/seed';
import { JOINT_NAMES } from '@/domain/types';
import { currentActionAt, interpolateElement, sampleJointsAt } from '@/domain/skeleton/compile';

describe('种子数据规模与分布', () => {
  it('6 家机构、18 名护理员、24 名老人、36 条片段', () => {
    expect(INSTITUTIONS).toHaveLength(6);
    expect(CAREGIVERS).toHaveLength(18);
    expect(ELDERS).toHaveLength(24);
    expect(SEED_CLIPS).toHaveLength(36);
  });

  it('每家机构 6 条、每个服务项目 6 条，老人和护理员归属一致', () => {
    for (const institution of INSTITUTIONS) {
      expect(SEED_CLIPS.filter((clip) => clip.institutionId === institution.id)).toHaveLength(6);
    }
    for (const rule of SERVICE_RULES) {
      expect(SEED_CLIPS.filter((clip) => clip.serviceId === rule.serviceId)).toHaveLength(6);
    }
    for (const clip of SEED_CLIPS) {
      expect(CAREGIVERS.find((item) => item.id === clip.caregiverId)?.institutionId).toBe(clip.institutionId);
      expect(ELDERS.find((item) => item.id === clip.elderId)?.institutionId).toBe(clip.institutionId);
    }
  });

  it('造数配方数量为 20/5/5/3/3，且每个项目至少 2 条标准片段、覆盖至少 3 类配方', () => {
    const counts: Record<string, number> = {};
    for (const recipe of CLIP_RECIPES) counts[recipe.variant] = (counts[recipe.variant] ?? 0) + 1;
    expect(counts).toEqual({ standard: 20, short_duration: 5, missing_action: 5, posing: 3, no_service: 3 });

    for (const rule of SERVICE_RULES) {
      const recipes = CLIP_RECIPES.filter((recipe) => {
        const clip = SEED_CLIPS.find((item) => item.id === recipe.clipId);
        return clip?.serviceId === rule.serviceId;
      });
      expect(recipes.filter((recipe) => recipe.variant === 'standard').length).toBeGreaterThanOrEqual(2);
      expect(new Set(recipes.map((recipe) => recipe.variant)).size).toBeGreaterThanOrEqual(3);
    }
  });

  it('近 7 天至少 12 条，当天至少 2 条，全部日期落在 2026-11-26 至 2026-12-25', () => {
    const today = SEED_CLIPS.filter((clip) => clip.serviceStart.startsWith('2026-12-25'));
    const last7 = SEED_CLIPS.filter((clip) => clip.serviceStart.slice(0, 10) >= '2026-12-19');
    expect(today.length).toBeGreaterThanOrEqual(2);
    expect(last7.length).toBeGreaterThanOrEqual(12);
    for (const clip of SEED_CLIPS) {
      const date = clip.serviceStart.slice(0, 10);
      expect(date >= '2026-11-26' && date <= '2026-12-25').toBe(true);
      expect(clip.serviceStart).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    }
  });

  it('片段编号唯一、服务时间不早于 08:00 且不晚于 18:00', () => {
    expect(new Set(SEED_CLIPS.map((clip) => clip.id)).size).toBe(36);
    for (const clip of SEED_CLIPS) {
      const time = clip.serviceStart.slice(11);
      expect(time >= '08:00' && time <= '18:00').toBe(true);
    }
  });
});

describe('骨架帧与场景完整性', () => {
  it('帧数 = 时长 × 5 + 1，首末帧时间准确，全部关键点有限且位于场景内', () => {
    for (const clip of SEED_CLIPS) {
      expect(clip.frames).toHaveLength(clip.clipDuration * 5 + 1);
      expect(clip.frames[0].t).toBe(0);
      expect(clip.frames[clip.frames.length - 1].t).toBeCloseTo(clip.clipDuration, 6);
      clip.frames.forEach((frame, index) => {
        expect(frame.t).toBeCloseTo(index / 5, 6);
        for (const actor of ['elder', 'caregiver'] as const) {
          for (const joint of JOINT_NAMES) {
            const point = frame.joints[actor][joint];
            expect(point).toHaveLength(2);
            expect(Number.isFinite(point[0])).toBe(true);
            expect(Number.isFinite(point[1])).toBe(true);
            expect(point[0]).toBeGreaterThanOrEqual(14);
            expect(point[0]).toBeLessThanOrEqual(986);
            expect(point[1]).toBeGreaterThanOrEqual(26);
            expect(point[1]).toBeLessThanOrEqual(598);
          }
        }
      });
    }
  });

  it('动作分段均在片段内且不重叠，规则动作均具备姿态编排', () => {
    for (const clip of SEED_CLIPS) {
      let previousEnd = 0;
      for (const segment of clip.actions) {
        expect(segment.start).toBeGreaterThanOrEqual(0);
        expect(segment.end).toBeLessThanOrEqual(clip.clipDuration);
        expect(segment.end).toBeGreaterThan(segment.start);
        expect(segment.start).toBeGreaterThanOrEqual(previousEnd - 1e-6);
        expect(RULE_MAP[clip.serviceId].requiredActions.some((item) => item.action === segment.action)).toBe(true);
        previousEnd = segment.end;
      }
      if (clip.actions.length > 0) {
        expect(currentActionAt(clip.actions, clip.actions[0].start + 0.05)?.action).toBe(clip.actions[0].action);
      }
    }
  });

  it('场景元素与场景类型匹配：床位、卫浴区、坐便器、助行器均出现且标签齐全', () => {
    const kinds = new Set(SEED_CLIPS.flatMap((clip) => clip.scene.elements.map((element) => element.kind)));
    for (const kind of ['bed', 'bathroomZone', 'toilet', 'sink', 'walker', 'chair', 'cabinet']) {
      expect(kinds.has(kind as never)).toBe(true);
    }
    const toiletClip = SEED_CLIPS.find((clip) => clip.sceneType === 'toilet' && clip.actions.length > 0);
    expect(toiletClip).toBeDefined();
    const zone = toiletClip!.scene.elements.find((element) => element.kind === 'bathroomZone');
    const toilet = toiletClip!.scene.elements.find((element) => element.kind === 'toilet');
    expect(zone?.label).toBe('卫浴区');
    expect(toilet?.label).toBe('坐便器');

    // 如厕片段在照护阶段老人骨盆应位于坐便器中心附近
    const support = toiletClip!.actions.find((segment) => segment.action === 'toilet_support');
    expect(support).toBeDefined();
    const careTime = support!.start + (support!.end - support!.start) * 0.6;
    const joints = sampleJointsAt(toiletClip!.frames, careTime);
    const centerX = toilet!.x + toilet!.width / 2;
    expect(Math.abs(joints.elder.pelvis[0] - centerX)).toBeLessThan(50);
    expect(joints.elder.pelvis[1]).toBeGreaterThan(360);
    expect(joints.elder.pelvis[1]).toBeLessThan(440);
  });

  it('助行器轨迹与老人同步移动，且老人位于助行器后方', () => {
    const walkClip = SEED_CLIPS.find((clip) => clip.serviceId === 'walker' && clip.actions.some((a) => a.action === 'walker_walk'));
    expect(walkClip).toBeDefined();
    const walker = walkClip!.scene.elements.find((element) => element.kind === 'walker');
    expect(walker?.motion?.length).toBe(walkClip!.frames.length);
    const start = interpolateElement(walker!, 2.5);
    const end = interpolateElement(walker!, walkClip!.clipDuration - 2);
    expect(end.x - start.x).toBeGreaterThan(150);

    for (const t of [5, 15, 25, 30]) {
      if (t > walkClip!.clipDuration) continue;
      const joints = sampleJointsAt(walkClip!.frames, t);
      const position = interpolateElement(walker!, t);
      expect(joints.elder.pelvis[0]).toBeLessThan(position.x + 20);
      expect(position.x - joints.elder.pelvis[0]).toBeLessThan(140);
    }
  });

  it('不同服务场景中的视觉动作姿态确有变化', () => {
    const withActions = SEED_CLIPS.find((clip) => clip.serviceId === 'feeding' && clip.actions.length > 1);
    expect(withActions).toBeDefined();
    const a = sampleJointsAt(withActions!.frames, 3);
    const b = sampleJointsAt(withActions!.frames, 10);
    let delta = 0;
    for (const joint of JOINT_NAMES) {
      delta += Math.abs(a.caregiver[joint][0] - b.caregiver[joint][0]);
      delta += Math.abs(a.caregiver[joint][1] - b.caregiver[joint][1]);
    }
    expect(delta).toBeGreaterThan(5);
  });
});
