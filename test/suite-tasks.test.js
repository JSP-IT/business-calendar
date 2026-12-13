// "Send as a task" in the web client: the button of an occurrence, the dialog of targets, sending, the sent tasks with
// their status, the status refresh, links from other apps to an occurrence, and that the feature is hidden without
// the setting. The server is the in-memory stand-in of fake-server.js.
import { readFileSync } from 'node:fs';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App.vue';
import { RemoteDatabase } from '../src/storage/remote.js';
import { Store } from '../src/storage/store.js';
import { defaultCategories, newActivity } from '../src/domain/defaults.js';
import { createBackup, parseBackup } from '../src/io/backup.js';
import { language } from '../src/i18n/index.js';
import { notices } from '../src/notify.js';
import { session } from '../src/session.js';
import { hasOpenTasks, readTargets, readTask, tasksOf } from '../src/suite-tasks.js';
import { fakeServer, response } from './fake-server.js';

let mounted;
let server;

const plan = () => ({
  categories: defaultCategories('en'),
  persons: [{ id: 'p1', name: 'Aino Virtanen' }],
  activities: [newActivity({ id: 'a1', title: 'VAT return', description: 'With attachments.', categoryId: 'finance', personId: 'p1', date: '2027-01-12', recurrence: 'monthly', deadline: true })],
  templates: [],
});

const TARGETS = {
  signIn: false,
  sources: [
    { app: 'business-checklists', name: 'Business Checklists', state: 'ok', targets: [{ id: 'new', title: 'New one-off checklist', detail: 'A checklist with the task as its only item' }] },
    { app: 'employee-onboarding', name: 'Employee Onboarding', state: 'ok', targets: [{ id: 'plan:4', title: 'Onboarding: Mikko Laine', detail: '' }] },
    { app: null, name: 'office-booking', state: 'unavailable', targets: [] },
    { app: 'contract-reminder', name: 'Contract Reminder', state: 'forbidden', targets: [] },
  ],
};

const sentTask = (extra = {}) => ({
  activityId: 'a1',
  date: '2027-06-12',
  app: 'business-checklists',
  appName: 'Business Checklists',
  taskId: 'task-981',
  title: 'VAT return',
  url: 'https://checklists.example.test/checklists/981',
  sentAt: '2027-06-15T07:00:00.000Z',
  sentBy: 'Anna Example',
  status: '',
  doneAt: null,
  ...extra,
});

/** Answers the task routes; records what was asked. */
function taskRoutes({ targets = () => TARGETS, send = () => ({ state: 'ok', task: sentTask(), appName: 'Business Checklists' }), status = () => ({ signIn: false, changed: 0 }) } = {}) {
  const asked = { targets: 0, sent: [], status: 0 };
  server.intercept = (method, path, options) => {
    if (path === '/api/suite-tasks/targets') {
      asked.targets += 1;
      return response(200, targets());
    }
    const m = /^\/api\/activities\/([^/]+)\/suite-task$/.exec(path);
    if (m && method === 'POST') {
      const body = JSON.parse(options.body);
      asked.sent.push({ id: m[1], ...body, lang: options.headers['Accept-Language'] });
      const answer = send(body);
      return answer.status ? response(answer.status, {}) : response(200, answer);
    }
    if (path === '/api/suite-tasks/status' && method === 'POST') {
      asked.status += 1;
      return response(200, status());
    }
    return undefined;
  };
  return asked;
}

async function start({ role = 'editor', tasks = true, hash = '#/activity/a1/2027-06-12', links = [], routes = {} } = {}) {
  server = fakeServer(plan(), { user: { name: 'Anna Example', email: 'anna@example.com', role } });
  server.suiteTasks = links;
  Object.assign(session, { mode: 'server', user: server.user, providerName: 'JSP-IT Business Suite', suiteUrl: null, suiteTasks: tasks });
  const asked = taskRoutes(routes);
  window.location.hash = hash;
  const store = await Store.open('en', new RemoteDatabase({ role, language: 'en', storage: localStorage }), 5);
  const wrapper = mount(App, { props: { store }, attachTo: document.body });
  mounted = wrapper;
  await flushPromises();
  return { wrapper, store, asked };
}

const dialogs = (wrapper) => wrapper.findAll('[role=dialog]');
const button = (root, text) => root.findAll('button').find((b) => b.text().trim() === text);

async function openSend(wrapper, label = 'Send as a task') {
  await button(dialogs(wrapper)[0], label).trigger('click');
  await flushPromises();
  return dialogs(wrapper).at(-1);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 5, 15, 10, 0));
  localStorage.clear();
});

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  notices.splice(0);
  language.value = 'en';
  window.location.hash = '#/';
  Object.assign(session, { mode: 'local', user: null, providerName: null, suiteUrl: null, suiteTasks: false, expired: false });
});

