import { describe, expect, it } from 'vitest';
import {
  applyDispositions,
  detectFindings,
} from '@/domain/compliance/engine';
import {
  buildInitialDispositions,
  SEED_CLIPS,
} from '@/domain/seed';
import {
  buildDetailCsv,
  buildDetailFilename,
  buildDetailRows,
  CSV_HEADERS,
  escapeCsvCell,
  serializeCsv,
} from '@/domain/csv';
import {
  buildInstitutionRows,
  buildLedgerSnapshot,
  comparePeriodMetrics,
  computeMetrics,
  countCluesByType,
  recentPendingClues,
} from '@/domain/ledger';
import { filterClipsByPeriod, resolvePeriod } from '@/domain/query';
import { createReportSnapshot } from '@/domain/report';
import type { DispositionMap, EffectiveFinding } from '@/domain/types';

const findings = detectFindings(SEED_CLIPS);
const dispositions: DispositionMap = buildInitialDispositions(findings, SEED_CLIPS);
const effective: EffectiveFinding[] = applyDispositions(findings, dispositions);
const defaultPeriod = resolvePeriod({ preset: '30d', from: '', to: '' });
const snapshot = buildLedgerSnapshot(SEED_CLIPS, effective, defaultPeriod);

describe('监管台账口径对账', () => {
  it('机构服务量、合规数、有效疑点、分布与整改状态逐项对账', () => {
    const { metrics, rows, distribution } = snapshot;
    expect(metrics.clipCount).toBe(36);
    expect(rows.reduce((sum, row) => sum + row.clipCount, 0)).toBe(metrics.clipCount);
    expect(rows.reduce((sum, row) => sum + row.compliantCount, 0)).toBe(metrics.compliantCount);
    expect(metrics.compliantCount + metrics.suspectCount + metrics.violationCount).toBe(metrics.clipCount);
    expect(rows.reduce((sum, row) => sum + row.activeClueCount, 0)).toBe(metrics.activeClueCount);
    expect(distribution.reduce((sum, item) => sum + item.count, 0)).toBe(metrics.activeClueCount);
    expect(metrics.pendingReview + metrics.confirmedCount).toBe(metrics.activeClueCount);

    const rect = metrics.rectification;
    expect(rect.pending + rect.in_progress + rect.closed).toBe(metrics.rectificationTotal);
    expect(metrics.rectificationTotal).toBe(metrics.confirmedCount);
    expect(rows.reduce((sum, row) => sum + row.rectificationTotal, 0)).toBe(metrics.rectificationTotal);
    expect(metrics.complianceRate).toBeCloseTo(metrics.compliantCount / metrics.clipCount, 8);
    expect(metrics.rectifyRate).toBeCloseTo(rect.closed / metrics.rectificationTotal, 8);
  });

  it('机构行按台账顺序列出，周期内无服务的机构不出现，整改状态由数据推导', () => {
    expect(snapshot.rows).toHaveLength(6);
    for (const row of snapshot.rows) {
      expect(row.clipCount).toBeGreaterThan(0);
      expect(['review', 'pending', 'in_progress', 'closed', 'none']).toContain(row.rectifyKey);
    }
    const all = new Set(snapshot.rows.map((row) => row.rectifyKey));
    expect(all.size).toBeGreaterThan(1);
  });

  it('趋势按 7 个时间段聚合，每个点时段连续且片段数之和等于总量', () => {
    expect(snapshot.trend).toHaveLength(7);
    expect(snapshot.trend.reduce((sum, point) => sum + point.clipCount, 0)).toBe(snapshot.metrics.clipCount);
    for (let i = 0; i < snapshot.trend.length; i += 1) {
      const point = snapshot.trend[i];
      expect(point.from <= point.to).toBe(true);
      if (i > 0) expect(point.from > snapshot.trend[i - 1].to).toBe(true);
      if (point.clipCount === 0) expect(point.complianceRate).toBeNull();
    }
    expect(snapshot.trend[0].from).toBe(defaultPeriod.from);
    expect(snapshot.trend[snapshot.trend.length - 1].to).toBe(defaultPeriod.to);
  });

  it('零数据周期不产生 NaN/Infinity，空态指标为 0 或 null', () => {
    const emptyPeriod = resolvePeriod({ preset: 'custom', from: '2020-01-01', to: '2020-01-02' });
    const empty = buildLedgerSnapshot(SEED_CLIPS, effective, emptyPeriod);
    expect(empty.metrics.clipCount).toBe(0);
    expect(empty.metrics.complianceRate).toBeNull();
    expect(empty.metrics.rectifyRate).toBeNull();
    expect(empty.metrics.activeClueCount).toBe(0);
    expect(empty.rows).toEqual([]);
    expect(empty.trend).toHaveLength(2);
    expect(empty.trend.every((point) => point.complianceRate === null)).toBe(true);
    expect(JSON.stringify(empty)).not.toContain('NaN');
    expect(JSON.stringify(empty)).not.toContain('Infinity');

    const report = createReportSnapshot(empty, '2026-12-25 18:05');
    expect(report.conclusions).toHaveLength(1);
    expect(report.conclusions[0]).toContain('未检索到服务片段');
  });

  it('近 7 天与本周周期的服务量准确', () => {
    const week = resolvePeriod({ preset: 'week', from: '', to: '' });
    expect(buildLedgerSnapshot(SEED_CLIPS, effective, week).metrics.clipCount).toBe(12);
    const recent = resolvePeriod({ preset: '7d', from: '', to: '' });
    expect(buildLedgerSnapshot(SEED_CLIPS, effective, recent).metrics.clipCount).toBe(14);
  });

  it('排除待核查线索后，该片段恢复合规并减少有效疑点', () => {
    const target = effective.find((finding) => finding.review === 'pending');
    expect(target).toBeDefined();
    const clip = SEED_CLIPS.find((item) => item.id === target!.clipId)!;
    const before = computeMetrics([clip], effective);
    expect(before.activeClueCount).toBe(1);
    const nextMap: DispositionMap = {
      ...dispositions,
      [target!.id]: { review: 'dismissed', updatedAt: '2026-12-25 18:30' },
    };
    const effectiveAfter = applyDispositions(findings, nextMap);
    const after = computeMetrics([clip], effectiveAfter);
    expect(after.activeClueCount).toBe(0);
    expect(after.compliantCount).toBe(1);
    expect(after.complianceRate).toBe(1);
    expect(after.clueCounts).toEqual({ no_service: 0, short_duration: 0, missing_action: 0, suspected_posing: 0 });
  });

  it('疑点类型统计只排除已排除线索，最近待核查线索按服务时间倒序', () => {
    const counts = countCluesByType(effective);
    expect(counts).toEqual(snapshot.metrics.clueCounts);
    const recent = recentPendingClues(effective, SEED_CLIPS, 5);
    expect(recent).toHaveLength(5);
    expect(recent.every((item) => item.review === 'pending')).toBe(true);
    const starts = recent.map((item) => SEED_CLIPS.find((clip) => clip.id === item.clipId)!.serviceStart);
    expect(starts).toEqual([...starts].sort().reverse());
  });

  it('监管报表快照指标与台账一致并生成数据结论', () => {
    const report = createReportSnapshot(snapshot, '2026-12-25 18:05');
    expect(report.title).toBe('长期护理保险服务过程监管报表');
    expect(report.metrics).toEqual(snapshot.metrics);
    expect(report.rows).toEqual(snapshot.rows);
    expect(report.period.rangeLabel).toBe('2026-11-26 至 2026-12-25');
    expect(report.conclusions.length).toBeGreaterThanOrEqual(3);
    expect(report.conclusions[0]).toContain('36 条');
  });

  it('机构聚合函数对过滤后的片段子集保持一致', () => {
    const subset = filterClipsByPeriod(SEED_CLIPS, '2026-12-21', '2026-12-25');
    const rows = buildInstitutionRows(subset, effective);
    const metrics = computeMetrics(subset, effective);
    expect(rows.reduce((sum, row) => sum + row.clipCount, 0)).toBe(metrics.clipCount);
    expect(rows.every((row) => row.clipCount > 0)).toBe(true);
  });

  it('环比按等长且紧邻的上一周期计算，口径与台账一致', () => {
    const comparison = comparePeriodMetrics(SEED_CLIPS, effective, '2026-12-19', '2026-12-25');
    expect(comparison.previousFrom).toBe('2026-12-12');
    expect(comparison.previousTo).toBe('2026-12-18');
    expect(comparison.current.clipCount).toBe(14);
    const previousPeriod = resolvePeriod({
      preset: 'custom',
      from: comparison.previousFrom,
      to: comparison.previousTo,
    });
    expect(comparison.previous).toEqual(buildLedgerSnapshot(SEED_CLIPS, effective, previousPeriod).metrics);
    expect(comparison.previous.clipCount).toBeGreaterThan(0);
  });
});

