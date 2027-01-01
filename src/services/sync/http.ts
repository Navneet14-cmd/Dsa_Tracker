import { HttpError } from '../../lib/errors';

export type FetchFn = typeof fetch;

/** A problem with an outside service that is safe to show to the user. */
export class UpstreamError extends HttpError {
  constructor(message: string, status = 502) {
    super(status, message, 'UPSTREAM_ERROR');
  }
}

export async function fetchWithTimeout(fetchFn: FetchFn, service: string, url: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetchFn(url, { ...init, signal: AbortSignal.timeout(15_000) });
  } catch (err) {
    const timedOut = (err as Error).name === 'TimeoutError';
    throw new UpstreamError(timedOut ? `${service} took too long to answer.` : `Couldn't reach ${service}. Is the server online?`);
  }
}
