// "Send as a task": SUITE_TASK_URLS, the targets of other apps, sending an occurrence as a task (fakes of Business
// Checklists and Employee Onboarding), the status pulled back, and the links in backups and the suite's export.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { idempotencyKey, occurrenceUrl, parseTargets, parseTask, parseTaskStatuses, taskRequest } from '../src/services/suite-tasks.ts';
import { as, backupFile, Client, CLIENT_ID, makeApp, PLAN, PUBLIC_URL, type TestApp } from './helpers.ts';
import { startFakeApp, type AgendaRequest, type Answer, type FakeApp } from './fake-apps.ts';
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

interface FakeTaskApp extends FakeApp {
  /** Task status by task id; open when not set. */
  statuses: Map<string, { status: string; doneAt?: string }>;
  /** The created tasks by idempotency key. */
  created: Map<string, string>;
  /** Answers instead of the app when set. */
  override: ((req: AgendaRequest) => Answer | undefined) | null;
}

/** A fake app that takes tasks, as the contract describes it. */
async function taskApp(app: string, name: string, targets = [{ id: 'new', title: 'New one-off checklist', detail: 'A checklist with the task as its only item' }]): Promise<FakeTaskApp> {
  const statuses = new Map<string, { status: string; doneAt?: string }>();
  const created = new Map<string, string>();
  let n = 980;
  const fake = (await startFakeApp(app)) as FakeTaskApp;
  Object.assign(fake, { statuses, created, override: null });
  fake.answer = (req) => {
    const own = fake.override?.(req);
    if (own) return own;
    if (req.path === '/api/suite/tasks/targets') return { body: { contract: 1, app, name, targets } };
    if (req.path === '/api/suite/tasks' && req.method === 'POST') {
      const body = req.body as { title: string; assignee: string | null };
      const again = created.get(req.idempotencyKey);
      const id = again ?? `task-${++n}`;
      if (!again && req.idempotencyKey) created.set(req.idempotencyKey, id);
      return {
        status: again ? 200 : 201,
        body: { contract: 1, app, task: { id, title: body.title, url: `https://${app}.example.test/tasks/${id}`, assignee: body.assignee } },
      };
    }
    if (req.path === '/api/suite/tasks' && req.method === 'GET') {
      const ids = (req.query.get('ids') ?? '').split(',');
      const known = new Set(created.values());
      const tasks = ids
        .filter((id) => known.has(id))
        .map((id) => {
          const s = statuses.get(id) ?? { status: 'open' };
          return { id, title: 'x', url: `https://${app}.example.test/tasks/${id}`, assignee: null, status: s.status, doneAt: s.doneAt ?? null };
        });
      return { body: { contract: 1, app, tasks } };
    }
    return { status: 404, body: { error: 'not_found' } };
  };
  apps.push(fake);
  return fake;
}

/** An app in server mode with the plan of the tests, that sends tasks to `urls`. */
async function tasksApp(urls: string[], overrides: Record<string, unknown> = {}): Promise<TestApp> {
  const t = await makeApp(provider, new Date(START), { suiteTaskUrls: urls, ...overrides }, { suiteCallTimeoutMs: 300 });
  const admin = await as(t, provider, 'admin');
  expect((await admin.post('/api/backup', backupFile())).statusCode).toBe(200);
  return t;
}

type Link = { activityId: string; date: string; app: string; appName: string; taskId: string; title: string; url: string; sentAt: string; sentBy: string; status: string; doneAt: string | null };
type Activity = Omit<(typeof PLAN.activities)[number], 'done'> & { done: Record<string, string> };

const links = async (c: Client): Promise<Link[]> => ((await c.get('/api/data')).json() as { suiteTasks: Link[] }).suiteTasks;
const activity = async (c: Client, id = 'vat'): Promise<Activity> => ((await c.get('/api/data')).json() as { activities: Activity[] }).activities.find((a) => a.id === id)!;
const send = (c: Client, app: string, date = '2027-06-12', target = 'new', id = 'vat') => c.post(`/api/activities/${id}/suite-task`, { date, app, target });
const refresh = async (c: Client) => {
  const res = await c.post('/api/suite-tasks/status', {});
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as { signIn: boolean; changed: number };
};

