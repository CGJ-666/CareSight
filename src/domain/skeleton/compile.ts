import {
  FPS,
  FRAME_STEP,
  JOINT_NAMES,
  type ActionCode,
  type ActionSegment,
  type Joints,
  type Point,
  type SceneDefinition,
  type SceneElement,
  type SceneType,
  type ServiceId,
  type SkeletonFrame,
} from '../types';
import { POSES, type PoseName } from './poses';

export type ClipVariant = 'standard' | 'short_duration' | 'missing_action' | 'posing' | 'no_service';
export type PosingProfile = 'gap' | 'compressed';

interface PoseKey {
  t: number;
  pose: PoseName;
  x: number;
  y: number;
  facing: 1 | -1;
}

interface ActorTracks {
  elder: PoseKey[];
  caregiver: PoseKey[];
}

interface CompileInput {
  serviceId: ServiceId;
  sceneType: SceneType;
  variant: ClipVariant;
  posingProfile?: PosingProfile;
  duration: number;
  actions: ActionSegment[];
}

export interface CompileOutput {
  frames: SkeletonFrame[];
  scene: SceneDefinition;
}

const FLOOR_Y = 530;

function pushKey(track: PoseKey[], key: PoseKey): void {
  track.push(key);
}

function oscillation(
  track: PoseKey[],
  start: number,
  end: number,
  poses: [PoseName, PoseName],
  x: number,
  y: number,
  facing: 1 | -1,
  period = 1.2,
): void {
  const half = period / 2;
  if (end <= start) return;
  let index = 0;
  const count = Math.floor((end - start) / half + 1e-6);
  for (let i = 0; i <= count; i += 1) {
    const t = start + i * half;
    if (t >= end - 0.01) break;
    pushKey(track, { t, pose: poses[i % 2], x, y, facing });
    index += 1;
  }
  if (index === 0) pushKey(track, { t: start, pose: poses[0], x, y, facing });
}

function walkKeys(
  track: PoseKey[],
  start: number,
  end: number,
  fromX: number,
  toX: number,
  y: number,
  poses: [PoseName, PoseName],
  facing: 1 | -1,
  period = 0.8,
): void {
  const span = end - start;
  if (span <= 0) return;
  const half = period / 2;
  const cycles = Math.max(1, Math.ceil(span / half - 1e-6));
  for (let k = 0; k <= cycles; k += 1) {
    const alpha = k / cycles;
    pushKey(track, {
      t: start + span * alpha,
      pose: poses[k % 2],
      x: fromX + (toX - fromX) * alpha,
      y,
      facing,
    });
  }
}

function normalizeKeys(keys: PoseKey[]): PoseKey[] {
  const map = new Map<number, PoseKey>();
  for (const key of keys) {
    if (!Number.isFinite(key.t)) continue;
    map.set(Math.round(key.t * 1000) / 1000, key);
  }
  return [...map.values()].sort((a, b) => a.t - b.t);
}

function ensureEndpointKeys(keys: PoseKey[], duration: number, fallback: PoseKey): PoseKey[] {
  const result = normalizeKeys(keys);
  if (result.length === 0) {
    return [
      { ...fallback, t: 0 },
      { ...fallback, t: duration },
    ];
  }
  if (result[0].t > 0) result.unshift({ ...result[0], t: 0 });
  const last = result[result.length - 1];
  if (last.t < duration) result.push({ ...last, t: duration });
  return result;
}

/**
 * 在较长的无动作空档中插入保持/待机关键帧，避免骨架在空档里缓慢变形。
 */
function stabilizeTrack(
  keys: PoseKey[],
  idleFromPrevious: (previous: PoseKey, t: number, index: number) => PoseKey,
  threshold = 1.6,
): PoseKey[] {
  const base = normalizeKeys(keys);
  if (base.length === 0) return base;
  const result: PoseKey[] = [base[0]];
  for (let i = 0; i < base.length - 1; i += 1) {
    const a = base[i];
    const b = base[i + 1];
    const gap = b.t - a.t;
    if (gap <= threshold) {
      result.push(b);
      continue;
    }
    const firstIdle = Math.min(a.t + 0.55, b.t - 0.35);
    result.push(idleFromPrevious(a, firstIdle, 0));
    let index = 1;
    for (let t = firstIdle + 1.55; t < b.t - 0.7; t += 1.55) {
      result.push(idleFromPrevious(a, t, index));
      index += 1;
    }
    const lastIdle = Math.max(firstIdle + 0.2, b.t - 0.45);
    if (lastIdle < b.t - 0.05) {
      result.push(idleFromPrevious(a, lastIdle, index));
    }
    result.push(b);
  }
  return normalizeKeys(result);
}