describe('sending an occurrence as a task', () => {
  it('lists the apps’ targets, sends the chosen one and shows the task with a link', async () => {
    const { wrapper, asked } = await start();
    // The link from another app opened the occurrence.
    expect(dialogs(wrapper)).toHaveLength(1);
    expect(dialogs(wrapper)[0].text()).toContain('The occurrence on 12 Jun 2027 is done');
    expect(window.location.hash).toBe('#/');

    const send = await openSend(wrapper);
    expect(send.find('h2').text()).toBe('Send as a task');
    expect(send.text()).toContain('VAT return · 12 Jun 2027');
    expect(send.findAll('legend').map((l) => l.text())).toEqual(['Business Checklists', 'Employee Onboarding']);
    expect(send.text()).toContain('office-booking is not reachable right now.');
    // An app where the person has no role is left out without a word.
    expect(send.text()).not.toContain('Contract Reminder');
    expect(button(send, 'Send').attributes('disabled')).toBeDefined();

    await send.find('input[value="business-checklists/new"]').setValue();
    await button(send, 'Send').trigger('click');
    await flushPromises();
    expect(asked.sent).toEqual([{ id: 'a1', date: '2027-06-12', app: 'business-checklists', target: 'new', lang: 'en' }]);
    expect(dialogs(wrapper)).toHaveLength(1);
    const item = dialogs(wrapper)[0].find('.sent-task');
    expect(item.text()).toContain('Sent as a task to Business Checklists: VAT return');
    expect(item.text()).toContain('15 Jun 2027, Anna Example');
    const link = item.find('a');
    expect(link.attributes('href')).toBe('https://checklists.example.test/checklists/981');
    expect(link.attributes('target')).toBe('_blank');
    expect(link.attributes('rel')).toBe('noopener noreferrer');
    expect(notices.map((n) => n.text)).toContain('Sent to Business Checklists.');
  });

  it('can send to an onboarding, and says when an occurrence was already sent to an app', async () => {
    const { wrapper, asked } = await start({
      links: [sentTask()],
      routes: { send: () => ({ state: 'ok', task: sentTask({ app: 'employee-onboarding', appName: 'Employee Onboarding', taskId: 't7', url: '' }), appName: 'Employee Onboarding' }) },
    });
    const send = await openSend(wrapper);
    expect(send.findAll('fieldset')[0].text()).toContain('Already sent here: sending again gives the same task.');
    expect(send.findAll('fieldset')[1].text()).not.toContain('Already sent here');
    await send.find('input[value="employee-onboarding/plan:4"]').setValue();
    await button(send, 'Send').trigger('click');
    await flushPromises();
    expect(asked.sent[0]).toMatchObject({ app: 'employee-onboarding', target: 'plan:4' });
    const items = dialogs(wrapper)[0].findAll('.sent-task');
    expect(items).toHaveLength(2);
    expect(items[0].text()).toContain('Sent as a task to Business Checklists: VAT return');
    expect(items[1].text()).toContain('Sent as a task to Employee Onboarding: VAT return');
    // No address: no link.
    expect(items[1].find('a').exists()).toBe(false);
  });

  it('tells clearly when the other app cannot take it, keeps the dialog open and loses nothing', async () => {
    let answer = { state: 'unavailable' };
    const { wrapper, asked, store } = await start({ routes: { send: () => answer } });
    const send = await openSend(wrapper);
    await send.find('input[value="business-checklists/new"]').setValue();
    const messages = [
      [{ state: 'unavailable' }, 'Business Checklists is not reachable right now. Nothing was sent; try again later.'],
      [{ state: 'forbidden' }, 'You are not allowed to add tasks in Business Checklists.'],
      [{ state: 'unsupported' }, 'Business Checklists is not reachable right now. Nothing was sent; try again later.'],
      [{ status: 502 }, 'Business Checklists is not reachable right now. Nothing was sent; try again later.'],
    ];
    for (const [a, text] of messages) {
      answer = a;
      await button(dialogs(wrapper).at(-1), 'Send').trigger('click');
      await flushPromises();
      expect(dialogs(wrapper).at(-1).find('.notice-error').text()).toBe(text);
      expect(dialogs(wrapper)).toHaveLength(2);
    }
    expect(store.state.suiteTasks).toEqual([]);

    // The target is gone there: the list is loaded again.
    answer = { state: 'not_found' };
    await button(dialogs(wrapper).at(-1), 'Send').trigger('click');
    await flushPromises();
    expect(dialogs(wrapper).at(-1).find('.notice-error').text()).toBe('That place no longer exists in Business Checklists. Choose another one.');
    expect(asked.targets).toBe(2);
    expect(button(dialogs(wrapper).at(-1), 'Send').attributes('disabled')).toBeDefined();

    // Sign in again: a link back to this page.
    answer = { state: 'sign_in' };
    await dialogs(wrapper).at(-1).find('input[value="business-checklists/new"]').setValue();
    await button(dialogs(wrapper).at(-1), 'Send').trigger('click');
    await flushPromises();
    const note = dialogs(wrapper).at(-1).find('.notice');
    expect(note.text()).toBe('Your sign-in for other apps has ended. Sign in again to send tasks. Sign in again');
    expect(note.find('a').attributes('href')).toMatch(/^\/auth\/oidc\/login\?next=/);
    // Nothing else of the page broke.
    expect(wrapper.find('.banner-error').exists()).toBe(false);
  });

  it('says so when no app takes tasks, or the list cannot be loaded', async () => {
    const { wrapper } = await start({ routes: { targets: () => ({ signIn: false, sources: [{ app: 'business-checklists', name: 'Business Checklists', state: 'ok', targets: [] }] }) } });
    expect((await openSend(wrapper)).text()).toContain('No app takes tasks from you right now.');
    mounted.unmount();
    mounted = undefined;
    const again = await start();
    server.intercept = (method, path) => (path === '/api/suite-tasks/targets' ? response(500, {}) : undefined);
    expect((await openSend(again.wrapper)).text()).toContain('The places could not be loaded. Try again later.');
  });

  it('works in Finnish', async () => {
    localStorage.setItem('business-calendar:settings', JSON.stringify({ language: 'fi', theme: 'system', upcomingDays: 30 }));
    const { wrapper, asked } = await start({ links: [sentTask({ status: 'done', doneAt: '2027-06-14T10:00:00.000Z' })] });
    expect(dialogs(wrapper)[0].find('.sent-task').text()).toContain('Lähetetty tehtäväksi sovellukseen Business Checklists: VAT return');
    expect(dialogs(wrapper)[0].find('.task-status').text()).toBe('Tehty 14.6.2027');
    const send = await openSend(wrapper, 'Lähetä tehtäväksi');
    expect(send.find('h2').text()).toBe('Lähetä tehtäväksi');
    await send.find('input[value="business-checklists/new"]').setValue();
    await button(send, 'Lähetä').trigger('click');
    await flushPromises();
    expect(asked.sent[0].lang).toBe('fi');
  });
});

