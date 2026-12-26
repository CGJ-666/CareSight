import {
  FPS,
  JOINT_NAMES,
  type ActionSegment,
  type Joints,
  type SceneElement,
  type SkeletonFrame,
} from '@/domain/types';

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
