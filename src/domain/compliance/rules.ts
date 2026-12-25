import type { ActionCode, ServiceId, ServiceRule } from '../types';

export const SERVICE_RULES: ServiceRule[] = [
  {
    serviceId: 'feeding',
    requiredActions: [
      { action: 'sit_prepare', label: '坐位准备', core: false },
      { action: 'feeding_assist', label: '辅助进食', core: true },
    ],
    minMinutes: 12,
    minEffectiveRatio: 0.45,
    maxIdleSec: 8,
    clause: '长护险生活照料服务规范 第 3.2 条',
  },
  {
    serviceId: 'bath',
    requiredActions: [
      { action: 'water_prepare', label: '备水测温', core: false },
      { action: 'wipe_upper', label: '上身擦浴', core: true },
      { action: 'wipe_lower', label: '下肢擦浴', core: true },
    ],
    minMinutes: 15,
    minEffectiveRatio: 0.5,
    maxIdleSec: 8,
    clause: '长护险清洁照护服务规范 第 4.1 条',
  },
  {
    serviceId: 'turn_percussion',
    requiredActions: [
      { action: 'side_position', label: '侧卧摆位', core: false },
      { action: 'back_percussion', label: '叩背排痰', core: true },
    ],
    minMinutes: 10,
    minEffectiveRatio: 0.45,
    maxIdleSec: 7,
    clause: '长护险专项护理服务规范 第 5.3 条',
  },
  {
    serviceId: 'toilet',
    requiredActions: [
      { action: 'toilet_stand', label: '辅助起身', core: true },
      { action: 'toilet_support', label: '如厕照护', core: true },
      { action: 'toilet_return', label: '返回床位', core: false },
    ],
    minMinutes: 12,
    minEffectiveRatio: 0.4,
    maxIdleSec: 10,
    clause: '长护险生活照料服务规范 第 6.2 条',
  },
  {
    serviceId: 'walker',
    requiredActions: [
      { action: 'walker_stand', label: '辅助站立', core: false },
      { action: 'walker_walk', label: '助行器行走', core: true },
    ],
    minMinutes: 15,
    minEffectiveRatio: 0.55,
    maxIdleSec: 6,
    clause: '长护险康复训练服务规范 第 7.1 条',
  },
  {
    serviceId: 'oral',
    requiredActions: [
      { action: 'oral_position', label: '清洁摆位', core: false },
      { action: 'oral_clean', label: '口腔清洁', core: true },
    ],
    minMinutes: 8,
    minEffectiveRatio: 0.4,
    maxIdleSec: 7,
    clause: '长护险清洁照护服务规范 第 8.2 条',
  },
];

export const RULE_MAP: Record<ServiceId, ServiceRule> = Object.fromEntries(
  SERVICE_RULES.map((rule) => [rule.serviceId, rule]),
) as Record<ServiceId, ServiceRule>;

export const ACTION_LABEL: Record<ActionCode, string> = Object.fromEntries(
  SERVICE_RULES.flatMap((rule) => rule.requiredActions.map((item) => [item.action, item.label])),
) as Record<ActionCode, string>;

export const ACTION_CORE: Record<ActionCode, boolean> = Object.fromEntries(
  SERVICE_RULES.flatMap((rule) => rule.requiredActions.map((item) => [item.action, item.core])),
) as Record<ActionCode, boolean>;