describe('the sent tasks', () => {
  it('show the status in words with an icon: not done yet, done on a date, cancelled', async () => {
    const links = [
      sentTask({ status: 'open' }),
      sentTask({ app: 'employee-onboarding', appName: 'Employee Onboarding', status: 'cancelled', url: 'javascript:alert(1)' }),
      sentTask({ app: 'other-app', appName: 'Other App', status: 'done', doneAt: '2027-06-14T10:00:00.000Z' }),
    ];
    const { wrapper } = await start({ links, tasks: false });
    const items = dialogs(wrapper)[0].findAll('.sent-task');
    expect(items.map((i) => i.find('.task-status').text())).toEqual(['Not done yet', 'Cancelled', 'Done 14 Jun 2027']);
    expect(items.map((i) => i.find('.task-status svg').exists())).toEqual([true, true, true]);
    // Only http(s) addresses are linked.
    expect(items[1].find('a').exists()).toBe(false);
    // Without the setting they are still shown, but nothing can be sent.
    expect(button(dialogs(wrapper)[0], 'Send as a task')).toBeUndefined();
  });

  it('are refreshed when an editor opens the calendar, and a change loads the plan again', async () => {
    let changed = 1;
    const routes = {
      status: () => {
        // The task was done in the other app: the server marked the occurrence done.
        const a1 = server.records.activities.get('a1');
        a1.data = { ...a1.data, done: { '2027-06-12': '2027-06-14T10:00:00.000Z' } };
        a1.version += 1;
        server.suiteTasks = [sentTask({ status: 'done', doneAt: '2027-06-14T10:00:00.000Z' })];
        const answer = { signIn: false, changed };
        changed = 0;
        return answer;
      },
    };
    const { wrapper, asked, store } = await start({ hash: '#/', links: [sentTask({ status: 'open' })], routes });
    expect(asked.status).toBe(1);
    expect(server.calls.filter((c) => c === 'GET /api/data')).toHaveLength(2);
    expect(store.state.activities[0].done['2027-06-12']).toBe('2027-06-14T10:00:00.000Z');
    expect(store.state.suiteTasks[0].status).toBe('done');
    // At most once a minute from the page, and nothing to ask when every task is final.
    window.dispatchEvent(new Event('focus'));
    await flushPromises();
    expect(asked.status).toBe(1);
    // The calendar shows the occurrence done.
    expect(wrapper.find('.progress-line').text()).toContain('1 of 12 done');
  });

  it('are not refreshed for viewers, without the setting, or when no task can change', async () => {
    for (const options of [{ role: 'viewer' }, { tasks: false }, { links: [sentTask({ status: 'done' })] }, { links: [] }]) {
      const { asked } = await start({ hash: '#/', links: [sentTask({ status: 'open' })], ...options });
      expect(asked.status, JSON.stringify(options)).toBe(0);
      mounted.unmount();
      mounted = undefined;
    }
  });
});

