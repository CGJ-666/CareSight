import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  CalendarRange,
  Download,
  FileText,
  Printer,
} from 'lucide-react';
import {
  CAREGIVER_MAP,
  ELDER_MAP,
  SERVICE_MAP,
} from '@/domain/catalog';
import { effectiveStatusOf } from '@/domain/compliance/engine';
import {
  buildDetailCsv,
  buildDetailFilename,
  downloadTextFile,
} from '@/domain/csv';
import {
  formatCount,
  formatMinutes,
  formatPercent,
  isValidDateString,
} from '@/domain/format';
import {
  buildLedgerSnapshot,
  comparePeriodMetrics,
  type InstitutionRow,
  type RectifyLedgerKey,
} from '@/domain/ledger';
import {
  activeFindingsForClip,
  filterClipsByPeriod,
  locateClipHref,
  PERIOD_PRESET_LABEL,
  parsePeriodParams,
  periodToParams,
  resolvePeriod,
  type PeriodPreset,
  type PeriodSelection,
} from '@/domain/query';
import {
  createReportSnapshot,
  type ReportSnapshot,
} from '@/domain/report';
import { useRegulation } from '@/state/RegulationStore';
import { PageHeader } from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Drawer';
import { Modal } from '@/components/ui/Modal';
import { EmptyState } from '@/components/ui/EmptyState';
import {
  Badge,
  ClueTypeBadge,
  ComplianceBadge,
  type BadgeTone,
} from '@/components/ui/StatusBadge';
import { MetricDelta } from '@/components/ui/MetricDelta';
import { Pagination, useListPagination } from '@/components/ui/Pagination';
import { ReportSheet } from '@/components/report/ReportSheet';

const PERIOD_ORDER: PeriodPreset[] = ['7d', '30d', 'month', 'week', 'custom'];

const RECTIFY_TONE: Record<RectifyLedgerKey, BadgeTone> = {
  review: 'warning',
  pending: 'warning',
  in_progress: 'info',
  closed: 'success',
  none: 'muted',
};

function nowStamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export default function LedgerPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { clips, effectiveFindings } = useRegulation();

  const [selection, setSelection] = useState<PeriodSelection>(() => {
    const parsed = parsePeriodParams(searchParams);
    return { preset: parsed.preset, from: parsed.from, to: parsed.to };
  });
  const period = useMemo(() => resolvePeriod(selection), [selection]);
  const [customMode, setCustomMode] = useState(false);
  const [customFrom, setCustomFrom] = useState(period.from);
  const [customTo, setCustomTo] = useState(period.to);
  const [customError, setCustomError] = useState<string | null>(null);
  const [selectedInstitutionId, setSelectedInstitutionId] = useState<string | null>(null);
  const [report, setReport] = useState<ReportSnapshot | null>(null);

  const showCustom = customMode || selection.preset === 'custom';

  const snapshot = useMemo(
    () => buildLedgerSnapshot(clips, effectiveFindings, period),
    [clips, effectiveFindings, period],
  );
  const comparison = useMemo(
    () => comparePeriodMetrics(clips, effectiveFindings, period.from, period.to),
    [clips, effectiveFindings, period.from, period.to],
  );
  const hasComparisonBaseline = comparison.previous.clipCount > 0;
  const {
    page,
    pageSize,
    setPage,
    setPageSize,
    pageItems,
  } = useListPagination(snapshot.rows, [period.from, period.to, period.preset]);
  const periodClips = useMemo(
    () => filterClipsByPeriod(clips, period.from, period.to),
    [clips, period.from, period.to],
  );
  const selectedRow: InstitutionRow | null = selectedInstitutionId
    ? snapshot.rows.find((row) => row.institutionId === selectedInstitutionId) ?? null
    : null;
  const institutionClips = useMemo(() => {
    if (!selectedRow) return [];
    return periodClips
      .filter((clip) => clip.institutionId === selectedRow.institutionId)
      .sort((a, b) => b.serviceStart.localeCompare(a.serviceStart));
  }, [periodClips, selectedRow]);

  useEffect(() => {
    if (!report) return;
    document.body.classList.add('has-report-modal');
    return () => document.body.classList.remove('has-report-modal');
  }, [report]);

  const applySelection = (next: PeriodSelection) => {
    setSelection(next);
    setSelectedInstitutionId(null);
    setSearchParams(periodToParams(next), { replace: true });
  };

  const handlePresetClick = (preset: PeriodPreset) => {
    setCustomError(null);
    if (preset === 'custom') {
      setCustomFrom(selection.preset === 'custom' ? selection.from : period.from);
      setCustomTo(selection.preset === 'custom' ? selection.to : period.to);
      setCustomMode(true);
      return;
    }
    setCustomMode(false);
    applySelection({ preset, from: '', to: '' });
  };

  const handleApplyCustom = () => {
    if (!isValidDateString(customFrom) || !isValidDateString(customTo)) {
      setCustomError('请选择完整且有效的起止日期');
      return;
    }
    if (customFrom > customTo) {
      setCustomError('开始日期不能晚于结束日期');
      return;
    }
    setCustomMode(false);
    setCustomError(null);
    applySelection({ preset: 'custom', from: customFrom, to: customTo });
  };

  const handleExportCsv = () => {
    const sorted = [...periodClips].sort((a, b) => a.serviceStart.localeCompare(b.serviceStart));
    const csv = buildDetailCsv(sorted, effectiveFindings);
    downloadTextFile(
      buildDetailFilename(period.from, period.to),
      csv,
      'text/csv;charset=utf-8',
    );
  };

  const handleOpenReport = () => {
    setReport(createReportSnapshot(snapshot, nowStamp()));
  };

  const metrics = snapshot.metrics;

  return (
    <>
      <PageHeader
        eyebrow="长护智眼"
        title="监管台账"
        actions={
          <div className="overview-actions">
            <Button variant="primary" icon={<FileText size={15} />} onClick={handleOpenReport}>
              导出监管报表
            </Button>
            <Button variant="secondary" icon={<Download size={15} />} onClick={handleExportCsv}>
              导出明细清单
            </Button>
          </div>
        }
      />

      <section className="card period-bar" aria-label="统计周期选择">
        <div className="period-bar__top">
          <div className="period-tabs" role="group" aria-label="统计周期预设与自定义">
            <span className="period-tabs__label">
              <CalendarRange size={15} aria-hidden="true" />
              统计周期
            </span>
            {PERIOD_ORDER.map((preset) => {
              const active = preset === 'custom' ? showCustom : !showCustom && selection.preset === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  className={`period-tab ${active ? 'is-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => handlePresetClick(preset)}
                >
                  {PERIOD_PRESET_LABEL[preset]}
                </button>
              );
            })}
          </div>
          <div className="period-bar__applied">
            <span>当前统计周期</span>
            <strong>{period.label}</strong>
            <em>{period.rangeLabel}</em>
          </div>
        </div>

        {showCustom ? (
          <div className="period-bar__custom">
            <label htmlFor="period-custom-from">开始日期</label>
            <input
              id="period-custom-from"
              className="input-control"
              type="date"
              value={customFrom}
              onChange={(event) => {
                setCustomFrom(event.target.value);
                setCustomError(null);
              }}
            />
            <span className="date-range__sep">至</span>
            <label htmlFor="period-custom-to">结束日期</label>
            <input
              id="period-custom-to"
              className="input-control"
              type="date"
              value={customTo}
              onChange={(event) => {
                setCustomTo(event.target.value);
                setCustomError(null);
              }}
            />
            <Button variant="primary" size="sm" onClick={handleApplyCustom}>
              应用周期
            </Button>
            {customError ? (
              <span className="field__error" role="alert">
                {customError}
              </span>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="card period-summary" aria-label="周期核心指标摘要">
        <div className="period-summary__item">
          <span className="period-summary__label">服务量</span>
          <div className="period-summary__value">
            {formatCount(metrics.clipCount)}
            <small>条</small>
          </div>
          <MetricDelta
            label="较上期"
            kind="count"
            current={comparison.current.clipCount}
            previous={comparison.previous.clipCount}
            positiveIsGood={null}
            hasBaseline={hasComparisonBaseline}
            title={`上一周期 ${comparison.previousFrom} 至 ${comparison.previousTo}`}
          />
        </div>

        <div className="period-summary__item">
          <span className="period-summary__label">有效合规率</span>
          <div className="period-summary__value">
            {formatPercent(metrics.complianceRate)}
          </div>
          <MetricDelta
            label="较上期"
            kind="rate"
            current={comparison.current.complianceRate}
            previous={comparison.previous.complianceRate}
            hasBaseline={hasComparisonBaseline}
            title={`上一周期 ${comparison.previousFrom} 至 ${comparison.previousTo}`}
          />
        </div>

        <div className="period-summary__item">
          <span className="period-summary__label">未排除疑点数</span>
          <div className="period-summary__value">
            {formatCount(metrics.activeClueCount)}
            <small>条</small>
          </div>
          <MetricDelta
            label="较上期"
            kind="count"
            current={comparison.current.activeClueCount}
            previous={comparison.previous.activeClueCount}
            positiveIsGood={false}
            hasBaseline={hasComparisonBaseline}
            title={`上一周期 ${comparison.previousFrom} 至 ${comparison.previousTo}`}
          />
        </div>

        <div className="period-summary__item">
          <span className="period-summary__label">整改完成率</span>
          <div className="period-summary__value">
            {formatPercent(metrics.rectifyRate)}
          </div>
          <MetricDelta
            label="较上期"
            kind="rate"
            current={comparison.current.rectifyRate}
            previous={comparison.previous.rectifyRate}
            hasBaseline={hasComparisonBaseline}
            title={`上一周期 ${comparison.previousFrom} 至 ${comparison.previousTo}`}
          />
        </div>
      </section>

      <section className="card ledger-card">
        <div className="card-head">
          <h2 className="card-title">机构监管台账</h2>
          <span className="card-head__tag">{snapshot.rows.length} 家机构</span>
        </div>

        {snapshot.rows.length === 0 ? (
          <EmptyState
            icon={<CalendarRange size={26} />}
            title="该周期内暂无服务片段"
            action={
              <Button variant="primary" onClick={() => handlePresetClick('30d')}>
                切换为近 30 天
              </Button>
            }
          />
        ) : (
          <>
            <div className="table-wrap ledger-table-wrap">
              <table className="data-table ledger-table">
                <thead>
                  <tr>
                    <th rowSpan={2} className="ledger-col-inst">机构</th>
                    <th colSpan={3} className="group-head">服务量与达标</th>
                    <th colSpan={4} className="group-head">有效疑点分布</th>
                    <th colSpan={6} className="group-head">核查与整改</th>
                    <th rowSpan={2} className="actions-col">操作</th>
                  </tr>
                  <tr>
                    <th className="num">服务量</th>
                    <th className="num">合规数</th>
                    <th className="num">合规率</th>
                    <th className="num">未服务</th>
                    <th className="num">时长不足</th>
                    <th className="num">动作缺失</th>
                    <th className="num">疑似摆拍</th>
                    <th className="num">待核查</th>
                    <th className="num">待整改</th>
                    <th className="num">整改中</th>
                    <th className="num">已整改</th>
                    <th className="num">整改率</th>
                    <th>整改状态</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                  <tr key={row.institutionId}>
                    <td className="ledger-col-inst">
                      <div className="cell-primary">{row.institutionName}</div>
                      <div className="cell-sub">{row.district}</div>
                    </td>
                    <td className="num strong">{row.clipCount}</td>
                    <td className="num">{row.compliantCount}</td>
                    <td className="num strong">{formatPercent(row.complianceRate)}</td>
                    <td className={row.clueCounts.no_service === 0 ? 'num zero' : 'num'}>{row.clueCounts.no_service}</td>
                    <td className={row.clueCounts.short_duration === 0 ? 'num zero' : 'num'}>{row.clueCounts.short_duration}</td>
                    <td className={row.clueCounts.missing_action === 0 ? 'num zero' : 'num'}>{row.clueCounts.missing_action}</td>
                    <td className={row.clueCounts.suspected_posing === 0 ? 'num zero' : 'num'}>{row.clueCounts.suspected_posing}</td>
                    <td className={row.pendingReview === 0 ? 'num zero' : 'num'}>{row.pendingReview}</td>
                    <td className={row.rectification.pending === 0 ? 'num zero' : 'num'}>{row.rectification.pending}</td>
                    <td className={row.rectification.in_progress === 0 ? 'num zero' : 'num'}>{row.rectification.in_progress}</td>
                    <td className={row.rectification.closed === 0 ? 'num zero' : 'num'}>{row.rectification.closed}</td>
                    <td className="num">{formatPercent(row.rectifyRate)}</td>
                    <td>
                      <Badge tone={RECTIFY_TONE[row.rectifyKey]} withDot>
                        {row.rectifyLabel}
                      </Badge>
                    </td>
                    <td className="actions-col">
                      <Button variant="subtle" size="sm" onClick={() => setSelectedInstitutionId(row.institutionId)}>
                        查看明细
                      </Button>
                    </td>
                  </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              total={snapshot.rows.length}
              page={page}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              itemLabel="家机构"
            />
          </>
        )}
      </section>

      <Drawer
        open={Boolean(selectedRow)}
        onClose={() => setSelectedInstitutionId(null)}
        eyebrow={`机构明细 · ${period.label}`}
        title={selectedRow?.institutionName ?? ''}
        width={520}
      >
        {selectedRow ? (
          <div className="inst-drawer">
            <div className="inst-drawer__stats">
              <div><span>服务量</span><strong>{selectedRow.clipCount}</strong></div>
              <div><span>有效合规率</span><strong>{formatPercent(selectedRow.complianceRate)}</strong></div>
              <div><span>有效疑点</span><strong>{selectedRow.activeClueCount}</strong></div>
              <div><span>整改完成率</span><strong>{formatPercent(selectedRow.rectifyRate)}</strong></div>
            </div>

            <div className="inst-drawer__summary">
              <Badge tone={RECTIFY_TONE[selectedRow.rectifyKey]} withDot>
                {selectedRow.rectifyLabel}
              </Badge>
              <span>待核查 {selectedRow.pendingReview}</span>
              <span>待整改 {selectedRow.rectification.pending}</span>
              <span>整改中 {selectedRow.rectification.in_progress}</span>
              <span>已整改 {selectedRow.rectification.closed}</span>
            </div>

            <div className="side-section-head">
              <h3>周期内服务片段</h3>
              <span className="side-section-head__count">{institutionClips.length} 条</span>
            </div>

            <ul className="inst-clip-list">
              {institutionClips.map((clip) => {
                const status = effectiveStatusOf(clip.id, effectiveFindings);
                const activeClues = activeFindingsForClip(clip.id, effectiveFindings);
                const hasAnyClue = effectiveFindings.some((finding) => finding.clipId === clip.id);
                return (
                  <li key={clip.id} className="inst-clip">
                    <div className="inst-clip__head">
                      <div>
                        <strong>{SERVICE_MAP[clip.serviceId]?.name}</strong>
                      </div>
                      <ComplianceBadge status={status} />
                    </div>
                    <div className="inst-clip__meta">
                      服务对象 {ELDER_MAP[clip.elderId]?.name} · 护理员 {CAREGIVER_MAP[clip.caregiverId]?.name}
                    </div>
                    <div className="inst-clip__meta">
                      {clip.serviceStart} · 实际服务 {formatMinutes(clip.actualMinutes)} · 片段 {clip.clipDuration} 秒
                    </div>
                    {activeClues.length > 0 ? (
                      <div className="clue-tags">
                        {activeClues.map((finding) => (
                          <ClueTypeBadge key={finding.id} type={finding.type} />
                        ))}
                      </div>
                    ) : (
                      <div className="inst-clip__ok">当前无未排除疑点</div>
                    )}
                    <div className="inst-clip__actions">
                      <Link to={locateClipHref(clip.id, effectiveFindings)} className="btn btn--subtle btn--sm">
                        定位回放
                        <ArrowUpRight size={13} aria-hidden="true" />
                      </Link>
                      {hasAnyClue ? (
                        <Link
                          to={`/clues?clip=${encodeURIComponent(clip.id)}`}
                          className="text-link"
                          onClick={() => setSelectedInstitutionId(null)}
                        >
                          查看线索
                          <ArrowUpRight size={13} aria-hidden="true" />
                        </Link>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </Drawer>

      <Modal
        open={Boolean(report)}
        onClose={() => setReport(null)}
        eyebrow="监管台账 · A4 报表预览"
        title="监管报表预览"
        size="report"
        footer={
          <div className="report-modal-foot">
            <span className="report-modal-foot__note">打印时选择“另存为 PDF”即可归档。</span>
            <div className="report-modal-foot__actions">
              <Button variant="ghost" onClick={() => setReport(null)}>
                关闭
              </Button>
              <Button variant="primary" icon={<Printer size={15} />} onClick={() => window.print()}>
                打印 / 另存为 PDF
              </Button>
            </div>
          </div>
        }
      >
        {report ? <ReportSheet report={report} /> : null}
      </Modal>
    </>
  );
}
