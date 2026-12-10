import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

/** Load a GET endpoint; returns { data, error, reload, setData }. Pass null url to skip. */
export function useApi(url, { interval } = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const urlRef = useRef(url);
  urlRef.current = url;
  const reload = useCallback(() => {
    if (!urlRef.current) return Promise.resolve();
    return api.get(urlRef.current).then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message));
  }, []);
  useEffect(() => { reload(); }, [url, reload]);
  useEffect(() => {
    if (!interval) return undefined;
    const t = setInterval(reload, interval);
    return () => clearInterval(t);
  }, [interval, reload]);
  return { data, error, reload, setData };
}

/** Re-render every `ms` (for live timers). */
export function useTick(ms = 1000) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

/** Run an async action with busy + error state. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = useCallback(async (fn) => {
    setBusy(true);
    setError('');
    try { return await fn(); } catch (e) { setError(e.message); return undefined; } finally { setBusy(false); }
  }, []);
  return { busy, error, setError, run };
}