describe('明细清单 CSV 导出', () => {
  const periodClips = filterClipsByPeriod(SEED_CLIPS, defaultPeriod.from, defaultPeriod.to);

  it('表头字段与列数固定，行数与周期片段一致', () => {
    const rows = buildDetailRows(periodClips, effective);
    expect(rows).toHaveLength(periodClips.length);
    expect(CSV_HEADERS).toHaveLength(14);
    for (const row of rows) {
      expect(row).toHaveLength(CSV_HEADERS.length);
      expect(Number(row[0])).toBeGreaterThan(0);
      expect(typeof row[7]).toBe('string');
    }
  });

  it('包含 BOM、CRLF，并正确转义逗号、引号与换行', () => {
    const csv = buildDetailCsv(periodClips, effective);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('\r\n');
    expect(csv.split('\r\n')[0]).toBe(`\uFEFF${CSV_HEADERS.join(',')}`);
    expect(escapeCsvCell('a,b')).toBe('"a,b"');
    expect(escapeCsvCell('a"b')).toBe('"a""b"');
    expect(escapeCsvCell('a\nb')).toBe('"a\nb"');
    expect(escapeCsvCell(12)).toBe('12');
    const custom = serializeCsv(['列一', '列二'], [['带,逗号', '带"引号']]);
    expect(custom).toBe('\uFEFF列一,列二\r\n"带,逗号","带""引号"\r\n');
  });

  it('行内容与片段、当前达标状态和疑点数量一致', () => {
    const rows = buildDetailRows(periodClips, effective);
    const row = rows.find((item) => item[0] === 1)!;
    const csv = buildDetailCsv(periodClips, effective);
    expect(csv).toContain(String(row[1]));
    expect(csv).toContain(String(row[5]));
    const noServiceRow = rows.find((item) => Number(item[9]) > 0);
    expect(noServiceRow).toBeDefined();
    expect(noServiceRow![7]).toBe('不合规');
    expect(noServiceRow![13]).toContain('待核查');

    const dismissedOrClosed = rows.some((item) => String(item[13]).includes('已整改'));
    expect(dismissedOrClosed).toBe(true);
  });

  it('导出文件名包含周期起止日期', () => {
    expect(buildDetailFilename('2026-11-26', '2026-12-25')).toBe(
      '长护智眼_服务明细清单_2026-11-26_2026-12-25.csv',
    );
  });
});
