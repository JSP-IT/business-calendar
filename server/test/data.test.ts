// The shared plan: roles, validation, versions, deleting and backups.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { as, backupFile, Client, makeApp, PLAN, type TestApp } from './helpers.ts';
import { startProvider, type FakeProvider } from './oidc-provider.ts';

let provider: FakeProvider;
beforeAll(async () => {
  provider = await startProvider();
});
afterAll(async () => {
  await provider.close();
});

const activity = (values: Record<string, unknown> = {}) => ({ ...PLAN.activities[0], id: 'a1', title: 'Board meeting', done: {}, ...values });

describe('roles', () => {
  let t: TestApp;
  let viewer: Client;
  let editor: Client;
  let admin: Client;
  beforeEach(async () => {
    t = await makeApp(provider);
    viewer = await as(t, provider, 'viewer');
    editor = await as(t, provider, 'editor');
    admin = await as(t, provider, 'admin');
  });

  it('needs a session for everything', async () => {
    const anon = new Client(t.app);
    expect((await anon.get('/api/data')).statusCode).toBe(401);
    expect((await anon.get('/api/backup')).statusCode).toBe(401);
    expect((await anon.put('/api/categories/c1', { data: { name: 'X', color: '#123456' }, version: 0 })).statusCode).toBe(401);
    expect((await anon.delete('/api/categories/c1')).statusCode).toBe(401);
    expect((await anon.post('/api/backup', backupFile())).statusCode).toBe(401);
  });

  it('lets viewers read and take a backup, but not change anything', async () => {
    expect((await admin.post('/api/backup', backupFile())).statusCode).toBe(200);
    const data = await viewer.get('/api/data');
    expect(data.statusCode).toBe(200);
    expect(data.headers['cache-control']).toBe('no-store');
    expect(data.json().activities).toHaveLength(1);
    expect((await viewer.get('/api/backup')).statusCode).toBe(200);
    const put = await viewer.put('/api/activities/a1', { data: activity(), version: 0 });
    expect(put.statusCode).toBe(403);
    expect(put.json().error).toBe('forbidden');
    expect((await viewer.delete('/api/activities/vat')).statusCode).toBe(403);
    expect((await viewer.post('/api/backup', backupFile())).statusCode).toBe(403);
    expect((await viewer.get('/api/data')).json().activities.map((a: { id: string }) => a.id)).toEqual(['vat']);
  });

  it('lets editors change the plan but not import a backup', async () => {
    expect((await editor.put('/api/categories/c1', { data: { id: 'c1', name: 'Board', color: '#123456' }, version: 0 })).statusCode).toBe(200);
    expect((await editor.put('/api/persons/p9', { data: { id: 'p9', name: 'Mikko' }, version: 0 })).statusCode).toBe(200);
    const put = await editor.put('/api/activities/a1', { data: activity({ categoryId: 'c1', personId: 'p9' }), version: 0 });
    expect(put.statusCode, put.body).toBe(200);
    expect(put.json()).toMatchObject({ version: 1, data: { id: 'a1', title: 'Board meeting' } });
    expect((await editor.put('/api/templates/t1', { data: { ...PLAN.templates[0], id: 't1', items: [] }, version: 0 })).statusCode).toBe(200);
    expect((await editor.delete('/api/templates/t1')).statusCode).toBe(204);
    const imported = await editor.post('/api/backup', backupFile());
    expect(imported.statusCode).toBe(403);
    expect((await editor.get('/api/data')).json().activities).toHaveLength(1);
  });

  it('lets admins import a backup that replaces everything', async () => {
    await editor.put('/api/categories/c1', { data: { id: 'c1', name: 'Board', color: '#123456' }, version: 0 });
    const res = await admin.post('/api/backup', backupFile());
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ ok: true, counts: { categories: 2, persons: 1, activities: 1, templates: 1 } });
    const data = (await viewer.get('/api/data')).json();
    expect(data.categories.map((c: { id: string }) => c.id)).toEqual(['finance', 'sales']);
    expect(data).not.toHaveProperty('settings');
  });

  it('refuses changes without the request header (CSRF)', async () => {
    const res = await t.app.inject({
      method: 'PUT',
      url: '/api/categories/c1',
      headers: { cookie: editor.cookie, 'content-type': 'application/json' },
      payload: JSON.stringify({ data: { name: 'X', color: '#123456' }, version: 0 }),
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe('csrf');
  });
});

