export const DEMO_NOW = '2026-12-25 18:00';
export const DEMO_TODAY = '2026-12-25';
export const FPS = 5;
export const FRAME_STEP = 1 / FPS;
export const STORAGE_KEY = 'changhu-zhiyan:v1:dispositions';

export const JOINT_NAMES = [
  'head',
  'neck',
  'leftShoulder',
  'rightShoulder',
  'leftElbow',
  'rightElbow',
  'leftWrist',
  'rightWrist',
  'spine',
  'pelvis',
  'leftHip',
  'rightHip',
  'leftKnee',
  'rightKnee',
  'leftAnkle',
  'rightAnkle',
] as const;

export type JointName = (typeof JOINT_NAMES)[number];
export type Point = [number, number];
export type Joints = Record<JointName, Point>;

/** 骨骼连接表：渲染器只绘制这里声明的线段。 */
export const BONES: ReadonlyArray<readonly [JointName, JointName]> = [
  ['head', 'neck'],
  ['neck', 'leftShoulder'],
  ['neck', 'rightShoulder'],
  ['leftShoulder', 'leftElbow'],
  ['leftElbow', 'leftWrist'],
  ['rightShoulder', 'rightElbow'],
  ['rightElbow', 'rightWrist'],
  ['neck', 'spine'],
  ['spine', 'pelvis'],
  ['pelvis', 'leftHip'],
  ['pelvis', 'rightHip'],
  ['leftHip', 'leftKnee'],
  ['leftKnee', 'leftAnkle'],
  ['rightHip', 'rightKnee'],
  ['rightKnee', 'rightAnkle'],
  ['leftShoulder', 'rightShoulder'],
];

export type ServiceId =
  | 'feeding'
  | 'bath'
  | 'turn_percussion'
  | 'toilet'
  | 'walker'
  | 'oral';

export type ActionCode =
  | 'sit_prepare'
  | 'feeding_assist'
  | 'water_prepare'
  | 'wipe_upper'
  | 'wipe_lower'
  | 'side_position'
  | 'back_percussion'
  | 'toilet_stand'
  | 'toilet_support'
  | 'toilet_return'
  | 'walker_stand'
  | 'walker_walk'
  | 'oral_position'
  | 'oral_clean';

export type SceneType = 'bedside' | 'bath' | 'turn' | 'toilet' | 'walker' | 'oral';
export type SceneKind =
  | 'bed'
  | 'bathroomZone'
  | 'toilet'
  | 'sink'
  | 'walker'
  | 'chair'
  | 'cabinet'
  | 'door'
  | 'handrail'
  | 'window'
  | 'route';

export type ComplianceStatus = 'compliant' | 'suspect' | 'violation';
export type ClueType = 'no_service' | 'short_duration' | 'missing_action' | 'suspected_posing';
export type Severity = 'medium' | 'high';
export type ReviewStatus = 'pending' | 'confirmed' | 'dismissed';
export type RectifyStatus = 'pending' | 'in_progress' | 'closed';

export interface Institution {
  id: string;
  name: string;
  shortName: string;
  district: string;
}

export interface Caregiver {
  id: string;
  name: string;
  institutionId: string;
  title: string;
}

export interface Elder {
  id: string;
  name: string;
  institutionId: string;
  careLevel: string;
  gender: '女' | '男';
  age: number;
}

export interface ServiceItem {
  id: ServiceId;
  name: string;
  category: string;
  shortName: string;
}

export interface RequiredAction {
  action: ActionCode;
  label: string;
  core: boolean;
}

export interface ServiceRule {
  serviceId: ServiceId;
  requiredActions: RequiredAction[];
  minMinutes: number;
  minEffectiveRatio: number;
  maxIdleSec: number;
  clause: string;
}

export interface ActionSegment {
  action: ActionCode;
  label: string;
  start: number;
  end: number;
}

export interface SceneElement {
  id: string;
  kind: SceneKind;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  zone?: boolean;
  motion?: Array<{ t: number; x: number; y: number }>;
}

export interface SkeletonFrame {
  t: number;
  joints: Record<'elder' | 'caregiver', Joints>;
}

export interface SceneDefinition {
  width: number;
  height: number;
  elements: SceneElement[];
}

export interface ServiceClip {
  id: string;
  institutionId: string;
  caregiverId: string;
  elderId: string;
  serviceId: ServiceId;
  sceneType: SceneType;
  serviceStart: string;
  actualMinutes: number;
  clipDuration: number;
  frames: SkeletonFrame[];
  actions: ActionSegment[];
  scene: SceneDefinition;
}

export interface Finding {
  id: string;
  clipId: string;
  type: ClueType;
  severity: Severity;
  title: string;
  ruleClause: string;
  evidence: string;
  evidenceStart: number;
  evidenceEnd: number;
  focusSec: number;
  metrics: Record<string, string | number>;
}

export interface Disposition {
  review: ReviewStatus;
  rectification?: RectifyStatus;
  updatedAt: string;
}

export type DispositionMap = Record<string, Disposition>;

export interface EffectiveFinding extends Finding {
  review: ReviewStatus;
  rectification?: RectifyStatus;
  updatedAt?: string;
}

export interface IdleGap {
  start: number;
  end: number;
  length: number;
}

export interface ClipEvaluation {
  clipId: string;
  effectiveSeconds: number;
  effectiveRatio: number;
  maxIdleGap: IdleGap;
  actionSeconds: Record<string, number>;
  missingActions: ActionCode[];
  durationMet: boolean;
  ratioMet: boolean;
  idleMet: boolean;
}

export interface FindingDraft extends Omit<Finding, 'id'> {
  idSuffix?: string;
}