describe('SUITE_TASK_URLS', () => {
  const sso = { OIDC_ISSUER: 'https://auth.example.test/realms/suite', OIDC_CLIENT_SECRET: 's', PUBLIC_URL: 'https://calendar.example.test' };

  it('takes comma-separated http(s) base URLs, without trailing slashes, duplicates or the calendar itself', () => {
    expect(
      loadConfig({ ...sso, SUITE_TASK_URLS: ' http://business-checklists:8000/ ,http://employee-onboarding:8000,http://business-checklists:8000,http://business-calendar:8080' }).suiteTaskUrls,
    ).toEqual(['http://business-checklists:8000', 'http://employee-onboarding:8000']);
    expect(loadConfig(sso).suiteTaskUrls).toEqual([]);
    expect(() => loadConfig({ ...sso, SUITE_TASK_URLS: 'ftp://checklists.example.test' })).toThrow(/SUITE_TASK_URLS must start with/);
  });

  it('is off without single sign-on (local mode)', () => {
    expect(loadConfig({ SUITE_TASK_URLS: 'https://checklists.example.test' }).suiteTaskUrls).toEqual([]);
  });
});

describe('without the setting', () => {
  it('hides the feature: no flag, no routes and no tokens kept', async () => {
    const t = await makeApp(provider, undefined, { suiteUrl: null, suiteInternalUrl: null });
    expect((await t.app.inject({ method: 'GET', url: '/api/config' })).json()).toMatchObject({ suiteTasks: false });
    const c = await as(t, provider, 'editor');
    expect((await c.get('/api/auth/status')).json()).toMatchObject({ suiteTasks: false });
    expect((await c.get('/api/suite-tasks/targets')).statusCode).toBe(404);
    expect((await send(c, 'business-checklists')).statusCode).toBe(404);
    expect((await c.post('/api/suite-tasks/status', {})).statusCode).toBe(404);
    expect(t.db!.prepare('SELECT suite_tokens FROM sessions').all()).toEqual([{ suite_tokens: '' }]);
    // The plan still has its links, if a backup brought any.
    expect((await c.get('/api/data')).json()).toMatchObject({ suiteTasks: [] });
  });

  it('has no feature in local mode', async () => {
    const t = await makeApp(null, undefined, { suiteTaskUrls: ['http://127.0.0.1:9'] });
    expect((await t.app.inject({ method: 'GET', url: '/api/config' })).json()).toEqual({ mode: 'local' });
    expect((await t.app.inject({ method: 'GET', url: '/api/suite-tasks/targets' })).statusCode).toBe(404);
  });
});

