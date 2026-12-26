export const FPS = 5;
export const FRAME_STEP = 1 / FPS;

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
export type DispositionAction = 'confirm' | 'dismiss' | 'start_rectify' | 'close_rectify';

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

export interface ClueClipContext {
  serviceStart: string;
  institutionId: string;
  institutionName: string;
  institutionShortName: string;
  caregiverId: string;
  caregiverName: string;
  elderId: string;
  elderName: string;
  elderCareLevel: string;
  serviceId: ServiceId;
  serviceName: string;
  serviceShortName: string;
  actualMinutes: number;
  clipDuration: number;
}

export interface ClueDTO {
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
  review: ReviewStatus;
  rectification?: RectifyStatus | null;
  updatedAt?: string | null;
  availableActions: DispositionAction[];
  clip: ClueClipContext;
}

export interface ActiveClueSummary {
  id: string;
  type: ClueType;
  title: string;
  focusSec: number;
}

export interface ClipSummary {
  id: string;
  institutionId: string;
  institutionName: string;
  institutionShortName: string;
  district: string;
  caregiverId: string;
  caregiverName: string;
  elderId: string;
  elderName: string;
  elderCareLevel: string;
  serviceId: ServiceId;
  serviceName: string;
  serviceShortName: string;
  sceneType: SceneType;
  serviceStart: string;
  actualMinutes: number;
  clipDuration: number;
  effectiveStatus: ComplianceStatus;
  activeClueCount: number;
  activeClues: ActiveClueSummary[];
  hasAnyClue: boolean;
}

export interface ClipDetailContext {
  institutionName: string;
  institutionShortName: string;
  caregiverName: string;
  caregiverTitle: string;
  elderName: string;
  elderCareLevel: string;
  elderGender: '女' | '男';
  elderAge: number;
  serviceName: string;
  serviceShortName: string;
}

export interface ClipDetail {
  clip: ServiceClip;
  context: ClipDetailContext;
  rule: ServiceRule;
  evaluation: ClipEvaluation;
  findings: ClueDTO[];
}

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

export type PeriodPreset = '7d' | '30d' | 'month' | 'week' | 'custom';

export interface PeriodSelection {
  preset: PeriodPreset;
  from: string;
  to: string;
}

export interface ResolvedPeriod extends PeriodSelection {
  label: string;
  rangeLabel: string;
}

export interface PeriodComparison {
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
  current: LedgerMetrics;
  previous: LedgerMetrics;
}

export interface Paged<T> {
  count: number;
  page: number;
  page_size: number;
  total_pages: number;
  results: T[];
}

export interface OverviewResponse {
  period: ResolvedPeriod;
  metrics: LedgerMetrics;
  institutionCount: number;
  serviceTypeCount: number;
  momentum: PeriodComparison;
  trend: TrendPoint[];
  distribution: ClueDistributionItem[];
  ranking: InstitutionRow[];
  recentPendingClues: ClueDTO[];
}

export interface LedgerResponse {
  period: ResolvedPeriod;
  metrics: LedgerMetrics;
  comparison: PeriodComparison;
  rows: Paged<InstitutionRow>;
}

export interface InstitutionClipsResponse {
  results: ClipSummary[];
}

export interface ReportSnapshot {
  title: string;
  period: ResolvedPeriod;
  generatedAt: string;
  metrics: LedgerMetrics;
  rows: InstitutionRow[];
  distribution: ClueDistributionItem[];
  conclusions: string[];
}

export interface ClipsOptionsResponse {
  defaultClipId: string;
  results: ClipSummary[];
}

export interface CluesListResponse extends Paged<ClueDTO> {
  counts: ClueCountMap;
}

export interface MetaInstitution {
  id: string;
  name: string;
  shortName: string;
  district: string;
}

export interface MetaCaregiver {
  id: string;
  name: string;
  institutionId: string;
  title: string;
}

export interface MetaServiceItem {
  id: ServiceId;
  name: string;
  category: string;
  shortName: string;
}

export interface MetaResponse {
  dataCutoff: string;
  today: string;
  institutions: MetaInstitution[];
  caregivers: MetaCaregiver[];
  serviceItems: MetaServiceItem[];
  defaultClipId: string;
}
