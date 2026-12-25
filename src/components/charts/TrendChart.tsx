import type { TrendPoint } from '@/domain/ledger';
import { formatDateDot, formatPercent } from '@/domain/format';

export function TrendChart({ data }: { data: TrendPoint[] }) {
  const width = 720;
  const height = 252;
  const pad = { left: 36, right: 44, top: 16, bottom: 38 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const maxCount = Math.max(1, ...data.map((item) => item.clipCount));
  const step = data.length > 0 ? plotW / data.length : plotW;
  const barWidth = Math.min(34, step * 0.42);
  const baseY = pad.top + plotH;
  const rateY = (rate: number) => pad.top + plotH * (1 - rate);
  const validRatePoints = data
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.complianceRate !== null)
    .map(({ item, index }) => ({
      x: pad.left + step * index + step / 2,
      y: rateY(item.complianceRate ?? 0),
      item,
    }));
  const polyline = validRatePoints.map((point) => `${point.x},${point.y}`).join(' ');
  const totalClips = data.reduce((sum, item) => sum + item.clipCount, 0);
  const summary = `服务量与有效达标率趋势：共 ${data.length} 个时间段，累计 ${totalClips} 条服务片段。`;

  return (
    <div className="trend-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={summary}>
        <title>{summary}</title>
        {[0, 0.5, 1].map((tick) => {
          const y = pad.top + plotH * (1 - tick);
          return (
            <g key={tick}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y}
                y2={y}
                stroke="var(--chart-grid)"
                strokeDasharray={tick === 0 ? undefined : '3 5'}
              />
              <text x={width - pad.right + 8} y={y + 4} className="chart-axis-label">
                {Math.round(tick * 100)}%
              </text>
              <text x={pad.left - 8} y={y + 4} textAnchor="end" className="chart-axis-label">
                {tick === 0 ? 0 : tick === 1 ? maxCount : Math.ceil(maxCount / 2)}
              </text>
            </g>
          );
        })}

        {data.map((item, index) => {
          const x = pad.left + step * index + step / 2;
          const h = (item.clipCount / maxCount) * plotH;
          return (
            <g key={item.key}>
              <rect
                x={x - barWidth / 2}
                y={baseY - h}
                width={barWidth}
                height={Math.max(0, h)}
                rx={4}
                fill="var(--chart-bar)"
              >
                <title>
                  {`${formatDateDot(item.from)} 至 ${formatDateDot(item.to)}：${item.clipCount} 条片段，有效达标率 ${formatPercent(item.complianceRate)}`}
                </title>
              </rect>
              {item.clipCount > 0 ? (
                <text x={x} y={baseY - h - 6} textAnchor="middle" className="chart-value-label">
                  {item.clipCount}
                </text>
              ) : null}
              <text x={x} y={baseY + 22} textAnchor="middle" className="chart-axis-label">
                {item.label}
              </text>
            </g>
          );
        })}

        {validRatePoints.length >= 2 ? (
          <polyline
            points={polyline}
            fill="none"
            stroke="var(--chart-line)"
            strokeWidth={2.4}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ) : null}
        {validRatePoints.map((point) => (
          <g key={`rate-${point.item.key}`}>
            <circle
              cx={point.x}
              cy={point.y}
              r={4.2}
              fill="var(--surface)"
              stroke="var(--chart-line)"
              strokeWidth={2.2}
            >
              <title>
                {`${formatDateDot(point.item.from)} 至 ${formatDateDot(point.item.to)}：有效达标率 ${formatPercent(point.item.complianceRate)}`}
              </title>
            </circle>
          </g>
        ))}
      </svg>
      <div className="chart-legend" aria-hidden="true">
        <span className="chart-legend__item">
          <i className="legend-swatch legend-swatch--bar" />
          服务片段数（条）
        </span>
        <span className="chart-legend__item">
          <i className="legend-swatch legend-swatch--line" />
          有效达标率
        </span>
      </div>
    </div>
  );
}
