import type {
  ClueType,
  ComplianceStatus,
  RectifyStatus,
  ReviewStatus,
} from './types';

export const CLUE_TYPE_LABEL: Record<ClueType, string> = {
  no_service: '未服务',
  short_duration: '服务时长不足',
  missing_action: '动作缺失',
  suspected_posing: '疑似摆拍',
};

export const CLUE_TYPE_ORDER: ClueType[] = [
  'no_service',
  'short_duration',
  'missing_action',
  'suspected_posing',
];

export const CLUE_TYPE_SHORT: Record<ClueType, string> = {
  no_service: '未服务',
  short_duration: '时长不足',
  missing_action: '动作缺失',
  suspected_posing: '疑似摆拍',
};

export const COMPLIANCE_LABEL: Record<ComplianceStatus, string> = {
  compliant: '合规',
  suspect: '存疑',
  violation: '不合规',
};

export const REVIEW_LABEL: Record<ReviewStatus, string> = {
  pending: '待核查',
  confirmed: '已确认',
  dismissed: '已排除',
};

export const RECTIFY_LABEL: Record<RectifyStatus, string> = {
  pending: '待整改',
  in_progress: '整改中',
  closed: '已整改',
};

export const DISPOSITION_ACTION_LABEL: Record<string, string> = {
  confirm: '确认疑点',
  dismiss: '排除疑点',
  start_rectify: '开始整改',
  close_rectify: '完成整改',
};
