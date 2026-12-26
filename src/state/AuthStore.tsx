import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { ApiError, UNAUTHORIZED_EVENT } from '@/api/client';
import { authApi } from '@/api/endpoints';
import {
  clearLegacyAuthStorage,
  validateLogin,
  type AuthSession,
  type LoginResult,
} from '@/domain/auth';

export type AuthStatus = 'loading' | 'authenticated' | 'anonymous';

interface AuthContextValue {
  status: AuthStatus;
  session: AuthSession | null;
  login: (username: string, password: string, remember?: boolean) => Promise<LoginResult>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [session, setSession] = useState<AuthSession | null>(null);

  useEffect(() => {
    clearLegacyAuthStorage();
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await authApi.csrf();
        const response = await authApi.me();
        if (!active) return;
        setSession(response.session);
        setStatus('authenticated');
      } catch {
        if (!active) return;
        setSession(null);
        setStatus('anonymous');
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => {
      setSession(null);
      setStatus('anonymous');
    };
    window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
  }, []);

  const login = useCallback(
    async (username: string, password: string, remember = true): Promise<LoginResult> => {
      const local = validateLogin(username, password);
      if (!local.ok) return local;
      try {
        await authApi.csrf();
        const response = await authApi.login({
          username: username.trim(),
          password,
          remember,
        });
        setSession(response.session);
        setStatus('authenticated');
        return { ok: true };
      } catch (error) {
        if (error instanceof ApiError) {
          return { ok: false, message: error.message };
        }
        return { ok: false, message: '登录失败，请检查网络连接或稍后重试' };
      }
    },
    [],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // 会话已失效或网络异常时仍清理本地状态。
    } finally {
      setSession(null);
      setStatus('anonymous');
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ status, session, login, logout }),
    [status, session, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth 必须在 AuthProvider 内使用');
  }
  return context;
}
