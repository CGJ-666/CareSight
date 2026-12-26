import type { ComplianceStatus, RectifyStatus, ReviewStatus } from './types';

export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const base = new Date(Date.UTC(year, month - 1, day));
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function diffDays(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const a = Date.UTC(fy, fm - 1, fd);
  const b = Date.UTC(ty, tm - 1, td);
  return Math.round((b - a) / 86_400_000);
}

export function isValidDateString(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function formatShortDate(date: string): string {
  return date.slice(5);
}

export function formatDateDot(date: string): string {
  return date.replace(/-/g, '.');
}

export function formatRange(from: string, to: string): string {
  return `${from} 至 ${to}`;
}

export function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const minutes = Math.floor(clamped / 60);
  const seconds = Math.floor(clamped % 60);
  const tenths = Math.floor((clamped - Math.floor(clamped)) * 10);
  if (minutes > 0) return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return `${seconds}.${tenths}`.padStart(3, '0');
}

export function formatClockPrecise(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  const secInt = Math.min(59, Math.floor(seconds));
  const tenth = Math.min(9, Math.round((seconds - Math.floor(seconds)) * 10));
  return `${String(minutes).padStart(2, '0')}:${String(secInt).padStart(2, '0')}.${tenth}`;
}

/** 在 'YYYY-MM-DD HH:mm' 的服务开始时间上叠加片段内秒数，得到精确到秒的发生时间。 */
export function addSecondsToDateTime(base: string, seconds: number): string {
  const [date, time] = base.split(' ');
  const [hour, minute] = time.split(':').map(Number);
  const total = hour * 3600 + minute * 60 + Math.floor(Math.max(0, seconds));
  const h = Math.floor(total / 3600) % 24;
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date} ${pad(h)}:${pad(m)}:${pad(s)}`;
}

export function formatSeconds(seconds: number): string {
  return `${seconds.toFixed(1)} 秒`;
}

export function formatMinutes(minutes: number): string {
  return `${minutes.toFixed(1)} 分钟`;
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat('zh-CN').format(value);
}

export function formatPercent(ratio: number | null | undefined, digits = 1): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return '—';
  return `${(ratio * 100).toFixed(digits)}%`;
}

export function formatUpdatedAt(value: string | null | undefined): string {
  if (!value) return '—';
  return value;
}

export const REVIEW_TONE: Record<ReviewStatus, 'warning' | 'danger' | 'muted'> = {
  pending: 'warning',
  confirmed: 'danger',
  dismissed: 'muted',
};

export const RECTIFY_TONE: Record<RectifyStatus, 'warning' | 'info' | 'success'> = {
  pending: 'warning',
  in_progress: 'info',
  closed: 'success',
};

export const COMPLIANCE_TONE: Record<ComplianceStatus, 'success' | 'warning' | 'danger'> = {
  compliant: 'success',
  suspect: 'warning',
  violation: 'danger',
};
