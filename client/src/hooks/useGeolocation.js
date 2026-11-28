import { useCallback, useRef, useState } from 'react';

/**
 * Browser geolocation for BuildPrice.
 *
 * Deliberately a one-shot request: we call getCurrentPosition() only when the
 * user presses a button, and never watchPosition(), so a customer is never
 * tracked continuously. Coordinates live in React state (memory) only — they
 * are never written to storage, the URL or any log.
 */

export const GEO_MESSAGES = {
  denied: 'Location permission was blocked. Search by city or PIN code instead.',
  unavailable: 'Your device could not work out a location. Try again or search by city.',
  timeout: 'Location detection timed out. Move somewhere open and retry, or search by city.',
  unsupported: 'This browser cannot detect location. Search by city or PIN code instead.',
  error: 'Location could not be detected. Please retry or search by city.',
};

export function useGeolocation() {
  const [status, setStatus] = useState('idle'); // idle | locating | success | denied | unavailable | timeout | unsupported | error
  const [coords, setCoords] = useState(null);
  const [error, setError] = useState(null);
  const requestId = useRef(0);

  const detect = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setStatus('unsupported');
      setError(GEO_MESSAGES.unsupported);
      return;
    }

    const id = requestId.current + 1;
    requestId.current = id;
    setStatus('locating');
    setError(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (requestId.current !== id) return;
        const { latitude, longitude, accuracy } = position.coords;
        setCoords({
          lat: Number(latitude.toFixed(6)),
          lng: Number(longitude.toFixed(6)),
          accuracy: accuracy == null || Number.isNaN(accuracy) ? null : Math.round(accuracy),
        });
        setStatus('success');
        setError(null);
      },
      (err) => {
        if (requestId.current !== id) return;
        const kind =
          err.code === 1 ? 'denied' : err.code === 2 ? 'unavailable' : err.code === 3 ? 'timeout' : 'error';
        setStatus(kind);
        setError(GEO_MESSAGES[kind]);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  }, []);

  /** Set coordinates from a manual source (e.g. a chosen city centre). */
  const setManual = useCallback((next) => {
    requestId.current += 1; // cancel any in-flight GPS request
    setCoords(next);
    setStatus(next ? 'success' : 'idle');
    setError(null);
  }, []);

  const reset = useCallback(() => {
    requestId.current += 1;
    setCoords(null);
    setStatus('idle');
    setError(null);
  }, []);

  return { status, coords, error, detect, setManual, reset };
}
