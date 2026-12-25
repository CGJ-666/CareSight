import type { InstitutionRow } from '@/domain/ledger';
import { formatPercent } from '@/domain/format';

export function BarList({ rows }: { rows: InstitutionRow[] }) {
  if (rows.length === 0) return null;
  return (
    <ol className="bar-list">
      {rows.map((row, index) => {
        const rate = row.complianceRate ?? 0;
        const tone = rate >= 0.8 ? 'good' : rate >= 0.6 ? 'mid' : 'low';
        return (
          <li key={row.institutionId} className="bar-list__row">
            <span className="bar-list__rank">{String(index + 1).padStart(2, '0')}</span>
            <div className="bar-list__main">
              <div className="bar-list__head">
                <span className="bar-list__name" title={row.institutionName}>
                  {row.institutionShortName}
                </span>
                <span className="bar-list__rate">{formatPercent(row.complianceRate)}</span>
              </div>
              <div className="bar-list__track">
                <div className={`bar-list__fill bar-list__fill--${tone}`} style={{ width: `${Math.max(2, rate * 100)}%` }} />
              </div>
              <div className="bar-list__sub">
                {row.clipCount} 条片段 · 合规 {row.compliantCount} · 存疑 {row.suspectCount} · 不合规 {row.violationCount}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
