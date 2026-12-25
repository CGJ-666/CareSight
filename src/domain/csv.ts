import {
  CAREGIVER_MAP,
  CLUE_TYPE_ORDER,
  COMPLIANCE_LABEL,
  ELDER_MAP,
  INSTITUTION_MAP,
  SERVICE_MAP,
} from './catalog';
import { effectiveStatusOf } from './compliance/engine';
import { countCluesByType } from './ledger';
import type { EffectiveFinding, ServiceClip } from './types';

export const CSV_HEADERS = [
  '序号',
  '机构',
  '护理员',
  '老人',
  '服务项目',
  '服务开始时间',
  '实际服务时长(分钟)',
  '当前达标状态',
  '未排除疑点数',
  '未服务',
  '服务时长不足',
  '动作缺失',
  '疑似摆拍',
  '核查/整改汇总',
] as const;

export function escapeCsvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function serializeCsv(headers: readonly string[], rows: Array<Array<string | number>>): string {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

function summarizeDisposition(clipFindings: EffectiveFinding[]): string {
  if (clipFindings.length === 0) return '无有效疑点';
  const active = clipFindings.filter((item) => item.review !== 'dismissed');
  const dismissed = clipFindings.length - active.length;
  const pendingReview = active.filter((item) => item.review === 'pending').length;
  const rect = active.filter((item) => item.review === 'confirmed');
  const pendingRect = rect.filter((item) => item.rectification === 'pending').length;
  const inProgress = rect.filter((item) => item.rectification === 'in_progress').length;
  const closed = rect.filter((item) => item.rectification === 'closed').length;
  const parts: string[] = [];
  if (pendingReview > 0) parts.push(`待核查 ${pendingReview}`);
  if (pendingRect > 0) parts.push(`待整改 ${pendingRect}`);
  if (inProgress > 0) parts.push(`整改中 ${inProgress}`);
  if (closed > 0) parts.push(`已销号 ${closed}`);
  if (dismissed > 0) parts.push(`已排除 ${dismissed}`);
  return parts.length > 0 ? parts.join('；') : '无有效疑点';
}

export function buildDetailRows(
  periodClips: ServiceClip[],
  effectiveFindings: EffectiveFinding[],
): Array<Array<string | number>> {
  const sorted = [...periodClips].sort((a, b) => a.serviceStart.localeCompare(b.serviceStart));
  return sorted.map((clip, index) => {
    const allClipFindings = effectiveFindings.filter((finding) => finding.clipId === clip.id);
    const activeClipFindings = allClipFindings.filter((finding) => finding.review !== 'dismissed');
    const counts = countCluesByType(activeClipFindings);
    return [
      index + 1,
      INSTITUTION_MAP[clip.institutionId]?.name ?? clip.institutionId,
      CAREGIVER_MAP[clip.caregiverId]?.name ?? clip.caregiverId,
      ELDER_MAP[clip.elderId]?.name ?? clip.elderId,
      SERVICE_MAP[clip.serviceId]?.name ?? clip.serviceId,
      clip.serviceStart,
      clip.actualMinutes.toFixed(1),
      COMPLIANCE_LABEL[effectiveStatusOf(clip.id, effectiveFindings)],
      activeClipFindings.length,
      ...CLUE_TYPE_ORDER.map((type) => counts[type]),
      summarizeDisposition(allClipFindings),
    ];
  });
}

export function buildDetailCsv(periodClips: ServiceClip[], effectiveFindings: EffectiveFinding[]): string {
  return serializeCsv(CSV_HEADERS, buildDetailRows(periodClips, effectiveFindings));
}

export function buildDetailFilename(from: string, to: string): string {
  return `长护智眼_服务明细清单_${from}_${to}.csv`;
}

export function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 500);
}
