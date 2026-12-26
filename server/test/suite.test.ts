// The JSP-IT Business Suite summary, feed and agenda endpoints (and the shared checks of the demo endpoint).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { as, backupFile, CLIENT_ID, makeApp, PLAN, PUBLIC_URL, type TestApp } from './helpers.ts';
import { person, startProvider, type FakeProvider } from './oidc-provider.ts';

let provider: FakeProvider;
beforeAll(async () => {
  provider = await startProvider();
});
afterAll(async () => {
  await provider.close();
});

const TODAY = '2027-06-15';
const base = { description: '', personId: '', until: '', deadline: false, done: {}, recurrence: 'none', createdAt: '2027-01-01T08:00:00.000Z', updatedAt: '2027-01-01T08:00:00.000Z' };
const categories = [...PLAN.categories, { id: 'quality', name: 'Quality', color: '#0891b2' }];
const activities = [
  // Monthly deadline from January: January done long ago, February marked done yesterday, March to June overdue.
  {
    ...PLAN.activities[0],
    done: { '2027-01-12': '2027-01-11T10:00:00.000Z', '2027-02-12': '2027-06-14T10:00:00.000Z' },
  },
  { ...base, id: 'rent', title: 'Pay rent', categoryId: 'finance', date: TODAY, deadline: true },
  // Yearly, done this morning at 08:00 Helsinki time; last year's occurrence was left open (overdue).
  { ...base, id: 'breakfast', title: 'Team breakfast', categoryId: 'sales', date: '2020-06-15', recurrence: 'yearly', done: { [TODAY]: '2027-06-15T05:00:00.000Z' } },
  { ...base, id: 'soon', title: 'Price review', categoryId: 'sales', date: '2027-06-18' },
  { ...base, id: 'week', title: 'Stock count', categoryId: 'sales', date: '2027-06-22' },
  { ...base, id: 'later', title: 'Summer party', categoryId: 'sales', date: '2027-06-23' },
  // An earlier occurrence marked done this morning at 07:30.
  { ...base, id: 'review', title: 'Quality review', categoryId: 'quality', personId: 'p1', date: '2027-05-01', done: { '2027-05-01': '2027-06-15T04:30:00.000Z' } },
  // Marked done with a time later than now (a device clock ahead): not shown yet.
  { ...base, id: 'Future-ID', title: 'Clock ahead', categoryId: 'quality', date: '2027-06-10', done: { '2027-06-10': '2027-06-15T08:00:00.000Z' } },
];
const plan = { ...PLAN, categories, activities, templates: [] };

type Summary = { contract: number; app: string; items: { id: string; label: string; value: number; tone: string; url: string }[] };
type Item = { id: string; kind: string; time: string; allDay: boolean; end?: string; title: string; detail?: string; tone: string; url: string; mine: boolean };
type Feed = { contract: number; app: string; date: string; items: Item[] };
type Agenda = { contract: number; app: string; from: string; to: string; items: Item[] };

async function withPlan(data: object = plan): Promise<TestApp> {
  const t = await makeApp(provider, new Date(`${TODAY}T09:00:00`));
  const admin = await as(t, provider, 'admin');
  const res = await admin.post('/api/backup', backupFile(data));
  expect(res.statusCode, res.body).toBe(200);
  return t;
}

const call = (t: TestApp, url: string, token?: string, lang?: string) =>
  t.app.inject({
    method: 'GET',
    url,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(lang ? { 'accept-language': lang } : {}) },
  });