describe('without the feature', () => {
  it('has no button for viewers, without the setting, or for a new activity', async () => {
    const viewer = await start({ role: 'viewer' });
    expect(button(dialogs(viewer.wrapper)[0], 'Send as a task')).toBeUndefined();
    mounted.unmount();
    mounted = undefined;

    const off = await start({ tasks: false });
    expect(button(dialogs(off.wrapper)[0], 'Send as a task')).toBeUndefined();
    expect(server.calls.some((c) => c.includes('suite-task'))).toBe(false);
    mounted.unmount();
    mounted = undefined;

    const editor = await start({ hash: '#/' });
    await button(editor.wrapper, 'New activity').trigger('click');
    expect(button(dialogs(editor.wrapper)[0], 'Send as a task')).toBeUndefined();
  });

  it('tells when the linked activity is no longer in the plan', async () => {
    const { wrapper } = await start({ hash: '#/activity/gone/2027-06-12' });
    expect(dialogs(wrapper)).toHaveLength(0);
    expect(notices.map((n) => n.text)).toContain('The linked activity is no longer in the plan.');
    mounted.unmount();
    mounted = undefined;
    // A date that is not an occurrence of the activity.
    const other = await start({ hash: '#/activity/a1/2027-06-13' });
    expect(dialogs(other.wrapper)).toHaveLength(0);
  });
});

describe('the links in the data', () => {
  it('are checked again in the browser', () => {
    expect(readTask(sentTask({ url: 'javascript:alert(1)' })).url).toBeNull();
    expect(readTask(sentTask({ status: 'lost', doneAt: '2027-06-14T10:00:00Z' }))).toMatchObject({ status: '', doneAt: null });
    expect(readTask({ ...sentTask(), date: '2027-13-01' })).toBeNull();
    expect(readTask(null)).toBeNull();
    expect(tasksOf([sentTask(), sentTask({ date: '2027-07-12' }), 'x'], 'a1', '2027-06-12')).toHaveLength(1);
    expect(hasOpenTasks([readTask(sentTask({ status: 'done' }))])).toBe(false);
    expect(hasOpenTasks([readTask(sentTask())])).toBe(true);
    expect(readTargets({ signIn: 'yes', sources: [{ app: 'a', name: 'A', state: 'ok', targets: [{ id: 'x', title: 'X' }, { id: 'y' }] }, { state: 'weird' }, null] })).toEqual({
      signIn: false,
      sources: [{ app: 'a', name: 'A', state: 'ok', targets: [{ id: 'x', title: 'X', detail: '' }] }],
    });
  });

  it('go with a backup imported in server mode', async () => {
    const { store } = await start({ role: 'admin', hash: '#/' });
    const file = createBackup({ settings: { language: 'en', theme: 'system', upcomingDays: 30 }, ...plan(), suiteTasks: [sentTask()] });
    const data = parseBackup(JSON.stringify(file));
    const { sentBy: _who, ...link } = sentTask();
    expect(data.suiteTasks).toEqual([link]);
    await store.replaceAll(data);
    expect(server.backups[0].suiteTasks).toEqual([link]);
    // A file with a link of an activity it does not have is refused.
    expect(() => parseBackup(JSON.stringify({ ...file, suiteTasks: [{ ...sentTask(), activityId: 'nope' }] }))).toThrow(/suiteTasks\[0\]\.activityId/);
  });

  it('have the theme’s colours in light and dark', () => {
    const css = readFileSync('src/styles.css', 'utf8');
    expect(css).toMatch(/\.task-status-done \{\s+color: var\(--success\);/);
    expect(css).toMatch(/\.task-status-cancelled \{\s+color: var\(--muted\);/);
  });
});
