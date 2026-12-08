// The layer of other apps' deadlines in the web client: the toggle, the range that is asked, the markers of every
// view, the read-only details with their links, the notes, and that the layer never becomes part of the plan. The
// server is the in-memory stand-in of fake-server.js.
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App.vue';
import { Database } from '../src/storage/db.js';
import { RemoteDatabase } from '../src/storage/remote.js';
import { Store } from '../src/storage/store.js';
import { defaultCategories, newActivity } from '../src/domain/defaults.js';
import { language } from '../src/i18n/index.js';
import { notices } from '../src/notify.js';
import { session } from '../src/session.js';
import { LAYER_KEY, monogram, readLayer, whenText } from '../src/suite-layer.js';
import { fakeServer, response, writes } from './fake-server.js';

let mounted;
let server;
let downloads;

const plan = () => ({
  categories: defaultCategories('en'),
  persons: [],
  activities: [newActivity({ id: 'a1', title: 'VAT return', categoryId: 'finance', date: '2027-06-12', deadline: true })],
  templates: [],
});

const item = (app, appName, id, date, extra = {}) => ({
  app,
  appName,
  id,
  kind: 'agenda',
  date,
  time: `${date}T00:00:00+03:00`,
  allDay: true,
  title: `Item ${id}`,
  tone: 'neutral',
  url: `https://apps.example.test/${app}/${id}`,
  ...extra,
});

const ITEMS = [
  item('business-checklists', 'Business Checklists', 'schedule:7:2027-06-10', '2027-06-10', { title: 'Monthly safety round', detail: 'Main office', tone: 'warning' }),
  item('meeting-minutes', 'Meeting Minutes', 'meeting:12', '2027-06-10', {
    time: '2027-06-10T10:00:00+03:00',
    end: '2027-06-10T11:00:00+03:00',
    allDay: false,
    title: 'Weekly team meeting',
    url: 'javascript:alert(1)',
  }),
  item('contract-reminder', 'Contract Reminder', 'deadline:4:notice', '2027-09-30', { title: 'Notice period ends: Cleaning contract' }),
];

/** Answers the layer with `answer(from, to)`; records the asked ranges and languages. */
function layerServer(answer = () => ({ items: ITEMS, sources: [{ app: 'business-checklists', appName: 'Business Checklists', state: 'ok' }], signIn: false })) {
  const asked = [];
  server.intercept = (method, path, options) => {
    if (!path.startsWith('/api/suite-layer')) return undefined;
    const q = new URL(path, 'https://calendar.example.test').searchParams;
    asked.push({ from: q.get('from'), to: q.get('to'), lang: options.headers['Accept-Language'] });
    const body = answer(q.get('from'), q.get('to'));
    if (body instanceof Promise) return body;
    return body.status ? response(body.status, {}) : response(200, { ...body, items: body.items.filter((i) => i.date >= q.get('from') && i.date <= q.get('to')) });
  };
  return asked;
}

async function start({ layer = true, role = 'viewer', email = 'anna@example.com', answer } = {}) {
  server = fakeServer(plan(), { user: { name: 'Anna Example', email, role } });
  Object.assign(session, { mode: 'server', user: server.user, providerName: 'JSP-IT Business Suite', suiteUrl: null, suiteLayer: layer });
  const asked = layerServer(answer);
  const store = await Store.open('en', new RemoteDatabase({ role, language: 'en', storage: localStorage }), 5);
  const wrapper = mount(App, { props: { store }, attachTo: document.body });
  mounted = wrapper;
  await flushPromises();
  return { wrapper, store, asked };
}

const toggle = (wrapper) => wrapper.find('.layer-toggle input');
const view = async (wrapper, name) => {
  await wrapper.find(`#view-${name}`).trigger('click');
  await flushPromises();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 5, 15, 10, 0));
  window.location.hash = '#/';
  localStorage.clear();
  downloads = [];
  URL.createObjectURL = vi.fn((blob) => {
    downloads.push(blob);
    return 'blob:test';
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  notices.splice(0);
  language.value = 'en';
  Object.assign(session, { mode: 'local', user: null, providerName: null, suiteUrl: null, suiteLayer: false, expired: false });
});