describe.each(['/api/suite/summary', '/api/suite/feed', '/api/suite/agenda?from=2027-06-01&to=2027-06-30', '/api/suite/demo'])('%s', (url) => {
  it('answers 404 in local mode', async () => {
    const local = await makeApp(null);
    expect((await call(local, url, 'x')).statusCode).toBe(404);
  });

  it('checks the bearer token and the role', async () => {
    const t = await withPlan();
    const noToken = await call(t, url);
    expect(noToken.statusCode).toBe(401);
    expect(noToken.headers['www-authenticate']).toBe('Bearer');
    expect(noToken.headers['cache-control']).toBe('no-store');
    const claims = person('sub-admin', 'admin@example.com', CLIENT_ID, 'admin');
    const now = Math.floor(Date.now() / 1000);
    const invalid: Record<string, string> = {
      garbage: 'not.a.token',
      'unknown key': await provider.signWithUnknownKey(claims),
      'wrong issuer': await provider.sign({ ...claims, iss: 'https://elsewhere.example.test' }),
      'wrong audience': await provider.sign({ ...claims, aud: ['suite-portal', 'meeting-minutes'] }),
      expired: await provider.sign({ ...claims, exp: now - 600, iat: now - 900 }),
      'no expiry': await provider.sign({ ...claims, exp: undefined }),
    };
    for (const [name, token] of Object.entries(invalid)) {
      const res = await call(t, url, token);
      expect(res.statusCode, name).toBe(401);
      expect(res.headers['www-authenticate'], name).toMatch(/^Bearer error="invalid_token"/);
    }
    // No role in this app, or a role only in another app.
    expect((await call(t, url, await provider.sign(person('sub-x', 'x@example.com', CLIENT_ID)))).statusCode).toBe(403);
    const elsewhere = person('sub-y', 'y@example.com', CLIENT_ID);
    elsewhere.resource_access = { 'meeting-minutes': { roles: ['admin'] } };
    expect((await call(t, url, await provider.sign(elsewhere))).statusCode).toBe(403);
    // A deactivated user.
    await as(t, provider, 'editor');
    t.db!.prepare("UPDATE users SET disabled = 1 WHERE email = 'editor@example.com'").run();
    expect((await call(t, url, await provider.sign(person('sub-editor', 'editor@example.com', CLIENT_ID, 'editor')))).statusCode).toBe(403);
    // The dashboard's token has several audiences; a new person is created with the role from the token.
    const ok = await call(t, url, await provider.sign({ ...person('sub-v', 'viewer2@example.com', CLIENT_ID, 'viewer'), aud: ['suite-portal', CLIENT_ID] }));
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.headers['cache-control']).toBe('no-store');
    expect(ok.json()).toMatchObject({ contract: 1, app: 'business-calendar' });
    expect(t.db!.prepare("SELECT role, oidc_subject FROM users WHERE email = 'viewer2@example.com'").get()).toEqual({ role: 'viewer', oidc_subject: 'sub-v' });
  });
});

