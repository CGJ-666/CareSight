import type {
  Caregiver,
  ClueType,
  ComplianceStatus,
  Elder,
  Institution,
  RectifyStatus,
  ReviewStatus,
  ServiceItem,
} from './types';

export const INSTITUTIONS: Institution[] = [
  { id: 'inst-qinghe', name: '青禾社区长者照护中心', shortName: '青禾照护', district: '青禾区' },
  { id: 'inst-songlan', name: '松岚护理院', shortName: '松岚护理', district: '松岚区' },
  { id: 'inst-anhe', name: '安和居家养老服务中心', shortName: '安和养老', district: '安和区' },
  { id: 'inst-minghu', name: '明湖康养护理站', shortName: '明湖康养', district: '明湖区' },
  { id: 'inst-qixia', name: '栖霞街道养老服务中心', shortName: '栖霞养老', district: '栖霞区' },
  { id: 'inst-yunqi', name: '云栖颐养院', shortName: '云栖颐养', district: '云栖区' },
];

const CAREGIVER_NAMES: string[][] = [
  ['王秀兰', '陈美玲', '张建军'],
  ['李桂芳', '刘春梅', '赵海燕'],
  ['孙玉梅', '周晓兰', '吴春华'],
  ['郑秋月', '何丽娟', '冯玉珍'],
  ['蒋红梅', '沈芳', '韩梅'],
  ['杨静', '朱慧', '秦芳'],
];

const CAREGIVER_TITLES = ['养老护理员', '养老护理员', '高级护理员'];

export const CAREGIVERS: Caregiver[] = INSTITUTIONS.flatMap((institution, instIndex) =>
  CAREGIVER_NAMES[instIndex].map((name, index) => ({
    id: `cg-${String(instIndex + 1).padStart(2, '0')}${index + 1}`,
    name,
    institutionId: institution.id,
    title: CAREGIVER_TITLES[index],
  })),
);

const ELDER_NAMES: string[][] = [
  ['周桂英', '徐福生', '高玉珍', '马德顺'],
  ['李阿宝', '顾秀珍', '汤志明', '戴凤英'],
  ['钱月华', '许长根', '姚淑芬', '陆金海'],
  ['丁小妹', '曹永安', '严秀兰', '范德明'],
  ['黄招娣', '金志远', '陶玉琴', '谢荣华'],
  ['彭秀云', '罗文斌', '宋桂芳', '董国梁'],
];

const CARE_LEVELS = ['重度失能', '中度失能', '轻度失能', '重度失能'];

export const ELDERS: Elder[] = INSTITUTIONS.flatMap((institution, instIndex) =>
  ELDER_NAMES[instIndex].map((name, index) => ({
    id: `el-${String(instIndex + 1).padStart(2, '0')}${index + 1}`,
    name,
    institutionId: institution.id,
    careLevel: CARE_LEVELS[index],
    gender: index % 2 === 0 ? '女' : '男',
    age: 74 + ((instIndex * 3 + index * 2) % 12),
  })),
);

export const SERVICE_ITEMS: ServiceItem[] = [
  { id: 'feeding', name: '协助进食/水', shortName: '进食照护', category: '生活照料' },
  { id: 'bath', name: '温水擦浴', shortName: '温水擦浴', category: '清洁照护' },
  { id: 'turn_percussion', name: '协助翻身叩背排痰', shortName: '翻身叩背', category: '专项护理' },
  { id: 'toilet', name: '协助如厕', shortName: '如厕照护', category: '生活照料' },
  { id: 'walker', name: '助行器行走训练', shortName: '助行训练', category: '康复训练' },
  { id: 'oral', name: '口腔清洁', shortName: '口腔清洁', category: '清洁照护' },
];

export const SERVICE_MAP: Record<ServiceItem['id'], ServiceItem> = Object.fromEntries(
  SERVICE_ITEMS.map((item) => [item.id, item]),
) as Record<ServiceItem['id'], ServiceItem>;

export const INSTITUTION_MAP: Record<string, Institution> = Object.fromEntries(
  INSTITUTIONS.map((item) => [item.id, item]),
);

export const CAREGIVER_MAP: Record<string, Caregiver> = Object.fromEntries(
  CAREGIVERS.map((item) => [item.id, item]),
);

export const ELDER_MAP: Record<string, Elder> = Object.fromEntries(
  ELDERS.map((item) => [item.id, item]),
);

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
  closed: '已销号',
};

export const SEVERITY_LABEL = {
  high: '高风险',
  medium: '中风险',
} as const;
