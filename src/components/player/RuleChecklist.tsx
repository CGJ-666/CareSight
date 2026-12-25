import { CheckCircle2, Star, XCircle } from 'lucide-react';
import { formatClockPrecise, formatPercent } from '@/domain/format';
import type { ClipEvaluation, ServiceRule } from '@/domain/types';

function CheckRow({
  label,
  actual,
  requirement,
  met,
  extra,
}: {
  label: string;
  actual: string;
  requirement: string;
  met: boolean;
  extra?: string;
}) {
  return (
    <li className={`rule-item ${met ? 'is-met' : 'is-failed'}`}>
      <span className="rule-item__icon" aria-hidden="true">
        {met ? <CheckCircle2 size={17} /> : <XCircle size={17} />}
      </span>
      <div className="rule-item__main">
        <div className="rule-item__head">
          <span className="rule-item__label">
            {label}
            {extra ? <em>{extra}</em> : null}
          </span>
          <span className="rule-item__state">{met ? '满足' : '未满足'}</span>
        </div>
        <div className="rule-item__detail">
          <span>实测 {actual}</span>
          <span>要求 {requirement}</span>
        </div>
      </div>
    </li>
  );
}

export function RuleChecklist({
  rule,
  evaluation,
  actualMinutes,
}: {
  rule: ServiceRule;
  evaluation: ClipEvaluation;
  actualMinutes: number;
}) {
  const ratioActual = evaluation.effectiveSeconds;
  return (
    <div className="rule-check">
      <div className="rule-check__head">
        <div>
          <div className="rule-check__kicker">规则核验清单</div>
          <h3>{rule.clause}</h3>
        </div>
        <span className={`rule-check__summary ${evaluation.missingActions.length === 0 && evaluation.durationMet && evaluation.ratioMet && evaluation.idleMet ? 'is-ok' : 'is-warn'}`}>
          {evaluation.missingActions.length === 0 && evaluation.durationMet && evaluation.ratioMet && evaluation.idleMet
            ? '规则项全部满足'
            : '存在未满足项'}
        </span>
      </div>

      <ul className="rule-list">
        {rule.requiredActions.map((item) => {
          const seconds = evaluation.actionSeconds[item.action] ?? 0;
          const met = seconds >= 1.5 - 1e-6;
          return (
            <CheckRow
              key={item.action}
              label={item.label}
              extra={item.core ? '核心动作' : undefined}
              actual={`${seconds.toFixed(1)} 秒`}
              requirement="≥ 1.5 秒"
              met={met}
            />
          );
        })}
        <CheckRow
          label="实际服务时长"
          actual={`${actualMinutes.toFixed(1)} 分钟`}
          requirement={`≥ ${rule.minMinutes} 分钟`}
          met={evaluation.durationMet}
        />
        <CheckRow
          label="有效动作占比"
          actual={`${formatPercent(evaluation.effectiveRatio)}（${ratioActual.toFixed(1)} 秒）`}
          requirement={`≥ ${Math.round(rule.minEffectiveRatio * 100)}%`}
          met={evaluation.ratioMet}
        />
        <CheckRow
          label="最长连续无有效动作"
          actual={`${evaluation.maxIdleGap.length.toFixed(1)} 秒${
            evaluation.maxIdleGap.length > 0
              ? `（${formatClockPrecise(evaluation.maxIdleGap.start)}–${formatClockPrecise(evaluation.maxIdleGap.end)}）`
              : ''
          }`}
          requirement={`≤ ${rule.maxIdleSec} 秒`}
          met={evaluation.idleMet}
        />
      </ul>

      <div className="rule-check__note">
        <Star size={13} aria-hidden="true" />
        标记“核心动作”的缺失属于高风险疑点；待核查线索同样计入当前有效达标状态。
      </div>
    </div>
  );
}
