// The JSP-IT Business Suite demo data: adding, marking and removing it.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, backupFile, CLIENT_ID, makeApp, PLAN, PUBLIC_URL, signIn, type TestApp } from './helpers.ts';
import { person, startProvider, type FakeProvider } from './oidc-provider.ts';

let provider: FakeProvider;
beforeAll(async () => {
  provider = await startProvider();
});
afterAll(async () => {
  await provider.close();
});

const TODAY = '2027-06-15';
const NOW = new Date(`${TODAY}T09:00:00`);

type Item = { id: string; kind: string; time: string; allDay: boolean; title: string; detail?: string; tone: string; url: string; mine: boolean };
type Activity = { id: string; title: string; categoryId: string; personId: string; date: string; recurrence: string; done: Record<string, string> };
type Plan = {
  categories: { id: string; name: string }[];
  persons: { id: string; name: string; email?: string }[];
  activities: Activity[];
  templates: { id: string; items: { categoryId: string }[] }[];
  versions: Record<string, Record<string, number>>;
};

const token = (role: string, name = role) => provider.sign(person(`sub-${name}`, `${name}@example.com`, CLIENT_ID, role));

const call = async (t: TestApp, method: 'GET' | 'POST' | 'DELETE', url: string, bearer?: string, lang?: string) =>
  t.app.inject({
    method,
    url,
    headers: { ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...(lang ? { 'accept-language': lang } : {}) },
  });

/** An app with the small test plan, imported by an administrator. */
async function withPlan(plan: object | null = PLAN): Promise<TestApp> {
  const t = await makeApp(provider, NOW);
  if (plan) {
    const admin = await as(t, provider, 'admin', 'importer');
    expect((await admin.post('/api/backup', backupFile(plan))).statusCode).toBe(200);
  }
  return t;
}

const demoRows = (t: TestApp) =>
  Object.fromEntries((t.db!.prepare('SELECT kind, COUNT(*) AS n FROM records WHERE demo = 1 GROUP BY kind ORDER BY kind').all() as { kind: string; n: number }[]).map((r) => [r.kind, r.n]));
const realRows = (t: TestApp) => t.db!.prepare('SELECT kind, id, data, version FROM records WHERE demo = 0 ORDER BY kind, id').all();

async function addDemo(t: TestApp, lang = 'en', query = '') {
  const res = await call(t, 'POST', `/api/suite/demo${query}`, await token('admin'), lang);
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as { contract: number; app: string; demo: { present: boolean; items: number } };
}

async function data(t: TestApp): Promise<Plan> {
  const viewer = await as(t, provider, 'viewer', 'reader');
  return (await viewer.get('/api/data')).json() as Plan;
}

describe('suite demo: access', () => {
  it('answers 404 in local mode', async () => {
    const local = await makeApp(null);
    for (const method of ['GET', 'POST', 'DELETE'] as const) expect((await call(local, method, '/api/suite/demo', 'x')).statusCode).toBe(404);
  });

  it('needs a bearer token, and the admin role to add or remove', async () => {
    const t = await withPlan();
    for (const method of ['GET', 'POST', 'DELETE'] as const) {
      const res = await call(t, method, '/api/suite/demo');
      expect(res.statusCode, method).toBe(401);
      expect(res.headers['www-authenticate']).toBe('Bearer');
      expect((await call(t, method, '/api/suite/demo', 'not.a.token')).statusCode, method).toBe(401);
      expect((await call(t, method, '/api/suite/demo', await provider.sign(person('sub-x', 'x@example.com', CLIENT_ID)))).statusCode, method).toBe(403);
    }
    for (const role of ['viewer', 'editor']) {
      const bearer = await token(role);
      const get = await call(t, 'GET', '/api/suite/demo', bearer);
      expect(get.statusCode, role).toBe(200);
      expect(get.json()).toEqual({ contract: 1, app: 'business-calendar', demo: { present: false, items: 0 } });
      for (const method of ['POST', 'DELETE'] as const) {
        const res = await call(t, method, '/api/suite/demo', bearer);
        expect(res.statusCode, `${role} ${method}`).toBe(403);
        expect(res.headers['cache-control']).toBe('no-store');
      }
    }
    expect(demoRows(t)).toEqual({});
    // A deactivated admin is refused too.
    await as(t, provider, 'admin', 'former');
    t.db!.prepare("UPDATE users SET disabled = 1 WHERE email = 'former@example.com'").run();
    expect((await call(t, 'POST', '/api/suite/demo', await token('admin', 'former'))).statusCode).toBe(403);
    // The admin role, with a body or without, and without the web client's CSRF header (a bearer token is no cookie).
    const res = await t.app.inject({ method: 'POST', url: '/api/suite/demo', headers: { authorization: `Bearer ${await token('admin')}`, 'content-type': 'application/json' }, payload: '' });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect((await call(t, 'DELETE', '/api/suite/demo', await token('admin'))).json()).toEqual({ contract: 1, app: 'business-calendar', demo: { present: false, items: 0 } });
  });

  it('refuses an unknown time zone', async () => {
    const t = await withPlan();
    for (const tz of ['Mars/Olympus_Mons', '', '%2B02:00']) {
      const res = await call(t, 'POST', `/api/suite/demo?tz=${tz}`, await token('admin'));
      expect(res.statusCode, tz).toBe(400);
      expect(res.json().error).toBe('validation');
    }
    expect(demoRows(t)).toEqual({});
  });
});