describe('records', () => {
  let t: TestApp;
  let editor: Client;
  beforeEach(async () => {
    t = await makeApp(provider);
    const admin = await as(t, provider, 'admin');
    expect((await admin.post('/api/backup', backupFile())).statusCode).toBe(200);
    editor = await as(t, provider, 'editor');
  });

  it('returns the plan with the version of every record, in the order it was stored', async () => {
    const data = (await editor.get('/api/data')).json();
    expect(data).toEqual({ ...PLAN, versions: { categories: { finance: 1, sales: 1 }, persons: { p1: 1 }, activities: { vat: 1 }, templates: { own: 1 } }, suiteTasks: [] });
    await editor.put('/api/categories/c0', { data: { name: 'Board', color: '#123456' }, version: 0 });
    expect((await editor.get('/api/data')).json().categories.map((c: { id: string }) => c.id)).toEqual(['finance', 'sales', 'c0']);
  });

  it('validates writes like a backup import and drops unknown fields', async () => {
    const bad: [string, unknown][] = [
      ['/api/activities/a1', activity({ title: '' })],
      ['/api/activities/a1', activity({ date: '2027-02-30' })],
      ['/api/activities/a1', activity({ recurrence: 'weekly' })],
      ['/api/activities/a1', activity({ categoryId: 'nope' })],
      ['/api/activities/a1', activity({ personId: 'nobody' })],
      ['/api/activities/a1', activity({ until: '2026-01-01' })],
      ['/api/activities/a1', activity({ done: { tomorrow: 'x' } })],
      ['/api/activities/a1', activity({ title: 'x'.repeat(201) })],
      ['/api/activities/a1', activity({ description: `bell ${String.fromCharCode(7)}` })],
      ['/api/activities/a1', activity({ id: 'other' })],
      ['/api/activities/a1', 'text'],
      ['/api/activities/a1', [activity()]],
      ['/api/categories/c1', { name: 'Board', color: 'red' }],
      ['/api/persons/p2', { name: ' ' }],
      ['/api/persons/p2', { name: 'Mikko', email: 'mikko' }],
      ['/api/persons/p2', { name: 'Mikko', email: null }],
      ['/api/templates/t1', { ...PLAN.templates[0], items: [{ ...PLAN.templates[0]!.items[0], categoryId: 'nope' }] }],
      ['/api/templates/builtin-annual', { ...PLAN.templates[0], id: 'builtin-annual' }],
      ['/api/activities/bad%20id', activity({ id: 'bad id' })],
    ];
    for (const [url, data] of bad) {
      const res = await editor.put(url, { data, version: 0 });
      expect(res.statusCode, `${url} ${JSON.stringify(data).slice(0, 80)}`).toBe(400);
      expect(res.json().error).toBe('validation');
    }
    expect((await editor.put('/api/activities/a1', { data: activity() })).statusCode).toBe(400);
    expect((await editor.put('/api/activities/a1', { data: activity(), version: -1 })).statusCode).toBe(400);
    expect((await editor.put('/api/widgets/a1', { data: {}, version: 0 })).statusCode).toBe(404);

    const res = await editor.put('/api/activities/a1', { data: activity({ extra: 'dropped', color: '#000000' }), version: 0 });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).not.toHaveProperty('extra');
    const stored = (await editor.get('/api/data')).json().activities.find((a: { id: string }) => a.id === 'a1');
    expect(stored).toEqual(activity());
    // The id may be left out of the data: it comes from the address.
    const category = await editor.put('/api/categories/C-2', { data: { name: 'Board', color: '#ABCDEF', note: 'x' }, version: 0 });
    expect(category.json().data).toEqual({ id: 'C-2', name: 'Board', color: '#abcdef' });
    // The email address of a person is optional.
    const mikko = await editor.put('/api/persons/p2', { data: { name: 'Mikko', email: ' Mikko@example.com ' }, version: 0 });
    expect(mikko.json().data).toEqual({ id: 'p2', name: 'Mikko', email: 'Mikko@example.com' });
    expect((await editor.put('/api/persons/p2', { data: { name: 'Mikko' }, version: 1 })).json().data).toEqual({ id: 'p2', name: 'Mikko' });
  });

  it('refuses a change made from an old version with the current record', async () => {
    const other = await as(t, provider, 'editor', 'other');
    const first = await editor.put('/api/activities/vat', { data: { ...PLAN.activities[0], title: 'VAT' }, version: 1 });
    expect(first.json().version).toBe(2);
    const stale = await other.put('/api/activities/vat', { data: { ...PLAN.activities[0], title: 'Taxes' }, version: 1 });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({ error: 'conflict', current: { version: 2, data: { title: 'VAT' } } });
    // A new record whose id is already taken.
    const taken = await other.put('/api/categories/finance', { data: { name: 'Money', color: '#000000' }, version: 0 });
    expect(taken.statusCode).toBe(409);
    expect(taken.json().current.data.name).toBe('Financial administration');
    // A record someone else has deleted.
    expect((await editor.delete('/api/templates/own')).statusCode).toBe(204);
    const gone = await other.put('/api/templates/own', { data: PLAN.templates[0], version: 1 });
    expect(gone.statusCode).toBe(409);
    expect(gone.json().current).toBeNull();
    // The right version works, and the record remembers who changed it.
    expect((await other.put('/api/activities/vat', { data: { ...PLAN.activities[0], title: 'Taxes' }, version: 2 })).json().version).toBe(3);
    const row = t.db!.prepare("SELECT r.version, u.email FROM records r JOIN users u ON u.id = r.updated_by WHERE r.kind = 'activities' AND r.id = 'vat'").get();
    expect(row).toEqual({ version: 3, email: 'other@example.com' });
  });

  it('keeps categories that are in use and the last category', async () => {
    const inUse = await editor.delete('/api/categories/finance');
    expect(inUse.statusCode).toBe(409);
    expect(inUse.json().error).toBe('in_use');
    expect((await editor.delete('/api/categories/sales')).json().error).toBe('in_use');
    expect((await editor.delete('/api/templates/own')).statusCode).toBe(204);
    expect((await editor.delete('/api/categories/sales')).statusCode).toBe(204);
    expect((await editor.delete('/api/activities/vat')).statusCode).toBe(204);
    const last = await editor.delete('/api/categories/finance');
    expect(last.statusCode).toBe(409);
    expect(last.json().error).toBe('last_category');
    expect((await editor.delete('/api/activities/vat')).statusCode).toBe(404);
  });

  it('keeps the activities of a deleted person without a responsible person', async () => {
    expect((await editor.delete('/api/persons/p1')).statusCode).toBe(204);
    const data = (await editor.get('/api/data')).json();
    expect(data.persons).toEqual([]);
    expect(data.activities[0].personId).toBe('');
    expect(data.versions.activities.vat).toBe(2);
  });

  it('limits the number of records like a backup', async () => {
    for (let i = 0; i < 48; i += 1) {
      expect((await editor.put(`/api/categories/c${i}`, { data: { name: `C${i}`, color: '#123456' }, version: 0 })).statusCode).toBe(200);
    }
    const full = await editor.put('/api/categories/c99', { data: { name: 'One too many', color: '#123456' }, version: 0 });
    expect(full.statusCode).toBe(400);
    expect(full.json().error).toBe('limit');
    // Changing an existing one still works.
    expect((await editor.put('/api/categories/c0', { data: { name: 'Renamed', color: '#123456' }, version: 1 })).statusCode).toBe(200);
  });
});