describe('suite summary', () => {
  it('counts overdue, today’s, the coming week’s and this year’s activities with the calendar’s own repeats', async () => {
    const t = await withPlan();
    const token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
    const en = (await call(t, '/api/suite/summary', token, 'en-GB,en;q=0.8')).json() as Summary;
    expect(en.items).toEqual([
      { id: 'overdue', label: 'Overdue activities', value: 5, tone: 'danger', url: `${PUBLIC_URL}/#/` },
      { id: 'due_today', label: 'Due today', value: 1, tone: 'warning', url: `${PUBLIC_URL}/#/` },
      { id: 'due_next_7_days', label: 'Due in the next 7 days', value: 2, tone: 'neutral', url: `${PUBLIC_URL}/#/` },
      { id: 'this_year', label: 'Activities this year', value: 19, tone: 'neutral', url: `${PUBLIC_URL}/#/` },
    ]);
    const fi = (await call(t, '/api/suite/summary', token, 'fi')).json() as Summary;
    expect(fi.items.map((i) => i.label)).toEqual(['Myöhässä olevat tehtävät', 'Erääntyy tänään', 'Erääntyy 7 päivän sisällä', 'Tehtäviä tänä vuonna']);
    // Every role sees the whole plan, so the numbers are the same for an admin.
    const admin = (await call(t, '/api/suite/summary', await provider.sign(person('sub-a', 'a@example.com', CLIENT_ID, 'admin')))).json() as Summary;
    expect(admin.items.map((i) => i.value)).toEqual([5, 1, 2, 19]);
  });

  it('uses neutral tones for zero', async () => {
    const t = await withPlan({ ...PLAN, activities: [], templates: [] });
    const s = (await call(t, '/api/suite/summary', await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer')))).json() as Summary;
    expect(s.items.map((i) => [i.value, i.tone])).toEqual([
      [0, 'neutral'],
      [0, 'neutral'],
      [0, 'neutral'],
      [0, 'neutral'],
    ]);
  });
});

describe('suite feed', () => {
  let t: TestApp;
  let token: string;
  beforeEach(async () => {
    t = await withPlan();
    token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
  });
  const feed = async (query: string, lang = 'en') => {
    const res = await call(t, `/api/suite/feed${query}`, token, lang);
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as Feed;
  };

  it('refuses a bad date or time zone', async () => {
    for (const query of ['?date=2027-02-30', '?date=tomorrow', '?date=2027-6-1', '?tz=Mars/Olympus_Mons', '?tz=', '?date=2027-06-15&tz=%2B02:00', '?tz=Europe/Nowhere']) {
      const res = await call(t, `/api/suite/feed${query}`, token);
      expect(res.statusCode, query).toBe(400);
      expect(res.json().error, query).toBe('validation');
    }
  });

  it('lists the day’s activities all day and what was marked done during the day, up to now', async () => {
    const body = await feed(`?date=${TODAY}&tz=Europe/Helsinki`);
    expect(body).toMatchObject({ contract: 1, app: 'business-calendar', date: TODAY });
    expect(body.items).toEqual([
      {
        id: `activity:rent:${TODAY}`,
        kind: 'agenda',
        time: '2027-06-15T00:00:00+03:00',
        allDay: true,
        title: 'Deadline: Pay rent',
        detail: 'Financial administration',
        tone: 'warning',
        url: `${PUBLIC_URL}/#/`,
        mine: false,
      },
      {
        id: `activity:breakfast:${TODAY}`,
        kind: 'agenda',
        time: '2027-06-15T00:00:00+03:00',
        allDay: true,
        title: 'Activity: Team breakfast',
        detail: 'Sales · done',
        tone: 'good',
        url: `${PUBLIC_URL}/#/`,
        mine: false,
      },
      {
        id: 'done:review:2027-05-01',
        kind: 'activity',
        time: '2027-06-15T07:30:00+03:00',
        allDay: false,
        title: 'Done: Quality review',
        detail: 'Quality · Aino Virtanen · planned for 1 May 2027',
        tone: 'good',
        url: `${PUBLIC_URL}/#/`,
        mine: false,
      },
      {
        id: `done:breakfast:${TODAY}`,
        kind: 'activity',
        time: '2027-06-15T08:00:00+03:00',
        allDay: false,
        title: 'Done: Team breakfast',
        detail: 'Sales',
        tone: 'good',
        url: `${PUBLIC_URL}/#/`,
        mine: false,
      },
    ]);
  });

  it('follows the time zone of the day and the language', async () => {
    const fi = await feed(`?date=${TODAY}&tz=America/New_York`, 'fi');
    expect(fi.items.map((i) => [i.time, i.title, i.detail])).toEqual([
      ['2027-06-15T00:00:00-04:00', 'Määräpäivä: Pay rent', 'Financial administration'],
      ['2027-06-15T00:00:00-04:00', 'Tehtävä: Team breakfast', 'Sales · tehty'],
      ['2027-06-15T00:30:00-04:00', 'Tehty: Quality review', 'Quality · Aino Virtanen · suunniteltu 1.5.2027'],
      ['2027-06-15T01:00:00-04:00', 'Tehty: Team breakfast', 'Sales'],
    ]);
    // Without a date and zone: today in the server's zone.
    expect((await feed('')).date).toBe(TODAY);
    expect((await feed('')).items).toHaveLength(4);
  });

  it('shows only the items of the day and never activity in the future', async () => {
    const yesterday = await feed('?date=2027-06-14&tz=Europe/Helsinki');
    expect(yesterday.items).toEqual([
      expect.objectContaining({ id: 'done:vat:2027-02-12', kind: 'activity', time: '2027-06-14T13:00:00+03:00', title: 'Done: VAT return', detail: 'Financial administration · Aino Virtanen · planned for 12 Feb 2027' }),
    ]);
    const tomorrow = await feed('?date=2027-06-16&tz=Europe/Helsinki');
    expect(tomorrow.items).toEqual([]);
    const later = await feed('?date=2027-06-18&tz=Europe/Helsinki');
    expect(later.items.map((i) => [i.kind, i.title])).toEqual([['agenda', 'Activity: Price review']]);
    // The completion stamped 11:00 today is in the future at 09:00; it shows once it is in the past.
    expect((await feed(`?date=${TODAY}`)).items.some((i) => i.title === 'Done: Clock ahead')).toBe(false);
    t.clock.now = new Date(`${TODAY}T12:00:00`);
    const done = (await feed(`?date=${TODAY}`)).items.find((i) => i.title === 'Done: Clock ahead');
    // Record ids may have capital letters; feed ids may not.
    expect(done?.id).toMatch(/^done:x[0-9a-f]{40}:2027-06-10$/);
  });

  it('returns at most 50 valid items, sorted by time', async () => {
    const many = Array.from({ length: 55 }, (_, i) => ({ ...base, id: `m${i}`, title: `Task ${String(i).padStart(2, '0')} ${'x'.repeat(190)}`, categoryId: 'sales', date: TODAY }));
    t = await withPlan({ ...plan, activities: [...activities, ...many] });
    const items = (await feed(`?date=${TODAY}&tz=Europe/Helsinki`)).items;
    expect(items).toHaveLength(50);
    expect(items[0]!.id).toBe(`activity:rent:${TODAY}`);
    for (const i of items) {
      expect(i.id).toMatch(/^[a-z0-9_.:-]{1,80}$/);
      expect(i.title.length).toBeLessThanOrEqual(160);
      expect(i.url.startsWith(`${PUBLIC_URL}/`)).toBe(true);
    }
    expect(items.find((i) => i.id === `activity:m0:${TODAY}`)!.title.endsWith('…')).toBe(true);
    const times = items.map((i) => Date.parse(i.time));
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(new Set(items.map((i) => i.id)).size).toBe(50);
  });
});

describe('suite agenda', () => {
  let t: TestApp;
  let token: string;
  beforeEach(async () => {
    t = await withPlan();
    token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
  });
  const agenda = async (query: string, lang = 'en') => {
    const res = await call(t, `/api/suite/agenda${query}`, token, lang);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    return res.json() as Agenda;
  };

  it('refuses a missing or bad range or time zone, and more than 92 days', async () => {
    for (const query of [
      '',
      '?from=2027-06-01',
      '?to=2027-06-30',
      '?from=2027-02-30&to=2027-03-01',
      '?from=2027-06-01&to=soon',
      '?from=2027-6-1&to=2027-06-30',
      '?from=2027-06-01&to=2027-06-30&tz=Mars/Olympus_Mons',
      '?from=2027-06-01&to=2027-06-30&tz=',
      '?from=2027-06-30&to=2027-06-29',
      '?from=2027-01-01&to=2027-04-03',
      '?from=2027-01-01&to=2028-01-01',
    ]) {
      const res = await call(t, `/api/suite/agenda${query}`, token);
      expect(res.statusCode, query).toBe(400);
      expect(res.json().error, query).toBe('validation');
    }
    // 92 days, and a single day, are fine.
    expect((await agenda('?from=2027-01-01&to=2027-04-02')).items.length).toBeGreaterThan(0);
    expect((await agenda('?from=2027-06-15&to=2027-06-15')).items).toHaveLength(2);
  });

  it('lists every occurrence inside the range, all day at the start of its day, sorted by time and id', async () => {
    const body = await agenda('?from=2027-06-14&to=2027-06-18&tz=Europe/Helsinki');
    expect(body).toEqual({
      contract: 1,
      app: 'business-calendar',
      from: '2027-06-14',
      to: '2027-06-18',
      items: [
        {
          id: `activity:breakfast:${TODAY}`,
          kind: 'agenda',
          time: '2027-06-15T00:00:00+03:00',
          allDay: true,
          title: 'Activity: Team breakfast',
          detail: 'Sales · done',
          tone: 'good',
          url: `${PUBLIC_URL}/#/`,
          mine: false,
        },
        {
          id: `activity:rent:${TODAY}`,
          kind: 'agenda',
          time: '2027-06-15T00:00:00+03:00',
          allDay: true,
          title: 'Deadline: Pay rent',
          detail: 'Financial administration',
          tone: 'warning',
          url: `${PUBLIC_URL}/#/`,
          mine: false,
        },
        {
          id: 'activity:soon:2027-06-18',
          kind: 'agenda',
          time: '2027-06-18T00:00:00+03:00',
          allDay: true,
          title: 'Activity: Price review',
          detail: 'Sales',
          tone: 'neutral',
          url: `${PUBLIC_URL}/#/`,
          mine: false,
        },
      ],
    });
  });

  it('expands repeats within the range, in the language and time zone asked for', async () => {
    const body = await agenda('?from=2027-01-01&to=2027-03-31&tz=America/New_York', 'fi');
    expect(body.items.map((i) => [i.id, i.time, i.title, i.tone])).toEqual([
      ['activity:vat:2027-01-12', '2027-01-12T00:00:00-05:00', 'Määräpäivä: VAT return', 'good'],
      ['activity:vat:2027-02-12', '2027-02-12T00:00:00-05:00', 'Määräpäivä: VAT return', 'good'],
      ['activity:vat:2027-03-12', '2027-03-12T00:00:00-05:00', 'Määräpäivä: VAT return', 'danger'],
    ]);
    // Without a time zone: the app's own.
    expect((await agenda('?from=2027-06-15&to=2027-06-15')).items[0]!.time).toBe('2027-06-15T00:00:00+03:00');
  });

  it('uses the feed’s ids for the same activity on the same day', async () => {
    const range = (await agenda('?from=2027-06-01&to=2027-06-30&tz=Europe/Helsinki')).items;
    expect(new Set(range.map((i) => i.id)).size).toBe(range.length);
    for (const date of ['2027-06-12', TODAY, '2027-06-18', '2027-06-22']) {
      const feed = await call(t, `/api/suite/feed?date=${date}&tz=Europe/Helsinki`, token);
      const agendaOfFeed = (feed.json() as Feed).items.filter((i) => i.kind === 'agenda');
      expect(agendaOfFeed.length, date).toBeGreaterThan(0);
      for (const item of agendaOfFeed) expect(range.find((i) => i.id === item.id)).toEqual(item);
    }
    // The same ids on every call.
    expect((await agenda('?from=2027-06-01&to=2027-06-30&tz=Europe/Helsinki')).items).toEqual(range);
  });

  it('returns at most 500 valid items', async () => {
    const many = Array.from({ length: 520 }, (_, i) => ({ ...base, id: `m${String(i).padStart(3, '0')}`, title: `Task ${i}`, categoryId: 'sales', date: '2027-06-20' }));
    // The longest record id still gives an id of at most 80 characters.
    const long = { ...base, id: 'l'.repeat(64), title: 'Long id', categoryId: 'sales', date: '2027-06-10' };
    t = await withPlan({ ...plan, activities: [...activities, long, ...many] });
    const items = (await agenda('?from=2027-06-01&to=2027-06-30&tz=Europe/Helsinki')).items;
    expect(items).toHaveLength(500);
    expect(items.find((i) => i.title === 'Activity: Long id')!.id).toMatch(/^activity:x[0-9a-f]{40}:2027-06-10$/);
    const times = items.map((i) => Date.parse(i.time));
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    for (const i of items) {
      expect(i.id).toMatch(/^[a-z0-9_.:-]{1,80}$/);
      expect(i.kind).toBe('agenda');
    }
  });
});

// Today on the dashboard: its lists must show what the calendar and the card's numbers count.
describe('the same logic as in the calendar', () => {
  const ROLES = ['viewer', 'editor', 'admin'] as const;
  const tokenOf = (role: string) => provider.sign(person(`sub-${role}`, `${role}@example.com`, CLIENT_ID, role));
  const numbers = async (t: TestApp, token: string) => {
    const items = ((await call(t, '/api/suite/summary', token)).json() as Summary).items;
    return Object.fromEntries(items.map((i) => [i.id, i.value])) as Record<string, number>;
  };
  const agenda = async (t: TestApp, token: string, from: string, to: string, scope = '&scope=all') => {
    const res = await call(t, `/api/suite/agenda?from=${from}&to=${to}&tz=Europe/Helsinki${scope}`, token, 'en');
    expect(res.statusCode, res.body).toBe(200);
    return (res.json() as Agenda).items;
  };
  const before = (items: Item[], date: string) => items.filter((i) => i.time.slice(0, 10) < date);
  const on = (items: Item[], date: string) => items.filter((i) => i.time.slice(0, 10) === date);
  const open = (items: Item[]) => items.filter((i) => i.tone !== 'good');

  it.each(ROLES)('gives a %s as many overdue and due items as the numbers say, the whole year back', async (role) => {
    const t = await withPlan();
    const token = await tokenOf(role);
    const { overdue, due_today, due_next_7_days } = await numbers(t, token);
    expect({ overdue, due_today }).toEqual({ overdue: 5, due_today: 1 });
    // Today asks for at most 92 days; the older ones are found in the earlier ranges.
    const year = (await Promise.all([['2026-06-15', '2026-09-14'], ['2026-09-15', '2026-12-15'], ['2026-12-16', '2027-03-15'], ['2027-03-16', TODAY]].map(([from, to]) => agenda(t, token, from!, to!)))).flat();
    expect(before(year, TODAY).filter((i) => i.tone === 'danger')).toHaveLength(overdue!);
    // An open item is never shown as if it were over.
    expect(open(before(year, TODAY)).every((i) => i.tone === 'danger')).toBe(true);
    expect(open(on(year, TODAY)).map((i) => [i.id, i.tone])).toEqual([[`activity:rent:${TODAY}`, 'warning']]);
    expect(open(on(year, TODAY))).toHaveLength(due_today!);
    expect(open(await agenda(t, token, '2027-06-16', '2027-06-22'))).toHaveLength(due_next_7_days!);
    // The feed of today has the same items.
    const feed = ((await call(t, `/api/suite/feed?date=${TODAY}&tz=Europe/Helsinki`, token, 'en')).json() as Feed).items;
    expect(feed.filter((i) => i.kind === 'agenda').map((i) => i.id).sort()).toEqual(on(year, TODAY).map((i) => i.id).sort());
  });

  it.each(ROLES)('does so for a %s with the suite’s example data, in the range Today asks', async (role) => {
    const t = await makeApp(provider, new Date(`${TODAY}T09:00:00`));
    const res = await t.app.inject({ method: 'POST', url: '/api/suite/demo?tz=Europe/Helsinki', headers: { authorization: `Bearer ${await tokenOf('admin')}` } });
    expect(res.statusCode, res.body).toBe(200);
    const token = await tokenOf(role);
    const { overdue, due_today } = await numbers(t, token);
    const items = await agenda(t, token, '2027-03-23', '2027-06-22');
    // One of the two is a deadline and the other is not: both are late.
    expect(before(items, TODAY).filter((i) => i.tone === 'danger').map((i) => i.title)).toEqual(['Activity: Fire safety and first aid check', 'Deadline: Insurance renewal']);
    expect(overdue).toBe(2);
    expect(open(on(items, TODAY))).toHaveLength(due_today!);
  });

  it.each([true, false])('keeps an open activity on its day until it is done (deadline: %s)', async (deadline) => {
    const late = { ...base, id: 'late', title: 'Order filters', categoryId: 'sales', date: '2027-06-10', deadline };
    const t = await withPlan({ ...PLAN, activities: [late], templates: [] });
    const token = await tokenOf('viewer');
    const tone = async () => (await agenda(t, token, '2027-06-01', '2027-06-30')).map((i) => i.tone);
    t.clock.now = new Date('2027-06-09T09:00:00');
    expect(await tone()).toEqual([deadline ? 'warning' : 'neutral']);
    t.clock.now = new Date('2027-06-10T23:30:00');
    expect(await tone()).toEqual(['warning']);
    t.clock.now = new Date('2027-06-11T00:30:00');
    expect(await tone()).toEqual(['danger']);
    expect((await numbers(t, token)).overdue).toBe(1);

    const editor = await as(t, provider, 'editor');
    const res = await editor.put('/api/activities/late', { data: { ...late, done: { '2027-06-10': '2027-06-11T06:00:00.000Z' } }, version: 1 });
    expect(res.statusCode, res.body).toBe(200);
    expect(await tone()).toEqual(['good']);
    expect((await numbers(t, token)).overdue).toBe(0);
  });

  it('decides what is late in the time zone asked for', async () => {
    const t = await withPlan({ ...PLAN, activities: [{ ...base, id: 'a', title: 'A', categoryId: 'sales', date: '2027-06-14' }], templates: [] });
    t.clock.now = new Date('2027-06-15T03:00:00Z');
    const token = await tokenOf('viewer');
    const tone = async (tz: string) => ((await call(t, `/api/suite/agenda?from=2027-06-14&to=2027-06-14&tz=${tz}`, token)).json() as Agenda).items[0]!.tone;
    expect(await tone('Europe/Helsinki')).toBe('danger');
    expect(await tone('America/New_York')).toBe('warning');
  });

  it.each(ROLES)('gives a %s the same with and without the scope, as everyone sees the whole plan', async (role) => {
    const t = await withPlan();
    const token = await tokenOf(role);
    const all = await agenda(t, token, '2027-05-01', '2027-06-30');
    expect(all).toHaveLength(9);
    for (const scope of ['', '&scope=', '&scope=team', '&scope=all&scope=x']) expect(await agenda(t, token, '2027-05-01', '2027-06-30', scope), scope).toEqual(all);
  });

  describe('whose activity it is', () => {
    const PEOPLE = [
      { id: 'own', name: 'Aino Virtanen', email: '  Aino.Virtanen@Example.com ' },
      { id: 'namesake', name: 'Aino Virtanen', email: 'other.aino@example.com' },
      { id: 'nameless', name: 'Aino Virtanen' },
    ];
    const plan = {
      ...PLAN,
      persons: PEOPLE,
      activities: ['own', 'namesake', 'nameless', ''].map((personId) => ({
        ...base,
        id: `for-${personId || 'nobody'}`,
        title: `For ${personId || 'nobody'}`,
        categoryId: 'sales',
        personId,
        date: TODAY,
        // Done today, so that the feed has both kinds of items.
        done: { [TODAY]: `${TODAY}T05:00:00.000Z` },
      })),
      templates: [],
    };
    const signedIn = (sub: string, email: string, role: string) => provider.sign({ ...person(sub, email, CLIENT_ID, role), name: 'Aino Virtanen' });
    const mine = async (t: TestApp, token: string) => {
      const feed = ((await call(t, `/api/suite/feed?date=${TODAY}&tz=Europe/Helsinki`, token)).json() as Feed).items;
      expect(feed.map((i) => i.kind).sort()).toEqual([...Array(4).fill('activity'), ...Array(4).fill('agenda')]);
      const items = [...feed, ...(await agenda(t, token, TODAY, TODAY))];
      expect(items.every((i) => typeof i.mine === 'boolean')).toBe(true);
      return items.filter((i) => i.mine).map((i) => i.id);
    };

    it.each(ROLES)('is the %s’s own by the email address in any letter case, never by name', async (role) => {
      const t = await withPlan(plan);
      const items = [`activity:for-own:${TODAY}`, `activity:for-own:${TODAY}`, `done:for-own:${TODAY}`];
      expect((await mine(t, await signedIn('sub-aino', 'aino.virtanen@example.com', role))).sort()).toEqual(items);
      expect((await mine(t, await signedIn('sub-aino', 'AINO.Virtanen@EXAMPLE.com', role))).sort()).toEqual(items);
      // Another person with the same name has their own; a third, whose address nobody in the plan has, has nothing.
      expect(await mine(t, await signedIn('sub-other', 'other.aino@example.com', role))).toContain(`done:for-namesake:${TODAY}`);
      expect(await mine(t, await signedIn('sub-third', 'third@example.com', role))).toEqual([]);
    });

    it('follows a change of the address in the plan', async () => {
      const t = await withPlan(plan);
      const token = await signedIn('sub-third', 'third@example.com', 'viewer');
      const editor = await as(t, provider, 'editor');
      const change = async (data: object, version: number) => expect((await editor.put('/api/persons/nameless', { data, version })).statusCode).toBe(200);
      await change({ name: 'Aino Virtanen', email: 'Third@example.com' }, 1);
      expect(await mine(t, token)).toContain(`activity:for-nameless:${TODAY}`);
      await change({ name: 'Aino Virtanen', email: '' }, 2);
      expect(await mine(t, token)).toEqual([]);
    });
  });
});
