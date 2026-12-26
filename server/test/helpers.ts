import { expect } from 'vitest';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { buildApp } from '../src/app.ts';
import { loadConfig, type Config } from '../src/config.ts';
import { openDatabase, type Db } from '../src/db/database.ts';
import { CSRF_HEADER, CSRF_VALUE } from '../src/http.ts';
import { SESSION_COOKIE } from '../src/auth/sessions.ts';
import { LANGUAGE_COOKIE } from '../src/routes/auth.ts';
import { OIDC_COOKIE } from '../src/routes/sso.ts';
import { person, type Claims, type FakeProvider } from './oidc-provider.ts';

export const CLIENT_ID = 'business-calendar';
export const PUBLIC_URL = 'https://calendar.example.test';
export const SUITE_URL = 'https://suite.example.test';

export interface TestApp {
  app: FastifyInstance;
  db: Db | null;
  config: Config;
  clock: { now: Date };
}

/** Settings of server mode against the fake provider. */
export function serverEnv(provider: FakeProvider, extra: Record<string, string> = {}): Record<string, string> {
  return {
    NODE_ENV: 'test',
    OIDC_ISSUER: provider.issuer,
    OIDC_CLIENT_SECRET: 'test-secret',
    OIDC_PROVIDER_NAME: 'Business Suite',
    PUBLIC_URL,
    SUITE_URL,
    ...extra,
  };
}

/** An app in server mode (with a provider) or in local mode (without), on an in-memory database. */
export async function makeApp(
  provider: FakeProvider | null,
  now = new Date('2027-06-15T09:00:00'),
  overrides: Partial<Config> = {},
  deps: { suiteCallTimeoutMs?: number } = {},
): Promise<TestApp> {
  const config: Config = {
    ...loadConfig(provider ? serverEnv(provider) : { NODE_ENV: 'test' }),
    clientDir: null,
    // Tests move the clock by days; keep sessions alive across those jumps.
    sessionIdleMinutes: 60 * 24 * 365,
    sessionMaxHours: 24 * 365,
    ...overrides,
  };
  const db = config.mode === 'server' ? openDatabase(':memory:') : null;
  const clock = { now };
  const app = await buildApp({ config, db, now: () => clock.now, ...deps });
  return { app, db, config, clock };
}

export const cookieOf = (setCookie: string | string[] | undefined, name: string) =>
  ([] as string[]).concat(setCookie ?? []).find((c) => c.startsWith(`${name}=`));

/** A tiny HTTP client that keeps the session cookie and sends the CSRF header, like the web client. */
export class Client {
  cookie = '';
  /** The cookie that carries the language of the sign-in to the page, as `name=value`. */
  language = '';
  private readonly app: FastifyInstance;

  constructor(app: FastifyInstance) {
    this.app = app;
  }

  async request(method: InjectOptions['method'], url: string, body?: unknown, extraHeaders: Record<string, string> = {}) {
    const headers: Record<string, string> = { [CSRF_HEADER]: CSRF_VALUE, ...extraHeaders };
    if (this.cookie) headers.cookie = [this.cookie, this.language].filter(Boolean).join('; ');
    // A string body is sent as it is, like a backup file.
    if (typeof body === 'string') headers['content-type'] = 'application/json';
    const res = await this.app.inject({ method, url, headers, ...(body !== undefined ? { payload: body as string | object } : {}) });
    if (cookieOf(res.headers['set-cookie'], LANGUAGE_COOKIE)?.includes('Max-Age=0')) this.language = '';
    const session = cookieOf(res.headers['set-cookie'], SESSION_COOKIE);
    if (session) {
      const value = session.split(';')[0]!;
      this.cookie = value.endsWith('=') ? '' : value;
    }
    return res;
  }

  get(url: string) {
    return this.request('GET', url);
  }
  post(url: string, body?: unknown) {
    return this.request('POST', url, body ?? {});
  }
  put(url: string, body: unknown) {
    return this.request('PUT', url, body);
  }
  delete(url: string) {
    return this.request('DELETE', url);
  }
}

/** The browser's side of the authorization code flow, with an ID token made from `claims`. */
export async function signIn(
  t: TestApp,
  provider: FakeProvider,
  claims: Claims | ((nonce: string) => Promise<string>),
  opts: { lang?: string; next?: string; chosen?: string } = {},
) {
  const start = await t.app.inject({ method: 'GET', url: `/auth/oidc/login?next=${encodeURIComponent(opts.next ?? '/#/settings')}${opts.chosen === undefined ? '' : `&lang=${opts.chosen}`}` });
  expect(start.statusCode, start.body).toBe(303);
  const auth = new URL(String(start.headers.location));
  const stateCookie = cookieOf(start.headers['set-cookie'], OIDC_COOKIE)!;
  const q = auth.searchParams;
  const idToken = typeof claims === 'function' ? await claims(q.get('nonce')!) : await provider.sign({ ...claims, nonce: q.get('nonce') });
  const code = `code-${Math.random()}`;
  provider.expectCode(code, idToken, q.get('code_challenge')!);
  const callback = await t.app.inject({
    method: 'GET',
    url: `/auth/oidc/callback?code=${code}&state=${encodeURIComponent(q.get('state')!)}`,
    headers: { cookie: stateCookie.split(';')[0]!, ...(opts.lang ? { 'accept-language': opts.lang } : {}) },
  });
  const session = cookieOf(callback.headers['set-cookie'], SESSION_COOKIE);
  const client = new Client(t.app);
  client.language = cookieOf(callback.headers['set-cookie'], LANGUAGE_COOKIE)?.split(';')[0] ?? '';
  if (session) client.cookie = session.split(';')[0]!;
  return { start, auth, stateCookie, callback, session, client, state: q.get('state')! };
}

/** A signed-in client with a role. */
export async function as(t: TestApp, provider: FakeProvider, role: string, name = role): Promise<Client> {
  const { client, callback } = await signIn(t, provider, person(`sub-${name}`, `${name}@example.com`, CLIENT_ID, role));
  expect(callback.statusCode, callback.body).toBe(303);
  return client;
}

/** A small valid plan, as stored records. */
export const PLAN = {
  categories: [
    { id: 'finance', name: 'Financial administration', color: '#2563eb' },
    { id: 'sales', name: 'Sales', color: '#16a34a' },
  ],
  persons: [{ id: 'p1', name: 'Aino Virtanen' }],
  activities: [
    {
      id: 'vat',
      title: 'VAT return',
      description: '',
      categoryId: 'finance',
      personId: 'p1',
      date: '2027-01-12',
      recurrence: 'monthly',
      until: '',
      deadline: true,
      done: { '2027-01-12': '2027-01-11T10:00:00.000Z' },
      createdAt: '2027-01-01T08:00:00.000Z',
      updatedAt: '2027-01-11T10:00:00.000Z',
    },
  ],
  templates: [
    {
      id: 'own',
      builtIn: false,
      name: 'Our year',
      description: '',
      items: [{ title: 'Review', description: '', categoryId: 'sales', month: 3, day: 1, recurrence: 'yearly', deadline: false }],
    },
  ],
};

export function backupFile(plan: object = PLAN, settings: object = { language: 'en', theme: 'system', upcomingDays: 30 }): string {
  return JSON.stringify({ format: 'business-calendar-backup', version: 1, exportedAt: '2027-06-01T00:00:00.000Z', settings, ...plan });
}
