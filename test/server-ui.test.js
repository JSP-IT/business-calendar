// Server mode in the user interface: what viewers, editors and admins see, the account in the header, the banner when
// the session has ended and the sign-in page. The server is the in-memory stand-in of fake-server.js.
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App.vue';
import SignInPage from '../src/pages/SignInPage.vue';
import { RemoteDatabase } from '../src/storage/remote.js';
import { Store } from '../src/storage/store.js';
import { SESSION_ENDED_EVENT } from '../src/storage/api.js';
import { defaultCategories, newActivity } from '../src/domain/defaults.js';
import { language } from '../src/i18n/index.js';
import { notices } from '../src/notify.js';
import { session } from '../src/session.js';
import { fakeServer } from './fake-server.js';

let mounted;
let server;

const plan = () => ({
  categories: defaultCategories('en'),
  persons: [{ id: 'p1', name: 'Aino Virtanen' }],
  activities: [
    newActivity({ id: 'a1', title: 'VAT return', categoryId: 'finance', personId: 'p1', date: '2027-01-12', recurrence: 'monthly', deadline: true }),
    newActivity({ id: 'a2', title: 'Summer campaign', categoryId: 'marketing', date: '2027-06-20' }),
  ],
  templates: [],
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 5, 15, 10, 0));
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
  Object.assign(session, { mode: 'local', user: null, providerName: null, suiteUrl: null, expired: false });
});

async function start(role) {
  server = fakeServer(plan(), { user: { name: 'Anna Example', email: 'anna@example.com', role } });
  Object.assign(session, { mode: 'server', user: server.user, providerName: 'JSP-IT Business Suite', suiteUrl: 'https://suite.example.test/' });
  const db = new RemoteDatabase({ role, language: 'en', storage: localStorage });
  const store = await Store.open('en', db, 5);
  const wrapper = mount(App, { props: { store }, attachTo: document.body });
  mounted = wrapper;
  await flushPromises();
  return { wrapper, store };
}

async function go(wrapper, hash) {
  window.location.hash = hash;
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  await flushPromises();
}

const buttons = (wrapper) => wrapper.findAll('button').map((b) => b.text().trim());

describe('server mode for a viewer', () => {
  it('shows the plan but nothing that changes it', async () => {
    const { wrapper } = await start('viewer');
    expect(wrapper.find('.account').text()).toContain('Anna Example');
    expect(wrapper.find('.account').text()).toContain('Viewer');
    expect(wrapper.text()).toContain('You can view; ask your administrator for edit rights.');
    expect(wrapper.find('.app-footer').text()).toContain('stored on your organisation’s server');
    expect(buttons(wrapper)).not.toContain('New activity');
    const checkboxes = wrapper.find('.upcoming').findAll('input[type=checkbox]');
    expect(checkboxes.length).toBeGreaterThan(0);
    expect(checkboxes.every((c) => c.element.disabled)).toBe(true);

    await wrapper.find('#view-year').trigger('click');
    await wrapper.findAll('.occurrence-main').find((b) => b.text().includes('Summer campaign')).trigger('click');
    const dialog = wrapper.find('[role=dialog]');
    expect(dialog.text()).toContain('Activity');
    expect(dialog.find('#activity-title').element.readOnly).toBe(true);
    expect(dialog.findAll('button').map((b) => b.text().trim())).not.toContain('Save');
    expect(dialog.findAll('button').map((b) => b.text().trim())).not.toContain('Delete');
    await dialog.findAll('button').find((b) => b.text().trim() === 'Close').trigger('click');
    expect(wrapper.find('[role=dialog]').exists()).toBe(false);
    expect(server.calls.filter((c) => !c.startsWith('GET'))).toEqual([]);
  });

  it('cannot apply templates or change the settings, but can export a backup', async () => {
    const { wrapper } = await start('viewer');
    await go(wrapper, '#/templates');
    expect(buttons(wrapper)).not.toContain('Apply');
    expect(buttons(wrapper)).not.toContain('Save a year as a template');

    await go(wrapper, '#/settings');
    expect(wrapper.text()).toContain('your own settings, kept in this browser');
    expect(wrapper.findAll('form.add-row')).toHaveLength(0);
    expect(wrapper.find('[aria-label="Delete category Financial administration"]').exists()).toBe(false);
    expect(buttons(wrapper).some((b) => b.startsWith('Import a backup'))).toBe(false);
    expect(buttons(wrapper)).not.toContain('Clear the shared plan');
    expect(buttons(wrapper)).not.toContain('Load sample data');

    URL.createObjectURL = vi.fn(() => 'blob:test');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await wrapper.findAll('button').find((b) => b.text().includes('Export')).trigger('click');
    await flushPromises();
    expect(server.calls).toContain('GET /api/backup');
    expect(URL.createObjectURL).toHaveBeenCalled();
  });
});

