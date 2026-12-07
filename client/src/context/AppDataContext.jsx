import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { get } from '../api';

const AppDataContext = createContext(null);
const CITY_KEY = 'buildprice.city';

export function AppDataProvider({ children }) {
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  // Cities have their own endpoint and state: a slow/failed catalogue query must
  // not leave every city picker on the site empty.
  const [cityList, setCityList] = useState([]);
  const [citiesLoading, setCitiesLoading] = useState(true);
  const [citiesError, setCitiesError] = useState(null);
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

  const loadCities = useCallback(async () => {
    setCitiesLoading(true);
    try {
      const data = await get('/meta/cities', { auth: false });
      setCityList(data?.cities || []);
      setCitiesError(null);
    } catch (err) {
      setCitiesError(err);
    } finally {
      setCitiesLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    loadCities();
  }, [load, loadCities]);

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
      // The dedicated endpoint wins; /meta remains a fallback for older APIs.
      cities: cityList.length ? cityList : meta?.cities || [],
      citiesLoading,
      citiesError,
      reloadCities: loadCities,
      categories: meta?.categories || [],
      stats: meta?.stats || null,
    }),
    [meta, loading, error, load, cityList, citiesLoading, citiesError, loadCities, city, setCity],
  );

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export function useAppData() {
  const ctx = useContext(AppDataContext);
  if (!ctx) throw new Error('useAppData must be used inside AppDataProvider');
  return ctx;
}
