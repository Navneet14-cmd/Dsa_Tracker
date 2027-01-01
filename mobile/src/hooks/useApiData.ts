import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { errorMessage, getWithCache } from '../lib/cache';

/**
 * Loads a GET endpoint whenever the screen gains focus (or the path/params
 * change). `data` survives failed refreshes; `error` and `savedAt` say when
 * what's on screen is old, so a screen never mistakes a failure for "empty".
 */
export function useApiData<T>(path: string, params?: Record<string, string | number | boolean | undefined>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(0);
  const paramsKey = JSON.stringify(params ?? {});

  const load = useCallback(async () => {
    const id = ++latest.current;
    try {
      const res = await getWithCache<T>(path, JSON.parse(paramsKey));
      if (id !== latest.current) return;
      setData(res.data);
      setSavedAt(res.savedAt);
      setError(res.error);
    } catch (err) {
      if (id !== latest.current) return;
      setError(errorMessage(err));
    } finally {
      if (id === latest.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [path, paramsKey]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const refresh = useCallback(() => {
    setRefreshing(true);
    return load();
  }, [load]);

  return { data, setData, error, savedAt, loading, refreshing, reload: load, refresh };
}