describe('targets', () => {
  it('lists every app’s targets for editors, and one app failing hides nothing else', async () => {
    const checklists = await taskApp('business-checklists', 'Business Checklists');
    const onboarding = await taskApp('employee-onboarding', 'Employee Onboarding', [{ id: 'plan:4', title: 'Onboarding: Aino Virtanen', detail: 'Starts 1 Jul 2027' }]);
    const down = await taskApp('office-booking', 'x');
    down.override = () => ({ status: 503 });
    const t = await tasksApp([checklists.url, onboarding.url, down.url]);
    expect((await t.app.inject({ method: 'GET', url: '/api/config' })).json()).toMatchObject({ suiteTasks: true });
    const c = await as(t, provider, 'editor');
    expect((await c.get('/api/auth/status')).json()).toMatchObject({ suiteTasks: true });
    const res = await c.request('GET', '/api/suite-tasks/targets', undefined, { 'accept-language': 'fi' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      signIn: false,
      sources: [
        // Asked in Finnish: the JSP-IT apps have their Finnish names, whatever they call themselves.
        { app: 'business-checklists', name: 'Tarkistuslistat', state: 'ok', targets: [{ id: 'new', title: 'New one-off checklist', detail: 'A checklist with the task as its only item' }] },
        { app: 'employee-onboarding', name: 'Perehdytys', state: 'ok', targets: [{ id: 'plan:4', title: 'Onboarding: Aino Virtanen', detail: 'Starts 1 Jul 2027' }] },
        // Named by its address, as it did not answer.
        { app: null, name: new URL(down.url).host, state: 'unavailable', targets: [] },
      ],
    });
    expect(checklists.requests[0]).toMatchObject({ method: 'GET', path: '/api/suite/tasks/targets', language: 'fi', authorization: `Bearer ${provider.issued.at(-1)}` });
  });

  it('is only for editors and administrators', async () => {
    const checklists = await taskApp('business-checklists', 'Business Checklists');
    const t = await tasksApp([checklists.url]);
    const viewer = await as(t, provider, 'viewer');
    expect((await viewer.get('/api/suite-tasks/targets')).statusCode).toBe(403);
    expect((await send(viewer, 'business-checklists')).statusCode).toBe(403);
    expect((await viewer.post('/api/suite-tasks/status', {})).statusCode).toBe(403);
    expect((await new Client(t.app).get('/api/suite-tasks/targets')).statusCode).toBe(401);
    expect(checklists.requests).toHaveLength(0);
  });

  it('asks the person to sign in again without a token, or when an app refuses it', async () => {
    const checklists = await taskApp('business-checklists', 'Business Checklists');
    const t = await tasksApp([checklists.url]);
    const c = await as(t, provider, 'editor');
    checklists.override = () => ({ status: 401, body: { error: 'invalid_token' } });
    expect((await c.get('/api/suite-tasks/targets')).json()).toEqual({ signIn: true, sources: [] });
    t.db!.prepare("UPDATE sessions SET suite_tokens = ''").run();
    expect((await c.get('/api/suite-tasks/targets')).json()).toEqual({ signIn: true, sources: [] });
    expect((await send(c, 'business-checklists')).json()).toEqual({ state: 'sign_in' });
  });

  it('checks the answers of other apps as untrusted input', () => {
    expect(parseTargets({ contract: 2, app: 'x', targets: [] }, 'en')).toBeNull();
    expect(parseTargets({ contract: 1, app: 'Bad App', targets: [] }, 'en')).toBeNull();
    expect(parseTargets({ contract: 1, app: 'x', targets: {} }, 'en')).toBeNull();
    expect(
      parseTargets({
        contract: 1,
        app: 'business-checklists',
        name: 'Bad\u0000name',
        targets: [{ id: 'ok', title: 'Fine' }, { id: 'bad id', title: 'x' }, { id: 'no-title' }, { id: 'ok', title: 'Again' }, 'x', { id: 'long', title: 'x'.repeat(301) }],
      }, 'en'),
    ).toEqual({ app: 'business-checklists', name: 'Business Checklists', targets: [{ id: 'ok', title: 'Fine', detail: '' }] });
    // An app that is not JSP-IT's is called what it calls itself, else by its id.
    expect(parseTargets({ contract: 1, app: 'other-app', name: 'Other App', targets: [] }, 'fi')).toMatchObject({ name: 'Other App' });
    expect(parseTargets({ contract: 1, app: 'other-app', targets: [] }, 'fi')).toMatchObject({ name: 'other-app' });
    expect(parseTask({ contract: 1, app: 'a', task: { id: 'x', url: 'javascript:alert(1)' } }, 'a')).toEqual({ id: 'x', title: '', url: '' });
    expect(parseTask({ contract: 1, app: 'other', task: { id: 'x' } }, 'a')).toBeNull();
    expect(parseTask({ contract: 1, app: 'a', task: { id: '' } }, 'a')).toBeNull();
    const statuses = parseTaskStatuses(
      {
        contract: 1,
        app: 'a',
        tasks: [
          { id: 't1', status: 'done', doneAt: '2027-06-14T13:20:00.5+03:00' },
          { id: 't2', status: 'open', doneAt: '2027-06-14T13:20:00Z' },
          { id: 't3', status: 'lost' },
          { id: 't4', status: 'done', doneAt: 'yesterday' },
          { id: 'bad id', status: 'open' },
        ],
      },
      'a',
    );
    expect([...statuses!]).toEqual([
      ['t1', { status: 'done', doneAt: '2027-06-14T10:20:00.500Z' }],
      ['t2', { status: 'open', doneAt: null }],
      ['t4', { status: 'done', doneAt: null }],
    ]);
    expect(parseTaskStatuses({ contract: 1, app: 'b', tasks: [] }, 'a')).toBeNull();
  });
});

