import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client.js';

/** Fetch JSON from the API; re-fetches when `path` changes. `poll` (ms) keeps it fresh while `pollWhile(data)` is true. */
export function useApi(path, { poll, pollWhile } = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const pollRef = useRef(pollWhile);
  pollRef.current = pollWhile;

  const load = useCallback(async () => {
    if (!path) return;
    try {
      const d = await api.get(path);
      setData(d);
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  useEffect(() => {
    if (!poll) return undefined;
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (!pollRef.current || pollRef.current(data)) load();
    }, poll);
    return () => clearInterval(t);
  }, [poll, load, data]);

  return { data, error, loading, reload: load, setData };
}

/** Undo/redo history for an editable value. */
export function useHistory(initial) {
  const [state, setState] = useState({ past: [], present: initial, future: [] });
  const set = useCallback((updater, { merge } = {}) => {
    setState((s) => {
      const next = typeof updater === 'function' ? updater(s.present) : updater;
      if (next === s.present) return s;
      // `merge` coalesces rapid changes (slider drags, typing) into one undo step
      const past = merge && s.mergeKey === merge ? s.past : [...s.past, s.present].slice(-100);
      return { past, present: next, future: [], mergeKey: merge };
    });
  }, []);
  const undo = useCallback(() => setState((s) => (s.past.length ? { past: s.past.slice(0, -1), present: s.past[s.past.length - 1], future: [s.present, ...s.future] } : s)), []);
  const redo = useCallback(() => setState((s) => (s.future.length ? { past: [...s.past, s.present], present: s.future[0], future: s.future.slice(1) } : s)), []);
  const reset = useCallback((v) => setState({ past: [], present: v, future: [] }), []);
  return { value: state.present, set, undo, redo, reset, canUndo: state.past.length > 0, canRedo: state.future.length > 0 };
}
