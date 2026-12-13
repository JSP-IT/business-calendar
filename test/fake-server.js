// A stand-in for the server of server mode, for client tests: fetch is replaced with a function that answers the
// API from memory, with record versions and conflicts like the real server.
import { vi } from 'vitest';

const KINDS = ['categories', 'persons', 'activities', 'templates'];

export function response(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      if (body === undefined) throw new SyntaxError('No JSON');
      return body;
    },
  };
}

/**
 * @param {{ categories?: object[], persons?: object[], activities?: object[], templates?: object[] }} plan
 * @param {{ user?: object | null }} options
 */
export function fakeServer(plan = {}, { user = { name: 'Anna Admin', email: 'anna@example.com', role: 'admin' } } = {}) {
  const server = {
    user,
    records: Object.fromEntries(KINDS.map((k) => [k, new Map((plan[k] ?? []).map((r) => [r.id, { data: structuredClone(r), version: 1 }]))])),
    /** Every request as "METHOD path". */
    calls: [],
    /** Request headers of every request. */
    headers: [],
    /** Bodies of every request with a body. */
    bodies: [],
    /** When set, answers instead of the server: (method, path) => response or undefined. */
    intercept: null,
    config: { mode: 'server', providerName: 'JSP-IT Business Suite', suiteUrl: 'https://suite.example.test/' },
    status: null,
    backups: [],
    /** The occurrences sent as tasks to other apps, as GET /api/data gives them. */
    suiteTasks: [],
    plan() {
      return Object.fromEntries(KINDS.map((k) => [k, [...server.records[k].values()].map((r) => r.data)]));
    },
  };

  server.fetch = vi.fn(async (path, options = {}) => {
    const method = options.method ?? 'GET';
    server.calls.push(`${method} ${path}`);
    server.headers.push(options.headers ?? {});
    if (options.body !== undefined) server.bodies.push(options.body);
    const intercepted = server.intercept?.(method, path, options);
    if (intercepted) return intercepted;
    if (path === '/api/config') return response(200, server.config);
    if (path === '/api/auth/status') return response(200, server.status ?? { user: server.user, sso: { providerName: 'JSP-IT Business Suite' }, suiteUrl: server.config.suiteUrl, ssoAuto: !server.user, signedOut: false });
    if (path === '/api/auth/logout') return response(200, { ok: true, logoutUrl: 'https://auth.example.test/logout' });
    if (!server.user) return response(401, { error: 'unauthenticated' });
    if (path === '/api/data' && method === 'GET') {
      const versions = Object.fromEntries(KINDS.map((k) => [k, Object.fromEntries([...server.records[k]].map(([id, r]) => [id, r.version]))]));
      return response(200, { ...server.plan(), versions, suiteTasks: structuredClone(server.suiteTasks) });
    }
    if (path === '/api/backup' && method === 'GET') {
      return response(200, { format: 'business-calendar-backup', version: 1, exportedAt: '2027-06-15T00:00:00.000Z', settings: { language: 'en', theme: 'system', upcomingDays: 30 }, ...server.plan() });
    }
    const editor = server.user.role === 'editor' || server.user.role === 'admin';
    if (path === '/api/backup' && method === 'POST') {
      if (server.user.role !== 'admin') return response(403, { error: 'forbidden' });
      const file = JSON.parse(options.body);
      server.backups.push(file);
      for (const k of KINDS) {
        const old = server.records[k];
        server.records[k] = new Map(file[k].map((r) => [r.id, { data: r, version: (old.get(r.id)?.version ?? 0) + 1 }]));
      }
      return response(200, { ok: true });
    }
    const match = /^\/api\/(\w+)\/([^/]+)$/.exec(path);
    if (match && KINDS.includes(match[1])) {
      if (!editor) return response(403, { error: 'forbidden' });
      const [, kind, id] = match;
      const current = server.records[kind].get(decodeURIComponent(id));
      if (method === 'DELETE') {
        if (!current) return response(404, { error: 'not_found' });
        server.records[kind].delete(decodeURIComponent(id));
        return response(204);
      }
      const body = JSON.parse(options.body);
      if ((current?.version ?? 0) !== body.version) return response(409, { error: 'conflict', current: current ? { data: current.data, version: current.version } : null });
      const saved = { data: body.data, version: (current?.version ?? 0) + 1 };
      server.records[kind].set(decodeURIComponent(id), saved);
      return response(200, saved);
    }
    return response(404, { error: 'not_found' });
  });
  vi.stubGlobal('fetch', server.fetch);
  return server;
}

/** Writes made by the client, without the reads. */
export const writes = (server) => server.calls.filter((c) => !c.startsWith('GET '));