describe('sending an occurrence as a task', () => {
  it('creates the task with the person’s token, and the occurrence shows it', async () => {
    const checklists = await taskApp('business-checklists', 'Business Checklists');
    const t = await tasksApp([checklists.url]);
    const c = await as(t, provider, 'editor');
    // The responsible person is a user of the calendar: the task goes to them.
    const editorName = 'Test sub-editor';
    expect((await c.put('/api/persons/p1', { data: { name: editorName }, version: 1 })).statusCode).toBe(200);
    const vat = await activity(c);
    expect((await c.put('/api/activities/vat', { data: { ...vat, description: 'Remember the attachments.' }, version: 1 })).statusCode).toBe(200);

    const res = await c.request('POST', '/api/activities/vat/suite-task', { date: '2027-06-12', app: 'business-checklists', target: 'new' }, { 'accept-language': 'fi' });
    expect(res.statusCode, res.body).toBe(200);
    const answer = res.json() as { state: string; task: Link; appName: string };
    expect(answer.state).toBe('ok');
    expect(answer.appName).toBe('Tarkistuslistat');
    expect(answer.task).toEqual({
      activityId: 'vat',
      date: '2027-06-12',
      app: 'business-checklists',
      appName: 'Tarkistuslistat',
      taskId: 'task-981',
      title: 'VAT return',
      url: 'https://business-checklists.example.test/tasks/task-981',
      sentAt: START.toISOString(),
      sentBy: editorName,
      status: '',
      doneAt: null,
    });
    const post = checklists.requests.find((r) => r.method === 'POST')!;
    expect(post.path).toBe('/api/suite/tasks');
    expect(post.authorization).toBe(`Bearer ${provider.issued.at(-1)}`);
    expect(post.idempotencyKey).toBe('business-calendar:activity:vat:2027-06-12:business-checklists');
    expect(post.body).toEqual({
      target: 'new',
      title: 'VAT return',
      detail: 'Remember the attachments.',
      due: '2027-06-12',
      assignee: 'editor@example.com',
      source: { app: 'business-calendar', title: 'VAT return 12.6.2027', url: `${PUBLIC_URL}/#/activity/vat/2027-06-12` },
    });
    // Saved with the English name; the page shows the name in its own language.
    expect(await links(c)).toEqual([{ ...answer.task, appName: 'Business Checklists' }]);
  });

  it('gives the same task when sent again, and keeps who sent it first', async () => {
    const checklists = await taskApp('business-checklists', 'Business Checklists');
    const t = await tasksApp([checklists.url]);
    const c = await as(t, provider, 'editor');
    expect((await send(c, 'business-checklists')).json()).toMatchObject({ state: 'ok' });
    t.clock.now = new Date(START.getTime() + 3_600_000);
    const other = await as(t, provider, 'admin', 'other');
    expect((await send(other, 'business-checklists')).json()).toMatchObject({ state: 'ok', task: { taskId: 'task-981', sentAt: START.toISOString(), sentBy: 'Test sub-editor' } });
    expect(checklists.created.size).toBe(1);
    const keys = checklists.requests.filter((r) => r.method === 'POST').map((r) => r.idempotencyKey);
    expect(new Set(keys).size).toBe(1);
    expect(await links(c)).toHaveLength(1);
    // Another occurrence is another task.
    expect((await send(c, 'business-checklists', '2027-07-12')).json()).toMatchObject({ state: 'ok', task: { taskId: 'task-982' } });
    expect(await links(c)).toHaveLength(2);
  });

  it('can go to an onboarding too, as a link of its own', async () => {
    const checklists = await taskApp('business-checklists', 'Business Checklists');
    const onboarding = await taskApp('employee-onboarding', 'Employee Onboarding', [{ id: 'plan:4', title: 'Onboarding: Aino', detail: '' }]);
    const t = await tasksApp([checklists.url, onboarding.url]);
    const c = await as(t, provider, 'editor');
    expect((await send(c, 'business-checklists')).json()).toMatchObject({ state: 'ok' });
    expect((await send(c, 'employee-onboarding', '2027-06-12', 'plan:4')).json()).toMatchObject({ state: 'ok', appName: 'Employee Onboarding' });
    expect((await links(c)).map((l) => l.app)).toEqual(['business-checklists', 'employee-onboarding']);
    expect(onboarding.requests.find((r) => r.method === 'POST')!.body).toMatchObject({ target: 'plan:4', assignee: null });
  });

  it('tells clearly when the other app is down or refuses, and stores nothing', async () => {
    const checklists = await taskApp('business-checklists', 'Business Checklists');
    const t = await tasksApp([checklists.url]);
    const c = await as(t, provider, 'editor');
    expect((await c.get('/api/suite-tasks/targets')).json()).toMatchObject({ sources: [{ state: 'ok' }] });
    const cases: [Answer, string][] = [
      [{ status: 503 }, 'unavailable'],
      [{ status: 200, body: { contract: 1, app: 'business-checklists', name: 'x', targets: [] }, delayMs: 600 }, 'unavailable'],
      [{ raw: 'not json' }, 'unavailable'],
      [{ status: 302, headers: { Location: 'https://elsewhere.example.test/' } }, 'unavailable'],
      [{ status: 401 }, 'sign_in'],
      [{ status: 403, body: { error: 'forbidden' } }, 'forbidden'],
      [{ status: 404, body: { error: 'not_found' } }, 'not_found'],
      [{ status: 405 }, 'unsupported'],
      [{ body: { contract: 1, app: 'another-app', task: { id: 'x' } } }, 'unavailable'],
    ];
    for (const [answer, state] of cases) {
      checklists.override = (req) => (req.method === 'POST' ? answer : undefined);
      const res = await send(c, 'business-checklists');
      expect(res.statusCode, state).toBe(200);
      expect(res.json(), state).toEqual({ state });
    }
    expect(await links(c)).toEqual([]);
    // Back up again: it works.
    checklists.override = null;
    expect((await send(c, 'business-checklists')).json()).toMatchObject({ state: 'ok' });
  });

  it('refuses an app that is not configured, and a date that is not an occurrence', async () => {
    const checklists = await taskApp('business-checklists', 'Business Checklists');
    const t = await tasksApp([checklists.url]);
    const c = await as(t, provider, 'editor');
    expect((await send(c, 'office-booking')).json()).toEqual({ state: 'unknown_app' });
    expect((await send(c, 'business-checklists', '2027-06-13')).statusCode).toBe(404);
    expect((await send(c, 'business-checklists', '2027-06-12', 'new', 'nope')).statusCode).toBe(404);
    for (const body of [{ date: 'x', app: 'business-checklists', target: 'new' }, { date: '2027-06-12', app: 'Bad', target: 'new' }, { date: '2027-06-12', app: 'a', target: 'bad target' }, {}]) {
      expect((await c.post('/api/activities/vat/suite-task', body)).statusCode).toBe(400);
    }
    expect(checklists.requests.filter((r) => r.method === 'POST')).toHaveLength(0);
  });

  it('keeps idempotency keys within 80 characters, the same for the same occurrence and app', () => {
    const uuid = '6f1c2a5e-8b7d-4c3e-9a1f-2b3c4d5e6f70';
    const key = idempotencyKey(uuid, '2027-06-12', 'business-checklists');
    expect(key).toMatch(/^business-calendar:activity:x[0-9a-f]{15}:2027-06-12:business-checklists$/);
    expect(key.length).toBeLessThanOrEqual(80);
    expect(idempotencyKey(uuid, '2027-06-12', 'business-checklists')).toBe(key);
    expect(idempotencyKey(uuid, '2027-07-12', 'business-checklists')).not.toBe(key);
    expect(idempotencyKey(uuid, '2027-06-12', 'employee-onboarding')).not.toBe(key);
    const long = idempotencyKey('a'.repeat(64), '2027-06-12', 'x'.repeat(40));
    expect(long.length).toBeLessThanOrEqual(80);
    expect(long).toMatch(/^[A-Za-z0-9_.:-]+$/);
    expect(occurrenceUrl('https://calendar.example.test', 'vat', '2027-06-12')).toBe('https://calendar.example.test/#/activity/vat/2027-06-12');
    const request = taskRequest({ ...PLAN.activities[0]!, title: 'x'.repeat(170), description: 'More' } as never, '2027-06-12', null, 'en', 'https://c.example.test', 'new');
    expect(request.title).toHaveLength(160);
    expect(request.title.endsWith('…')).toBe(true);
    expect(request.detail).toBe(`${'x'.repeat(170)}\n\nMore`);
    expect(request.source.title).toBe(`${'x'.repeat(170)} 12 Jun 2027`);
  });
});

