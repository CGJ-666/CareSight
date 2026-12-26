import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from './Button';

export function LoadingState({ label = '正在加载数据…' }: { label?: string }) {
  return (
    <div className="card request-state" role="status" aria-live="polite">
      <span className="request-spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
  retryLabel = '重试',
}: {
  message: string;
  onRetry: () => void;
  retryLabel?: string;
}) {
  return (
    <div className="card request-state request-state--error" role="alert">
      <AlertTriangle size={20} aria-hidden="true" />
      <span className="request-state__message">{message}</span>
      <Button variant="secondary" size="sm" icon={<RefreshCw size={14} />} onClick={onRetry}>
        {retryLabel}
      </Button>
    </div>
  );
}
