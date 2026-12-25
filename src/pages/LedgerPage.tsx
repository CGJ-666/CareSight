import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  BadgeCheck,
  CalendarRange,
  Clapperboard,
  ClipboardCheck,
  Download,
  FileText,
  Printer,
  ShieldAlert,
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
import { TrendChart } from '@/components/charts/TrendChart';
import { DonutChart } from '@/components/charts/DonutChart';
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
  const hasClips = metrics.clipCount > 0;

  return (
    <>
      <PageHeader
        eyebrow="监管台账 · 周期统计与归档"
        title="监管台账"
        description="按周期汇总机构服务量、有效达标率、疑点分布与整改销号情况，形成可追溯、可导出的监管台账与报表。"
        meta={
          <>
            <span className="meta-chip">统计周期 {period.label}</span>
            <span className="meta-chip">{period.rangeLabel}</span>
            <span className="meta-chip meta-chip--soft">周期内 {metrics.clipCount} 条服务片段</span>
          </>
        }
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
            ) : (
              <span className="period-bar__custom-hint">选择起止日期后点击“应用周期”，日期范围包含首尾两天</span>
            )}
          </div>
        ) : null}
      </section>

      <section className="kpi-grid" aria-label="周期核心指标">
        <article className="kpi-card kpi-card--teal">
          <div className="kpi-card__head">
            <span className="kpi-card__label">服务量</span>
            <span className="kpi-card__icon" aria-hidden="true"><Clapperboard size={19} /></span>
          </div>
          <div className="kpi-card__value">
            {formatCount(metrics.clipCount)}
            <small>条</small>
          </div>
          <div className="kpi-card__note">
            合规 {metrics.compliantCount} 条 · 存疑 {metrics.suspectCount} 条 · 不合规 {metrics.violationCount} 条
          </div>
          <div className="kpi-card__rule" aria-hidden="true" />
        </article>

        <article className="kpi-card kpi-card--green">
          <div className="kpi-card__head">
            <span className="kpi-card__label">有效合规率</span>
            <span className="kpi-card__icon" aria-hidden="true"><BadgeCheck size={19} /></span>
          </div>
          <div className="kpi-card__value">{formatPercent(metrics.complianceRate)}</div>
          <div className="kpi-card__note">
            {hasClips ? '以当前未排除线索判定 · 已排除线索不计入' : '周期内无服务片段，暂不计算'}
          </div>
          <div className="kpi-card__rule" aria-hidden="true" />
        </article>

        <article className="kpi-card kpi-card--amber">
          <div className="kpi-card__head">
            <span className="kpi-card__label">未排除疑点数</span>
            <span className="kpi-card__icon" aria-hidden="true"><ShieldAlert size={19} /></span>
          </div>
          <div className="kpi-card__value">
            {formatCount(metrics.activeClueCount)}
            <small>条</small>
          </div>
          <div className="kpi-card__note">
            待核查 {metrics.pendingReview} 条 · 已确认需整改 {metrics.rectificationTotal} 条
          </div>
          <div className="kpi-card__rule" aria-hidden="true" />
        </article>

        <article className="kpi-card kpi-card--slate">
          <div className="kpi-card__head">
            <span className="kpi-card__label">整改销号率</span>
            <span className="kpi-card__icon" aria-hidden="true"><ClipboardCheck size={19} /></span>
          </div>
          <div className="kpi-card__value">{formatPercent(metrics.rectifyRate)}</div>
          <div className="kpi-card__note">
            {metrics.rectificationTotal > 0
              ? `待整改 ${metrics.rectification.pending} · 整改中 ${metrics.rectification.in_progress} · 已销号 ${metrics.rectification.closed}`
              : '本周期暂无已确认需整改事项'}
          </div>
          <div className="kpi-card__rule" aria-hidden="true" />
        </article>
      </section>

      <div className="overview-analytics">
        <section className="card chart-card">
          <div className="card-head">
            <div>
              <h2 className="card-title">服务量与合规趋势</h2>
              <p className="card-subtitle">{period.label}内按 7 个时间段聚合，条形为服务片段数，折线为当前有效达标率。</p>
            </div>
            <span className="card-head__tag">{period.rangeLabel}</span>
          </div>
          <TrendChart data={snapshot.trend} />
        </section>

        <section className="card chart-card">
          <div className="card-head">
            <div>
              <h2 className="card-title">疑点类型分布</h2>
              <p className="card-subtitle">统计周期内未排除的有效疑点构成，已排除线索不参与分布。</p>
            </div>
            <span className="card-head__tag card-head__tag--amber">有效 {metrics.activeClueCount} 条</span>
          </div>
          <DonutChart items={snapshot.distribution} emptyLabel={`${period.label}暂无有效疑点`} />
        </section>
      </div>

      <section className="card ledger-card">
        <div className="card-head">
          <div>
            <h2 className="card-title">机构监管台账</h2>
            <p className="card-subtitle">
              {period.label}（{period.rangeLabel}）· 仅列出周期内有服务片段的机构 · 点击“查看明细”按当前周期核对片段与线索。
            </p>
          </div>
          <span className="card-head__tag">{snapshot.rows.length} 家机构</span>
        </div>

        {snapshot.rows.length === 0 ? (
          <EmptyState
            icon={<CalendarRange size={26} />}
            title="该周期内暂无服务片段"
            description="当前统计周期没有纳入监管的服务记录，台账指标显示为空。可切换近 30 天或调整自定义日期范围。"
            action={
              <Button variant="primary" onClick={() => handlePresetClick('30d')}>
                切换为近 30 天
              </Button>
            }
          />
        ) : (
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
                  <th>服务量</th>
                  <th>合规数</th>
                  <th>合规率</th>
                  <th>未服务</th>
                  <th>时长不足</th>
                  <th>动作缺失</th>
                  <th>疑似摆拍</th>
                  <th>待核查</th>
                  <th>待整改</th>
                  <th>整改中</th>
                  <th>已销号</th>
                  <th>销号率</th>
                  <th>整改状态</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.rows.map((row) => (
                  <tr key={row.institutionId}>
                    <td className="ledger-col-inst">
                      <div className="cell-primary">{row.institutionName}</div>
                      <div className="cell-sub">{row.district} · 周期内纳入监管</div>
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
        )}
      </section>

      <div className="ledger-footnote">
        <span>口径：有效疑点 = 尚未排除的线索；确认与销号保留事实认定；合规率、销号率分母为 0 时显示“—”。</span>
        <span>监管报表可打印或另存为 PDF；明细清单导出为带 BOM 的 UTF-8 CSV。</span>
      </div>

      <Drawer
        open={Boolean(selectedRow)}
        onClose={() => setSelectedInstitutionId(null)}
        eyebrow={`机构明细 · ${period.label}`}
        title={selectedRow?.institutionName ?? ''}
        description={selectedRow ? `${period.rangeLabel} · 服务片段 ${selectedRow.clipCount} 条 · 当前整改状态：${selectedRow.rectifyLabel}` : undefined}
        width={520}
      >
        {selectedRow ? (
          <div className="inst-drawer">
            <div className="inst-drawer__stats">
              <div><span>服务量</span><strong>{selectedRow.clipCount}</strong></div>
              <div><span>有效合规率</span><strong>{formatPercent(selectedRow.complianceRate)}</strong></div>
              <div><span>有效疑点</span><strong>{selectedRow.activeClueCount}</strong></div>
              <div><span>整改销号率</span><strong>{formatPercent(selectedRow.rectifyRate)}</strong></div>
            </div>

            <div className="inst-drawer__summary">
              <Badge tone={RECTIFY_TONE[selectedRow.rectifyKey]} withDot>
                {selectedRow.rectifyLabel}
              </Badge>
              <span>待核查 {selectedRow.pendingReview}</span>
              <span>待整改 {selectedRow.rectification.pending}</span>
              <span>整改中 {selectedRow.rectification.in_progress}</span>
              <span>已销号 {selectedRow.rectification.closed}</span>
            </div>

            <div className="side-section-head">
              <div>
                <h3>周期内服务片段</h3>
                <p>按服务时间倒序，可定位回放或跳转到该片段对应线索</p>
              </div>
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
                        <span className="inst-clip__id mono">{clip.id}</span>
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
                          to={`/clues?keyword=${encodeURIComponent(clip.id)}`}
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
            <span className="report-modal-foot__note">点击“打印 / 另存为 PDF”，在打印对话框中选择“另存为 PDF”即可归档。</span>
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
