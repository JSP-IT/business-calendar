// The layer of other apps' deadlines: SUITE_AGENDA_URLS, the person's tokens in the session and their refresh, the
// calls to other apps (fakes) and what the web client gets from GET /api/suite-layer.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { TokenSealer } from '../src/auth/tokens.ts';
import { appOfUrl, readAgenda, splitRange } from '../src/services/suite-layer.ts';
import { as, Client, CLIENT_ID, makeApp, signIn, type TestApp } from './helpers.ts';
import { agenda, agendaItem, startFakeApp, type FakeApp } from './fake-apps.ts';
import { person, startProvider, type FakeProvider } from './oidc-provider.ts';

let provider: FakeProvider;
const apps: FakeApp[] = [];
beforeAll(async () => {
  provider = await startProvider();
});
afterAll(async () => {
  await provider.close();
});
beforeEach(() => {
  Object.assign(provider.tokens, { lifetime: 300, refresh: 'ok', refreshDelayMs: 0, refreshToken: true, refreshIdToken: null });
  provider.refreshRequests.length = 0;
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.close()));
});

const START = new Date('2027-06-15T09:00:00');

async function fakeApp(app: string, answer?: Parameters<typeof startFakeApp>[1]): Promise<FakeApp> {
  const fake = await startFakeApp(app, answer);
  apps.push(fake);
  return fake;
}

/** An app in server mode that shows the agendas of `urls`. */
const layerApp = (urls: string[], timeoutMs?: number) => makeApp(provider, new Date(START), { suiteAgendaUrls: urls }, { suiteCallTimeoutMs: timeoutMs ?? 2000 });

const sealed = (t: TestApp) => (t.db!.prepare('SELECT suite_tokens FROM sessions').all() as { suite_tokens: string }[]).map((r) => r.suite_tokens);

type Layer = {
  items: { app: string; appName: string; id: string; date: string; time: string; allDay: boolean; title: string; detail?: string; tone: string; url: string | null }[];
  sources: { app: string; appName: string; state: string }[];
  signIn: boolean;
};
const layer = async (c: Client, from = '2027-06-01', to = '2027-06-30', lang?: string): Promise<Layer> => {
  const res = await c.request('GET', `/api/suite-layer?from=${from}&to=${to}`, undefined, lang ? { 'accept-language': lang } : {});
  expect(res.statusCode, res.body).toBe(200);
  expect(res.headers['cache-control']).toBe('no-store');
  return res.json() as Layer;
};

