import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api';

/**
 * Small data-fetching hook with loading/error state and manual refetch.
 * `path` may be null to skip fetching (e.g. waiting on a dependency).
 */
export function useApi(path, { deps = [], enabled = true } = {}) {
  const [state, setState] = useState({ data: null, loading: Boolean(path) && enabled, error: null });
  const [nonce, setNonce] = useState(0);
  const controllerRef = useRef(null);

  useEffect(() => {
    if (!path || !enabled) {
      setState({ data: null, loading: false, error: null });
      return undefined;
    }

    const controller = new AbortController();
    controllerRef.current?.abort();
    controllerRef.current = controller;

    setState((prev) => ({ data: prev.data, loading: true, error: null }));

    import('../api')
      .then(({ get }) => get(path, { signal: controller.signal }))
      .then((data) => {
        if (!controller.signal.aborted) setState({ data, loading: false, error: null });
      })
      .catch((err) => {
        if (controller.signal.aborted || err.name === 'AbortError') return;
        setState({ data: null, loading: false, error: err instanceof ApiError ? err : new ApiError(err.message) });
      });

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, enabled, nonce, ...deps]);

  const refetch = useCallback(() => setNonce((n) => n + 1), []);

  return { ...state, refetch, setData: (data) => setState((s) => ({ ...s, data })) };
}

export function useDebounced(value, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
