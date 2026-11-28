import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useGeolocation } from '../hooks/useGeolocation';
import { useAppData } from './AppDataContext';

/**
 * Shared customer-location state for nearby supplier search.
 *
 * Coordinates are held in memory for the session only. Nothing here is written
 * to localStorage or the URL, and no coordinate value is ever logged, so a
 * precise GPS fix never leaves the tab.
 */

const LocationContext = createContext(null);

export const RADIUS_OPTIONS = [5, 10, 25, 50];
export const DEFAULT_RADIUS_KM = 10;

export function LocationProvider({ children }) {
  const { cities, setCity } = useAppData();
  const { status, coords, error, detect: runDetect, setManual, reset } = useGeolocation();
  const [radiusKm, setRadiusKm] = useState(DEFAULT_RADIUS_KM);
  const [source, setSource] = useState(null); // 'gps' | 'city' | null

  const detect = useCallback(() => {
    setSource('gps');
    runDetect();
  }, [runDetect]);

  /** Manual fallback: use a published city centre as the search origin. */
  const useCity = useCallback(
    (name) => {
      const city = cities.find((c) => c.city.toLowerCase() === String(name || '').toLowerCase());
      if (!city || city.lat == null || city.lng == null) return false;
      setSource('city');
      setCity(city.city);
      setManual({ lat: city.lat, lng: city.lng, accuracy: null });
      return true;
    },
    [cities, setCity, setManual],
  );

  const clear = useCallback(() => {
    setSource(null);
    reset();
  }, [reset]);

  const value = useMemo(
    () => ({
      coords,
      status,
      error,
      radiusKm,
      setRadiusKm,
      detect,
      useCity,
      clear,
      source,
      active: Boolean(coords),
    }),
    [coords, status, error, radiusKm, detect, useCity, clear, source],
  );

  return <LocationContext.Provider value={value}>{children}</LocationContext.Provider>;
}

export function useLocation() {
  const ctx = useContext(LocationContext);
  if (!ctx) throw new Error('useLocation must be used inside LocationProvider');
  return ctx;
}
