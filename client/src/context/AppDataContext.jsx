import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { get } from '../api';

const AppDataContext = createContext(null);
const CITY_KEY = 'buildprice.city';

export function AppDataProvider({ children }) {
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [city, setCityState] = useState(() => {
    try {
      return localStorage.getItem(CITY_KEY) || '';
    } catch {
      return '';
    }
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await get('/meta', { auth: false });
      setMeta(data);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const setCity = useCallback((next) => {
    setCityState(next || '');
    try {
      if (next) localStorage.setItem(CITY_KEY, next);
      else localStorage.removeItem(CITY_KEY);
    } catch {
      /* ignore */
    }
  }, []);

  const value = useMemo(
    () => ({
      meta,
      loading,
      error,
      reload: load,
      city,
      setCity,
      cities: meta?.cities || [],
      categories: meta?.categories || [],
      stats: meta?.stats || null,
    }),
    [meta, loading, error, load, city, setCity],
  );

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export function useAppData() {
  const ctx = useContext(AppDataContext);
  if (!ctx) throw new Error('useAppData must be used inside AppDataProvider');
  return ctx;
}
