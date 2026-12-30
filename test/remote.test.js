// Server mode in the browser: choosing the mode, and the remote database under the Store, against a mocked fetch.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { detectMode, request } from '../src/storage/api.js';
import { RemoteDatabase, SETTINGS_KEY } from '../src/storage/remote.js';
import { Store } from '../src/storage/store.js';
import { defaultCategories, initialData, newActivity } from '../src/domain/defaults.js';
import { fakeServer, response, writes } from './fake-server.js';

const categories = defaultCategories('en');
const plan = () => ({
  categories,
  persons: [{ id: 'p1', name: 'Aino Virtanen' }],
  activities: [newActivity({ id: 'a1', title: 'VAT return', categoryId: 'finance', personId: 'p1', date: '2027-01-12', recurrence: 'monthly' })],
  templates: [],
});

async function open(server, role = 'editor', language = 'en') {
  server.user = { ...server.user, role };
  const db = new RemoteDatabase({ role, language, storage: localStorage });
  const store = await Store.open(language, db, 5);
  const problems = [];
  store.watchProblems((p) => problems.push(p));
  return { db, store, problems };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('choosing the mode', () => {
  it('runs in server mode when the server says so', async () => {
    fakeServer();
    expect(await detectMode()).toEqual({ mode: 'server', providerName: 'Business Suite', suiteUrl: 'https://suite.example.test/', suiteLayer: false, suiteTasks: false });
    fakeServer().config.suiteTasks = true;
    expect(await detectMode()).toMatchObject({ suiteTasks: true });
  });

  it('falls back to local mode without a server: 404, network error, not JSON, or local mode', async () => {
    const answers = [
      () => response(404, '<html>'),
      () => response(403),
      () => Promise.reject(new TypeError('Failed to fetch')),
      () => response(200),
      () => response(200, { mode: 'local' }),
      () => response(200, null),
    ];
    for (const answer of answers) {
      vi.stubGlobal('fetch', vi.fn(answer));
      expect(await detectMode()).toEqual({ mode: 'local' });
    }
  });

  it('ships its own answer for static hosts, so they answer local mode instead of 404', async () => {
    const file = readFileSync('public/api/config', 'utf8');
    expect(JSON.parse(file)).toEqual({ mode: 'local' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(file, { status: 200, headers: { 'Content-Type': 'application/octet-stream' } })));
    expect(await detectMode()).toEqual({ mode: 'local' });
  });

  it('does not fall back to local mode when the server fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response(502)));
    expect(await detectMode()).toEqual({ mode: 'unavailable' });
  });

  it('does not fall back to local mode without a connection when this browser has used the server', async () => {
    const offline = () => vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));
    fakeServer();
    await detectMode();
    offline();
    expect(await detectMode()).toEqual({ mode: 'unavailable' });
    // The site has been changed to local mode: from then on it opens offline too.
    vi.stubGlobal('fetch', vi.fn(async () => response(200, { mode: 'local' })));
    expect(await detectMode()).toEqual({ mode: 'local' });
    offline();
    expect(await detectMode()).toEqual({ mode: 'local' });
  });

  it('only takes http(s) addresses for the suite link', async () => {
    const server = fakeServer();
    server.config = { mode: 'server', providerName: ' ', suiteUrl: 'javascript:alert(1)' };
    expect(await detectMode()).toEqual({ mode: 'server', providerName: null, suiteUrl: null, suiteLayer: false, suiteTasks: false });
  });

  it('sends the CSRF header and the session cookie with every request', async () => {
    const server = fakeServer(plan());
    await request('PUT', '/api/persons/p2', { data: { id: 'p2', name: 'Mikko' }, version: 0 });
    expect(server.headers[0]).toMatchObject({ 'X-Requested-With': 'business-calendar', 'Content-Type': 'application/json' });
    expect(server.fetch.mock.calls[0][1]).toMatchObject({ credentials: 'same-origin', cache: 'no-store' });
  });
});