describe('SUITE_AGENDA_URLS', () => {
  const sso = { OIDC_ISSUER: 'https://auth.example.test/realms/suite', OIDC_CLIENT_SECRET: 's', PUBLIC_URL: 'https://calendar.example.test' };

  it('takes comma-separated http(s) base URLs, without trailing slashes, duplicates or the calendar itself', () => {
    expect(
      loadConfig({
        ...sso,
        SUITE_AGENDA_URLS:
          ' http://business-checklists:8000/ , https://meetings.example.test//,http://business-checklists:8000,,https://calendar.example.test/,http://business-calendar:8080 ,https://apps.example.test/booking/',
      }).suiteAgendaUrls,
    ).toEqual(['http://business-checklists:8000', 'https://meetings.example.test', 'https://apps.example.test/booking']);
    expect(loadConfig(sso).suiteAgendaUrls).toEqual([]);
    expect(loadConfig({ ...sso, SUITE_AGENDA_URLS: ' , ' }).suiteAgendaUrls).toEqual([]);
  });

  it('refuses to start with an address that is not http(s)', () => {
    expect(() => loadConfig({ ...sso, SUITE_AGENDA_URLS: 'https://ok.example.test,ftp://files.example.test' })).toThrow(/SUITE_AGENDA_URLS must start with https:\/\/ or http:\/\//);
    expect(() => loadConfig({ ...sso, SUITE_AGENDA_URLS: 'checklists:8000' })).toThrow(/SUITE_AGENDA_URLS/);
    expect(() => loadConfig({ ...sso, SUITE_AGENDA_URLS: 'not a url' })).toThrow(/SUITE_AGENDA_URLS must be an absolute/);
    expect(() => loadConfig({ ...sso, SUITE_AGENDA_URLS: 'https://user:pw@apps.example.test' })).toThrow(/SUITE_AGENDA_URLS must not have/);
    const many = Array.from({ length: 21 }, (_, i) => `https://app${i}.example.test`).join(',');
    expect(() => loadConfig({ ...sso, SUITE_AGENDA_URLS: many })).toThrow(/at most 20/);
  });

  it('is off without single sign-on (local mode)', () => {
    expect(loadConfig({ SUITE_AGENDA_URLS: 'https://checklists.example.test' }).suiteAgendaUrls).toEqual([]);
  });
});

describe('without the setting', () => {
  it('hides the layer, and keeps no tokens without SUITE_URL either', async () => {
    const t = await makeApp(provider, undefined, { suiteUrl: null, suiteInternalUrl: null });
    expect((await t.app.inject({ method: 'GET', url: '/api/config' })).json()).toMatchObject({ suiteLayer: false });
    const c = await as(t, provider, 'viewer');
    expect((await c.get('/api/auth/status')).json()).toMatchObject({ suiteLayer: false });
    expect((await c.get('/api/suite-layer?from=2027-06-01&to=2027-06-30')).statusCode).toBe(404);
    expect(sealed(t)).toEqual(['']);
  });

  it('has no layer in local mode', async () => {
    const t = await makeApp(null, undefined, { suiteAgendaUrls: ['http://127.0.0.1:9'] });
    expect((await t.app.inject({ method: 'GET', url: '/api/config' })).json()).toEqual({ mode: 'local' });
    expect((await t.app.inject({ method: 'GET', url: '/api/suite-layer?from=2027-06-01&to=2027-06-30' })).statusCode).toBe(404);
  });
});

describe('the person’s tokens', () => {
  it('are kept sealed in the server-side session, never sent to the browser, and go at sign-out', async () => {
    const checklists = await fakeApp('business-checklists');
    const t = await layerApp([checklists.url]);
    const { callback, client } = await signIn(t, provider, person('sub-v', 'viewer@example.com', CLIENT_ID, 'viewer'));
    expect(callback.statusCode).toBe(303);
    const [stored] = sealed(t);
    expect(stored).toMatch(/^v1\./);
    expect(stored).not.toContain('access-');
    expect(stored).not.toContain('refresh-');
    const token = client.cookie.split('=')[1]!;
    const hash = (t.db!.prepare('SELECT token_hash FROM sessions').get() as { token_hash: string }).token_hash;
    expect(new TokenSealer('test-secret').open(stored!, hash)).toMatchObject({ accessToken: provider.issued.at(-1), refreshToken: expect.stringMatching(/^refresh-/) });
    // Bound to its session and to the client secret.
    expect(new TokenSealer('test-secret').open(stored!, 'another-session')).toBeNull();
    expect(new TokenSealer('other-secret').open(stored!, hash)).toBeNull();
    expect(token).toHaveLength(43);

    const answers = [
      callback,
      await client.get('/api/auth/status'),
      await client.get('/api/config'),
      await client.get('/api/data'),
      await client.get('/api/suite-layer?from=2027-06-01&to=2027-06-30'),
    ];
    for (const res of answers) {
      const all = `${JSON.stringify(res.headers)}${res.body}`;
      expect(all).not.toMatch(/access-\d|refresh-\d/);
    }
    expect(checklists.requests[0]!.authorization).toBe(`Bearer ${provider.issued.at(-1)}`);

    const out = await client.post('/api/auth/logout');
    expect(out.statusCode).toBe(200);
    expect(t.db!.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 0 });
  });

  it('are refreshed when the access token expires, and the new one is used', async () => {
    const checklists = await fakeApp('business-checklists');
    const t = await layerApp([checklists.url]);
    const c = await as(t, provider, 'viewer');
    const first = provider.issued.at(-1)!;
    await layer(c);
    expect(checklists.requests.at(-1)!.authorization).toBe(`Bearer ${first}`);
    expect(provider.refreshRequests).toHaveLength(0);

    // 4 minutes 40 seconds later the token has less than 30 seconds left.
    t.clock.now = new Date(START.getTime() + 280_000);
    await layer(c, '2027-07-01', '2027-07-31');
    expect(provider.refreshRequests).toHaveLength(1);
    const refresh = provider.refreshRequests[0]!;
    expect(refresh.get('grant_type')).toBe('refresh_token');
    expect(refresh.get('client_id')).toBe(CLIENT_ID);
    expect(refresh.get('client_secret')).toBe('test-secret');
    expect(refresh.get('refresh_token')).toMatch(/^refresh-/);
    const second = provider.issued.at(-1)!;
    expect(second).not.toBe(first);
    expect(checklists.requests.at(-1)!.authorization).toBe(`Bearer ${second}`);

    // The new token is kept: no refresh until it expires in turn.
    await layer(c, '2027-08-01', '2027-08-31');
    expect(provider.refreshRequests).toHaveLength(1);
    t.clock.now = new Date(START.getTime() + 280_000 + 301_000);
    await layer(c, '2027-09-01', '2027-09-30');
    expect(provider.refreshRequests).toHaveLength(2);
    expect(checklists.requests.at(-1)!.authorization).toBe(`Bearer ${provider.issued.at(-1)}`);
  });

  it('take the new ID token of a refresh for signing out', async () => {
    const checklists = await fakeApp('business-checklists');
    const t = await layerApp([checklists.url]);
    const c = await as(t, provider, 'viewer');
    const before = (t.db!.prepare('SELECT id_token FROM sessions').get() as { id_token: string }).id_token;
    provider.tokens.refreshIdToken = { ...person('sub-viewer', 'viewer@example.com', CLIENT_ID, 'viewer'), sid: 'refreshed' };
    t.clock.now = new Date(START.getTime() + 600_000);
    expect((await layer(c)).signIn).toBe(false);
    const after = (t.db!.prepare('SELECT id_token FROM sessions').get() as { id_token: string }).id_token;
    expect(after).not.toBe(before);
    expect(JSON.parse(Buffer.from(after.split('.')[1]!, 'base64url').toString())).toMatchObject({ sid: 'refreshed' });
    expect(checklists.requests[0]!.authorization).toBe(`Bearer ${provider.issued.at(-1)}`);
  });

  it('are refreshed once for parallel calls', async () => {
    const checklists = await fakeApp('business-checklists');
    const meetings = await fakeApp('meeting-minutes');
    const t = await layerApp([checklists.url, meetings.url]);
    const c = await as(t, provider, 'editor');
    t.clock.now = new Date(START.getTime() + 600_000);
    provider.tokens.refreshDelayMs = 150;
    const answers = await Promise.all([layer(c, '2027-01-01', '2027-12-31'), layer(c, '2027-06-01', '2027-06-30'), layer(c, '2027-07-01', '2027-07-31')]);
    expect(answers.every((a) => !a.signIn)).toBe(true);
    // One refresh token was used once; every call went out with the one new access token.
    expect(provider.refreshRequests).toHaveLength(1);
    const fresh = `Bearer ${provider.issued.at(-1)}`;
    expect([...checklists.requests, ...meetings.requests].every((r) => r.authorization === fresh)).toBe(true);
  });

  it('ask the person to sign in again when the refresh is refused, and are then forgotten', async () => {
    const checklists = await fakeApp('business-checklists');
    const t = await layerApp([checklists.url]);
    const c = await as(t, provider, 'viewer');
    t.clock.now = new Date(START.getTime() + 600_000);
    provider.tokens.refresh = 'refuse';
    expect(await layer(c)).toEqual({ items: [], sources: [], signIn: true });
    expect(checklists.requests).toHaveLength(0);
    expect(sealed(t)).toEqual(['']);
    // Nothing left to refresh with: no new attempt at the provider.
    expect(await layer(c, '2027-07-01', '2027-07-31')).toMatchObject({ signIn: true });
    expect(provider.refreshRequests).toHaveLength(1);
    // The rest of the app works as before.
    expect((await c.get('/api/data')).statusCode).toBe(200);
    // Signing in again brings new tokens.
    const again = await as(t, provider, 'viewer');
    expect((await layer(again)).signIn).toBe(false);
  });

  it('are kept when the provider is down, and refreshed when it is back', async () => {
    const checklists = await fakeApp('business-checklists');
    const t = await layerApp([checklists.url]);
    const c = await as(t, provider, 'viewer');
    t.clock.now = new Date(START.getTime() + 600_000);
    provider.tokens.refresh = 'down';
    expect((await layer(c)).signIn).toBe(true);
    expect(sealed(t)[0]).toMatch(/^v1\./);
    provider.tokens.refresh = 'ok';
    expect((await layer(c)).signIn).toBe(false);
    expect(checklists.requests).toHaveLength(1);
  });

  it('ask a session without tokens or without a refresh token to sign in again', async () => {
    const checklists = await fakeApp('business-checklists');
    const t = await layerApp([checklists.url]);
    const c = await as(t, provider, 'viewer');
    // A session from before this version has none.
    t.db!.prepare("UPDATE sessions SET suite_tokens = ''").run();
    expect(await layer(c)).toEqual({ items: [], sources: [], signIn: true });
    expect(checklists.requests).toHaveLength(0);

    provider.tokens.refreshToken = false;
    const d = await as(t, provider, 'viewer', 'other');
    expect((await layer(d)).signIn).toBe(false);
    t.clock.now = new Date(START.getTime() + 600_000);
    expect((await layer(d, '2027-07-01', '2027-07-31')).signIn).toBe(true);
    expect(provider.refreshRequests).toHaveLength(0);
  });
});