describe('the layer of other apps’ deadlines', () => {
  it('is on by default and asks only the range shown, in the person’s language', async () => {
    const { wrapper, asked } = await start();
    expect(toggle(wrapper).element.checked).toBe(true);
    expect(wrapper.find('.layer-toggle').text()).toBe('Other apps’ deadlines');
    expect(asked).toEqual([{ from: '2027-01-01', to: '2027-12-31', lang: 'en' }]);
    await view(wrapper, 'quarter');
    await view(wrapper, 'month');
    await wrapper.find('[aria-label="Next"]').trigger('click');
    await flushPromises();
    expect(asked.slice(1)).toEqual([
      { from: '2027-04-01', to: '2027-06-30', lang: 'en' },
      { from: '2027-06-01', to: '2027-06-30', lang: 'en' },
      { from: '2027-07-01', to: '2027-07-31', lang: 'en' },
    ]);
    // Back to a range seen a moment ago: the answer is reused.
    await wrapper.find('[aria-label="Previous"]').trigger('click');
    await flushPromises();
    expect(asked).toHaveLength(4);
  });

  it('shows the items on the wheel, read-only, with a link that opens them in their app', async () => {
    const { wrapper } = await start();
    const markers = wrapper.findAll('.wheel-layer-marker');
    expect(markers).toHaveLength(2);
    expect(markers[0].attributes('aria-label')).toBe('2 items from other apps on 10 Jun 2027: Monthly safety round (Business Checklists); Weekly team meeting (Meeting Minutes)');
    expect(markers[1].attributes('aria-label')).toContain('Notice period ends: Cleaning contract (Contract Reminder)');
    expect(wrapper.find('.legend').text()).toContain('Deadline in another app');
    // The plan's own marker is still there, and different.
    expect(wrapper.findAll('.wheel-marker')).toHaveLength(1);

    await markers[0].trigger('click');
    const dialog = wrapper.find('[role=dialog]');
    expect(dialog.find('h2').text()).toBe('Other apps on 10 Jun 2027');
    const entries = dialog.findAll('.layer-detail');
    expect(entries[0].text()).toContain('Business Checklists');
    expect(entries[0].text()).toContain('Monthly safety round');
    expect(entries[0].text()).toContain('Main office');
    const link = entries[0].find('a');
    expect(link.attributes('href')).toBe('https://apps.example.test/business-checklists/schedule:7:2027-06-10');
    expect(link.attributes('target')).toBe('_blank');
    expect(link.attributes('rel')).toBe('noopener noreferrer');
    expect(link.text()).toContain('Open in Business Checklists');
    // A time, and no link for an address that is not http(s).
    expect(entries[1].text()).toContain('10 Jun 2027 10:00–11:00');
    expect(entries[1].find('a').exists()).toBe(false);
    // Nothing to edit.
    expect(dialog.findAll('input, textarea, select')).toHaveLength(0);
    expect(dialog.text()).toContain('They are not part of the plan.');
    await dialog.findAll('button').find((b) => b.text() === 'Close').trigger('click');
    expect(wrapper.find('[role=dialog]').exists()).toBe(false);
  });

  it('shows the items in the year, quarter and month views', async () => {
    const { wrapper } = await start();
    await view(wrapper, 'year');
    const june = wrapper.findAll('.period-month')[5];
    expect(june.findAll('.layer-entry').map((e) => e.text())).toEqual([
      'BCMonthly safety round10 JunBusiness Checklists',
      'MMWeekly team meeting10 Jun 10:00–11:00Meeting Minutes',
    ]);
    expect(wrapper.findAll('.period-month')[8].find('.layer-entry').text()).toContain('Contract Reminder');
    // The plan's counts are the plan's own.
    expect(june.find('.period-head').text()).toContain('0 / 1');

    await view(wrapper, 'quarter');
    expect(wrapper.findAll('.layer-entry')).toHaveLength(2);

    await view(wrapper, 'month');
    const chips = wrapper.findAll('.chip-layer');
    expect(chips.map((c) => c.text())).toEqual(['BCMonthly safety round', 'MMWeekly team meeting']);
    expect(chips[1].attributes('aria-label')).toBe('Weekly team meeting, Meeting Minutes, 10 Jun 2027 10:00–11:00');
    await chips[0].trigger('click');
    expect(wrapper.find('[role=dialog] h2').text()).toBe('Monthly safety round');
    expect(wrapper.find('[role=dialog] a').attributes('target')).toBe('_blank');
  });

  it('can be turned off, which is remembered for the person in this browser', async () => {
    const first = await start();
    await toggle(first.wrapper).setValue(false);
    await flushPromises();
    expect(first.wrapper.findAll('.wheel-layer-marker')).toHaveLength(0);
    expect(localStorage.getItem(`${LAYER_KEY}anna@example.com`)).toBe('off');
    first.wrapper.unmount();
    mounted = undefined;

    const again = await start();
    expect(toggle(again.wrapper).element.checked).toBe(false);
    expect(again.asked).toEqual([]);
    expect(again.wrapper.findAll('.wheel-layer-marker')).toHaveLength(0);
    again.wrapper.unmount();
    mounted = undefined;

    // Someone else in the same browser has their own choice.
    const other = await start({ email: 'mikko@example.com' });
    expect(toggle(other.wrapper).element.checked).toBe(true);
    expect(other.wrapper.findAll('.wheel-layer-marker')).toHaveLength(2);
    await toggle(other.wrapper).setValue(false);
    await toggle(other.wrapper).setValue(true);
    await flushPromises();
    expect(localStorage.getItem(`${LAYER_KEY}mikko@example.com`)).toBeNull();
    expect(other.wrapper.findAll('.wheel-layer-marker')).toHaveLength(2);
  });

  it('names the apps that cannot be reached, and nothing else of the page breaks', async () => {
    const { wrapper } = await start({
      answer: () => ({
        items: ITEMS.slice(0, 1),
        sources: [
          { app: 'business-checklists', appName: 'Business Checklists', state: 'ok' },
          { app: 'office-booking', appName: 'Office Booking', state: 'forbidden' },
          { app: 'contract-reminder', appName: 'Contract Reminder', state: 'unsupported' },
          { app: 'meeting-minutes', appName: 'Meeting Minutes', state: 'unavailable' },
          { app: 'employee-onboarding', appName: 'Employee Onboarding', state: 'unavailable' },
        ],
        signIn: false,
      }),
    });
    expect(wrapper.find('.layer-notes').text()).toBe('Not reachable right now: Meeting Minutes, Employee Onboarding.');
    expect(wrapper.findAll('.wheel-layer-marker')).toHaveLength(1);
    expect(wrapper.findAll('.wheel-marker')).toHaveLength(1);
  });

  it('asks the person to sign in again, with a link back to this page', async () => {
    const { wrapper } = await start({ answer: () => ({ items: [], sources: [], signIn: true }) });
    const note = wrapper.find('.layer-notes');
    expect(note.text()).toBe('Sign in again to see other apps’ deadlines. Sign in again');
    expect(note.find('a').attributes('href')).toBe('/auth/oidc/login?next=%2F%23%2F');
    expect(note.find('a').attributes('target')).toBeUndefined();
    // The plan's own session is fine: no session-ended banner.
    expect(wrapper.find('.banner-error').exists()).toBe(false);
    expect(wrapper.findAll('.wheel-marker')).toHaveLength(1);
  });

  it('says so when the calendar’s server cannot give the layer', async () => {
    const { wrapper } = await start({ answer: () => ({ status: 502 }) });
    expect(wrapper.find('.layer-notes').text()).toBe('Other apps’ deadlines could not be loaded.');
    expect(wrapper.findAll('.wheel-marker')).toHaveLength(1);
  });

  it('draws the plan first and ignores an answer that comes too late', async () => {
    let release;
    const slow = new Promise((resolve) => (release = resolve));
    const { wrapper, asked } = await start({
      answer: (from) => (from === '2027-01-01' ? slow : { items: ITEMS, sources: [], signIn: false }),
    });
    // The plan is there while the layer is still loading.
    expect(wrapper.findAll('.wheel-marker')).toHaveLength(1);
    expect(wrapper.find('[role=status].visually-hidden').text()).toBe('Loading other apps’ deadlines…');
    expect(wrapper.find('.layer-spinner').classes()).toContain('on');
    await view(wrapper, 'month');
    expect(asked.map((a) => a.from)).toEqual(['2027-01-01', '2027-06-01']);
    expect(wrapper.findAll('.chip-layer')).toHaveLength(2);
    release(response(200, { items: [item('x', 'X', 'late', '2027-06-20')], sources: [], signIn: false }));
    await flushPromises();
    expect(wrapper.findAll('.chip-layer')).toHaveLength(2);
    expect(wrapper.find('.layer-notes').text()).toBe('');
    expect(wrapper.find('.layer-spinner').classes()).not.toContain('on');
  });

  it('follows the language of the interface', async () => {
    const { wrapper, store, asked } = await start();
    store.updateSettings({ language: 'fi' });
    await flushPromises();
    expect(wrapper.find('.layer-toggle').text()).toBe('Muiden sovellusten määräajat');
    expect(asked.at(-1)).toEqual({ from: '2027-01-01', to: '2027-12-31', lang: 'fi' });
    expect(wrapper.find('.legend').text()).toContain('Toisen sovelluksen määräaika');
    expect(wrapper.find('.wheel-layer-marker').attributes('aria-label')).toMatch(/^Muista sovelluksista 10\.6\.2027, kohteita 2: /);
  });

  it('is never saved, backed up or exported with the plan', async () => {
    const { wrapper, store } = await start({ role: 'editor' });
    expect(wrapper.findAll('.wheel-layer-marker')).toHaveLength(2);
    await store.flush();
    expect(writes(server)).toEqual([]);
    expect(store.state.activities.map((a) => a.title)).toEqual(['VAT return']);
    // What a backup is made of.
    expect(JSON.stringify(store.data)).not.toContain('Monthly safety round');
    await wrapper.findAll('button').find((b) => b.text().includes('iCalendar')).trigger('click');
    const ics = await downloads[0].text();
    expect(ics).toContain('VAT return');
    expect(ics).not.toContain('Monthly safety round');
    expect(ics).not.toContain('Weekly team meeting');
  });

  it('is not there without the setting', async () => {
    const { wrapper, asked } = await start({ layer: false });
    expect(wrapper.find('.layer-toggle').exists()).toBe(false);
    expect(wrapper.find('.layer-notes').exists()).toBe(false);
    expect(asked).toEqual([]);
    expect(server.calls.some((c) => c.includes('suite-layer'))).toBe(false);
  });

  it('is not there in local mode (no single sign-on)', async () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (path) => (calls.push(path), response(404))));
    const store = await Store.open('en', await Database.open('layer-local', new IDBFactory()), 5);
    mounted = mount(App, { props: { store }, attachTo: document.body });
    await flushPromises();
    expect(mounted.find('.layer-toggle').exists()).toBe(false);
    expect(calls).toEqual([]);
  });
});

