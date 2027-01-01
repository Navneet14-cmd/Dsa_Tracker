import axios from 'axios';
import { useAuthStore } from '../store/useAuthStore';
import { currentServerUrl } from '../store/useSettingsStore';

export const api = axios.create({
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Syncing waits for LeetCode and GitHub, so it can take a while.
export const SYNC_TIMEOUT_MS = 120000;

/** Checks an address before it is saved. Throws a message worth showing. */
export async function testServer(url: string): Promise<void> {
  let body: any;
  try {
    body = (await axios.get(`${url}/health`, { timeout: 6000 })).data;
  } catch (err: any) {
    throw new Error(
      err.response
        ? `Something answered at ${url}, but not a healthy DSA Tracker server (${err.response.status}).`
        : `No answer from ${url}. Check the address, that the server is running, and that Tailscale or Wi-Fi is on.`
    );
  }
  if (body?.status !== 'ok') throw new Error(`${url} isn't a DSA Tracker server.`);
}

// Device IANA time zone (e.g. "Asia/Kolkata"), sent to endpoints that group by
// calendar day (upcoming revisions, streaks, heatmap). Undefined => server uses UTC.
export const deviceTimeZone = (): string | undefined => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
};

// Request interceptor to automatically attach authorization header
api.interceptors.request.use(
  (config) => {
    // Read on every request, so changing the server needs no restart.
    config.baseURL = currentServerUrl();
    if (!config.baseURL) return Promise.reject(new Error('Set the server address first (Server settings).'));
    const token = useAuthStore.getState().token;
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor to catch 401 Unauthorized errors and force log out
api.interceptors.response.use(
  (response) => {
    return response;
  },
  async (error) => {
    // If the server returns 401 Unauthorized, automatically log out
    if (error.response && error.response.status === 401) {
      console.warn('[API Interceptor] Received 401 Unauthorized. Clearing auth store...');
      await useAuthStore.getState().clearAuth();
    }
    return Promise.reject(error);
  }
);
