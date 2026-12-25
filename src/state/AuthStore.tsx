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
  AUTH_STORAGE_KEY,
  DEFAULT_IDENTITY,
  isAuthSession,
  validateLogin,
  type AuthSession,
  type LoginResult,
} from '@/domain/auth';

interface StoredAuthState {
  session: AuthSession;
  remember: boolean;
}

function readStoredSession(storage: Storage): AuthSession | null {
  const raw = storage.getItem(AUTH_STORAGE_KEY);
  if (!raw) return null;
  const parsed: unknown = JSON.parse(raw);
  if (!isAuthSession(parsed)) return null;
  return {
    username: parsed.username,
    displayName: parsed.displayName,
    role: parsed.role,
    loginAt: parsed.loginAt,
  };
}

/** 优先读取持久会话，其次读取当前标签页会话；非法数据按未登录处理。 */
function readStoredAuth(): StoredAuthState | null {
  try {
    const session = readStoredSession(window.localStorage);
    if (session) return { session, remember: true };
  } catch {
    // 忽略本地存储不可用或内容损坏的情况。
  }
  try {
    const session = readStoredSession(window.sessionStorage);
    if (session) return { session, remember: false };
  } catch {
    // 忽略标签页存储不可用或内容损坏的情况。
  }
  return null;
}

interface AuthContextValue {
  session: AuthSession | null;
  login: (username: string, password: string, remember?: boolean) => LoginResult;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<StoredAuthState | null>(() => readStoredAuth());

  useEffect(() => {
    try {
      if (!auth) {
        window.localStorage.removeItem(AUTH_STORAGE_KEY);
        window.sessionStorage.removeItem(AUTH_STORAGE_KEY);
        return;
      }
      const encoded = JSON.stringify(auth.session);
      if (auth.remember) {
        window.localStorage.setItem(AUTH_STORAGE_KEY, encoded);
        window.sessionStorage.removeItem(AUTH_STORAGE_KEY);
      } else {
        window.sessionStorage.setItem(AUTH_STORAGE_KEY, encoded);
        window.localStorage.removeItem(AUTH_STORAGE_KEY);
      }
    } catch {
      // 浏览器禁用本地存储时，当前标签页内仍可正常登录与使用。
    }
  }, [auth]);

  const login = useCallback((username: string, password: string, remember = true): LoginResult => {
    const result = validateLogin(username, password);
    if (!result.ok) return result;
    setAuth({
      remember,
      session: {
        username: username.trim(),
        displayName: DEFAULT_IDENTITY.displayName,
        role: DEFAULT_IDENTITY.role,
        loginAt: new Date().toISOString(),
      },
    });
    return result;
  }, []);

  const logout = useCallback(() => {
    setAuth(null);
  }, []);

  const session = auth?.session ?? null;
  const value = useMemo<AuthContextValue>(
    () => ({ session, login, logout }),
    [session, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth 必须在 AuthProvider 内使用');
  return context;
}
