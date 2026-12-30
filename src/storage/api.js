// Requests to the server of server mode. In local mode the only request is GET /api/config at start-up. On a static
// web server the build's own file api/config (public/api/config) answers local mode; a host without it answers 404
// (or with a page that is not JSON), which also means local mode: the application keeps the plan in the browser.

import { safeUrl } from '../session.js';

/** Header every change must carry; browsers cannot send it from another site (CSRF protection). */
const CSRF_HEADER = 'X-Requested-With';
const CSRF_VALUE = 'business-calendar';

/** Fired when the server says the session has ended. */
export const SESSION_ENDED_EVENT = 'bcal:session-ended';

export class ApiError extends Error {
  /**
   * @param {number} status HTTP status, or 0 when the server could not be reached
   * @param {{ error?: string, message?: string } & Record<string, unknown>} [body]
   */
  constructor(status, body = {}) {
    super(body.message ?? (status ? `HTTP ${status}` : 'The server cannot be reached'));
    this.status = status;
    this.body = body;
    this.code = body.error ?? (status ? 'error' : 'network');
  }

  /** What the user is told: network, session, forbidden, conflict or invalid. */
  get problem() {
    if (this.status === 0 || this.status >= 500) return 'network';
    if (this.status === 401) return 'session';
    if (this.status === 403) return 'forbidden';
    if (this.status === 409) return 'conflict';
    return 'invalid';
  }

  /** Whether trying again later can help: the change is kept until then. */
  get retry() {
    return this.status === 0 || this.status === 401 || this.status >= 500;
  }
}

/** A JSON request to the server, with the session cookie and the CSRF header (and any extra headers). Throws ApiError. */
export async function request(method, path, body, extraHeaders = {}) {
  const headers = { Accept: 'application/json', ...extraHeaders, [CSRF_HEADER]: CSRF_VALUE };
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = typeof body === 'string' ? body : JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, { method, headers, body: payload, credentials: 'same-origin', cache: 'no-store' });
  } catch {
    throw new ApiError(0);
  }
  if (res.status === 204) return undefined;
  const data = await res.json().catch(() => undefined);
  if (!res.ok) {
    if (res.status === 401 && typeof window !== 'undefined') window.dispatchEvent(new Event(SESSION_ENDED_EVENT));
    throw new ApiError(res.status, data && typeof data === 'object' ? data : {});
  }
  return data;
}

/**
 * Remembered in this browser while the server says server mode. The page also opens without a connection (sw.js), and it
 * must not then start an empty local plan in place of the shared one.
 */
export const SERVER_KEY = 'business-calendar:server';

function serverRemembered() {
  try {
    return localStorage.getItem(SERVER_KEY) === '1';
  } catch {
    return false;
  }
}

function rememberServer(on) {
  try {
    if (on) localStorage.setItem(SERVER_KEY, '1');
    else localStorage.removeItem(SERVER_KEY);
  } catch {
    // Storage can be unavailable, for example in some private browsing modes.
  }
}

/**
 * How to run: { mode: 'server', providerName, suiteUrl, suiteLayer, suiteTasks } when the server says so; { mode: 'local' } when there is
 * no such server (404 or another refusal, an answer that is not JSON, as from a static host, or no connection);
 * { mode: 'unavailable' } when a server is there but failing (5xx), or cannot be reached and this browser has used
 * server mode here, so that nobody works in a local plan by mistake.
 */
export async function detectMode() {
  let res;
  try {
    res = await fetch('/api/config', { headers: { Accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store' });
  } catch {
    return { mode: serverRemembered() ? 'unavailable' : 'local' };
  }
  if (res.status >= 500) return { mode: 'unavailable' };
  const body = res.ok ? await res.json().catch(() => null) : null;
  const server = body?.mode === 'server';
  rememberServer(server);
  if (!server) return { mode: 'local' };
  return {
    mode: 'server',
    providerName: typeof body.providerName === 'string' && body.providerName.trim() ? body.providerName.trim() : null,
    suiteUrl: safeUrl(body.suiteUrl),
    // Whether the server shows the other apps' deadlines (SUITE_AGENDA_URLS).
    suiteLayer: body.suiteLayer === true,
    // Whether occurrences can be sent as tasks to other apps (SUITE_TASK_URLS).
    suiteTasks: body.suiteTasks === true,
  };
}
