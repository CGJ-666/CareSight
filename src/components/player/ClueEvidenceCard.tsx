import { Crosshair, ShieldCheck } from 'lucide-react';
import {
  RECTIFY_LABEL,
  REVIEW_LABEL,
} from '@/domain/catalog';
import {
  availableDispositionActions,
  type DispositionAction,
} from '@/domain/compliance/engine';
import {
  addSecondsToDateTime,
  formatClockPrecise,
  formatUpdatedAt,
} from '@/domain/format';
import type { EffectiveFinding, ServiceClip } from '@/domain/types';
import { Button } from '@/components/ui/Button';
import {
  ClueTypeBadge,
  RectifyBadge,
  ReviewBadge,
} from '@/components/ui/StatusBadge';

const ACTION_BUTTON_TEXT: Record<DispositionAction, string> = {
  confirm: '确认疑点',
  dismiss: '排除疑点',
  start_rectify: '开始整改',
  close_rectify: '完成整改',
};

export function ClueEvidenceCard({
  finding,
  clip,
  onSeek,
  onProcess,
  seekLabel = '定位证据时刻',
  defaultOpen = false,
}: {
  finding: EffectiveFinding;
  clip: ServiceClip;
  onSeek?: (time: number) => void;
  onProcess: (action: DispositionAction) => void;
  seekLabel?: string;
  defaultOpen?: boolean;
}) {
  const actions = availableDispositionActions({
    review: finding.review,
    rectification: finding.rectification,
    updatedAt: finding.updatedAt ?? '',
  });
  const metricEntries = Object.entries(finding.metrics).slice(0, 4);
  const terminalNote =
    finding.review === 'dismissed'
      ? '已排除，不再计入有效达标状态。'
      : finding.review === 'confirmed' && finding.rectification === 'closed'
        ? '已整改，仍计入有效疑点。'
        : null;

  return (
    <details className="clue-card" open={defaultOpen || undefined}>
      <summary className="clue-card__summary">
        <span className="clue-card__summary-main">
          <ClueTypeBadge type={finding.type} />
          <strong>{finding.title}</strong>
        </span>
        <span className="clue-card__summary-side">
          <ReviewBadge status={finding.review} />
          {finding.rectification ? <RectifyBadge status={finding.rectification} /> : null}
        </span>
      </summary>

      <div className="clue-card__body">
        <div className="clue-card__clause">{finding.ruleClause}</div>
        <p className="clue-card__evidence">{finding.evidence}</p>

        <dl className="clue-card__meta">
          <div>
            <dt>发生时间</dt>
            <dd>{addSecondsToDateTime(clip.serviceStart, finding.focusSec)}</dd>
          </div>
          <div>
            <dt>证据时段</dt>
            <dd>
              {formatClockPrecise(finding.evidenceStart)} – {formatClockPrecise(finding.evidenceEnd)}
            </dd>
          </div>
        </dl>

        {metricEntries.length > 0 ? (
          <div className="clue-card__metrics">
            {metricEntries.map(([key, value]) => (
              <span key={key} className="metric-pill">
                <em>{key}</em>
                {String(value)}
              </span>
            ))}
          </div>
        ) : null}

        <div className="clue-card__status-line">
          <span>线索编号 {finding.id}</span>
          <span>最近处理 {formatUpdatedAt(finding.updatedAt)}</span>
        </div>

        {terminalNote ? (
          <div className="clue-card__terminal">
            <ShieldCheck size={15} aria-hidden="true" />
            {terminalNote}
          </div>
        ) : null}

        <div className="clue-card__actions">
          {onSeek ? (
            <Button
              variant="subtle"
              size="sm"
              icon={<Crosshair size={14} />}
              onClick={() => onSeek(finding.focusSec)}
            >
              {seekLabel}
            </Button>
          ) : null}
          {actions.map((action) => {
            const isDismiss = action === 'dismiss';
            return (
              <Button
                key={action}
                variant={isDismiss ? 'ghost' : 'primary'}
                size="sm"
                onClick={() => onProcess(action)}
              >
                {ACTION_BUTTON_TEXT[action]}
              </Button>
            );
          })}
        </div>

        {(finding.review !== 'pending' || finding.rectification) ? (
          <div className="clue-card__trail" aria-label="处理状态轨迹">
            <span className="is-done">提交线索</span>
            <span
              className={
                finding.review === 'confirmed'
                  ? 'is-done'
                  : finding.review === 'dismissed'
                    ? 'is-muted'
                    : 'is-current'
              }
            >
              {REVIEW_LABEL[finding.review]}
            </span>
            {finding.rectification ? (
              <span className={finding.rectification === 'closed' ? 'is-done' : 'is-current'}>
                {RECTIFY_LABEL[finding.rectification]}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    </details>
  );
}
