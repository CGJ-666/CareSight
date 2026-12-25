import type { ReactNode } from 'react';
import {
  CLUE_TYPE_LABEL,
  COMPLIANCE_LABEL,
  RECTIFY_LABEL,
  REVIEW_LABEL,
  SEVERITY_LABEL,
} from '@/domain/catalog';
import type {
  ClueType,
  ComplianceStatus,
  RectifyStatus,
  ReviewStatus,
  Severity,
} from '@/domain/types';

export type BadgeTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'muted' | 'gold';

export function Badge({
  tone = 'neutral',
  children,
  withDot = false,
  title,
}: {
  tone?: BadgeTone;
  children: ReactNode;
  withDot?: boolean;
  title?: string;
}) {
  return (
    <span className={`badge badge--${tone}`} title={title}>
      {withDot ? <span className="badge__dot" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

export function ComplianceBadge({ status }: { status: ComplianceStatus }) {
  const tone: BadgeTone = status === 'compliant' ? 'success' : status === 'suspect' ? 'warning' : 'danger';
  return (
    <Badge tone={tone} withDot>
      {COMPLIANCE_LABEL[status]}
    </Badge>
  );
}

export function ReviewBadge({ status }: { status: ReviewStatus }) {
  const tone: BadgeTone = status === 'pending' ? 'warning' : status === 'confirmed' ? 'danger' : 'muted';
  return <Badge tone={tone}>{REVIEW_LABEL[status]}</Badge>;
}

export function RectifyBadge({ status }: { status?: RectifyStatus }) {
  if (!status) return <span className="text-muted">—</span>;
  const tone: BadgeTone = status === 'pending' ? 'warning' : status === 'in_progress' ? 'info' : 'success';
  return <Badge tone={tone}>{RECTIFY_LABEL[status]}</Badge>;
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <Badge tone={severity === 'high' ? 'danger' : 'warning'}>
      {SEVERITY_LABEL[severity]}
    </Badge>
  );
}

export function ClueTypeBadge({ type }: { type: ClueType }) {
  const tone: BadgeTone =
    type === 'no_service'
      ? 'danger'
      : type === 'short_duration'
        ? 'warning'
        : type === 'missing_action'
          ? 'info'
          : 'gold';
  return (
    <Badge tone={tone} withDot>
      {CLUE_TYPE_LABEL[type]}
    </Badge>
  );
}
