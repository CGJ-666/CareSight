import { describe, expect, it } from 'vitest';
import {
  currentActionAt,
  interpolateElement,
  sampleJointsAt,
} from '@/domain/skeleton/runtime';
import {
  addSecondsToDateTime,
  formatMinutes,
  formatPercent,
  formatUpdatedAt,
  isValidDateString,
} from '@/domain/format';
import {
  FPS,
  JOINT_NAMES,
  type ActionSegment,
  type Joints,
  type SceneElement,
  type SkeletonFrame,
} from '@/domain/types';

function makeJoints(x: number, y: number): Joints {
  const joints = {} as Joints;
  for (const name of JOINT_NAMES) {
    joints[name] = [x, y];
  }
  return joints;
}

function makeFrame(t: number, x: number): SkeletonFrame {
  return {
    t,
    joints: {
      elder: makeJoints(x, 100),
      caregiver: makeJoints(x + 10, 200),
    },
  };
}

describe('回放骨架插值', () => {
  it('首尾帧外直接钳制，帧间按时间线性插值', () => {
    const frames = [makeFrame(0, 0), makeFrame(1 / FPS, 20), makeFrame(2 / FPS, 40)];
    expect(sampleJointsAt(frames, -1).elder.head).toEqual([0, 100]);
    expect(sampleJointsAt(frames, 99).caregiver.head).toEqual([50, 200]);
    const half = sampleJointsAt(frames, 0.1);
    expect(half.elder.head[0]).toBeCloseTo(10, 6);
    expect(half.elder.neck[1]).toBeCloseTo(100, 6);
    expect(half.caregiver.head[0]).toBeCloseTo(20, 6);
  });

  it('缺少骨架帧时抛出错误', () => {
    expect(() => sampleJointsAt([], 0)).toThrow('片段缺少骨架帧');
  });

  it('场景元素运动轨迹插值与端点钳制', () => {
    const element: SceneElement = {
      id: 'walker-1',
      kind: 'walker',
      label: '助行器',
      x: 100,
      y: 200,
      width: 40,
      height: 80,
      motion: [
        { t: 0, x: 100, y: 200 },
        { t: 2, x: 140, y: 220 },
        { t: 4, x: 200, y: 260 },
      ],
    };
    expect(interpolateElement(element, -1)).toEqual({ x: 100, y: 200 });
    expect(interpolateElement(element, 9)).toEqual({ x: 200, y: 260 });
    expect(interpolateElement(element, 1)).toEqual({ x: 120, y: 210 });
    expect(interpolateElement(element, 3)).toEqual({ x: 170, y: 240 });
    const still: SceneElement = { ...element, motion: undefined };
    expect(interpolateElement(still, 3)).toEqual({ x: 100, y: 200 });
  });

  it('当前动作覆盖区间与结束边界', () => {
    const actions: ActionSegment[] = [
      { action: 'sit_prepare', label: '坐位准备', start: 0, end: 2 },
      { action: 'feeding_assist', label: '辅助进食', start: 2, end: 6 },
    ];
    expect(currentActionAt(actions, 1)?.action).toBe('sit_prepare');
    expect(currentActionAt(actions, 2)?.action).toBe('feeding_assist');
    expect(currentActionAt(actions, 6)?.action).toBe('feeding_assist');
    expect(currentActionAt(actions, 6.5)).toBeNull();
  });
});

describe('展示格式化纯函数', () => {
  it('日期合法性校验拒绝不存在的日期', () => {
    expect(isValidDateString('2026-12-25')).toBe(true);
    expect(isValidDateString('2026-02-29')).toBe(false);
    expect(isValidDateString('2024-02-29')).toBe(true);
    expect(isValidDateString('2026-13-01')).toBe(false);
    expect(isValidDateString('')).toBe(false);
  });

  it('服务时间叠加秒数、分钟百分比与更新时间展示', () => {
    expect(addSecondsToDateTime('2026-12-25 09:10', 65.8)).toBe('2026-12-25 09:11:05');
    expect(formatMinutes(15.5)).toBe('15.5 分钟');
    expect(formatPercent(0.5)).toBe('50.0%');
    expect(formatPercent(null)).toBe('—');
    expect(formatPercent(undefined)).toBe('—');
    expect(formatUpdatedAt(null)).toBe('—');
    expect(formatUpdatedAt('2026-12-25 10:25')).toBe('2026-12-25 10:25');
  });
});
