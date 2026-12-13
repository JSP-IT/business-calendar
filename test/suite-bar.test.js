// The suite bar in the user interface (server mode with SUITE_URL): the bell next to the link back to the suite, the
// administrators' messages as banners, the dismissal and what happens when there is no bar. The server is the
// in-memory stand-in of fake-server.js.
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App.vue';
import { RemoteDatabase } from '../src/storage/remote.js';
import { Store } from '../src/storage/store.js';
import { defaultCategories } from '../src/domain/defaults.js';
import { language } from '../src/i18n/index.js';
import { notices } from '../src/notify.js';
import { session } from '../src/session.js';
import { badgeText, checkSuiteBar, SUITE_BAR_REFRESH_MS } from '../src/suite-bar.js';
import { fakeServer, response } from './fake-server.js';

const SUITE = 'https://suite.example.test';

let mounted;
let server;

const bar = (extra = {}) => ({
  unread: 3,
  unreadText: '3 unread',
  complete: true,
  panelUrl: `${SUITE}/notifications`,
  messages: [
    { id: 7, severity: 'warning', text: 'Service break on Saturday <b>from 8</b> to 10.', link: 'https://status.example.test/' },
    { id: 8, severity: 'info', text: 'New price list template in use.', link: null },
  ],
  ...extra,
});

beforeEach(() => {
  window.location.hash = '#/';
  localStorage.clear();
});

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  notices.splice(0);
  language.value = 'en';
  Object.assign(session, { mode: 'local', user: null, providerName: null, suiteUrl: null, suiteBar: false, expired: false });
});

/** Server mode with a bar answer `answer` (a function of the call number, or a response). */
async function start(answer, { suiteBar = true, settingsLanguage = 'en' } = {}) {
  server = fakeServer({ categories: defaultCategories('en'), persons: [], activities: [], templates: [] }, { user: { name: 'Anna Example', email: 'anna@example.com', role: 'editor' } });
  let n = 0;
  server.intercept = (method, path) => {
    if (method === 'GET' && path === '/api/suite-bar') return typeof answer === 'function' ? answer(++n) : answer;
    if (method === 'POST' && path.startsWith('/api/suite-bar/messages/')) return response(204);
    return undefined;
  };
  Object.assign(session, { mode: 'server', user: server.user, providerName: 'JSP-IT Business Suite', suiteUrl: `${SUITE}/`, suiteBar });
  // Without saved settings, the page's language is the one given here.
  const db = new RemoteDatabase({ role: 'editor', language: settingsLanguage, storage: localStorage });
  const store = await Store.open(settingsLanguage, db, 5);
  const wrapper = mount(App, { props: { store }, attachTo: document.body });
  mounted = wrapper;
  await flushPromises();
  return wrapper;
}

const barCalls = () => server.calls.filter((c) => c === 'GET /api/suite-bar');

describe('checking the server’s answer', () => {
  it('accepts a usable bar and drops what is not', () => {
    expect(checkSuiteBar(bar())).toMatchObject({ unread: 3, unreadText: '3 unread', panelUrl: `${SUITE}/notifications` });
    for (const bad of [null, [], 'x', bar({ unread: -1 }), bar({ unread: 1.5 }), bar({ unreadText: 3 }), bar({ panelUrl: 'javascript:alert(1)' })]) {
      expect(checkSuiteBar(bad)).toBeNull();
    }
    const checked = checkSuiteBar(
      bar({ messages: [{ id: 0, text: 'x' }, { id: 1, severity: 'danger', text: 'Kept', link: 'javascript:alert(1)' }, { id: 2, text: ' ' }, 'x'] }),
    );
    expect(checked.messages).toEqual([{ id: 1, severity: 'info', text: 'Kept', link: null }]);
    expect(badgeText(99)).toBe('99');
    expect(badgeText(100)).toBe('99+');
  });
});