describe('suite demo: adding', () => {
  it('adds marked demo data, quickly, without changing real records', async () => {
    const t = await withPlan();
    const before = realRows(t);
    const started = performance.now();
    const body = await addDemo(t);
    expect(performance.now() - started).toBeLessThan(2000);
    // The plan has finance and sales; the five other categories the demo uses are added. Five people: the caller
    // and four invented ones.
    expect(demoRows(t)).toEqual({ activities: 24, categories: 5, persons: 5 });
    expect(body).toEqual({ contract: 1, app: 'business-calendar', demo: { present: true, items: 34 } });
    expect((await call(t, 'GET', '/api/suite/demo', await token('viewer'))).json().demo).toEqual({ present: true, items: 34 });
    expect(realRows(t)).toEqual(before);

    const plan = await data(t);
    expect(plan.categories.map((c) => c.name)).toEqual([
      'Financial administration',
      'Sales',
      'Human resources',
      'Marketing',
      'Maintenance',
      'Quality management',
      'Business development',
    ]);
    expect(plan.persons.map((p) => p.name)).toEqual(['Aino Virtanen', 'Test sub-admin', 'Maija Virtanen', 'Juha Nieminen', 'Laura Hämäläinen', 'Timo Korhonen']);
    const caller = plan.persons.find((p) => p.name === 'Test sub-admin')!;
    const own = plan.activities.filter((a) => a.personId === caller.id);
    expect(own).toHaveLength(7);
    // One-off and repeating activities, deadlines and done occurrences, never done in the future.
    expect(new Set(plan.activities.map((a) => a.recurrence))).toEqual(new Set(['none', 'monthly', 'yearly']));
    for (const a of plan.activities) for (const at of Object.values(a.done)) expect(Date.parse(at)).toBeLessThanOrEqual(NOW.getTime());
    expect(plan.activities.find((a) => a.title === 'Key account meeting')).toMatchObject({ personId: caller.id, date: TODAY, done: { [TODAY]: '2027-06-15T04:45:00.000Z' } });
  });

  it('uses a real person with the caller’s email address as they are, and nobody by name', async () => {
    const real = [{ id: 'namesake', name: 'Test sub-admin' }, { id: 'me', name: 'Boss', email: 'Admin@Example.com' }];
    const t = await withPlan({ ...PLAN, persons: [...PLAN.persons, ...real] });
    const before = realRows(t);
    await addDemo(t);
    expect(demoRows(t)).toEqual({ activities: 24, categories: 5, persons: 4 });
    expect(realRows(t)).toEqual(before);
    const plan = await data(t);
    expect(plan.activities.filter((a) => a.personId === 'me')).toHaveLength(7);
    expect(plan.activities.filter((a) => a.personId === 'namesake')).toHaveLength(0);
  });

  it('makes a share of the activities the own ones of the person who added it, and of nobody else', async () => {
    const t = await withPlan();
    await addDemo(t);
    const plan = await data(t);
    // Only the person who added it has an address; the invented people have none.
    expect(plan.persons.filter((p) => p.email).map((p) => [p.name, p.email])).toEqual([['Test sub-admin', 'admin@example.com']]);
    const mine = async (bearer: string) => {
      const res = await call(t, 'GET', '/api/suite/agenda?from=2027-05-01&to=2027-07-15&scope=all', bearer);
      return (res.json() as { items: Item[] }).items.filter((i) => i.mine);
    };
    const own = await mine(await token('admin'));
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((i) => i.detail?.includes('Test sub-admin'))).toBe(true);
    expect(await mine(await token('admin', 'another'))).toEqual([]);
  });

  it('replaces an earlier demo, so there is always one set', async () => {
    const t = await withPlan();
    await addDemo(t);
    const first = (await data(t)).activities.map((a) => a.id).filter((id) => id !== 'vat');
    const body = await addDemo(t, 'fi');
    expect(body.demo).toEqual({ present: true, items: 34 });
    expect(demoRows(t)).toEqual({ activities: 24, categories: 5, persons: 5 });
    const plan = await data(t);
    expect(plan.activities.filter((a) => first.includes(a.id))).toEqual([]);
    expect(plan.activities).toHaveLength(25);
  });

  it('speaks Finnish or English', async () => {
    const t = await withPlan(null);
    await addDemo(t, 'fi-FI,fi;q=0.9');
    // An empty plan: every category the demo uses is added, in the language asked for.
    expect(demoRows(t)).toEqual({ activities: 24, categories: 7, persons: 5 });
    let plan = await data(t);
    expect(plan.categories.map((c) => c.name)).toContain('Henkilöstöhallinto');
    expect(plan.activities.map((a) => a.title)).toContain('Arvonlisäveroilmoitus ja maksu');
    await addDemo(t, 'en');
    plan = await data(t);
    expect(plan.categories.map((c) => c.name)).toContain('Human resources');
    expect(plan.activities.map((a) => a.title)).toContain('VAT return and payment');
    expect(plan.activities.map((a) => a.title)).not.toContain('Arvonlisäveroilmoitus ja maksu');
  });

  it('fills the summary and today’s feed for the person who added it', async () => {
    const t = await withPlan();
    await addDemo(t);
    const bearer = await token('admin');
    const summary = (await call(t, 'GET', '/api/suite/summary', bearer)).json() as { items: { id: string; value: number; tone: string }[] };
    for (const item of summary.items) expect(item.value, item.id).toBeGreaterThan(0);
    // Overdue: an insurance renewal and a fire safety check, and five monthly VAT returns of the test plan. Due
    // today: the VAT return and an induction (the key account meeting is done). Four in the next week.
    expect(summary.items.slice(0, 3).map((i) => [i.id, i.value, i.tone])).toEqual([
      ['overdue', 7, 'danger'],
      ['due_today', 2, 'warning'],
      ['due_next_7_days', 4, 'neutral'],
    ]);

    const feed = (await call(t, 'GET', `/api/suite/feed?date=${TODAY}&tz=Europe/Helsinki`, bearer)).json() as { items: Item[] };
    const agenda = feed.items.filter((i) => i.kind === 'agenda');
    const activity = feed.items.filter((i) => i.kind === 'activity');
    expect(agenda.map((i) => [i.title, i.tone])).toEqual([
      ['Deadline: VAT return and payment', 'warning'],
      ['Activity: Induction for a new employee', 'warning'],
      ['Activity: Key account meeting', 'good'],
    ]);
    expect(agenda.filter((i) => i.detail?.includes('Test sub-admin'))).toHaveLength(2);
    expect(activity.map((i) => [i.time, i.title, i.detail])).toEqual([
      ['2027-06-15T06:00:00+03:00', 'Done: Receipts and invoices to the accounting firm', 'Financial administration · Test sub-admin · planned for 13 Jun 2027'],
      ['2027-06-15T07:45:00+03:00', 'Done: Key account meeting', 'Sales · Test sub-admin'],
    ]);
    for (const i of activity) expect(Date.parse(i.time)).toBeLessThanOrEqual(NOW.getTime());
    for (const i of feed.items) expect(i.url).toBe(`${PUBLIC_URL}/#/`);
  });

  it('puts today in the time zone asked for', async () => {
    // 09:00 in Helsinki is already 18:00 in Auckland; at 23:30 in Helsinki it is the next day there.
    const t = await withPlan();
    t.clock.now = new Date(`${TODAY}T23:30:00`);
    await addDemo(t, 'en', '?tz=Pacific/Auckland');
    const feed = (await call(t, 'GET', '/api/suite/feed?date=2027-06-16&tz=Pacific/Auckland', await token('admin'))).json() as { items: Item[] };
    expect(feed.items.filter((i) => i.kind === 'agenda').map((i) => i.title)).toContain('Activity: Key account meeting');
    const done = feed.items.filter((i) => i.kind === 'activity');
    expect(done.length).toBeGreaterThan(0);
    for (const i of done) {
      expect(i.time.startsWith('2027-06-16T')).toBe(true);
      expect(Date.parse(i.time)).toBeLessThanOrEqual(t.clock.now.getTime());
    }
  });

  it('creates no users, so nobody can sign in as a demo person', async () => {
    const t = await withPlan();
    const users = t.db!.prepare('SELECT id, email, oidc_subject FROM users ORDER BY id').all();
    await addDemo(t);
    // The caller was linked like at sign-in (a new user); nobody else was added.
    const after = t.db!.prepare('SELECT id, email, oidc_subject FROM users ORDER BY id').all();
    expect(after.slice(0, users.length)).toEqual(users);
    expect(after.slice(users.length)).toEqual([{ id: expect.any(Number), email: 'admin@example.com', oidc_subject: 'sub-admin' }]);
    // Someone with the name of a demo person signs in: a user of their own, and the demo person stays demo data.
    const { callback } = await signIn(t, provider, { ...person('sub-juha', 'juha.nieminen@demo.invalid', CLIENT_ID, 'editor'), name: 'Juha Nieminen' });
    expect(callback.statusCode).toBe(303);
    expect(t.db!.prepare("SELECT oidc_subject, name FROM users WHERE email = 'juha.nieminen@demo.invalid'").get()).toEqual({ oidc_subject: 'sub-juha', name: 'Juha Nieminen' });
    expect(demoRows(t)).toEqual({ activities: 24, categories: 5, persons: 5 });
  });
});