describe('server mode for editors and admins', () => {
  it('lets an editor change the plan, saved to the server, but not import or clear', async () => {
    const { wrapper, store } = await start('editor');
    expect(wrapper.find('.account').text()).toContain('Editor');
    expect(wrapper.text()).not.toContain('You can view');
    await go(wrapper, '#/templates');
    expect(buttons(wrapper)).toContain('Save a year as a template');
    expect(buttons(wrapper)).toContain('Apply');
    await go(wrapper, '#/');
    await wrapper.findAll('button').find((b) => b.text().trim() === 'New activity').trigger('click');
    await wrapper.find('#activity-title').setValue('Board meeting');
    await wrapper.find('#activity-date').setValue('2027-06-25');
    await wrapper.find('#activity-form').trigger('submit');
    await store.flush();
    await flushPromises();
    expect([...server.records.activities.values()].map((r) => r.data.title)).toContain('Board meeting');
    expect(wrapper.find('.save-status').text()).toBe('Saved');

    await go(wrapper, '#/settings');
    expect(wrapper.findAll('form.add-row')).toHaveLength(2);
    expect(buttons(wrapper)).toContain('Load sample data');
    expect(buttons(wrapper).some((b) => b.startsWith('Import a backup'))).toBe(false);
    expect(buttons(wrapper)).not.toContain('Clear the shared plan');
  });

  it('lets an admin import a backup and clear the shared plan', async () => {
    const { wrapper } = await start('admin');
    expect(wrapper.find('.account').text()).toContain('Administrator');
    await go(wrapper, '#/settings');
    expect(buttons(wrapper)).toContain('Import a backup (replaces the shared data)');
    expect(buttons(wrapper)).toContain('Clear the shared plan');
    await wrapper.findAll('button').find((b) => b.text().trim() === 'Clear the shared plan').trigger('click');
    expect(wrapper.find('[role=dialog]').text()).toContain('deleted from the server for everyone');
    const dialogs = wrapper.findAll('[role=dialog]');
    await dialogs.at(-1).findAll('button').find((b) => b.text().trim() === 'Clear the shared plan').trigger('click');
    await flushPromises();
    expect(server.calls).toContain('POST /api/backup');
    expect(server.records.activities.size).toBe(0);
    expect(server.records.categories.size).toBeGreaterThan(0);
  });
});

describe('the account in server mode', () => {
  it('links to the suite and signs out at the provider', async () => {
    const { wrapper } = await start('editor');
    const assign = vi.fn();
    vi.stubGlobal('location', { assign });
    // The first item of the header, before the app's name, and only there.
    const link = wrapper.find('header > :first-child');
    expect(link.attributes('href')).toBe('https://suite.example.test/');
    expect(link.attributes('aria-label')).toBe('JSP-IT Business Suite');
    expect(link.text()).toContain('JSP-IT Business Suite');
    expect(wrapper.findAll('a').filter((a) => a.attributes('href')?.startsWith('https://suite.example.test')).length).toBe(1);
    await wrapper.find('.account button').trigger('click');
    await flushPromises();
    expect(server.calls).toContain('POST /api/auth/logout');
    expect(assign).toHaveBeenCalledWith('https://auth.example.test/logout');
  });

  it('has no link to the suite without its address, or in local mode', async () => {
    const { wrapper } = await start('editor');
    session.suiteUrl = null;
    await flushPromises();
    expect(wrapper.find('header > :first-child').classes()).toContain('brand');
    Object.assign(session, { mode: 'local', suiteUrl: 'https://suite.example.test/' });
    await flushPromises();
    expect(wrapper.find('header > :first-child').classes()).toContain('brand');
  });

  it('shows a banner with a sign-in link when the session has ended', async () => {
    const { wrapper } = await start('editor');
    expect(wrapper.find('.banner-error').exists()).toBe(false);
    window.dispatchEvent(new CustomEvent(SESSION_ENDED_EVENT));
    await flushPromises();
    const banner = wrapper.find('.banner-error');
    expect(banner.text()).toContain('Your session has ended');
    expect(banner.find('a').attributes('href')).toBe('/auth/oidc/login?next=%2F%23%2F');
    expect(banner.find('a').attributes('target')).toBe('_blank');
  });
});

describe('the sign-in page', () => {
  it('signs in with the suite and returns to the page shown', async () => {
    Object.assign(session, { mode: 'server', providerName: 'JSP-IT Business Suite', suiteUrl: 'https://suite.example.test/' });
    window.location.hash = '#/settings';
    const wrapper = mount(SignInPage, { props: { signedOut: true } });
    mounted = wrapper;
    expect(wrapper.find('h1').text()).toBe('Sign in');
    expect(wrapper.find('[role=status]').text()).toBe('You have signed out.');
    const link = wrapper.find('a.button');
    expect(link.text()).toBe('Sign in with JSP-IT Business Suite');
    expect(link.attributes('href')).toBe('/auth/oidc/login?next=%2F%23%2Fsettings');
    expect(wrapper.find('.small a').attributes('href')).toBe('https://suite.example.test/');
  });

  it('has no signed-out notice on a first visit', () => {
    session.mode = 'server';
    const wrapper = mount(SignInPage, { props: { signedOut: false } });
    mounted = wrapper;
    expect(wrapper.find('[role=status]').exists()).toBe(false);
    expect(wrapper.find('.small a').exists()).toBe(false);
  });
});
