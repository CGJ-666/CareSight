import type {
  ActionCode,
  ActionSegment,
  Caregiver,
  ClipEvaluation,
  ClueType,
  Disposition,
  DispositionMap,
  Elder,
  Finding,
  Institution,
  RequiredAction,
  ReviewStatus,
  ServiceClip,
  ServiceId,
  ServiceRule,
  ServiceItem,
} from './types';
import {
  CAREGIVERS,
  ELDERS,
  INSTITUTIONS,
  SERVICE_MAP,
} from './catalog';
import { RULE_MAP } from './compliance/rules';
import {
  compileClip,
  type ClipVariant,
  type PosingProfile,
} from './skeleton/compile';
import { CLUE_TYPE_ORDER } from './catalog';

export interface ClipRecipe {
  clipId: string;
  variant: ClipVariant;
  posingProfile?: PosingProfile;
  omittedAction?: ActionCode;
}

const SERVICE_IDS: ServiceId[] = ['feeding', 'bath', 'turn_percussion', 'toilet', 'walker', 'oral'];

const VARIANT_ROWS: Record<ServiceId, ClipVariant[]> = {
  feeding: ['standard', 'standard', 'standard', 'standard', 'short_duration', 'posing'],
  bath: ['standard', 'standard', 'standard', 'short_duration', 'missing_action', 'no_service'],
  turn_percussion: ['standard', 'standard', 'short_duration', 'missing_action', 'posing', 'no_service'],
  toilet: ['standard', 'standard', 'standard', 'standard', 'missing_action', 'posing'],
  walker: ['standard', 'standard', 'standard', 'standard', 'short_duration', 'no_service'],
  oral: ['standard', 'standard', 'standard', 'short_duration', 'missing_action', 'missing_action'],
};

const BASE_DURATION: Record<ServiceId, number> = {
  feeding: 42,
  bath: 46,
  turn_percussion: 40,
  toilet: 44,
  walker: 40,
  oral: 36,
};

const ACTION_WEIGHTS: Record<ServiceId, Partial<Record<ActionCode, number>>> = {
  feeding: { sit_prepare: 0.25, feeding_assist: 0.75 },
  bath: { water_prepare: 0.18, wipe_upper: 0.45, wipe_lower: 0.37 },
  turn_percussion: { side_position: 0.28, back_percussion: 0.72 },
  toilet: { toilet_stand: 0.18, toilet_support: 0.6, toilet_return: 0.22 },
  walker: { walker_stand: 0.18, walker_walk: 0.82 },
  oral: { oral_position: 0.25, oral_clean: 0.75 },
};

const CLIP_DURATION_OVERRIDE: Partial<Record<ServiceId, { shortDuration: number; posingProfile: PosingProfile }>> = {
  feeding: { shortDuration: 6.8, posingProfile: 'compressed' },
  bath: { shortDuration: 12.4, posingProfile: 'gap' },
  turn_percussion: { shortDuration: 6.5, posingProfile: 'gap' },
  toilet: { shortDuration: 12, posingProfile: 'gap' },
  walker: { shortDuration: 11.8, posingProfile: 'gap' },
  oral: { shortDuration: 6.2, posingProfile: 'gap' },
};

const SCENE_TYPE: Record<ServiceId, ServiceClip['sceneType']> = {
  feeding: 'bedside',
  bath: 'bath',
  turn_percussion: 'turn',
  toilet: 'toilet',
  walker: 'walker',
  oral: 'oral',
};

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const base = new Date(Date.UTC(year, month - 1, day));
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

function buildDateList(): string[] {
  const dates: string[] = [];
  for (let i = 0; i < 15; i += 1) dates.push(addDays('2026-11-26', i));
  for (let i = 0; i < 7; i += 1) dates.push(addDays('2026-12-12', i));
  dates.push('2026-12-19', '2026-12-20', '2026-12-21', '2026-12-21', '2026-12-22', '2026-12-22');
  dates.push('2026-12-23', '2026-12-23', '2026-12-24', '2026-12-24', '2026-12-25', '2026-12-25');
  dates.push('2026-12-25', '2026-12-25');
  return dates;
}

const TIME_SLOTS = ['08:20', '09:35', '10:50', '13:40', '15:05', '16:20'];

