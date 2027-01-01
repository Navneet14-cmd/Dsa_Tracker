import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from '../services/api';

/**
 * Last good response of each GET, kept on the phone so every screen still has
 * something to show when the server can't be reached.
 */
const PREFIX = 'api-cache:v1:';

type Params = Record<string, string | number | boolean | undefined>;

const cacheKey = (path: string, params?: Params) => {
  const entries = Object.entries(params ?? {})
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `${PREFIX}${path}?${JSON.stringify(entries)}`;
};

export interface Loaded<T> {
  data: T;
  /** Set when `data` came from the phone's copy because the request failed. */
  savedAt: number | null;
  error: string | null;
}

/** Message worth showing for a failed request. */
export function errorMessage(err: any, fallback = 'Something went wrong.'): string {
  if (err?.response) return err.response.data?.message || `The server answered with an error (${err.response.status}).`;
  if (err?.request || err?.code === 'ERR_NETWORK' || err?.code === 'ECONNABORTED') {
    return "Can't reach the server. Check that it's running and that you're on the same network or Tailscale.";
  }
  return err?.message || fallback;
}

/** GET with a fallback to the last saved response. Throws when there is neither. */
export async function getWithCache<T>(path: string, params?: Params, options: { save?: boolean } = {}): Promise<Loaded<T>> {
  const key = cacheKey(path, params);
  try {
    const { data } = await api.get<T>(path, { params });
    if (options.save !== false) {
      AsyncStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data })).catch(() => {});
    }
    return { data, savedAt: null, error: null };
  } catch (err: any) {
    // 401 logs the user out (see api.ts) and 404 means it is really gone.
    const status = err?.response?.status;
    if (status !== 401 && status !== 404) {
      const raw = await AsyncStorage.getItem(key).catch(() => null);
      if (raw) {
        const saved = JSON.parse(raw);
        return { data: saved.data as T, savedAt: saved.savedAt, error: errorMessage(err) };
      }
    }
    throw err;
  }
}