describe('backups', () => {
  it('exports the backup format and imports it into an empty database unchanged', async () => {
    const a = await makeApp(provider);
    const adminA = await as(a, provider, 'admin');
    await adminA.post('/api/backup', backupFile());
    const editorA = await as(a, provider, 'editor');
    await editorA.put('/api/activities/a1', { data: activity({ done: { '2027-01-12': '2027-01-12T09:00:00.000Z' } }), version: 0 });
    const viewerA = await as(a, provider, 'viewer');
    const exported = await viewerA.get('/api/backup');
    expect(exported.statusCode).toBe(200);
    expect(exported.headers['content-disposition']).toBe('attachment; filename="business-calendar-backup-2027-06-15.json"');
    const file = exported.json();
    expect(file).toMatchObject({ format: 'business-calendar-backup', version: 1, settings: { language: 'en', theme: 'system', upcomingDays: 30 } });
    expect(file.activities).toHaveLength(2);
    expect((await viewerA.request('GET', '/api/backup', undefined, { 'accept-language': 'fi' })).json().settings.language).toBe('fi');

    const b = await makeApp(provider, new Date('2027-07-01T12:00:00'));
    const adminB = await as(b, provider, 'admin');
    expect((await adminB.get('/api/data')).json()).toMatchObject({ categories: [], persons: [], activities: [], templates: [] });
    const imported = await adminB.post('/api/backup', exported.body);
    expect(imported.statusCode, imported.body).toBe(200);
    const again = (await adminB.get('/api/backup')).json();
    expect({ ...again, exportedAt: '' }).toEqual({ ...file, exportedAt: '' });
  });

  it('refuses a broken backup and changes nothing', async () => {
    const t = await makeApp(provider);
    const admin = await as(t, provider, 'admin');
    await admin.post('/api/backup', backupFile());
    const broken: [string, string, number][] = [
      ['{not json', 'notJson', 400],
      [JSON.stringify({ format: 'something-else', version: 1 }), 'notBackup', 400],
      [JSON.stringify({ format: 'business-calendar-backup', version: 99 }), 'newerVersion', 400],
      [backupFile({ ...PLAN, activities: [{ ...PLAN.activities[0], categoryId: 'nope' }] }), 'invalid', 400],
      [backupFile({ ...PLAN, categories: [] }), 'invalid', 400],
    ];
    for (const [body, reason, status] of broken) {
      const res = await admin.post('/api/backup', body);
      expect(res.statusCode, reason).toBe(status);
      expect(res.json()).toMatchObject({ error: 'backup', reason });
    }
    expect((await admin.post('/api/backup', backupFile({ ...PLAN, activities: [{ ...PLAN.activities[0], categoryId: 'nope' }] }))).json().path).toBe('activities[0].categoryId');
    // Too large for the backup size limit.
    const huge = await admin.post('/api/backup', `{"pad":"${'x'.repeat(21 * 1024 * 1024)}"}`);
    expect(huge.statusCode).toBe(413);
    expect((await admin.get('/api/data')).json().activities).toHaveLength(1);
  });

  it('gives records that existed before an import a newer version', async () => {
    const t = await makeApp(provider);
    const admin = await as(t, provider, 'admin');
    await admin.post('/api/backup', backupFile());
    await admin.put('/api/activities/vat', { data: PLAN.activities[0], version: 1 });
    await admin.post('/api/backup', backupFile());
    const versions = (await admin.get('/api/data')).json().versions;
    expect(versions.activities.vat).toBe(3);
    expect(versions.categories.finance).toBe(2);
    // A change from before the import is refused.
    expect((await admin.put('/api/activities/vat', { data: PLAN.activities[0], version: 2 })).statusCode).toBe(409);
  });
});