function addMinutesToTime(time: string, minutes: number): string {
  const [hour, minute] = time.split(':').map(Number);
  const total = hour * 60 + minute + minutes;
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function requiredWithWeights(rule: ServiceRule, excluded?: ActionCode): RequiredAction[] {
  return rule.requiredActions.filter((item) => item.action !== excluded);
}

function splitWeighted(
  items: RequiredAction[],
  weights: Partial<Record<ActionCode, number>>,
  start: number,
  end: number,
  rule: ServiceRule,
): ActionSegment[] {
  if (items.length === 0) return [];
  const totalWeight = items.reduce((sum, item) => sum + (weights[item.action] ?? 1), 0);
  const span = end - start;
  let cursor = start;
  const segments: ActionSegment[] = [];
  items.forEach((item, index) => {
    const share = (weights[item.action] ?? 1) / totalWeight;
    const segEnd = index === items.length - 1 ? end : cursor + span * share;
    segments.push({
      action: item.action,
      label: item.label,
      start: round1(cursor),
      end: round1(segEnd),
    });
    cursor = segEnd;
  });
  // 确保第一条起点精确、最后一条终点精确。
  segments[0].start = round1(start);
  segments[segments.length - 1].end = round1(end);
  void rule;
  return segments;
}

function buildSchedule(
  serviceId: ServiceId,
  variant: ClipVariant,
  duration: number,
  posingProfile?: PosingProfile,
): ActionSegment[] {
  if (variant === 'no_service') return [];
  const rule = RULE_MAP[serviceId];
  const weights = ACTION_WEIGHTS[serviceId];

  if (variant === 'posing') {
    if (posingProfile === 'compressed') {
      const activeTotal = duration * rule.minEffectiveRatio * 0.36;
      const start = 2.2;
      return splitWeighted(rule.requiredActions, weights, start, start + activeTotal, rule);
    }
    const activeStart = 2;
    const activeEnd = duration - (rule.maxIdleSec + 2);
    return splitWeighted(rule.requiredActions, weights, activeStart, activeEnd, rule);
  }

  if (variant === 'missing_action') {
    const core = rule.requiredActions.find((item) => item.core) ?? rule.requiredActions[0];
    const remaining = requiredWithWeights(rule, core.action);
    const activeStart = 1;
    const activeEnd = duration - 1;
    if (remaining.length === 1) {
      const item = remaining[0];
      const span = activeEnd - activeStart;
      return [0, 1, 2].map((index) => ({
        action: item.action,
        label: item.label,
        start: round1(activeStart + (span * index) / 3),
        end: round1(activeStart + (span * (index + 1)) / 3),
      }));
    }
    return splitWeighted(remaining, weights, activeStart, activeEnd, rule);
  }

  return splitWeighted(rule.requiredActions, weights, 1, duration - 1, rule);
}

function pickCaregiver(institution: Institution, index: number): Caregiver {
  const list = CAREGIVERS.filter((item) => item.institutionId === institution.id);
  return list[index % list.length];
}

function pickElder(institution: Institution, index: number): Elder {
  const list = ELDERS.filter((item) => item.institutionId === institution.id);
  return list[index % list.length];
}

export function buildSeedClips(): { clips: ServiceClip[]; recipes: ClipRecipe[] } {
  const dates = buildDateList();
  const clips: ServiceClip[] = [];
  const recipes: ClipRecipe[] = [];

  for (let d = 0; d < 36; d += 1) {
    const occurrence = Math.floor(d / 6);
    const serviceIndex = d % 6;
    const serviceId = SERVICE_IDS[serviceIndex];
    const institutionIndex = (d + occurrence * 2) % 6;
    const institution = INSTITUTIONS[institutionIndex];
    const variant = VARIANT_ROWS[serviceId][occurrence];
    const date = dates[d];
    const time = addMinutesToTime(TIME_SLOTS[d % TIME_SLOTS.length], (d % 4) * 5);
    const duration = BASE_DURATION[serviceId] + (occurrence % 3) * 2;
    const rule = RULE_MAP[serviceId];

    let posingProfile: PosingProfile | undefined;
    if (variant === 'posing') {
      posingProfile = CLIP_DURATION_OVERRIDE[serviceId]?.posingProfile ?? 'gap';
    }
    let omittedAction: ActionCode | undefined;
    if (variant === 'missing_action') {
      omittedAction = (rule.requiredActions.find((item) => item.core) ?? rule.requiredActions[0]).action;
    }

    const actions = buildSchedule(serviceId, variant, duration, posingProfile);
    const compiled = compileClip({
      serviceId,
      sceneType: SCENE_TYPE[serviceId],
      variant,
      posingProfile,
      duration,
      actions,
    });

    const caregiver = pickCaregiver(institution, d + serviceIndex);
    const elder = pickElder(institution, d + occurrence * 1);
    const clipId = `KP-${String(d + 1).padStart(3, '0')}`;

    let actualMinutes: number;
    if (variant === 'no_service') {
      actualMinutes = 0;
    } else if (variant === 'short_duration') {
      actualMinutes =
        (CLIP_DURATION_OVERRIDE[serviceId]?.shortDuration ?? rule.minMinutes * 0.8);
    } else if (variant === 'posing') {
      actualMinutes = rule.minMinutes + 3 + (occurrence % 2);
    } else if (variant === 'missing_action') {
      actualMinutes = rule.minMinutes + 2.4 + (occurrence % 2) * 0.8;
    } else {
      actualMinutes = rule.minMinutes + 2.5 + (occurrence % 3) + (serviceIndex % 2) * 0.5;
    }

    clips.push({
      id: clipId,
      institutionId: institution.id,
      caregiverId: caregiver.id,
      elderId: elder.id,
      serviceId,
      sceneType: SCENE_TYPE[serviceId],
      serviceStart: `${date} ${time}`,
      actualMinutes: round1(actualMinutes),
      clipDuration: duration,
      frames: compiled.frames,
      actions,
      scene: compiled.scene,
    });
    recipes.push({ clipId, variant, posingProfile, omittedAction });
  }

  return { clips, recipes };
}

const { clips: generatedClips, recipes: generatedRecipes } = buildSeedClips();

export const SEED_CLIPS: ServiceClip[] = generatedClips;
export const CLIP_RECIPES: ClipRecipe[] = generatedRecipes;

export const CLIP_MAP: Record<string, ServiceClip> = Object.fromEntries(
  SEED_CLIPS.map((clip) => [clip.id, clip]),
);

export const RECIPE_MAP: Record<string, ClipRecipe> = Object.fromEntries(
  CLIP_RECIPES.map((recipe) => [recipe.clipId, recipe]),
);

export const SERVICE_ITEM_MAP: Record<ServiceId, ServiceItem> = SERVICE_MAP;

export function getRecipe(clipId: string): ClipRecipe | undefined {
  return RECIPE_MAP[clipId];
}

/**
 * 初始核查/整改状态：仅用于演示，不参与合规判断本身。
 * 排序规则：服务时间倒序，同片段按疑点类型固定顺序。
 */
export function buildInitialDispositions(findings: Finding[], clips: ServiceClip[]): DispositionMap {
  const clipMap = new Map(clips.map((clip) => [clip.id, clip]));
  const sorted = [...findings].sort((a, b) => {
    const startA = clipMap.get(a.clipId)?.serviceStart ?? '';
    const startB = clipMap.get(b.clipId)?.serviceStart ?? '';
    if (startA !== startB) return startB.localeCompare(startA);
    const typeOrder = CLUE_TYPE_ORDER.indexOf(a.type) - CLUE_TYPE_ORDER.indexOf(b.type);
    if (typeOrder !== 0) return typeOrder;
    return a.id.localeCompare(b.id);
  });
  const times = ['09:10', '10:25', '11:40', '14:15', '15:30', '16:45'];
  const result: DispositionMap = {};
  sorted.forEach((finding, index) => {
    const mod = index % 8;
    let review: ReviewStatus = 'pending';
    let rectification: Disposition['rectification'];
    if (mod === 0) {
      review = 'dismissed';
    } else if (mod === 1) {
      review = 'confirmed';
      rectification = 'closed';
    } else if (mod === 2) {
      review = 'confirmed';
      rectification = 'in_progress';
    } else if (mod === 3) {
      review = 'confirmed';
      rectification = 'pending';
    }
    const serviceDate = (clipMap.get(finding.clipId)?.serviceStart ?? '2026-12-24').slice(0, 10);
    result[finding.id] = {
      review,
      ...(rectification ? { rectification } : {}),
      updatedAt: `${serviceDate} ${times[index % times.length]}`,
    };
  });
  return result;
}

/** 仅用于测试与数据校验的类型导出。 */
export type SeedClueType = ClueType;
export type SeedEvaluation = ClipEvaluation;
