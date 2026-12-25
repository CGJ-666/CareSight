import type { ClueDistributionItem } from '@/domain/ledger';
import type { ClueType } from '@/domain/types';

export const CLUE_COLORS: Record<ClueType, string> = {
  no_service: '#B33A32',
  short_duration: '#C8862B',
  missing_action: '#2C6478',
  suspected_posing: '#8C6A4A',
};

export function DonutChart({
  items,
  emptyLabel = '暂无有效疑点',
}: {
  items: ClueDistributionItem[];
  emptyLabel?: string;
}) {
  const total = items.reduce((sum, item) => sum + item.count, 0);
  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const size = 164;
  const center = size / 2;

  return (
    <div className="donut-chart">
      <div className="donut-chart__figure">
        <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`疑点类型分布：${emptyLabel}，共 ${total} 条`}>
          <title>{total === 0 ? emptyLabel : `有效疑点共 ${total} 条`}</title>
          <circle cx={center} cy={center} r={radius} fill="none" stroke="var(--chart-track)" strokeWidth={18} />
          {total > 0
            ? items.map((item) => {
                if (item.count === 0) return null;
                const fraction = item.count / total;
                const dash = fraction * circumference;
                const segment = (
                  <circle
                    key={item.type}
                    cx={center}
                    cy={center}
                    r={radius}
                    fill="none"
                    stroke={CLUE_COLORS[item.type]}
                    strokeWidth={18}
                    strokeDasharray={`${Math.max(0, dash - 2)} ${circumference - Math.max(0, dash - 2)}`}
                    strokeDashoffset={-offset}
                    transform={`rotate(-90 ${center} ${center})`}
                  >
                    <title>{`${item.label}：${item.count} 条`}</title>
                  </circle>
                );
                offset += dash;
                return segment;
              })
            : null}
          <text x={center} y={center - 3} textAnchor="middle" className="donut-chart__total">
            {total}
          </text>
          <text x={center} y={center + 16} textAnchor="middle" className="donut-chart__caption">
            有效疑点
          </text>
        </svg>
      </div>
      <ul className="donut-chart__legend">
        {items.map((item) => (
          <li key={item.type}>
            <span className="donut-chart__dot" style={{ background: CLUE_COLORS[item.type] }} aria-hidden="true" />
            <span className="donut-chart__label">{item.label}</span>
            <strong className="donut-chart__count">{item.count}</strong>
            <span className="donut-chart__ratio">{total === 0 ? '—' : `${Math.round(item.ratio * 100)}%`}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
