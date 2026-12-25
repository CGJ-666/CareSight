type DeltaTone = 'good' | 'bad' | 'flat' | 'neutral';

export function MetricDelta({
  label,
  kind,
  current,
  previous,
  positiveIsGood = true,
  hasBaseline = true,
  title,
}: {
  label: string;
  kind: 'count' | 'rate';
  current: number | null;
  previous: number | null;
  positiveIsGood?: boolean | null;
  hasBaseline?: boolean;
  title?: string;
}) {
  let text: string;
  let tone: DeltaTone;

  if (!hasBaseline) {
    text = '暂无数据';
    tone = 'flat';
  } else if (current === null || previous === null) {
    text = '暂无可比数据';
    tone = 'flat';
  } else if (kind === 'rate') {
    const diffPp = (current - previous) * 100;
    if (Math.abs(diffPp) < 0.05) {
      text = '持平';
      tone = 'flat';
    } else {
      text = `${diffPp > 0 ? '+' : '-'}${Math.abs(diffPp).toFixed(1)} 个百分点`;
      tone = positiveIsGood === null ? 'neutral' : (diffPp > 0) === positiveIsGood ? 'good' : 'bad';
    }
  } else {
    const diff = current - previous;
    if (diff === 0) {
      text = '持平';
      tone = 'flat';
    } else {
      text = `${diff > 0 ? '+' : '-'}${Math.abs(diff)} 条`;
      tone = positiveIsGood === null ? 'neutral' : (diff > 0) === positiveIsGood ? 'good' : 'bad';
    }
  }

  return (
    <span className={`metric-delta metric-delta--${tone}`} title={title}>
      <span className="metric-delta__label">{label}</span>
      <strong>{text}</strong>
    </span>
  );
}