describe('the task’s status', () => {
  it('is shown, and a done task marks the occurrence done once', async () => {
    const checklists = await taskApp('business-checklists', 'Business Checklists');
    const t = await tasksApp([checklists.url]);
    const c = await as(t, provider, 'editor');
    expect((await send(c, 'business-checklists')).json()).toMatchObject({ state: 'ok' });
    expect(await refresh(c)).toEqual({ signIn: false, changed: 1 });
    expect((await links(c))[0]).toMatchObject({ status: 'open', doneAt: null });
    const get = () => checklists.requests.filter((r) => r.method === 'GET' && r.path === '/api/suite/tasks');
    expect(get()[0]!.query.get('ids')).toBe('task-981');

    // Asked at most once a minute.
    checklists.statuses.set('task-981', { status: 'done', doneAt: '2027-06-15T05:20:00Z' });
    expect(await refresh(c)).toEqual({ signIn: false, changed: 0 });
    expect(get()).toHaveLength(1);
    t.clock.now = new Date(START.getTime() + 61_000);
    expect(await refresh(c)).toEqual({ signIn: false, changed: 1 });
    expect((await links(c))[0]).toMatchObject({ status: 'done', doneAt: '2027-06-15T05:20:00.000Z' });
    const vat = await activity(c);
    expect(vat.done['2027-06-12']).toBe('2027-06-15T05:20:00.000Z');

    // A done task is not asked about again, and the person may open the occurrence again.
    expect((await c.put('/api/activities/vat', { data: { ...vat, done: { '2027-01-12': '2027-01-11T10:00:00.000Z' } }, version: 2 })).statusCode).toBe(200);
    t.clock.now = new Date(START.getTime() + 200_000);
    expect(await refresh(c)).toEqual({ signIn: false, changed: 0 });
    expect(get()).toHaveLength(2);
    expect(Object.keys((await activity(c)).done)).toEqual(['2027-01-12']);
  });

  it('shows a cancelled task without touching the occurrence, and keeps what it knew when the app is down', async () => {
    const checklists = await taskApp('business-checklists', 'Business Checklists');
    const t = await tasksApp([checklists.url]);
    const c = await as(t, provider, 'editor');
    await send(c, 'business-checklists');
    checklists.override = (req) => (req.method === 'GET' && req.path === '/api/suite/tasks' ? { status: 500 } : undefined);
    expect(await refresh(c)).toEqual({ signIn: false, changed: 0 });
    expect((await links(c))[0]!.status).toBe('');
    checklists.override = null;
    checklists.statuses.set('task-981', { status: 'cancelled' });
    t.clock.now = new Date(START.getTime() + 61_000);
    expect(await refresh(c)).toEqual({ signIn: false, changed: 1 });
    expect((await links(c))[0]).toMatchObject({ status: 'cancelled', doneAt: null });
    expect(Object.keys((await activity(c)).done)).toEqual(['2027-01-12']);
  });

  it('asks to sign in again when the app refuses the token', async () => {
    const checklists = await taskApp('business-checklists', 'Business Checklists');
    const t = await tasksApp([checklists.url]);
    const c = await as(t, provider, 'editor');
    await send(c, 'business-checklists');
    checklists.override = (req) => (req.method === 'GET' && req.path === '/api/suite/tasks' ? { status: 401 } : undefined);
    expect(await refresh(c)).toEqual({ signIn: true, changed: 0 });
  });

  it('asks nothing when no task can change', async () => {
    const checklists = await taskApp('business-checklists', 'Business Checklists');
    const t = await tasksApp([checklists.url]);
    const c = await as(t, provider, 'editor');
    expect(await refresh(c)).toEqual({ signIn: false, changed: 0 });
    expect(checklists.requests).toHaveLength(0);
  });
});

