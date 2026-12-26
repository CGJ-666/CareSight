import { useCallback, useEffect, useState, type DependencyList } from 'react';
import { getErrorMessage } from '@/api/client';

export interface UseRequestResult<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
}

/**
 * 统一的 GET 请求状态管理：自动取消旧请求，并提供加载、错误与重试能力。
 * loader 的依赖项由 deps 明确声明，变化时自动重新请求。
 */
export function useRequest<T>(
  loader: (signal: AbortSignal) => Promise<T>,
  deps: DependencyList,
  options: { enabled?: boolean } = {},
): UseRequestResult<T> {
  const enabled = options.enabled ?? true;
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    loader(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setData(result);
        setLoading(false);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        const message = getErrorMessage(reason);
        if (!message) return;
        setError(message);
        setLoading(false);
      });
    return () => controller.abort();
    // loader 的刷新口径由调用方通过 deps 控制
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, enabled, tick]);

  const refetch = useCallback(() => setTick((value) => value + 1), []);

  return { data, loading, error, refetch };
}
