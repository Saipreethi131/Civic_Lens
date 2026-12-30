import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Loads `fn()` now and again every `interval` ms (paused while the tab is hidden).
 * Keeps showing the last data if a refresh fails; `error` is set so the page can say so.
 */
export function usePolling(fn, deps = [], interval = 15000) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const load = useCallback(async () => {
    try {
      const data = await fnRef.current();
      setState({ data, error: null, loading: false });
    } catch (error) {
      if (error?.name === 'AbortError') return;
      setState((s) => ({ ...s, error, loading: false }));
    }
  }, []);

  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    const run = () => alive && !document.hidden && load();
    load();
    const t = setInterval(run, interval);
    document.addEventListener('visibilitychange', run);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener('visibilitychange', run);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, interval, load]);

  return { ...state, reload: load };
}
