import {
  CLUE_TYPE_ORDER,
  CLUE_TYPE_LABEL,
} from '@/domain/catalog';
import { formatCount, formatPercent } from '@/domain/format';
import type { ReportSnapshot } from '@/domain/report';
import { BrandMark } from '@/components/layout/AppShell';

export function ReportSheet({ report }: { report: ReportSnapshot }) {
  const { metrics, period, rows, distribution, conclusions } = report;
  const reportNo = `CHZY-${period.from.replace(/-/g, '')}-${period.to.replace(/-/g, '')}`;
  const distributionMap = new Map(distribution.map((item) => [item.type, item]));

  return (
    <article className="report-sheet" aria-label="长期护理保险服务过程监管报表预览">
      <header className="report-head">
        <div className="report-head__top">
          <div className="report-brand">
            <BrandMark size={34} />
            <div>
              <strong>长护智眼</strong>
              <span>长护险服务过程监管平台</span>
            </div>
          </div>
          <div className="report-head__meta">
            <span>报表编号 {reportNo}</span>
            <span>生成时间 {report.generatedAt}</span>
          </div>
        </div>
        <div className="report-head__title">
          <div className="report-head__eyebrow">长期护理保险 · 服务过程监管</div>
          <h1>{report.title}</h1>
          <p>
            统计周期：{period.label}（{period.rangeLabel}）
          </p>
        </div>
      </header>

      <section className="report-kpis" aria-label="核心指标">
        <div>
          <span>服务片段数</span>
          <strong>{formatCount(metrics.clipCount)}<small>条</small></strong>
          <em>纳入监管机构 {rows.length} 家</em>
        </div>
        <div>
          <span>有效合规率</span>
          <strong>{formatPercent(metrics.complianceRate)}</strong>
          <em>合规 {metrics.compliantCount} · 存疑 {metrics.suspectCount} · 不合规 {metrics.violationCount}</em>
        </div>
        <div>
          <span>未排除疑点</span>
          <strong>{formatCount(metrics.activeClueCount)}<small>条</small></strong>
          <em>待核查 {metrics.pendingReview} 条</em>
        </div>
        <div>
          <span>整改完成率</span>
          <strong>{formatPercent(metrics.rectifyRate)}</strong>
          <em>已整改 {metrics.rectification.closed} / 已确认 {metrics.rectificationTotal} 条</em>
        </div>
      </section>

      <section className="report-section">
        <div className="report-section__head">
          <h2>一、机构监管台账</h2>
          <span>金额类栏目不适用 · 以当前有效线索口径统计</span>
        </div>
        {rows.length === 0 ? (
          <p className="report-empty">本统计周期内无服务片段，机构监管台账为空。</p>
        ) : (
          <table className="report-table">
            <thead>
              <tr>
                <th className="text-left">机构名称</th>
                <th>服务量</th>
                <th>合规率</th>
                {CLUE_TYPE_ORDER.map((type) => (
                  <th key={type}>{CLUE_TYPE_LABEL[type]}</th>
                ))}
                <th>待核查</th>
                <th>待整改</th>
                <th>整改中</th>
                <th>已整改</th>
                <th>整改率</th>
                <th>整改状态</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.institutionId}>
                  <td className="text-left">{row.institutionName}</td>
                  <td>{row.clipCount}</td>
                  <td>{formatPercent(row.complianceRate)}</td>
                  {CLUE_TYPE_ORDER.map((type) => (
                    <td key={type}>{row.clueCounts[type]}</td>
                  ))}
                  <td>{row.pendingReview}</td>
                  <td>{row.rectification.pending}</td>
                  <td>{row.rectification.in_progress}</td>
                  <td>{row.rectification.closed}</td>
                  <td>{formatPercent(row.rectifyRate)}</td>
                  <td>{row.rectifyLabel}</td>
                </tr>
              ))}
              <tr className="report-table__total">
                <td className="text-left">合计</td>
                <td>{metrics.clipCount}</td>
                <td>{formatPercent(metrics.complianceRate)}</td>
                {CLUE_TYPE_ORDER.map((type) => (
                  <td key={type}>{metrics.clueCounts[type]}</td>
                ))}
                <td>{metrics.pendingReview}</td>
                <td>{metrics.rectification.pending}</td>
                <td>{metrics.rectification.in_progress}</td>
                <td>{metrics.rectification.closed}</td>
                <td>{formatPercent(metrics.rectifyRate)}</td>
                <td>—</td>
              </tr>
            </tbody>
          </table>
        )}
      </section>

      <section className="report-section report-split">
        <div>
          <div className="report-section__head">
            <h2>二、疑点类型分布</h2>
          </div>
          <table className="report-table report-table--compact">
            <thead>
              <tr>
                <th className="text-left">疑点类型</th>
                <th>有效线索数</th>
                <th>占有效疑点比例</th>
              </tr>
            </thead>
            <tbody>
              {CLUE_TYPE_ORDER.map((type) => {
                const item = distributionMap.get(type);
                const count = item?.count ?? 0;
                const share = metrics.activeClueCount > 0 ? count / metrics.activeClueCount : null;
                return (
                  <tr key={type}>
                    <td className="text-left">{CLUE_TYPE_LABEL[type]}</td>
                    <td>{count}</td>
                    <td>{formatPercent(share)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div>
          <div className="report-section__head">
            <h2>三、整改情况汇总</h2>
          </div>
          <dl className="report-rectify">
            <div><dt>未排除有效疑点</dt><dd>{metrics.activeClueCount} 条</dd></div>
            <div><dt>待核查线索</dt><dd>{metrics.pendingReview} 条</dd></div>
            <div><dt>已确认需整改</dt><dd>{metrics.rectificationTotal} 条</dd></div>
            <div><dt>待整改 / 整改中</dt><dd>{metrics.rectification.pending} / {metrics.rectification.in_progress} 条</dd></div>
            <div><dt>已整改</dt><dd>{metrics.rectification.closed} 条</dd></div>
            <div><dt>整改完成率</dt><dd>{formatPercent(metrics.rectifyRate)}</dd></div>
          </dl>
        </div>
      </section>

      <section className="report-section">
        <div className="report-section__head">
          <h2>四、监管结论与建议</h2>
        </div>
        <ol className="report-conclusions">
          {conclusions.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ol>
      </section>

      <footer className="report-foot">
        <p>
          口径说明：有效达标状态由尚未排除的线索决定；线索确认与整改完成不改变原始事实认定；实际服务时长与骨架回放片段时长分别记录。本报表数据来源于“长护智眼”平台内置演示数据，仅用于系统功能演示。
        </p>
        <div className="report-sign">
          <span>制表：医保监管员</span>
          <span>复核：____________</span>
          <span>日期：{report.generatedAt.slice(0, 10)}</span>
        </div>
      </footer>
    </article>
  );
}
