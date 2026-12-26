import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { getErrorMessage } from '@/api/client';
import { metaApi } from '@/api/endpoints';
import type { FilterCatalog } from '@/domain/query';
import type {
  MetaCaregiver,
  MetaInstitution,
  MetaResponse,
  MetaServiceItem,
} from '@/domain/types';
import { useAuth } from './AuthStore';

interface MetaContextValue {
  meta: MetaResponse | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
  institutions: MetaInstitution[];
  caregivers: MetaCaregiver[];
  serviceItems: MetaServiceItem[];
  institutionMap: Map<string, MetaInstitution>;
  caregiverMap: Map<string, MetaCaregiver>;
  serviceItemMap: Map<string, MetaServiceItem>;
  filterCatalog: FilterCatalog | null;
  caregiversForInstitution: (institutionId: string) => MetaCaregiver[];
}

const MetaContext = createContext<MetaContextValue | null>(null);

export function MetaProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (status !== 'authenticated') {
      setMeta(null);
      setLoading(false);
      setError(null);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    metaApi
      .get(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setMeta(result);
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
  }, [status, tick]);

  const reload = useCallback(() => setTick((value) => value + 1), []);

  const value = useMemo<MetaContextValue>(() => {
    const institutions = meta?.institutions ?? [];
    const caregivers = meta?.caregivers ?? [];
    const serviceItems = meta?.serviceItems ?? [];
    const institutionMap = new Map(institutions.map((item) => [item.id, item]));
    const caregiverMap = new Map(caregivers.map((item) => [item.id, item]));
    const serviceItemMap = new Map(serviceItems.map((item) => [item.id, item]));
    const filterCatalog: FilterCatalog | null = meta
      ? {
          institutionIds: new Set(institutions.map((item) => item.id)),
          caregivers: new Map(
            caregivers.map((item) => [
              item.id,
              { id: item.id, name: item.name, institutionId: item.institutionId },
            ]),
          ),
          serviceItemIds: new Set(serviceItems.map((item) => item.id)),
          institutions: new Map(institutions.map((item) => [item.id, { id: item.id, name: item.name }])),
          serviceItems: new Map(serviceItems.map((item) => [item.id, { id: item.id, name: item.name }])),
        }
      : null;
    return {
      meta,
      loading,
      error,
      reload,
      institutions,
      caregivers,
      serviceItems,
      institutionMap,
      caregiverMap,
      serviceItemMap,
      filterCatalog,
      caregiversForInstitution: (institutionId: string) => {
        const scoped = institutionId
          ? caregivers.filter((item) => item.institutionId === institutionId)
          : caregivers;
        return [...scoped].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
      },
    };
  }, [meta, loading, error, reload]);

  return <MetaContext.Provider value={value}>{children}</MetaContext.Provider>;
}

export function useMeta(): MetaContextValue {
  const context = useContext(MetaContext);
  if (!context) {
    throw new Error('useMeta 必须在 MetaProvider 内使用');
  }
  return context;
}