describe('remote database', () => {
  it('loads the shared plan and keeps the personal settings in the browser', async () => {
    const server = fakeServer(plan());
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ language: 'fi', theme: 'dark', upcomingDays: 14 }));
    const { store } = await open(server);
    expect(store.state.activities.map((a) => a.title)).toEqual(['VAT return']);
    expect(store.state.settings).toEqual({ language: 'fi', theme: 'dark', upcomingDays: 14 });
    store.updateSettings({ theme: 'light' });
    await store.flush();
    expect(JSON.parse(localStorage.getItem(SETTINGS_KEY)).theme).toBe('light');
    expect(writes(server)).toEqual([]);
  });

  it('ignores damaged personal settings', async () => {
    const server = fakeServer(plan());
    localStorage.setItem(SETTINGS_KEY, '{"language":"xx"');
    const { store } = await open(server, 'viewer', 'fi');
    expect(store.state.settings).toEqual({ language: 'fi', theme: 'system', upcomingDays: 30 });
  });

  it('gives an empty plan the default categories when the person may edit', async () => {
    const server = fakeServer();
    const viewer = await open(server, 'viewer');
    expect(viewer.store.state.categories).toEqual([]);
    expect(writes(server)).toEqual([]);
    const editor = await open(server, 'editor', 'fi');
    expect(editor.store.state.categories.map((c) => c.name)[0]).toBe('Taloushallinto');
    expect(writes(server)).toHaveLength(7);
  });

  it('saves only what changed, with the version it was made from', async () => {
    const server = fakeServer(plan());
    const { store } = await open(server);
    const a = store.saveActivity({ ...store.state.activities[0], title: 'VAT' });
    store.addPerson('Mikko');
    await store.flush();
    expect(writes(server)).toEqual(['PUT /api/persons/' + store.state.persons[1].id, 'PUT /api/activities/a1']);
    expect(JSON.parse(server.bodies.at(-1))).toMatchObject({ version: 1, data: { id: 'a1', title: 'VAT' } });
    expect(server.records.activities.get('a1').version).toBe(2);
    // The next change is made from version 2.
    store.setDone(a.id, '2027-01-12', true);
    await store.flush();
    expect(JSON.parse(server.bodies.at(-1)).version).toBe(2);
    expect(store.state.status).toBe('saved');
    // Nothing changed: nothing is sent.
    const before = server.calls.length;
    store.savePersons();
    await store.flush();
    expect(server.calls.length).toBe(before);
  });

  it('moves activities before deleting their category or person', async () => {
    const server = fakeServer(plan());
    const { store } = await open(server);
    store.deleteCategory('finance', 'sales');
    await store.flush();
    expect(writes(server)).toEqual(['PUT /api/activities/a1', 'DELETE /api/categories/finance']);
    store.deletePerson('p1');
    await store.flush();
    expect(writes(server).slice(2)).toEqual(['PUT /api/activities/a1', 'DELETE /api/persons/p1']);
    expect(server.records.activities.get('a1').data).toMatchObject({ categoryId: 'sales', personId: '' });
  });

  it('adds the categories a template needs before its activities', async () => {
    const server = fakeServer({ ...plan(), categories: categories.filter((c) => c.id !== 'hr') });
    const { store } = await open(server);
    const { builtInTemplates } = await import('../src/domain/defaults.js');
    store.applyTemplate(builtInTemplates('en')[0], 2027, 'en');
    await store.flush();
    const w = writes(server);
    expect(w[0]).toBe('PUT /api/categories/hr');
    expect(w.slice(1).every((c) => c.startsWith('PUT /api/activities/'))).toBe(true);
    expect(server.records.activities.size).toBe(40);
  });

  it('shows the latest version when someone else changed a record', async () => {
    const server = fakeServer(plan());
    const { store, problems } = await open(server);
    // Someone else renames the activity on the server.
    server.records.activities.set('a1', { data: { ...server.records.activities.get('a1').data, title: 'Their title' }, version: 2 });
    store.saveActivity({ ...store.state.activities[0], title: 'My title' });
    await store.flush();
    expect(problems).toEqual(['conflict']);
    expect(store.state.activities[0].title).toBe('Their title');
    expect(store.state.status).toBe('saved');
    // The next change is made from the version the server sent.
    store.saveActivity({ ...store.state.activities[0], title: 'My title' });
    await store.flush();
    expect(server.records.activities.get('a1')).toMatchObject({ version: 3, data: { title: 'My title' } });
  });

  it('removes a record that someone else deleted', async () => {
    const server = fakeServer(plan());
    const { store, problems } = await open(server);
    server.records.activities.delete('a1');
    store.saveActivity({ ...store.state.activities[0], title: 'Changed' });
    await store.flush();
    expect(problems).toEqual(['conflict']);
    expect(store.state.activities).toEqual([]);
  });

  it('keeps a change that could not be saved and saves it later', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const server = fakeServer(plan());
    const { store, problems } = await open(server);
    server.intercept = (method) => (method === 'PUT' ? Promise.reject(new TypeError('offline')) : undefined);
    store.saveActivity({ ...store.state.activities[0], title: 'Offline change' });
    await store.flush();
    expect(store.state.status).toBe('error');
    expect(problems).toEqual(['network']);
    expect(store.state.activities[0].title).toBe('Offline change');
    expect(store.pending.size).toBe(1);
    // The connection is back: the change is saved by the next attempt.
    server.intercept = null;
    await vi.advanceTimersByTimeAsync(10_000);
    await store.writing;
    expect(store.state.status).toBe('saved');
    expect(server.records.activities.get('a1').data.title).toBe('Offline change');
  });

  it('keeps changes when the session has ended, until the person has signed in again', async () => {
    const server = fakeServer(plan());
    const { store, problems } = await open(server);
    const ended = vi.fn();
    window.addEventListener('bcal:session-ended', ended);
    const user = server.user;
    server.user = null;
    store.addPerson('Mikko');
    await store.flush();
    expect(problems).toEqual(['session']);
    expect(ended).toHaveBeenCalled();
    expect(store.state.status).toBe('error');
    expect(await store.refresh()).toBe(false);
    server.user = user;
    await store.resume();
    expect(store.state.status).toBe('saved');
    expect([...server.records.persons.values()].map((p) => p.data.name)).toEqual(['Aino Virtanen', 'Mikko']);
    window.removeEventListener('bcal:session-ended', ended);
  });

  it('shows the saved plan when the server refuses a change', async () => {
    const server = fakeServer(plan());
    const { store, problems } = await open(server);
    server.intercept = (method) => (method === 'PUT' ? response(400, { error: 'validation', path: 'data.title' }) : undefined);
    store.saveActivity({ ...store.state.activities[0], title: 'Refused' });
    await store.flush();
    await vi.waitFor(() => expect(store.state.activities[0].title).toBe('VAT return'));
    expect(problems).toEqual(['invalid']);
    expect(store.pending.size).toBe(0);
  });

  it('refreshes from the server unless there are unsaved changes', async () => {
    const server = fakeServer(plan());
    const { store } = await open(server);
    server.records.persons.set('p2', { data: { id: 'p2', name: 'Sanna Koski' }, version: 1 });
    expect(await store.refresh()).toBe(true);
    expect(store.state.persons.map((p) => p.name)).toEqual(['Aino Virtanen', 'Sanna Koski']);
    // A change of this browser that is not saved yet is not overwritten.
    store.updateCategory('finance', { name: 'Money' });
    server.records.persons.delete('p2');
    expect(await store.refresh()).toBe(false);
    expect(store.state.categories[0].name).toBe('Money');
    expect(store.state.persons).toHaveLength(2);
    await store.flush();
    expect(await store.refresh()).toBe(true);
    expect(store.state.persons.map((p) => p.name)).toEqual(['Aino Virtanen']);
    expect(store.state.categories[0].name).toBe('Money');
  });

  it('replaces the shared plan from a backup and keeps the personal settings', async () => {
    const server = fakeServer(plan());
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ language: 'en', theme: 'dark', upcomingDays: 7 }));
    const { store } = await open(server, 'admin');
    const other = initialData('fi');
    other.activities = [newActivity({ title: 'Tuotu', categoryId: 'sales', date: '2027-08-01' })];
    await store.replaceAll(other);
    expect(server.backups[0]).toMatchObject({ format: 'business-calendar-backup', version: 1 });
    expect(store.state.activities.map((a) => a.title)).toEqual(['Tuotu']);
    expect(store.state.categories[0].name).toBe('Taloushallinto');
    expect(store.state.settings).toEqual({ language: 'en', theme: 'dark', upcomingDays: 7 });
    // An editor may not.
    const editor = await open(server, 'editor');
    await expect(editor.store.replaceAll(initialData('en'))).rejects.toMatchObject({ status: 403 });
  });

  it('downloads the backup from the server with the personal settings', async () => {
    const server = fakeServer(plan());
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ language: 'fi', theme: 'dark', upcomingDays: 7 }));
    const { db } = await open(server, 'viewer');
    const file = await db.backup();
    expect(file).toMatchObject({ format: 'business-calendar-backup', settings: { language: 'fi', theme: 'dark', upcomingDays: 7 } });
    expect(file.activities).toHaveLength(1);
  });
});