describe('GET /api/suite-layer', () => {
  it('needs a session and a valid range', async () => {
    const checklists = await fakeApp('business-checklists');
    const t = await layerApp([checklists.url]);
    expect((await new Client(t.app).get('/api/suite-layer?from=2027-06-01&to=2027-06-30')).statusCode).toBe(401);
    const c = await as(t, provider, 'viewer');
    for (const q of ['', '?from=2027-06-01', '?from=2027-06-31&to=2027-07-01', '?from=2027-07-01&to=2027-06-30', '?from=2027-01-01&to=2028-02-05', '?from=x&to=y']) {
      expect((await c.get(`/api/suite-layer${q}`)).statusCode, q).toBe(400);
    }
    // 400 days is the most.
    expect((await c.get('/api/suite-layer?from=2027-01-01&to=2028-02-04')).statusCode).toBe(200);
  });

  it('asks every app in parts of at most 92 days with the person’s token, language and the calendar’s time zone', async () => {
    const checklists = await fakeApp('business-checklists');
    const meetings = await fakeApp('meeting-minutes');
    const t = await layerApp([checklists.url, meetings.url]);
    const c = await as(t, provider, 'viewer');
    await layer(c, '2027-01-01', '2027-12-31', 'fi-FI,fi;q=0.9');
    for (const fake of [checklists, meetings]) {
      expect(fake.requests.map((r) => [r.path, r.query.get('from'), r.query.get('to'), r.query.get('tz')])).toEqual([
        ['/api/suite/agenda', '2027-01-01', '2027-04-02', 'Europe/Helsinki'],
        ['/api/suite/agenda', '2027-04-03', '2027-07-03', 'Europe/Helsinki'],
        ['/api/suite/agenda', '2027-07-04', '2027-10-03', 'Europe/Helsinki'],
        ['/api/suite/agenda', '2027-10-04', '2027-12-31', 'Europe/Helsinki'],
      ]);
      expect(fake.requests.every((r) => r.language === 'fi' && r.authorization === `Bearer ${provider.issued.at(-1)}`)).toBe(true);
    }
    expect(splitRange('2027-06-01', '2027-06-01')).toEqual([{ from: '2027-06-01', to: '2027-06-01' }]);
    expect(splitRange('2027-01-01', '2027-04-02')).toEqual([{ from: '2027-01-01', to: '2027-04-02' }]);
  });

  it('merges, de-duplicates and sorts the items, with the app and its name', async () => {
    const checklists = await fakeApp('business-checklists', (req) =>
      agenda('business-checklists', req, [
        agendaItem('schedule:7:2027-06-10', '2027-06-10', { title: 'Monthly safety round', detail: 'Office', tone: 'warning' }),
        // The same item twice: one in the answer.
        agendaItem('schedule:7:2027-06-10', '2027-06-10', { title: 'Monthly safety round' }),
        agendaItem('checklist:3', '2027-06-02', { title: 'Opening checklist' }),
      ]),
    );
    const meetings = await fakeApp('meeting-minutes', (req) =>
      agenda('meeting-minutes', req, [
        agendaItem('meeting:12', '2027-06-10', { time: '2027-06-10T10:00:00+03:00', end: '2027-06-10T11:00:00+03:00', allDay: false, title: 'Weekly team meeting', url: 'https://meetings.example.test/meetings/12' }),
        // Given in UTC: shown in the calendar's time zone.
        agendaItem('meeting:13', '2027-06-30', { time: '2027-06-29T22:30:00Z', allDay: false, title: 'Late meeting' }),
      ]),
    );
    const t = await layerApp([checklists.url, meetings.url]);
    const c = await as(t, provider, 'viewer');
    const answer = await layer(c);
    expect(answer.signIn).toBe(false);
    expect(answer.sources).toEqual([
      { app: 'business-checklists', appName: 'Business Checklists', state: 'ok' },
      { app: 'meeting-minutes', appName: 'Meeting Minutes', state: 'ok' },
    ]);
    expect(answer.items.map((i) => [i.app, i.id, i.date])).toEqual([
      ['business-checklists', 'checklist:3', '2027-06-02'],
      ['business-checklists', 'schedule:7:2027-06-10', '2027-06-10'],
      ['meeting-minutes', 'meeting:12', '2027-06-10'],
      ['meeting-minutes', 'meeting:13', '2027-06-30'],
    ]);
    expect(answer.items[1]).toEqual({
      app: 'business-checklists',
      appName: 'Business Checklists',
      id: 'schedule:7:2027-06-10',
      kind: 'agenda',
      date: '2027-06-10',
      time: '2027-06-10T00:00:00+03:00',
      allDay: true,
      title: 'Monthly safety round',
      detail: 'Office',
      tone: 'warning',
      url: 'https://apps.example.test/items/schedule%3A7%3A2027-06-10',
    });
    expect(answer.items[2]).toMatchObject({ time: '2027-06-10T10:00:00+03:00', end: '2027-06-10T11:00:00+03:00', allDay: false, url: 'https://meetings.example.test/meetings/12' });
    expect(answer.items[3]).toMatchObject({ time: '2027-06-30T01:30:00+03:00' });
  });

  it('reports each app’s own failure and still shows the others', async () => {
    const ok = await fakeApp('business-checklists', (req) => agenda('business-checklists', req, [agendaItem('checklist:1', '2027-06-05')]));
    const forbidden = await fakeApp('office-booking', () => ({ status: 403, body: { error: 'forbidden' } }));
    const old = await fakeApp('contract-reminder', () => ({ status: 404, body: { error: 'not_found' } }));
    const method = await fakeApp('document-expiry-tracker', () => ({ status: 405 }));
    const broken = await fakeApp('employee-onboarding', () => ({ status: 500, body: { error: 'internal' } }));
    const slow = await fakeApp('quotation-calculator', (req) => ({ ...agenda('quotation-calculator', req, []), delayMs: 1500 }));
    const garbage = await fakeApp('price-list-builder', () => ({ raw: '<html>not json</html>' }));
    const moved = await fakeApp('meeting-minutes', () => ({ status: 302, headers: { Location: 'https://elsewhere.example.test/' } }));
    const t = await layerApp([ok, forbidden, old, method, broken, slow, garbage, moved].map((a) => a.url), 300);
    const c = await as(t, provider, 'viewer');
    const answer = await layer(c);
    expect(answer.signIn).toBe(false);
    expect(answer.items.map((i) => i.id)).toEqual(['checklist:1']);
    expect(answer.sources.map((s) => s.state)).toEqual(['ok', 'forbidden', 'unsupported', 'unsupported', 'unavailable', 'unavailable', 'unavailable', 'unavailable']);
    // The other apps did not answer, so they are named by their address until they do.
    expect(answer.sources[0]).toEqual({ app: 'business-checklists', appName: 'Business Checklists', state: 'ok' });
    const host = new URL(broken.url).host;
    expect(answer.sources[4]).toEqual({ app: host, appName: host, state: 'unavailable' });
    expect(appOfUrl('http://employee-onboarding:8000')).toBe('employee-onboarding');
    expect(appOfUrl('https://checklists.example.com')).toBe('business-checklists');
    expect(appOfUrl('http://equipment:8080')).toBe('equipment-checkout');
    expect(appOfUrl('http://handovers:8080')).toBe('handover-log');
    expect(appOfUrl('https://cashflow.example.com')).toBe('cashflow-planner');
    expect(appOfUrl('http://cashflow-planner:8080')).toBe('cashflow-planner');
    expect(appOfUrl('http://customers:8080')).toBe('customer-management');
    expect(appOfUrl('https://projects.example.com')).toBe('project-management');
    expect(appOfUrl('http://invoices:8080')).toBe('invoicing');
    expect(appOfUrl('https://intranet.example.com:8443/meetings')).toBe('intranet.example.com:8443');
  });

  it('asks an app that does not answer once, and the others for every part of the year', async () => {
    const ok = await fakeApp('business-checklists', (req) => agenda('business-checklists', req, []));
    const broken = await fakeApp('employee-onboarding', () => ({ status: 500, body: { error: 'internal' } }));
    const slow = await fakeApp('quotation-calculator', (req) => ({ ...agenda('quotation-calculator', req, []), delayMs: 1500 }));
    const t = await layerApp([ok, broken, slow].map((a) => a.url), 300);
    const answer = await layer(await as(t, provider, 'viewer'), '2027-01-01', '2027-12-31');
    expect(answer.sources.map((s) => s.state)).toEqual(['ok', 'unavailable', 'unavailable']);
    expect([ok, broken, slow].map((a) => a.requests.length)).toEqual([4, 4, 1]);
  });

  it('names an app that stopped answering by the name it answered with before', async () => {
    let up = true;
    const meetings = await fakeApp('meeting-minutes', (req) => (up ? agenda('meeting-minutes', req, []) : { status: 502 }));
    const t = await layerApp([meetings.url]);
    const c = await as(t, provider, 'viewer');
    expect((await layer(c)).sources).toEqual([{ app: 'meeting-minutes', appName: 'Meeting Minutes', state: 'ok' }]);
    expect((await layer(c, '2027-06-01', '2027-06-30', 'fi')).sources).toEqual([{ app: 'meeting-minutes', appName: 'Kokousmuistio', state: 'ok' }]);
    up = false;
    expect((await layer(c, '2027-07-01', '2027-07-31')).sources).toEqual([{ app: 'meeting-minutes', appName: 'Meeting Minutes', state: 'unavailable' }]);
  });

  it('asks the person to sign in again when an app does not accept the token', async () => {
    const ok = await fakeApp('business-checklists', (req) => agenda('business-checklists', req, [agendaItem('checklist:1', '2027-06-05')]));
    const refusing = await fakeApp('meeting-minutes', () => ({ status: 401, body: { error: 'invalid_token' } }));
    const t = await layerApp([ok.url, refusing.url]);
    const c = await as(t, provider, 'viewer');
    const answer = await layer(c);
    expect(answer.signIn).toBe(true);
    expect(answer.items).toHaveLength(1);
    expect(answer.sources.map((s) => s.state)).toEqual(['ok', 'unavailable']);
  });

  it('checks the answers of other apps as untrusted input', async () => {
    const good = agendaItem('ok:1', '2027-06-03', { title: '  Line\u0000break\nhere ', detail: 'Tab\there' });
    const items = [
      good,
      agendaItem('bad id with spaces', '2027-06-03'),
      agendaItem('x'.repeat(81), '2027-06-03'),
      agendaItem('no-title', '2027-06-03', { title: '' }),
      agendaItem('long-title', '2027-06-03', { title: 'x'.repeat(161) }),
      agendaItem('long-detail', '2027-06-03', { detail: 'x'.repeat(201) }),
      agendaItem('number-title', '2027-06-03', { title: 42 }),
      agendaItem('activity', '2027-06-03', { kind: 'activity' }),
      agendaItem('bad-time', '2027-06-03', { time: '3.6.2027' }),
      agendaItem('no-all-day', '2027-06-03', { allDay: 'yes' }),
      agendaItem('outside', '2027-07-15'),
      agendaItem('script-link', '2027-06-04', { url: 'javascript:alert(1)' }),
      agendaItem('data-link', '2027-06-04', { url: 'data:text/html,hi' }),
      agendaItem('no-link', '2027-06-04', { url: undefined }),
      agendaItem('odd-tone', '2027-06-04', { tone: 'purple' }),
      agendaItem('bad-end', '2027-06-04', { allDay: false, time: '2027-06-04T10:00:00+03:00', end: 'later' }),
      agendaItem('<b>html</b>', '2027-06-04'),
      'not an object',
      null,
    ];
    const app = await fakeApp('business-checklists', (req) => agenda('business-checklists', req, items));
    const t = await layerApp([app.url]);
    const c = await as(t, provider, 'viewer');
    const answer = await layer(c);
    expect(answer.items.map((i) => i.id)).toEqual(['ok:1', 'data-link', 'no-link', 'odd-tone', 'script-link']);
    expect(answer.items[0]).toMatchObject({ title: 'Line break here', detail: 'Tab here' });
    expect(answer.items.find((i) => i.id === 'script-link')!.url).toBeNull();
    expect(answer.items.find((i) => i.id === 'data-link')!.url).toBeNull();
    expect(answer.items.find((i) => i.id === 'no-link')!.url).toBeNull();
    expect(answer.items.find((i) => i.id === 'odd-tone')!.tone).toBe('neutral');

    const part = { from: '2027-06-01', to: '2027-06-30' };
    for (const body of [null, [], 'x', { contract: 2, app: 'business-checklists', items: [] }, { contract: 1, app: 'Bad App', items: [] }, { contract: 1, app: 'business-checklists', items: {} }, { contract: 1, items: [] }]) {
      expect(readAgenda(body, part, 'Europe/Helsinki', 'en'), JSON.stringify(body)).toBeNull();
    }
  });

  it('marks an answer of another contract version as not reachable', async () => {
    const app = await fakeApp('business-checklists', () => ({ body: { contract: 2, app: 'business-checklists', items: [agendaItem('a', '2027-06-02')] } }));
    const t = await layerApp([app.url]);
    const c = await as(t, provider, 'viewer');
    expect(await layer(c)).toMatchObject({ items: [], sources: [{ state: 'unavailable' }] });
  });

  it('leaves out the calendar’s own agenda', async () => {
    const self = await fakeApp('business-calendar', (req) => agenda('business-calendar', req, [agendaItem('activity:vat:2027-06-12', '2027-06-12')]));
    const other = await fakeApp('meeting-minutes');
    const t = await layerApp([self.url, other.url]);
    const c = await as(t, provider, 'viewer');
    const answer = await layer(c);
    expect(answer.items).toEqual([]);
    expect(answer.sources.map((s) => s.app)).toEqual(['meeting-minutes']);
  });

  it('keeps an answer for a minute per session and range, but not one with an app that did not answer', async () => {
    let fail = false;
    const app = await fakeApp('business-checklists', (req) => (fail ? { status: 500 } : agenda('business-checklists', req, [agendaItem('c:1', '2027-06-02')])));
    const t = await layerApp([app.url]);
    const c = await as(t, provider, 'viewer');
    await layer(c);
    await layer(c);
    expect(app.requests).toHaveLength(1);
    // Another language or range is asked again.
    await layer(c, '2027-06-01', '2027-06-30', 'fi');
    await layer(c, '2027-06-01', '2027-06-29');
    expect(app.requests).toHaveLength(3);
    // Another person has their own answers.
    const d = await as(t, provider, 'editor');
    await layer(d);
    expect(app.requests).toHaveLength(4);
    t.clock.now = new Date(START.getTime() + 61_000);
    await layer(c);
    expect(app.requests).toHaveLength(5);

    fail = true;
    t.clock.now = new Date(START.getTime() + 130_000);
    expect((await layer(c)).sources[0]!.state).toBe('unavailable');
    fail = false;
    expect((await layer(c)).sources[0]!.state).toBe('ok');
    expect(app.requests).toHaveLength(7);
  });

  it('works for every role', async () => {
    const app = await fakeApp('business-checklists', (req) => agenda('business-checklists', req, [agendaItem('c:1', '2027-06-02')]));
    const t = await layerApp([app.url]);
    for (const role of ['viewer', 'editor', 'admin']) {
      const c = await as(t, provider, role);
      expect((await layer(c)).items, role).toHaveLength(1);
    }
    expect((await t.app.inject({ method: 'GET', url: '/api/config' })).json()).toEqual({ mode: 'server', providerName: 'Business Suite', suiteUrl: 'https://suite.example.test', suiteLayer: true, suiteTasks: false });
  });
});