describe('suite demo: removing', () => {
  it('removes only demo records, and keeps real records that refer to them', async () => {
    const t = await withPlan();
    const before = realRows(t);
    await addDemo(t);
    const plan = await data(t);
    const maija = plan.persons.find((p) => p.name === 'Maija Virtanen')!.id;
    // An editor adds a real activity for a demo person in a demo category, and a template item in a demo category.
    const editor = await as(t, provider, 'editor');
    const real = { ...PLAN.activities[0], id: 'real', title: 'Office lease', categoryId: 'hr', personId: maija, done: {} };
    expect((await editor.put('/api/activities/real', { data: real, version: 0 })).statusCode).toBe(200);
    const template = { ...PLAN.templates[0], items: [...PLAN.templates[0]!.items, { ...PLAN.templates[0]!.items[0]!, categoryId: 'quality' }] };
    expect((await editor.put('/api/templates/own', { data: template, version: plan.versions.templates!.own })).statusCode).toBe(200);

    t.clock.now = new Date(`${TODAY}T10:00:00`);
    const res = await call(t, 'DELETE', '/api/suite/demo', await token('admin'));
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ contract: 1, app: 'business-calendar', demo: { present: false, items: 0 } });
    expect(demoRows(t)).toEqual({});

    const after = await data(t);
    // As when deleting in the app: no responsible person, and the first real category instead of the demo one.
    expect(after.activities.find((a) => a.id === 'real')).toMatchObject({ personId: '', categoryId: 'finance', updatedAt: '2027-06-15T07:00:00.000Z' });
    expect(after.templates.find((x) => x.id === 'own')!.items.map((i) => i.categoryId)).toEqual(['sales', 'finance']);
    // Everything else is as it was before the demo.
    const rest = realRows(t).filter((r) => !['real', 'own'].includes((r as { id: string }).id));
    expect(rest).toEqual(before.filter((r) => (r as { id: string }).id !== 'own'));
    expect(after.categories.map((c) => c.id)).toEqual(['finance', 'sales']);
    expect(after.persons.map((p) => p.name)).toEqual(['Aino Virtanen']);
    expect(after.activities.map((a) => a.id).sort()).toEqual(['real', 'vat']);
    // The numbers count the real plan only (two monthly deadlines, January to June overdue but the first one done),
    // and the plan can be changed as usual.
    const summary = (await call(t, 'GET', '/api/suite/summary', await token('viewer'))).json() as { items: { value: number }[] };
    expect(summary.items.map((i) => i.value)).toEqual([11, 0, 0, 24]);
    expect((await editor.delete('/api/categories/sales')).statusCode).toBe(409);
    expect((await editor.delete('/api/persons/p1')).statusCode).toBe(204);
    // Removing again changes nothing.
    expect((await call(t, 'DELETE', '/api/suite/demo', await token('admin'))).json().demo).toEqual({ present: false, items: 0 });
  });

  it('keeps a demo category that real activities use when the plan has no category of its own', async () => {
    const t = await withPlan(null);
    await addDemo(t);
    const editor = await as(t, provider, 'editor');
    const real = { ...PLAN.activities[0], id: 'real', title: 'Office lease', categoryId: 'hr', personId: '', done: {} };
    expect((await editor.put('/api/activities/real', { data: real, version: 0 })).statusCode).toBe(200);
    await call(t, 'DELETE', '/api/suite/demo', await token('admin'));
    const after = await data(t);
    expect(after.categories.map((c) => c.id)).toEqual(['hr']);
    expect(after.persons).toEqual([]);
    expect(after.activities.map((a) => [a.id, a.categoryId])).toEqual([['real', 'hr']]);
    expect(demoRows(t)).toEqual({});
  });

  it('keeps the demo mark when a backup brings the demo records back', async () => {
    const t = await withPlan();
    await addDemo(t);
    const admin = await as(t, provider, 'admin');
    const backup = (await admin.get('/api/backup')).body;
    expect((await admin.post('/api/backup', backup)).statusCode).toBe(200);
    expect(demoRows(t)).toEqual({ activities: 24, categories: 5, persons: 5 });
    await call(t, 'DELETE', '/api/suite/demo', await token('admin'));
    expect((await data(t)).activities.map((a) => a.id)).toEqual(['vat']);
  });
});
