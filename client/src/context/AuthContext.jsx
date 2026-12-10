import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { authApi, clearAuthHint, hasAuthHint } from '../api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  // The session lives in an HttpOnly cookie that JavaScript cannot read, so we
  // cannot tell whether one exists until the server answers /auth/me. A readable
  // `bp_auth` hint tells us a session may exist; without it, a guest can skip the
  // request that would otherwise always return 401.
  const [loading, setLoading] = useState(true);
  // Incremented on every local auth change so a bootstrap response that started
  // before a login/logout cannot overwrite the newer state (race guard).
  const epoch = useRef(0);

  const refresh = useCallback(async ({ force = false } = {}) => {
    const started = epoch.current;
    if (!force && !hasAuthHint()) {
      if (epoch.current === started) setUser(null);
      setLoading(false);
      return null;
    }
    try {
      const data = await authApi.me();
      if (epoch.current === started) setUser(data.user);
      return data.user;
    } catch {
      if (epoch.current === started) setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // The API layer emits this when an authenticated request is rejected mid-session
  // (expired or revoked). Drop the local user and forget the hint.
  useEffect(() => {
    const onUnauthorized = () => {
      epoch.current += 1;
      clearAuthHint();
      setUser(null);
    };
    window.addEventListener('buildprice:unauthorized', onUnauthorized);
    return () => window.removeEventListener('buildprice:unauthorized', onUnauthorized);
  }, []);

  const login = useCallback(async (credentials) => {
    const data = await authApi.login(credentials);
    epoch.current += 1;
    setUser(data.user);
    setLoading(false);
    return data.user;
  }, []);

  const register = useCallback(async (payload) => {
    const data = await authApi.register(payload);
    epoch.current += 1;
    setUser(data.user);
    setLoading(false);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    epoch.current += 1;
    try {
      await authApi.logout();
    } catch {
      /* the local session is cleared regardless of the network result */
    }
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      isAuthenticated: Boolean(user),
      role: user?.role || null,
      login,
      register,
      logout,
      refresh,
      setUser,
    }),
    [user, loading, login, register, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