describe('the links', () => {
  it('go with their activity', async () => {
    const checklists = await taskApp('business-checklists', 'Business Checklists');
    const t = await tasksApp([checklists.url]);
    const c = await as(t, provider, 'editor');
    await send(c, 'business-checklists');
    expect((await c.delete('/api/activities/vat')).statusCode).toBe(204);
    expect(t.db!.prepare('SELECT COUNT(*) AS n FROM activity_tasks').get()).toEqual({ n: 0 });
  });

  it('are kept by a backup and its import', async () => {
    const checklists = await taskApp('business-checklists', 'Business Checklists');
    const t = await tasksApp([checklists.url]);
    const c = await as(t, provider, 'editor');
    await send(c, 'business-checklists');
    checklists.statuses.set('task-981', { status: 'done', doneAt: '2027-06-15T05:20:00Z' });
    await refresh(c);
    const backup = await c.get('/api/backup');
    const file = backup.json() as { suiteTasks: Link[] };
    expect(file.suiteTasks).toEqual([
      {
        activityId: 'vat',
        date: '2027-06-12',
        app: 'business-checklists',
        appName: 'Business Checklists',
        taskId: 'task-981',
        title: 'VAT return',
        url: 'https://business-checklists.example.test/tasks/task-981',
        sentAt: START.toISOString(),
        status: 'done',
        doneAt: '2027-06-15T05:20:00.000Z',
      },
    ]);

    const other = await tasksApp([checklists.url]);
    const admin = await as(other, provider, 'admin');
    expect((await admin.post('/api/backup', backup.body)).statusCode).toBe(200);
    expect(await links(admin)).toEqual([{ ...file.suiteTasks[0], sentBy: '' }]);
    // A done task from a backup does not mark the occurrence done again.
    expect(other.db!.prepare('SELECT done_applied FROM activity_tasks').get()).toEqual({ done_applied: 1 });

    // A link of an activity that is not in the file is refused.
    const bad = JSON.stringify({ ...JSON.parse(backup.body), suiteTasks: [{ ...file.suiteTasks[0], activityId: 'nope' }] });
    expect((await admin.post('/api/backup', bad)).json()).toMatchObject({ error: 'backup', path: 'suiteTasks[0].activityId' });
    const script = JSON.stringify({ ...JSON.parse(backup.body), suiteTasks: [{ ...file.suiteTasks[0], url: 'javascript:alert(1)' }] });
    expect((await admin.post('/api/backup', script)).statusCode).toBe(400);
    // A backup from before the links replaces them with none.
    expect((await admin.post('/api/backup', backupFile())).statusCode).toBe(200);
    expect(await links(admin)).toEqual([]);
  });

  it('are kept by the suite’s export and import, with their addresses rewritten', async () => {
    const checklists = await taskApp('business-checklists', 'Business Checklists');
    const t = await tasksApp([checklists.url]);
    const c = await as(t, provider, 'editor');
    await send(c, 'business-checklists');
    const bearer = await provider.sign(person('sub-admin', 'admin@example.com', CLIENT_ID, 'admin'));
    const exported = await t.app.inject({ method: 'GET', url: '/api/suite/export', headers: { authorization: `Bearer ${bearer}` } });
    const doc = exported.json() as { data: { suiteTasks: (Link & { sentBy: string })[] }; users: { ref: string; email: string }[] };
    expect(doc.data.suiteTasks).toHaveLength(1);
    expect(doc.users.find((u) => u.ref === doc.data.suiteTasks[0]!.sentBy)!.email).toBe('editor@example.com');

    const target = await makeApp(provider, new Date(START));
    const res = await target.app.inject({
      method: 'POST',
      url: '/api/suite/import',
      headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
      payload: JSON.stringify({
        contract: 1,
        exportId: 'e1',
        document: doc,
        urlRewrites: [{ from: 'https://business-checklists.example.test', to: 'https://checklists.new.example' }],
      }),
    });
    expect(res.statusCode, res.body).toBe(200);
    const viewer = await as(target, provider, 'viewer');
    expect(await links(viewer)).toEqual([expect.objectContaining({ taskId: 'task-981', url: 'https://checklists.new.example/tasks/task-981', sentBy: 'Test sub-editor' })]);
  });
});
