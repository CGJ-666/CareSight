import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  applyDispositions,
  detectFindings,
  transitionDisposition,
  type DispositionAction,
} from '@/domain/compliance/engine';
import { buildInitialDispositions, SEED_CLIPS } from '@/domain/seed';
import {
  STORAGE_KEY,
  type Disposition,
  type DispositionMap,
  type EffectiveFinding,
  type Finding,
  type RectifyStatus,
  type ReviewStatus,
  type ServiceClip,
} from '@/domain/types';

const BASE_FINDINGS: Finding[] = detectFindings(SEED_CLIPS);
const INITIAL_DISPOSITIONS: DispositionMap = buildInitialDispositions(BASE_FINDINGS, SEED_CLIPS);
const KNOWN_IDS = new Set(BASE_FINDINGS.map((finding) => finding.id));

const REVIEW_VALUES: ReviewStatus[] = ['pending', 'confirmed', 'dismissed'];
const RECTIFY_VALUES: RectifyStatus[] = ['pending', 'in_progress', 'closed'];

function isValidDisposition(value: unknown): value is Disposition {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  if (!REVIEW_VALUES.includes(record.review as ReviewStatus)) return false;
  if (typeof record.updatedAt !== 'string') return false;
  if (record.review === 'pending' || record.review === 'dismissed') {
    return record.rectification === undefined;
  }
  return RECTIFY_VALUES.includes(record.rectification as RectifyStatus);
}

function readStoredDispositions(): DispositionMap | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const validated: DispositionMap = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!KNOWN_IDS.has(id)) continue;
      if (!isValidDisposition(value)) continue;
      validated[id] = {
        review: value.review,
        ...(value.rectification ? { rectification: value.rectification } : {}),
        updatedAt: value.updatedAt,
      };
    }
    return validated;
  } catch {
    return null;
  }
}

function mergeWithInitial(stored: DispositionMap | null): DispositionMap {
  const merged: DispositionMap = { ...INITIAL_DISPOSITIONS };
  if (!stored) return merged;
  for (const [id, disposition] of Object.entries(stored)) {
    if (KNOWN_IDS.has(id)) merged[id] = disposition;
  }
  return merged;
}

function nowStamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

interface RegulationContextValue {
  clips: ServiceClip[];
  baseFindings: Finding[];
  effectiveFindings: EffectiveFinding[];
  dispositions: DispositionMap;
  processFinding: (findingId: string, action: DispositionAction) => void;
  resetDispositions: () => void;
}

const RegulationContext = createContext<RegulationContextValue | null>(null);

export function RegulationProvider({ children }: { children: ReactNode }) {
  const [dispositions, setDispositions] = useState<DispositionMap>(() =>
    mergeWithInitial(readStoredDispositions()),
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(dispositions));
    } catch {
      // 浏览器禁用本地存储时，演示仍可在当前会话内正常使用。
    }
  }, [dispositions]);

  const processFinding = useCallback((findingId: string, action: DispositionAction) => {
    if (!KNOWN_IDS.has(findingId)) return;
    setDispositions((current) => {
      const next = transitionDisposition(current[findingId], action, nowStamp());
      if (!next) return current;
      return { ...current, [findingId]: next };
    });
  }, []);

  const resetDispositions = useCallback(() => {
    setDispositions({ ...INITIAL_DISPOSITIONS });
  }, []);

  const effectiveFindings = useMemo(
    () => applyDispositions(BASE_FINDINGS, dispositions),
    [dispositions],
  );

  const value = useMemo<RegulationContextValue>(
    () => ({
      clips: SEED_CLIPS,
      baseFindings: BASE_FINDINGS,
      effectiveFindings,
      dispositions,
      processFinding,
      resetDispositions,
    }),
    [effectiveFindings, dispositions, processFinding, resetDispositions],
  );

  return <RegulationContext.Provider value={value}>{children}</RegulationContext.Provider>;
}

export function useRegulation(): RegulationContextValue {
  const context = useContext(RegulationContext);
  if (!context) throw new Error('useRegulation 必须在 RegulationProvider 内使用');
  return context;
}