describe('answers of the server', () => {
  it('are checked again in the browser', () => {
    const result = readLayer({
      items: [
        ITEMS[0],
        { ...ITEMS[0], id: 'bad-date', date: '2027-13-01' },
        { ...ITEMS[0], id: 'no-title', title: '' },
        { ...ITEMS[0], id: 'link', url: 'data:text/html,x' },
        'nonsense',
      ],
      sources: [{ app: 'meeting-minutes', appName: 'Meeting Minutes', state: 'unavailable' }, { state: 'unavailable' }],
      signIn: 'yes',
    });
    expect(result.items.map((i) => i.id)).toEqual(['schedule:7:2027-06-10', 'link']);
    expect(result.items[1].url).toBeNull();
    expect(result.unavailable).toEqual(['Meeting Minutes']);
    expect(result.signIn).toBe(false);
    expect(readLayer(null)).toEqual({ items: [], unavailable: [], signIn: false });
  });

  it('get a monogram and a readable time', () => {
    expect(monogram('Business Checklists')).toBe('BC');
    expect(monogram('Document Expiry Tracker')).toBe('DE');
    expect(monogram('custom-app')).toBe('CA');
    expect(monogram('intranet')).toBe('IN');
    const fmt = (d) => d;
    expect(whenText({ date: '2027-06-10', allDay: true, time: '2027-06-10T00:00:00+03:00', end: '' }, fmt)).toBe('2027-06-10');
    expect(whenText({ date: '2027-06-10', allDay: false, time: '2027-06-10T09:30:00+03:00', end: '' }, fmt)).toBe('2027-06-10 09:30');
    expect(whenText({ date: '2027-06-10', allDay: false, time: '2027-06-10T22:00:00+03:00', end: '2027-06-11T02:00:00+03:00' }, fmt)).toBe('2027-06-10 22:00 – 2027-06-11 02:00');
  });

  it('have a colour of their own in the light and the dark theme', () => {
    const css = readFileSync('src/styles.css', 'utf8');
    expect(css.match(/--layer: #[0-9a-f]{6};/g)).toHaveLength(3);
  });
});