describe('the bell and the banners', () => {
  it('shows the bell next to the link back to the suite, and the messages as plain text under the header', async () => {
    const wrapper = await start(response(200, bar()));
    expect(barCalls()).toHaveLength(1);
    expect(server.headers[server.calls.indexOf('GET /api/suite-bar')]['Accept-Language']).toBe('en');
    const bell = wrapper.find('.account a.suite-bell');
    expect(bell.attributes('href')).toBe(`${SUITE}/notifications`);
    expect(bell.attributes('aria-label')).toBe('Notifications, 3 unread');
    expect(bell.find('svg').attributes('aria-hidden')).toBe('true');
    expect(bell.find('.suite-bell-badge').text()).toBe('3');
    expect(bell.find('.suite-bell-badge').attributes('aria-hidden')).toBe('true');
    // The link back to the suite stays as it was, right before the bell.
    expect(wrapper.find('.account a.nav-link').attributes('href')).toBe(`${SUITE}/`);

    const banners = wrapper.findAll('.suite-banner');
    expect(banners).toHaveLength(2);
    expect(document.querySelector('header + .suite-banners')).not.toBeNull();
    expect(banners[0].text()).toContain('Warning: Service break on Saturday <b>from 8</b> to 10.');
    // Escaped: no element from the message's text.
    expect(banners[0].find('b').exists()).toBe(false);
    expect(banners[0].classes()).not.toContain('banner-info');
    const more = banners[0].find('a');
    expect(more.text()).toContain('Read more');
    expect(more.attributes('href')).toBe('https://status.example.test/');
    expect(more.attributes('rel')).toContain('noopener');
    expect(banners[1].text()).toContain('Notice: New price list template in use.');
    expect(banners[1].classes()).toContain('banner-info');
    expect(banners[1].find('a').exists()).toBe(false);
  });

  it('dismisses a message with the CSRF header and moves the focus to the main content', async () => {
    const wrapper = await start(response(200, bar()));
    const button = wrapper.findAll('.suite-banner button')[0];
    expect(button.text()).toBe('Dismiss');
    await button.trigger('click');
    await flushPromises();
    expect(server.calls).toContain('POST /api/suite-bar/messages/7/dismiss');
    const headers = server.headers[server.calls.indexOf('POST /api/suite-bar/messages/7/dismiss')];
    expect(headers['X-Requested-With']).toBe('business-calendar');
    expect(wrapper.findAll('.suite-banner')).toHaveLength(1);
    expect(document.activeElement?.id).toBe('main');
  });

  it('keeps the banner away when the dismissal fails', async () => {
    const wrapper = await start(response(200, bar({ messages: [bar().messages[0]] })));
    server.intercept = () => response(503, { error: 'unavailable' });
    await wrapper.find('.suite-banner button').trigger('click');
    await flushPromises();
    expect(wrapper.find('.suite-banners').exists()).toBe(false);
  });

  it('shows 99+ above 99 and no badge without unread notifications', async () => {
    let wrapper = await start(response(200, bar({ unread: 150, unreadText: '150 unread', messages: [] })));
    expect(wrapper.find('.suite-bell-badge').text()).toBe('99+');
    expect(wrapper.find('.suite-bell').attributes('aria-label')).toBe('Notifications, 150 unread');
    mounted.unmount();
    mounted = undefined;
    wrapper = await start(response(200, bar({ unread: 0, unreadText: '0 unread', messages: [] })));
    expect(wrapper.find('.suite-bell').exists()).toBe(true);
    expect(wrapper.find('.suite-bell-badge').exists()).toBe(false);
    expect(wrapper.find('.suite-bell').attributes('aria-label')).toBe('Notifications');
  });

  it('is in Finnish when the page is', async () => {
    const wrapper = await start(response(200, bar({ unreadText: '3 lukematonta' })), { settingsLanguage: 'fi' });
    expect(server.headers[server.calls.indexOf('GET /api/suite-bar')]['Accept-Language']).toBe('fi');
    expect(wrapper.find('.suite-bell').attributes('aria-label')).toBe('Ilmoitukset, 3 lukematonta');
    const banners = wrapper.findAll('.suite-banner');
    expect(banners[0].text()).toContain('Varoitus:');
    expect(banners[0].text()).toContain('Lue lisää');
    expect(banners[1].text()).toContain('Tiedote:');
    expect(banners[0].find('button').text()).toBe('Sulje');
  });
});

describe('no bar', () => {
  it('when the server has no bar (204), fails or answers garbage: no bell, no banners, the suite link stays', async () => {
    for (const answer of [response(204), response(401, { error: 'unauthenticated' }), response(500, {}), response(200, { unread: 'x' })]) {
      const wrapper = await start(answer);
      expect(wrapper.find('.suite-bell').exists()).toBe(false);
      expect(wrapper.find('.suite-banners').exists()).toBe(false);
      expect(wrapper.find('.account a.nav-link').attributes('href')).toBe(`${SUITE}/`);
      mounted.unmount();
      mounted = undefined;
    }
    const wrapper = await start(() => Promise.reject(new TypeError('network')));
    expect(wrapper.find('.suite-bell').exists()).toBe(false);
  });

  it('without SUITE_URL or single sign-on the bar is not asked at all', async () => {
    const wrapper = await start(response(200, bar()), { suiteBar: false });
    expect(barCalls()).toHaveLength(0);
    expect(wrapper.find('.suite-bell').exists()).toBe(false);
  });
});

describe('while the page is open', () => {
  it('asks again every five minutes while visible, and announces only a growing count', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const counts = [3, 5, 2, 2];
    const wrapper = await start((n) => response(200, bar({ unread: counts[n - 1] ?? 2, unreadText: `${counts[n - 1] ?? 2} unread`, messages: [] })));
    const live = () => wrapper.find('.visually-hidden[aria-live="polite"]').text();
    expect(live()).toBe('');
    vi.advanceTimersByTime(SUITE_BAR_REFRESH_MS);
    await flushPromises();
    expect(barCalls()).toHaveLength(2);
    expect(wrapper.find('.suite-bell-badge').text()).toBe('5');
    expect(live()).toBe('5 unread');
    vi.advanceTimersByTime(SUITE_BAR_REFRESH_MS);
    await flushPromises();
    expect(wrapper.find('.suite-bell-badge').text()).toBe('2');
    expect(live()).toBe('5 unread');

    // Not while the tab is hidden.
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    try {
      vi.advanceTimersByTime(SUITE_BAR_REFRESH_MS);
      await flushPromises();
      expect(barCalls()).toHaveLength(3);
    } finally {
      delete document.visibilityState;
    }
  });
});