function lerpPoint(a: Point, b: Point, alpha: number): Point {
  return [a[0] + (b[0] - a[0]) * alpha, a[1] + (b[1] - a[1]) * alpha];
}

function smoothstep(alpha: number): number {
  const clamped = Math.max(0, Math.min(1, alpha));
  return clamped * clamped * (3 - 2 * clamped);
}

function sampleTrack(keys: PoseKey[], t: number): { pose: PoseName; x: number; y: number; facing: 1 | -1; mix: Array<{ pose: PoseName; weight: number }>; facingMix: number } {
  if (t <= keys[0].t) {
    return { pose: keys[0].pose, x: keys[0].x, y: keys[0].y, facing: keys[0].facing, mix: [], facingMix: 0 };
  }
  const last = keys[keys.length - 1];
  if (t >= last.t) {
    return { pose: last.pose, x: last.x, y: last.y, facing: last.facing, mix: [], facingMix: 0 };
  }
  let lo = 0;
  let hi = keys.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (keys[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = keys[lo];
  const b = keys[hi];
  const raw = (t - a.t) / (b.t - a.t || 1);
  const eased = smoothstep(raw);
  if (a.pose === b.pose && a.facing === b.facing) {
    return { pose: a.pose, x: a.x + (b.x - a.x) * raw, y: a.y + (b.y - a.y) * raw, facing: a.facing, mix: [], facingMix: 0 };
  }
  if (a.facing === b.facing) {
    return { pose: a.pose, x: a.x + (b.x - a.x) * raw, y: a.y + (b.y - a.y) * raw, facing: a.facing, mix: [{ pose: a.pose, weight: 1 - eased }, { pose: b.pose, weight: eased }], facingMix: 0 };
  }
  // 面向改变时不平滑镜像，直接在半程切换，避免骨架被压扁。
  const useB = raw >= 0.5;
  return {
    pose: useB ? b.pose : a.pose,
    x: a.x + (b.x - a.x) * raw,
    y: a.y + (b.y - a.y) * raw,
    facing: useB ? b.facing : a.facing,
    mix: [{ pose: a.pose, weight: 1 - eased }, { pose: b.pose, weight: eased }],
    facingMix: 0,
  };
}

function localJointsAt(sample: ReturnType<typeof sampleTrack>): Joints {
  if (sample.mix.length === 0) return POSES[sample.pose];
  const out = {} as Joints;
  for (const joint of JOINT_NAMES) {
    let x = 0;
    let y = 0;
    for (const part of sample.mix) {
      x += POSES[part.pose][joint][0] * part.weight;
      y += POSES[part.pose][joint][1] * part.weight;
    }
    out[joint] = [x, y];
  }
  return out;
}

function worldJoints(sample: ReturnType<typeof sampleTrack>, t: number, seed: number): Joints {
  const local = localJointsAt(sample);
  const out = {} as Joints;
  JOINT_NAMES.forEach((joint, index) => {
    const [lx, ly] = local[joint];
    const wobbleX = Math.sin(t * 1.7 + index * 0.63 + seed) * 0.28;
    const wobbleY = Math.cos(t * 1.35 + index * 0.41 + seed * 0.7) * 0.2;
    const x = sample.x + lx * sample.facing + wobbleX;
    const y = sample.y + ly + wobbleY;
    out[joint] = [clamp(x, 14, 986), clamp(y, 26, 598)];
  });
  return out;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function spansOf(actions: ActionSegment[], action: ActionCode): ActionSegment[] {
  return actions.filter((segment) => segment.action === action).sort((a, b) => a.start - b.start);
}

function firstLast(spans: ActionSegment[]): { start: number; end: number } | null {
  if (spans.length === 0) return null;
  return { start: spans[0].start, end: spans[spans.length - 1].end };
}

function staticIdleKey(
  actor: 'elder' | 'caregiver',
  serviceId: ServiceId,
  previous: PoseKey,
  t: number,
  index: number,
): PoseKey {
  if (actor === 'elder') {
    return { ...previous, t };
  }
  const homes: Record<ServiceId, { x: number; y: number; facing: 1 | -1 }> = {
    feeding: { x: 526, y: 446, facing: -1 },
    bath: { x: 512, y: 446, facing: -1 },
    turn_percussion: { x: 466, y: 446, facing: -1 },
    toilet: { x: 416, y: 446, facing: -1 },
    walker: { x: 186, y: 444, facing: 1 },
    oral: { x: 500, y: 446, facing: -1 },
  };
  const home = homes[serviceId];
  const pose: PoseName = index % 2 === 0 ? 'stand' : 'idleLook';
  return { t, pose, x: home.x, y: home.y, facing: home.facing };
}

function idleLookKey(
  serviceId: ServiceId,
  previous: PoseKey,
  t: number,
  index: number,
  isCaregiver: boolean,
): PoseKey {
  if (!isCaregiver) {
    return { ...previous, t };
  }
  if (serviceId === 'toilet' || serviceId === 'walker') {
    const normalized: PoseName =
      previous.pose === 'sitEdge' || previous.pose === 'stand' || previous.pose === 'idleLook'
        ? previous.pose === 'sitEdge'
          ? 'stand'
          : previous.pose
        : 'stand';
    return { ...previous, pose: normalized, t };
  }
  return staticIdleKey('caregiver', serviceId, previous, t, index);
}

function customIdleSequence(
  track: PoseKey[],
  home: { x: number; y: number; facing: 1 | -1 },
  duration: number,
  mode: 'caregiver-idle' | 'elder-lie' | 'elder-sit' | 'elder-stand',
  basePose: PoseName,
): void {
  const cycle: PoseName[] = ['idleLook', 'idleTidyA', 'standPhone', 'idleTidyB'];
  const count = Math.max(4, Math.ceil(duration / 1.35));
  for (let i = 0; i <= count; i += 1) {
    const t = (duration * i) / count;
    if (mode === 'caregiver-idle') {
      const offsets = [0, 12, -8, 9];
      pushKey(track, {
        t,
        pose: cycle[i % cycle.length],
        x: home.x + offsets[i % offsets.length],
        y: home.y,
        facing: home.facing,
      });
    } else {
      pushKey(track, { t, pose: basePose, x: home.x, y: home.y, facing: home.facing });
    }
  }
}

function buildStaticTracks(serviceId: ServiceId, variant: ClipVariant, duration: number, actions: ActionSegment[]): ActorTracks {
  const configs: Record<
    Exclude<ServiceId, 'toilet' | 'walker'>,
    {
      elder: { pose: PoseName; x: number; y: number; facing: 1 | -1 };
      caregiverHome: { x: number; y: number; facing: 1 | -1 };
    }
  > = {
    feeding: {
      elder: { pose: 'sitEdge', x: 420, y: 404, facing: 1 },
      caregiverHome: { x: 526, y: 446, facing: -1 },
    },
    bath: {
      elder: { pose: 'sitEdge', x: 398, y: 404, facing: 1 },
      caregiverHome: { x: 512, y: 446, facing: -1 },
    },
    turn_percussion: {
      elder: { pose: 'lieSide', x: 350, y: 392, facing: 1 },
      caregiverHome: { x: 466, y: 446, facing: -1 },
    },
    oral: {
      elder: { pose: 'sitEdge', x: 385, y: 404, facing: 1 },
      caregiverHome: { x: 500, y: 446, facing: -1 },
    },
  };
  const config = configs[serviceId as Exclude<ServiceId, 'toilet' | 'walker'>];
  const elderTrack: PoseKey[] = [];
  const caregiverTrack: PoseKey[] = [];

  if (variant === 'no_service') {
    customIdleSequence(elderTrack, { x: config.elder.x, y: config.elder.y, facing: config.elder.facing }, duration, 'elder-sit', config.elder.pose);
    customIdleSequence(caregiverTrack, config.caregiverHome, duration, 'caregiver-idle', 'stand');
    return { elder: normalizeKeys(elderTrack), caregiver: normalizeKeys(caregiverTrack) };
  }

  pushKey(elderTrack, { t: 0, ...config.elder });
  pushKey(elderTrack, { t: duration, ...config.elder });
  pushKey(caregiverTrack, { t: 0, pose: 'stand', ...config.caregiverHome });
  pushKey(caregiverTrack, { t: duration, pose: 'stand', ...config.caregiverHome });

  const addCycle = (
    action: ActionCode,
    poses: [PoseName, PoseName],
    x: number,
    y: number,
    facing: 1 | -1,
    period: number,
  ) => {
    for (const span of spansOf(actions, action)) {
      oscillation(caregiverTrack, span.start, span.end, poses, x, y, facing, period);
    }
  };

  switch (serviceId) {
    case 'feeding':
      addCycle('sit_prepare', ['feedRest', 'feedRest'], 526, 446, -1, 1.4);
      addCycle('feeding_assist', ['feedReach', 'feedRest'], 526, 446, -1, 1.6);
      break;
    case 'bath':
      addCycle('water_prepare', ['prepWaterA', 'prepWaterB'], 512, 446, -1, 1.2);
      addCycle('wipe_upper', ['wipeHiA', 'wipeHiB'], 492, 446, -1, 1.2);
      addCycle('wipe_lower', ['wipeLowA', 'wipeLowB'], 472, 436, -1, 1.2);
      break;
    case 'turn_percussion':
      addCycle('side_position', ['bendSupportA', 'bendSupportB'], 466, 446, -1, 1.2);
      addCycle('back_percussion', ['percussA', 'percussB'], 466, 446, -1, 0.8);
      break;
    case 'oral':
      addCycle('oral_position', ['oralPrep', 'oralOut'], 490, 446, -1, 1.4);
      addCycle('oral_clean', ['oralIn', 'oralOut'], 468, 446, -1, 1.0);
      break;
    default:
      break;
  }

  const stabilizedElder = stabilizeTrack(elderTrack, (prev, t) => ({ ...prev, t }), 2.4);
  const stabilizedCaregiver = stabilizeTrack(
    caregiverTrack,
    (prev, t, index) => staticIdleKey('caregiver', serviceId, prev, t, index),
  );
  return { elder: stabilizedElder, caregiver: stabilizedCaregiver };
}

function buildToiletTracks(variant: ClipVariant, duration: number, actions: ActionSegment[]): ActorTracks {
  const elder: PoseKey[] = [];
  const caregiver: PoseKey[] = [];

  if (variant === 'no_service') {
    customIdleSequence(elder, { x: 350, y: 404, facing: 1 }, duration, 'elder-sit', 'sitEdge');
    customIdleSequence(caregiver, { x: 420, y: 446, facing: -1 }, duration, 'caregiver-idle', 'stand');
    return { elder: normalizeKeys(elder), caregiver: normalizeKeys(caregiver) };
  }

  const standSpan = firstLast(spansOf(actions, 'toilet_stand'));
  const supportSpan = firstLast(spansOf(actions, 'toilet_support'));
  const returnSpan = firstLast(spansOf(actions, 'toilet_return'));

  let state: 'bedSit' | 'bedStand' | 'toiletSit' = 'bedSit';

  pushKey(elder, { t: 0, pose: 'sitEdge', x: 350, y: 404, facing: 1 });
  pushKey(caregiver, { t: 0, pose: 'assistStandB', x: 420, y: 446, facing: -1 });

  if (standSpan) {
    const s = standSpan.start;
    const e = standSpan.end;
    const mid = s + (e - s) * 0.55;
    pushKey(elder, { t: s, pose: 'sitEdge', x: 350, y: 404, facing: 1 });
    pushKey(elder, { t: mid, pose: 'bendSupportB', x: 361, y: 426, facing: 1 });
    pushKey(elder, { t: e, pose: 'stand', x: 372, y: 446, facing: 1 });
    oscillation(caregiver, s, Math.max(s + 0.2, e), ['assistStandB', 'assistStandA'], 420, 446, -1, 1.2);
    state = 'bedStand';
  } else {
    pushKey(elder, { t: 0, pose: 'stand', x: 372, y: 446, facing: 1 });
    pushKey(caregiver, { t: 0, pose: 'assistStandB', x: 438, y: 446, facing: -1 });
    state = 'bedStand';
  }

  if (supportSpan) {
    const s = supportSpan.start;
    const e = supportSpan.end;
    const total = e - s;
    const walkEnd = s + total * 0.26;
    const sitEnd = walkEnd + total * 0.08;
    // 走到坐便器旁
    walkKeys(elder, s, walkEnd, 372, 722, 446, ['walkA', 'walkB'], 1, 0.8);
    walkKeys(caregiver, s, walkEnd, 438, 788, 446, ['supportWalkA', 'supportWalkB'], -1, 0.8);
    // 坐下
    pushKey(elder, { t: sitEnd, pose: 'sitEdge', x: 772, y: 406, facing: 1 });
    pushKey(caregiver, { t: sitEnd, pose: 'assistStandB', x: 838, y: 446, facing: -1 });
    oscillation(caregiver, sitEnd, e, ['assistStandB', 'assistStandA'], 838, 446, -1, 1.2);
    pushKey(elder, { t: e, pose: 'sitEdge', x: 772, y: 406, facing: 1 });
    state = 'toiletSit';
  }

  if (returnSpan) {
    const s = returnSpan.start;
    const e = returnSpan.end;
    const total = e - s;
    const riseEnd = s + total * 0.12;
    const walkStop = s + total * 0.76;
    pushKey(elder, { t: s, pose: 'sitEdge', x: 772, y: 406, facing: -1 });
    pushKey(caregiver, { t: s, pose: 'assistStandB', x: 838, y: 446, facing: -1 });
    pushKey(elder, { t: riseEnd, pose: 'walkA', x: 740, y: 446, facing: -1 });
    pushKey(caregiver, { t: riseEnd, pose: 'assistStandB', x: 806, y: 446, facing: -1 });
    walkKeys(elder, riseEnd, walkStop, 740, 372, 446, ['walkA', 'walkB'], -1, 0.8);
    walkKeys(caregiver, riseEnd, walkStop, 806, 438, 446, ['supportWalkA', 'supportWalkB'], -1, 0.8);
    pushKey(elder, { t: e, pose: 'sitEdge', x: 350, y: 404, facing: 1 });
    pushKey(caregiver, { t: e, pose: 'assistStandB', x: 416, y: 446, facing: -1 });
    state = 'bedSit';
  }

  const finalElder: PoseKey =
    state === 'bedSit'
      ? { t: duration, pose: 'sitEdge', x: 350, y: 404, facing: 1 }
      : state === 'bedStand'
        ? { t: duration, pose: 'stand', x: 372, y: 446, facing: 1 }
        : { t: duration, pose: 'sitEdge', x: 772, y: 406, facing: 1 };
  pushKey(elder, finalElder);
  const lastCaregiverT = caregiver.reduce((max, key) => Math.max(max, key.t), 0);
  const finalCaregiver = normalizeKeys(caregiver).find((key) => Math.abs(key.t - lastCaregiverT) < 0.001) ?? caregiver[caregiver.length - 1];
  pushKey(caregiver, { ...finalCaregiver, t: duration });

  const neutral = (prev: PoseKey, t: number, _index: number): PoseKey => {
    if (prev.pose === 'sitEdge') return { ...prev, t };
    if (prev.pose === 'walkA' || prev.pose === 'walkB' || prev.pose === 'supportWalkA' || prev.pose === 'supportWalkB') {
      return { ...prev, pose: 'stand', t };
    }
    return { ...prev, t };
  };

  return {
    elder: stabilizeTrack(elder, neutral),
    caregiver: stabilizeTrack(
      caregiver,
      (prev, t, index) => {
        if (prev.pose === 'supportWalkA' || prev.pose === 'supportWalkB') return { ...prev, pose: 'stand', t };
        return idleLookKey('toilet', prev, t, index, true);
      },
    ),
  };
}

function buildWalkerTracks(variant: ClipVariant, duration: number, actions: ActionSegment[]): ActorTracks {
  const elder: PoseKey[] = [];
  const caregiver: PoseKey[] = [];

  if (variant === 'no_service') {
    customIdleSequence(elder, { x: 250, y: 444, facing: 1 }, duration, 'elder-stand', 'stand');
    customIdleSequence(caregiver, { x: 186, y: 444, facing: 1 }, duration, 'caregiver-idle', 'stand');
    return { elder: normalizeKeys(elder), caregiver: normalizeKeys(caregiver) };
  }

  const standSpan = firstLast(spansOf(actions, 'walker_stand'));
  const walkSpan = firstLast(spansOf(actions, 'walker_walk'));

  pushKey(elder, { t: 0, pose: 'stand', x: 250, y: 444, facing: 1 });
  pushKey(caregiver, { t: 0, pose: 'stand', x: 186, y: 444, facing: 1 });

  if (standSpan) {
    const s = standSpan.start;
    const e = standSpan.end;
    oscillation(elder, s, Math.max(s + 0.2, e), ['stand', 'walkerStand'], 250, 444, 1, 1.6);
    oscillation(caregiver, s, Math.max(s + 0.2, e), ['assistStandB', 'assistStandA'], 186, 444, 1, 1.2);
    pushKey(elder, { t: e, pose: 'walkerStand', x: 250, y: 444, facing: 1 });
  }

  if (walkSpan) {
    const s = walkSpan.start;
    const e = walkSpan.end;
    walkKeys(elder, s, e, 250, 650, 444, ['walkerA', 'walkerB'], 1, 0.8);
    walkKeys(caregiver, s, e, 186, 586, 444, ['supportWalkA', 'supportWalkB'], 1, 0.8);
  }

  const lastElderT = Math.max(...elder.map((key) => key.t));
  const lastElder = normalizeKeys(elder).find((key) => Math.abs(key.t - lastElderT) < 0.001) ?? elder[elder.length - 1];
  const lastCgT = Math.max(...caregiver.map((key) => key.t));
  const lastCg = normalizeKeys(caregiver).find((key) => Math.abs(key.t - lastCgT) < 0.001) ?? caregiver[caregiver.length - 1];
  pushKey(elder, { ...lastElder, t: duration, pose: normalizeEndPose(lastElder.pose, true) });
  pushKey(caregiver, { ...lastCg, t: duration, pose: normalizeEndPose(lastCg.pose, false) });

  const neutral = (prev: PoseKey, t: number, index: number): PoseKey => {
    const pose = normalizeEndPose(prev.pose, true);
    if (index % 2 === 1 && pose === 'stand') {
      return { ...prev, pose: 'idleLook', t };
    }
    return { ...prev, pose, t };
  };

  return {
    elder: stabilizeTrack(elder, neutral),
    caregiver: stabilizeTrack(
      caregiver,
      (prev, t, index) => {
        let pose = normalizeEndPose(prev.pose, false);
        if (index % 2 === 1 && pose === 'stand') pose = 'idleLook';
        return { ...prev, pose, t };
      },
    ),
  };
}

function normalizeEndPose(pose: PoseName, isElder: boolean): PoseName {
  switch (pose) {
    case 'walkerA':
    case 'walkerB':
    case 'supportWalkA':
    case 'supportWalkB':
    case 'walkA':
    case 'walkB':
      return 'stand';
    case 'assistStandA':
    case 'assistStandB':
    case 'bendSupportA':
      return isElder ? 'stand' : 'stand';
    case 'idleTidyA':
    case 'idleTidyB':
    case 'standPhone':
      return 'idleLook';
    default:
      return pose;
  }
}

function trackSampleAt(keys: PoseKey[], t: number): ReturnType<typeof sampleTrack> {
  return sampleTrack(keys, t);
}

export function buildScene(sceneType: SceneType, frames: SkeletonFrame[]): SceneDefinition {
  const elements: SceneElement[] = [];
  switch (sceneType) {
    case 'bedside':
      elements.push(
        { id: 'bed', kind: 'bed', label: '护理床位', x: 158, y: 410, width: 290, height: 50 },
        { id: 'chair', kind: 'chair', label: '陪护椅', x: 492, y: 452, width: 76, height: 78 },
        { id: 'cabinet', kind: 'cabinet', label: '床头柜', x: 626, y: 390, width: 104, height: 68 },
        { id: 'window', kind: 'window', label: '', x: 800, y: 130, width: 112, height: 120 },
      );
      break;
    case 'bath':
      elements.push(
        { id: 'bed', kind: 'bed', label: '护理床位', x: 128, y: 410, width: 292, height: 50 },
        { id: 'cabinet', kind: 'cabinet', label: '护理车', x: 528, y: 390, width: 96, height: 68 },
        { id: 'chair', kind: 'chair', label: '陪护椅', x: 592, y: 452, width: 74, height: 78 },
        { id: 'sink', kind: 'sink', label: '洗手池', x: 786, y: 366, width: 122, height: 90 },
        { id: 'window', kind: 'window', label: '', x: 792, y: 126, width: 108, height: 110 },
      );
      break;
    case 'turn':
      elements.push(
        { id: 'bed', kind: 'bed', label: '护理床位', x: 140, y: 410, width: 290, height: 50 },
        { id: 'cabinet', kind: 'cabinet', label: '床头柜', x: 540, y: 390, width: 102, height: 68 },
        { id: 'chair', kind: 'chair', label: '陪护椅', x: 658, y: 452, width: 76, height: 78 },
        { id: 'sink', kind: 'sink', label: '洗手池', x: 800, y: 362, width: 118, height: 90 },
        { id: 'window', kind: 'window', label: '', x: 796, y: 124, width: 108, height: 112 },
      );
      break;
    case 'oral':
      elements.push(
        { id: 'bed', kind: 'bed', label: '护理床位', x: 150, y: 410, width: 268, height: 50 },
        { id: 'cabinet', kind: 'cabinet', label: '床头柜', x: 500, y: 390, width: 94, height: 68 },
        { id: 'chair', kind: 'chair', label: '陪护椅', x: 596, y: 454, width: 72, height: 76 },
        { id: 'sink', kind: 'sink', label: '洗手池', x: 760, y: 358, width: 130, height: 96 },
        { id: 'window', kind: 'window', label: '', x: 770, y: 124, width: 110, height: 112 },
      );
      break;
    case 'toilet':
      elements.push(
        { id: 'bed', kind: 'bed', label: '护理床位', x: 58, y: 410, width: 318, height: 50 },
        { id: 'cabinet', kind: 'cabinet', label: '护理车', x: 388, y: 388, width: 86, height: 66 },
        { id: 'window', kind: 'window', label: '', x: 660, y: 86, width: 122, height: 98 },
        { id: 'bathroom-zone', kind: 'bathroomZone', label: '卫浴区', x: 624, y: 220, width: 334, height: 318, zone: true },
        { id: 'sink', kind: 'sink', label: '洗手台', x: 646, y: 294, width: 112, height: 76 },
        { id: 'toilet', kind: 'toilet', label: '坐便器', x: 732, y: 404, width: 88, height: 118 },
        { id: 'door', kind: 'door', label: '', x: 900, y: 274, width: 20, height: 164 },
      );
      break;
    case 'walker':
      elements.push(
        { id: 'window', kind: 'window', label: '', x: 160, y: 92, width: 124, height: 116 },
        { id: 'handrail', kind: 'handrail', label: '走廊扶手', x: 110, y: 272, width: 770, height: 14 },
        { id: 'route', kind: 'route', label: '训练路线', x: 222, y: 502, width: 574, height: 22, zone: true },
        { id: 'chair', kind: 'chair', label: '休息椅', x: 780, y: 448, width: 84, height: 80 },
        { id: 'walker', kind: 'walker', label: '助行器', x: 284, y: 386, width: 84, height: 140 },
        { id: 'door', kind: 'door', label: '', x: 902, y: 266, width: 22, height: 190 },
      );
      break;
    default:
      break;
  }

  if (sceneType === 'walker' && frames.length > 0) {
    const walker = elements.find((element) => element.kind === 'walker');
    if (walker) {
      walker.motion = frames.map((frame) => ({
        t: frame.t,
        x: clamp(frame.joints.elder.pelvis[0] + 76 - walker.width / 2, 20, 1000 - walker.width - 20),
        y: 386,
      }));
    }
  }

  return { width: 1000, height: 620, elements };
}

export function compileClip(input: CompileInput): CompileOutput {
  const { serviceId, sceneType, variant, duration, actions } = input;
  let tracks: ActorTracks;
  if (serviceId === 'toilet') {
    tracks = buildToiletTracks(variant, duration, actions);
  } else if (serviceId === 'walker') {
    tracks = buildWalkerTracks(variant, duration, actions);
  } else {
    tracks = buildStaticTracks(serviceId, variant, duration, actions);
  }

  // 确保两条轨道都以 t=0 开头、t=duration 收尾。
  const fallbackElder: PoseKey = { t: 0, pose: 'stand', x: 350, y: 444, facing: 1 };
  const fallbackCaregiver: PoseKey = { t: 0, pose: 'stand', x: 420, y: 444, facing: -1 };
  const elderKeys = ensureEndpointKeys(tracks.elder, duration, fallbackElder);
  const caregiverKeys = ensureEndpointKeys(tracks.caregiver, duration, fallbackCaregiver);

  const frameCount = Math.round(duration * FPS) + 1;
  const frames: SkeletonFrame[] = [];
  for (let i = 0; i < frameCount; i += 1) {
    const t = Math.min(duration, i * FRAME_STEP);
    const elderSample = trackSampleAt(elderKeys, t);
    const caregiverSample = trackSampleAt(caregiverKeys, t);
    frames.push({
      t,
      joints: {
        elder: worldJoints(elderSample, t, 0.4),
        caregiver: worldJoints(caregiverSample, t, 2.1),
      },
    });
  }

  const scene = buildScene(sceneType, frames);
  return { frames, scene };
}

function frameBetween(a: SkeletonFrame, b: SkeletonFrame, alpha: number): Record<'elder' | 'caregiver', Joints> {
  const out = { elder: {} as Joints, caregiver: {} as Joints };
  for (const actor of ['elder', 'caregiver'] as const) {
    for (const joint of JOINT_NAMES) {
      const pa = a.joints[actor][joint];
      const pb = b.joints[actor][joint];
      out[actor][joint] = [pa[0] + (pb[0] - pa[0]) * alpha, pa[1] + (pb[1] - pa[1]) * alpha];
    }
  }
  return out;
}

/** 播放时在当前采样帧之间做线性插值，使 5 fps 骨架在任意时刻都连续。 */
export function sampleJointsAt(frameList: SkeletonFrame[], t: number): Record<'elder' | 'caregiver', Joints> {
  if (frameList.length === 0) {
    throw new Error('片段缺少骨架帧');
  }
  if (t <= frameList[0].t) return frameList[0].joints;
  const last = frameList[frameList.length - 1];
  if (t >= last.t) return last.joints;
  const index = Math.min(frameList.length - 2, Math.floor(t * FPS + 1e-6));
  const a = frameList[index];
  const b = frameList[index + 1];
  const alpha = (t - a.t) / (b.t - a.t || 1);
  return frameBetween(a, b, Math.max(0, Math.min(1, alpha)));
}

export function interpolateElement(element: SceneElement, t: number): { x: number; y: number } {
  if (!element.motion || element.motion.length === 0) return { x: element.x, y: element.y };
  const motion = element.motion;
  if (t <= motion[0].t) return { x: motion[0].x, y: motion[0].y };
  const last = motion[motion.length - 1];
  if (t >= last.t) return { x: last.x, y: last.y };
  let lo = 0;
  let hi = motion.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (motion[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = motion[lo];
  const b = motion[hi];
  const alpha = (t - a.t) / (b.t - a.t || 1);
  return { x: a.x + (b.x - a.x) * alpha, y: a.y + (b.y - a.y) * alpha };
}

export function currentActionAt(actions: ActionSegment[], t: number): ActionSegment | null {
  for (const segment of actions) {
    if (t >= segment.start - 1e-6 && t < segment.end - 1e-6) return segment;
  }
  return actions.find((segment) => Math.abs(t - segment.end) < 2e-3) ?? null;
}

export function clipToWorldPoint(point: Point): Point {
  return point;
}

export { FLOOR_Y, lerpPoint };
