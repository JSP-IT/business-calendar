// Moving the plan to another JSP-IT Business Suite installation: GET /api/suite/export, GET and POST /api/suite/import.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, backupFile, CLIENT_ID, makeApp, PLAN, type TestApp } from './helpers.ts';
import { person, startProvider, type FakeProvider } from './oidc-provider.ts';

let provider: FakeProvider;
beforeAll(async () => {
  provider = await startProvider();
});
afterAll(async () => {
  await provider.close();
});

const NOW = new Date('2027-06-15T09:00:00');
const VERSION = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;

type Ref = string | null;
type User = { ref: string; email: string; name: string; active: boolean; prefs: object };
type Doc = {
  contract: number;
  app: string;
  format: string;
  formatVersion: number;
  appVersion: string;
  exportedAt: string;
  users: User[];
  data: Record<'categories' | 'persons' | 'activities' | 'templates', ({ id: string; createdBy: Ref; updatedBy: Ref } & Record<string, unknown>)[]> & {
    format: string;
    version: number;
    suiteTasks?: ({ sentBy: Ref } & Record<string, unknown>)[];
  };
  counts: Record<string, number>;
};

const token = (role: string, name = role, email = `${name}@example.com`) => provider.sign(person(`sub-${name}`, email, CLIENT_ID, role));

async function call(t: TestApp, method: 'GET' | 'POST' | 'DELETE', url: string, bearer?: string, body?: unknown) {
  return t.app.inject({
    method,
    url,
    headers: { ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(body !== undefined ? { payload: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  });
}

async function exportOf(t: TestApp, bearer?: string): Promise<Doc> {
  const res = await call(t, 'GET', '/api/suite/export', bearer ?? (await token('admin')));
  expect(res.statusCode, res.body).toBe(200);
  expect(res.headers['content-type']).toMatch(/^application\/json/);
  expect(res.headers['cache-control']).toBe('no-store');
  return res.json() as Doc;
}

const importBody = (document: unknown, exportId = '0f8c2f4e-5a8e-4a7e-9b2a-3d1c5e6f7a8b', extra: object = {}) => ({ contract: 1, exportId, document, ...extra });

async function importInto(t: TestApp, document: unknown, bearer?: string, extra: object = {}) {
  return call(t, 'POST', '/api/suite/import', bearer ?? (await token('admin')), importBody(document, undefined, extra));
}

async function status(t: TestApp) {
  const res = await call(t, 'GET', '/api/suite/import', await token('admin'));
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as { contract: number; app: string; empty: boolean; blocking: Record<string, number>; demo: boolean; accepts: unknown; importedFrom: string | null };
}

const rows = (t: TestApp) => t.db!.prepare('SELECT kind, id, data, version, demo, created_by, updated_by FROM records ORDER BY rowid').all();
const users = (t: TestApp) => t.db!.prepare('SELECT id, email, name, role, disabled, oidc_subject FROM users ORDER BY id').all();

/**
 * A plan with every kind of record, made by several people: imported from a backup by Maija, then changed by Juha,
 * with a person, a template and categories of their own; Juha is then deactivated, and Pekka has signed in but made
 * nothing.
 */
async function filled(): Promise<TestApp> {
  const t = await makeApp(provider, NOW);
  const maija = await as(t, provider, 'admin', 'maija');
  expect((await maija.post('/api/backup', backupFile())).statusCode).toBe(200);
  const juha = await as(t, provider, 'editor', 'juha');
  const put = async (kind: string, id: string, data: object, version = 0) => {
    const res = await juha.put(`/api/${kind}/${id}`, { data, version });
    expect(res.statusCode, res.body).toBe(200);
  };
  await put('categories', 'quality', { name: 'Laatu', color: '#AA00CC' });
  // Aino has no email address in the plan (as in every plan made before the field), Mikko has one.
  await put('persons', 'p2', { name: 'Mikko Laine', email: 'mikko.laine@example.com' });
  await put('activities', 'vat', { ...PLAN.activities[0], description: 'Muista liitteet.\nJa kuitit.', done: { '2027-01-12': '2027-01-11T10:00:00.000Z', '2027-02-12': '2027-02-10T12:00:00.000Z' } }, 1);
  await put('activities', 'audit', {
    id: 'audit',
    title: 'Sisäinen auditointi – kevät',
    description: '',
    categoryId: 'quality',
    personId: 'p2',
    date: '2027-05-03',
    recurrence: 'yearly',
    until: '2030-12-31',
    deadline: false,
    done: {},
    createdAt: '2027-04-01T07:00:00.000Z',
    updatedAt: '2027-04-01T07:00:00.000Z',
  });
  await put('activities', 'free', { ...PLAN.activities[0], id: 'free', title: 'Nobody yet', personId: '', recurrence: 'none', deadline: false, done: {} });
  await put('templates', 'tpl2', { name: 'Quality year', description: 'ISO 9001', items: [{ title: 'Audit', description: '', categoryId: 'quality', month: 5, day: 31, recurrence: 'yearly', deadline: true }] });
  await as(t, provider, 'viewer', 'pekka');
  t.db!.prepare("UPDATE users SET disabled = 1 WHERE email = 'juha@example.com'").run();
  return t;
}

/** The document with every user ref replaced by the user's email address, and without exportedAt. */
function normalized(doc: Doc) {
  const email = new Map(doc.users.map((u) => [u.ref, u.email]));
  const swap = (ref: Ref) => (ref === null ? null : email.get(ref));
  const { exportedAt: _at, users: list, data, ...rest } = doc;
  const kinds = ['categories', 'persons', 'activities', 'templates'] as const;
  return {
    ...rest,
    users: list.map(({ ref: _ref, ...u }) => u).sort((a, b) => a.email.localeCompare(b.email)),
    data: {
      ...data,
      ...Object.fromEntries(kinds.map((k) => [k, data[k].map((r) => ({ ...r, createdBy: swap(r.createdBy), updatedBy: swap(r.updatedBy) }))])),
      suiteTasks: (data.suiteTasks ?? []).map((l) => ({ ...l, sentBy: swap(l.sentBy) })),
    },
  };
}

describe('suite export and import: access', () => {
  it('answers 404 in local mode', async () => {
    const local = await makeApp(null);
    for (const [method, url] of [['GET', '/api/suite/export'], ['GET', '/api/suite/import'], ['POST', '/api/suite/import']] as const) {
      expect((await call(local, method, url, 'x', method === 'POST' ? {} : undefined)).statusCode, `${method} ${url}`).toBe(404);
    }
  });

  it('needs a bearer token of an administrator', async () => {
    const t = await filled();
    for (const [method, url] of [['GET', '/api/suite/export'], ['GET', '/api/suite/import'], ['POST', '/api/suite/import']] as const) {
      const body = method === 'POST' ? importBody({}) : undefined;
      const res = await call(t, method, url, undefined, body);
      expect(res.statusCode, `${method} ${url}`).toBe(401);
      expect(res.headers['www-authenticate']).toBe('Bearer');
      expect((await call(t, method, url, 'not.a.token', body)).statusCode).toBe(401);
      for (const role of ['viewer', 'editor']) {
        const refused = await call(t, method, url, await token(role), body);
        expect(refused.statusCode, `${role} ${method} ${url}`).toBe(403);
        expect(refused.headers['cache-control']).toBe('no-store');
      }
      // The session cookie of an administrator is not enough.
      const admin = await as(t, provider, 'admin', 'maija');
      expect((await admin.request(method, url, body)).statusCode).toBe(401);
    }
    expect((await call(t, 'POST', '/api/suite/import', await token('viewer'), 'x'.repeat(100))).statusCode).toBe(403);
  });
});

describe('suite export', () => {
  it('exports the whole plan with the users who made it', async () => {
    const t = await filled();
    const doc = await exportOf(t);
    expect(doc).toMatchObject({ contract: 1, app: 'business-calendar', format: 'business-calendar-suite-export', formatVersion: 1, appVersion: VERSION });
    expect(doc.exportedAt).toBe(NOW.toISOString());
    const ids = Object.fromEntries((users(t) as { id: number; email: string }[]).map((u) => [u.email, `u${u.id}`]));
    expect(doc.users).toEqual([
      { ref: ids['maija@example.com'], email: 'maija@example.com', name: 'Test sub-maija', active: true, prefs: {} },
      { ref: ids['juha@example.com'], email: 'juha@example.com', name: 'Test sub-juha', active: false, prefs: {} },
      { ref: ids['pekka@example.com'], email: 'pekka@example.com', name: 'Test sub-pekka', active: true, prefs: {} },
      { ref: ids['admin@example.com'], email: 'admin@example.com', name: 'Test sub-admin', active: true, prefs: {} },
    ]);
    const maija = ids['maija@example.com'];
    const juha = ids['juha@example.com'];
    expect(doc.data.format).toBe('business-calendar-backup');
    expect(doc.data.version).toBe(1);
    expect(doc.data).not.toHaveProperty('settings');
    expect(doc.data.categories).toEqual([
      { ...PLAN.categories[0], createdBy: maija, updatedBy: maija },
      { ...PLAN.categories[1], createdBy: maija, updatedBy: maija },
      { id: 'quality', name: 'Laatu', color: '#aa00cc', createdBy: juha, updatedBy: juha },
    ]);
    expect(doc.data.persons.map((p) => [p.id, p.createdBy])).toEqual([['p1', maija], ['p2', juha]]);
    expect(doc.data.activities.map((a) => [a.id, a.createdBy, a.updatedBy])).toEqual([['vat', maija, juha], ['audit', juha, juha], ['free', juha, juha]]);
    expect(doc.data.activities[0]!.done).toEqual({ '2027-01-12': '2027-01-11T10:00:00.000Z', '2027-02-12': '2027-02-10T12:00:00.000Z' });
    expect(doc.data.templates.map((x) => x.id)).toEqual(['own', 'tpl2']);
    expect(doc.counts).toEqual({ categories: 3, persons: 2, activities: 3, templates: 2 });
    // Nothing about sign-in: no subjects, roles or sessions.
    const text = JSON.stringify(doc);
    for (const secret of ['"sub-maija"', 'oidc', 'session', '"role"', '"viewer"', '"admin"']) expect(text).not.toContain(secret);
    // The same plan gives the same document.
    t.clock.now = new Date('2027-06-16T10:00:00');
    expect({ ...(await exportOf(t)), exportedAt: doc.exportedAt }).toEqual(doc);
  });

  it('leaves out the demo data, and own references to it as removing the demo does', async () => {
    const t = await filled();
    const before = await exportOf(t);
    expect((await call(t, 'POST', '/api/suite/demo', await token('admin'))).statusCode).toBe(200);
    expect((t.db!.prepare('SELECT COUNT(*) AS n FROM records WHERE demo = 1').get() as { n: number }).n).toBeGreaterThan(30);
    expect(await exportOf(t)).toEqual(before);

    // An own activity for a demo person, in a demo category: no responsible person, and the first real category.
    const editor = await as(t, provider, 'editor', 'maija');
    const plan = (await editor.get('/api/data')).json() as { persons: { id: string; name: string }[]; categories: { id: string; name: string }[] };
    const demoPerson = plan.persons.find((p) => p.name === 'Juha Nieminen')!;
    const demoCategory = (t.db!.prepare("SELECT id FROM records WHERE kind = 'categories' AND demo = 1 LIMIT 1").get() as { id: string }).id;
    const own = { ...PLAN.activities[0], id: 'own2', personId: demoPerson.id, categoryId: demoCategory, done: {} };
    expect((await editor.put('/api/activities/own2', { data: own, version: 0 })).statusCode).toBe(200);
    const doc = await exportOf(t);
    expect(doc.data.activities.find((a) => a.id === 'own2')).toMatchObject({ personId: '', categoryId: 'finance' });
    expect(doc.data.categories.map((c) => c.id)).toEqual(['finance', 'sales', 'quality']);
    expect(doc.data.persons.map((p) => p.id)).toEqual(['p1', 'p2']);
    // Removing the demo gives the same plan.
    expect((await call(t, 'DELETE', '/api/suite/demo', await token('admin'))).statusCode).toBe(200);
    const after = await exportOf(t);
    const strip = (d: Doc) => d.data.activities.map(({ updatedAt: _u, updatedBy: _b, ...a }) => a);
    expect(strip(after)).toEqual(strip(doc));
    expect(after.data.categories).toEqual(doc.data.categories);
  });

  it('exports an empty plan', async () => {
    const t = await makeApp(provider, NOW);
    const doc = await exportOf(t);
    expect(doc.data).toEqual({ format: 'business-calendar-backup', version: 1, categories: [], persons: [], activities: [], templates: [], suiteTasks: [] });
    expect(doc.counts).toEqual({ categories: 0, persons: 0, activities: 0, templates: 0 });
    expect(doc.users.map((u) => u.email)).toEqual(['admin@example.com']);
    // An empty export imports into an empty calendar.
    const target = await makeApp(provider, NOW);
    const res = await importInto(target, doc);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ contract: 1, app: 'business-calendar', imported: { categories: 0, persons: 0, activities: 0, templates: 0 }, users: { matched: 1, created: 0 } });
  });
});

describe('suite import', () => {
  it('reports an empty calendar, and categories or example data do not count', async () => {
    const t = await makeApp(provider, NOW);
    expect(await status(t)).toEqual({
      contract: 1,
      app: 'business-calendar',
      empty: true,
      blocking: {},
      demo: false,
      accepts: [{ format: 'business-calendar-suite-export', formatVersions: [1] }],
      importedFrom: null,
    });
    // The web client adds the default categories when an editor first opens the plan.
    const editor = await as(t, provider, 'editor');
    expect((await editor.put('/api/categories/finance', { data: { name: 'Talous', color: '#2563eb' }, version: 0 })).statusCode).toBe(200);
    expect((await call(t, 'POST', '/api/suite/demo', await token('admin'))).statusCode).toBe(200);
    expect(await status(t)).toMatchObject({ empty: true, blocking: {}, demo: true });

    const full = await filled();
    expect(await status(full)).toMatchObject({ empty: false, blocking: { persons: 2, activities: 3, templates: 2 }, demo: false });
  });

  it('moves everything to another installation: export, import and export again give the same document', async () => {
    const source = await filled();
    const doc = await exportOf(source);

    const target = await makeApp(provider, NOW);
    // The administrator who runs the import has signed in to the new installation already, with another case.
    const bearer = await token('admin', 'maija', 'Maija@Example.com');
    // Someone else has opened the empty calendar: default categories, which the import replaces; and demo data.
    const editor = await as(target, provider, 'editor', 'pekka');
    expect((await editor.put('/api/categories/hr', { data: { name: 'HR', color: '#123456' }, version: 0 })).statusCode).toBe(200);
    expect((await call(target, 'POST', '/api/suite/demo', bearer)).statusCode).toBe(200);
    const usersBefore = users(target) as { id: number }[];

    const res = await importInto(target, doc, bearer, { urlRewrites: [{ from: 'https://calendar.old.example', to: 'https://calendar.new.example' }] });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.json()).toEqual({
      contract: 1,
      app: 'business-calendar',
      imported: { categories: 3, persons: 2, activities: 3, templates: 2 },
      // Maija and Pekka by email; Juha and the source's admin are new.
      users: { matched: 2, created: 2 },
    });

    // The new users have no sign-in yet and the lowest role; Juha stays deactivated. Existing users keep theirs.
    const after = users(target) as { id: number; email: string; name: string; role: string; disabled: number; oidc_subject: string | null }[];
    expect(after.slice(0, usersBefore.length)).toEqual(usersBefore);
    expect(after.filter((u) => !usersBefore.some((b) => b.id === u.id))).toEqual([
      expect.objectContaining({ email: 'juha@example.com', name: 'Test sub-juha', role: 'viewer', disabled: 1, oidc_subject: null }),
      expect.objectContaining({ email: 'admin@example.com', name: 'Test sub-admin', role: 'viewer', disabled: 0, oidc_subject: null }),
    ]);
    // The demo data and the default category are gone; every record has version 1 and its people.
    const stored = rows(target) as { kind: string; id: string; version: number; demo: number; created_by: number | null; updated_by: number | null }[];
    expect(stored.map((r) => `${r.kind}:${r.id}`)).toEqual([
      'categories:finance',
      'categories:sales',
      'categories:quality',
      'persons:p1',
      'persons:p2',
      'activities:vat',
      'activities:audit',
      'activities:free',
      'templates:own',
      'templates:tpl2',
    ]);
    expect(stored.every((r) => r.version === 1 && r.demo === 0)).toBe(true);
    const maija = after.find((u) => u.email === 'maija@example.com')!.id;
    const juha = after.find((u) => u.email === 'juha@example.com')!.id;
    expect(stored.find((r) => r.id === 'vat')).toMatchObject({ created_by: maija, updated_by: juha });

    const again = await exportOf(target, bearer);
    expect(normalized(again)).toEqual(normalized(doc));
    expect(await status(target)).toMatchObject({ empty: false, demo: false, importedFrom: '0f8c2f4e-5a8e-4a7e-9b2a-3d1c5e6f7a8b' });

    // The plan works as before: the web client reads it, changes an imported record and adds a new one.
    const web = await as(target, provider, 'editor', 'pekka');
    const data = (await web.get('/api/data')).json() as { activities: { id: string }[]; versions: { activities: Record<string, number> } };
    expect(data.activities.map((a) => a.id)).toEqual(['vat', 'audit', 'free']);
    expect(data.versions.activities.vat).toBe(1);
    expect((await web.put('/api/activities/vat', { data: { ...doc.data.activities[0], title: 'VAT' }, version: 1 })).json()).toMatchObject({ version: 2 });
    expect((await web.put('/api/activities/new1', { data: { ...PLAN.activities[0], id: 'new1', done: {} }, version: 0 })).statusCode).toBe(200);
    expect((await web.put('/api/persons/p3', { data: { name: 'Uusi' }, version: 0 })).statusCode).toBe(200);
    // The dashboard sees the imported plan.
    expect((await call(target, 'GET', '/api/suite/summary', bearer)).statusCode).toBe(200);
  });

  it('refuses a calendar that is not empty, and changes nothing', async () => {
    const source = await filled();
    const doc = await exportOf(source);
    const target = await filled();
    const before = rows(target);
    const res = await importInto(target, doc);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'not_empty', blocking: { persons: 2, activities: 3, templates: 2 } });
    expect(rows(target)).toEqual(before);
    expect((await status(target)).importedFrom).toBeNull();
  });

  it('refuses an unknown format or a newer version', async () => {
    const doc = await exportOf(await filled());
    const target = await makeApp(provider, NOW);
    for (const bad of [{ ...doc, formatVersion: 2 }, { ...doc, format: 'price-list-builder-suite-export' }, { ...doc, data: { ...doc.data, version: 2 } }]) {
      const res = await importInto(target, bad);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'unsupported_format' });
    }
    expect(rows(target)).toEqual([]);
  });

  it('refuses an invalid document and writes nothing', async () => {
    const doc = await exportOf(await filled());
    const target = await makeApp(provider, NOW);
    expect((await call(target, 'POST', '/api/suite/demo', await token('admin'))).statusCode).toBe(200);
    const before = { rows: rows(target), users: users(target) };
    const [vat, ...others] = doc.data.activities;
    const cases: [string, unknown, string][] = [
      ['a broken user ref', { ...doc, data: { ...doc.data, activities: [{ ...vat, createdBy: 'u999' }, ...others] } }, 'document.data.activities[0].createdBy'],
      ['a missing category', { ...doc, data: { ...doc.data, activities: [{ ...vat, categoryId: 'nope' }, ...others] } }, 'document.data.activities[0].categoryId'],
      ['a missing person', { ...doc, data: { ...doc.data, activities: [{ ...vat, personId: 'nope' }, ...others] } }, 'document.data.activities[0].personId'],
      ['a duplicate id', { ...doc, data: { ...doc.data, persons: [...doc.data.persons, doc.data.persons[0]] } }, 'document.data.persons'],
      ['a broken email address of a person', { ...doc, data: { ...doc.data, persons: [{ ...doc.data.persons[0], email: 'nobody' }, ...doc.data.persons.slice(1)] } }, 'document.data.persons[0].email'],
      ['a wrong type', { ...doc, data: { ...doc.data, templates: 'none' } }, 'document.data.templates'],
      ['an empty title', { ...doc, data: { ...doc.data, activities: [{ ...vat, title: ' ' }, ...others] } }, 'document.data.activities[0].title'],
      ['a duplicate email', { ...doc, users: [...doc.users, { ...doc.users[0], ref: 'x', email: doc.users[0]!.email.toUpperCase() }] }, 'document.users[4].email'],
      ['a user without email', { ...doc, users: [{ ...doc.users[0], email: 'nobody' }, ...doc.users.slice(1)] }, 'document.users[0].email'],
      ['missing users', { ...doc, users: undefined }, 'document.users'],
      ['missing data', { ...doc, data: null }, 'document.data'],
    ];
    for (const [name, document, detail] of cases) {
      const res = await importInto(target, document);
      expect(res.statusCode, name).toBe(400);
      expect(res.json(), name).toEqual({ error: 'invalid_document', detail });
    }
    const envelope: [string, unknown, string][] = [
      ['no exportId', { contract: 1, document: doc }, 'exportId'],
      ['another contract', importBody(doc, undefined, { contract: 2 }), 'contract'],
      ['bad url rewrites', importBody(doc, undefined, { urlRewrites: [{ from: 'javascript:x', to: 'https://x' }] }), 'urlRewrites[0].from'],
      ['no document', { contract: 1, exportId: 'x' }, 'document'],
    ];
    for (const [name, body, detail] of envelope) {
      const res = await call(target, 'POST', '/api/suite/import', await token('admin'), body);
      expect(res.statusCode, name).toBe(400);
      expect(res.json(), name).toEqual({ error: 'invalid_document', detail });
    }
    expect((await call(target, 'POST', '/api/suite/import', await token('admin'), '{not json')).statusCode).toBe(400);
    expect({ rows: rows(target), users: users(target) }).toEqual(before);
    expect(await status(target)).toMatchObject({ demo: true, importedFrom: null });
  });

  it('takes a large plan', async () => {
    const doc = await exportOf(await filled());
    const activities = Array.from({ length: 5000 }, (_, i) => ({ ...doc.data.activities[0]!, id: `a${i}`, description: 'x'.repeat(4000) }));
    const big = { ...doc, data: { ...doc.data, activities } };
    expect(JSON.stringify(big).length).toBeGreaterThan(20 * 1024 * 1024);
    const target = await makeApp(provider, NOW);
    const res = await importInto(target, big);
    expect(res.statusCode, res.body.slice(0, 200)).toBe(200);
    expect(res.json().imported.activities).toBe(5000);
    expect((await exportOf(target)).data.activities).toHaveLength(5000);
  });
});
