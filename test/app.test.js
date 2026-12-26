import { IDBFactory } from 'fake-indexeddb';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App.vue';
import { Database } from '../src/storage/db.js';
import { Store } from '../src/storage/store.js';
import { createBackup } from '../src/io/backup.js';
import { initialData, newActivity } from '../src/domain/defaults.js';
import { language } from '../src/i18n/index.js';
import { notices } from '../src/notify.js';

let downloads;
let mounted;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 5, 15, 10, 0));
  window.location.hash = '#/';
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
  vi.useRealTimers();
  notices.splice(0);
  language.value = 'en';
});

async function start(data) {
  const db = await Database.open('app', new IDBFactory());
  if (data) await db.replaceAll(data);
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

function button(wrapper, text) {
  const found = wrapper.findAll('button').find((b) => b.text().trim() === text);
  if (!found) throw new Error(`No button "${text}"`);
  return found;
}

function withPlan() {
  const data = initialData('en');
  data.persons = [{ id: 'p1', name: 'Aino Virtanen' }];
  data.activities = [
    newActivity({ title: 'VAT return', categoryId: 'finance', personId: 'p1', date: '2027-01-12', recurrence: 'monthly', deadline: true }),
    newActivity({ title: 'Summer campaign', categoryId: 'marketing', date: '2027-06-20' }),
    newActivity({ title: 'Safety walk', categoryId: 'quality', date: '2027-09-10' }),
  ];
  return data;
}

describe('application', () => {
  it('starts empty and fills the year from a template', async () => {
    const { wrapper, store } = await start();
    expect(wrapper.text()).toContain('Plan your business year');
    await go(wrapper, '#/templates');
    expect(wrapper.find('h1').text()).toBe('Templates');
    await wrapper.findAll('.template-card')[0].findAll('button').find((b) => b.text() === 'Apply').trigger('click');
    await wrapper.find('#apply-form').trigger('submit');
    await flushPromises();
    expect(store.state.activities.length).toBeGreaterThan(20);
    await go(wrapper, '#/');
    expect(wrapper.find('.wheel svg').exists()).toBe(true);
    expect(wrapper.findAll('.wheel-marker').length).toBeGreaterThan(50);
  });

  it('creates an activity after validating it', async () => {
    const { wrapper, store } = await start(withPlan());
    await button(wrapper, 'New activity').trigger('click');
    await wrapper.find('#activity-form').trigger('submit');
    expect(wrapper.text()).toContain('Enter a title.');
    expect(store.state.activities).toHaveLength(3);
    await wrapper.find('#activity-title').setValue('Board meeting');
    await wrapper.find('#activity-date').setValue('2027-06-25');
    await wrapper.find('#activity-form').trigger('submit');
    await flushPromises();
    expect(store.state.activities).toHaveLength(4);
    expect(wrapper.find('.upcoming').text()).toContain('Board meeting');
    expect(wrapper.find('.notices').text()).toContain('Added "Board meeting".');
  });

  it('shows overdue activities and marks them done', async () => {
    const { wrapper, store } = await start(withPlan());
    const upcomingPanel = wrapper.find('.upcoming');
    expect(upcomingPanel.text()).toContain('Overdue (6)');
    expect(upcomingPanel.text()).toContain('Summer campaign');
    await upcomingPanel.find('input[type=checkbox]').setValue(true);
    await flushPromises();
    const vat = store.state.activities.find((a) => a.title === 'VAT return');
    expect(Object.keys(vat.done)).toEqual(['2027-01-12']);
    expect(wrapper.find('.upcoming').text()).toContain('Overdue (5)');
  });

  it('switches between the views', async () => {
    const { wrapper } = await start(withPlan());
    await wrapper.find('#view-year').trigger('click');
    expect(wrapper.findAll('.period-month')).toHaveLength(12);
    await wrapper.find('#view-quarter').trigger('click');
    expect(wrapper.find('.period-title').text()).toBe('Q2 2027');
    expect(wrapper.findAll('.period-month')).toHaveLength(3);
    await wrapper.find('[aria-label="Next"]').trigger('click');
    expect(wrapper.find('.period-title').text()).toBe('Q3 2027');
    expect(wrapper.text()).toContain('Safety walk');
    await wrapper.find('#view-wheel').trigger('click');
    await wrapper.findAll('.wheel-month')[2].trigger('click');
    expect(wrapper.find('.period-title').text()).toBe('March 2027');
    expect(wrapper.findAll('.month-cell:not(.blank)')).toHaveLength(31);
    expect(wrapper.find('.chip').text()).toBe('VAT return');
    await wrapper.find('[aria-label="Previous"]').trigger('click');
    expect(wrapper.find('.period-title').text()).toBe('February 2027');
    await button(wrapper, 'Today').trigger('click');
    expect(wrapper.find('.period-title').text()).toBe('June 2027');
  });

  it('opens an activity from the wheel and edits it', async () => {
    const { wrapper, store } = await start(withPlan());
    const marker = wrapper.findAll('.wheel-marker').find((m) => m.attributes('aria-label').includes('Summer campaign'));
    await marker.trigger('keydown', { key: 'Enter' });
    expect(wrapper.find('[role=dialog]').text()).toContain('Edit activity');
    await wrapper.find('#activity-title').setValue('Summer sale');
    await wrapper.find('#activity-form').trigger('submit');
    await flushPromises();
    expect(store.state.activities.some((a) => a.title === 'Summer sale')).toBe(true);
    expect(wrapper.find('[role=dialog]').exists()).toBe(false);
  });

  it('deletes an activity after confirming', async () => {
    const { wrapper, store } = await start(withPlan());
    await wrapper.find('#view-year').trigger('click');
    const item = wrapper.findAll('.occurrence-main').find((b) => b.text().includes('Safety walk'));
    await item.trigger('click');
    await button(wrapper, 'Delete').trigger('click');
    expect(wrapper.text()).toContain('Delete "Safety walk"?');
    const dialogs = wrapper.findAll('[role=dialog]');
    await dialogs.at(-1).findAll('button').find((b) => b.text() === 'Delete').trigger('click');
    await flushPromises();
    expect(store.state.activities.map((a) => a.title)).not.toContain('Safety walk');
  });

  it('filters by person and category', async () => {
    const { wrapper } = await start(withPlan());
    await wrapper.find('#view-year').trigger('click');
    const select = wrapper.find('.filter-bar select');
    await select.setValue('p1');
    expect(wrapper.find('.calendar-main').text()).not.toContain('Summer campaign');
    expect(wrapper.find('.calendar-main').text()).toContain('VAT return');
    await select.setValue('');
    const chip = wrapper.findAll('.filter-chip').find((c) => c.text() === 'Quality management');
    await chip.trigger('click');
    expect(chip.attributes('aria-pressed')).toBe('true');
    expect(wrapper.find('.calendar-main').text()).toContain('Safety walk');
    expect(wrapper.find('.calendar-main').text()).not.toContain('VAT return');
    await button(wrapper, 'Clear filters').trigger('click');
    expect(wrapper.find('.calendar-main').text()).toContain('VAT return');
  });

  it('exports iCalendar and PDF files', async () => {
    const { wrapper } = await start(withPlan());
    await button(wrapper, 'iCalendar').trigger('click');
    expect(downloads).toHaveLength(1);
    expect(downloads[0].type).toBe('text/calendar;charset=utf-8');
    const text = await downloads[0].text();
    expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    await button(wrapper, 'PDF').trigger('click');
    await vi.waitFor(() => expect(downloads).toHaveLength(2), { timeout: 5000 });
    expect(downloads[1].type).toBe('application/pdf');
  });

  it('changes the language and theme in settings', async () => {
    const { wrapper, store } = await start(withPlan());
    await go(wrapper, '#/settings');
    const [lang, theme] = wrapper.findAll('select');
    await lang.setValue('fi');
    await flushPromises();
    expect(wrapper.find('h1').text()).toBe('Asetukset');
    expect(document.documentElement.lang).toBe('fi');
    await theme.setValue('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    await store.flush();
    expect(store.state.settings).toMatchObject({ language: 'fi', theme: 'dark' });
  });

  it('manages people and categories', async () => {
    const { wrapper, store } = await start(withPlan());
    await go(wrapper, '#/settings');
    await wrapper.find('input[placeholder="New person"]').setValue('Mikko Laine');
    await wrapper.findAll('form.add-row')[1].trigger('submit');
    expect(store.state.persons.map((p) => p.name)).toEqual(['Aino Virtanen', 'Mikko Laine']);
    await wrapper.find('[aria-label="Delete category Financial administration"]').trigger('click');
    expect(wrapper.text()).toContain('"Financial administration" has 1 activities.');
    const dialog = wrapper.find('[role=dialog]');
    await dialog.find('select').setValue('quality');
    await dialog.findAll('button').find((b) => b.text() === 'Delete').trigger('click');
    expect(store.state.categories.some((c) => c.id === 'finance')).toBe(false);
    expect(store.state.activities.find((a) => a.title === 'VAT return').categoryId).toBe('quality');
    const name = wrapper.find('[aria-label="Name of Aino Virtanen"]');
    await name.setValue(' ');
    expect(store.state.persons[0].name).toBe('Aino Virtanen');
    expect(wrapper.find('.notices').text()).toContain('A name cannot be empty.');
  });

  it('gives a person an optional email address', async () => {
    const { wrapper, store } = await start(withPlan());
    await go(wrapper, '#/settings');
    const input = wrapper.find('[aria-label="Email address of Aino Virtanen"]');
    expect(wrapper.find(`#${input.attributes('aria-describedby')}`).text()).toContain('No email is sent');
    await input.setValue(' Aino@example.com ');
    expect(store.state.persons[0]).toMatchObject({ name: 'Aino Virtanen', email: 'Aino@example.com' });
    // An invalid address is refused and the old one is shown again.
    await input.setValue('aino');
    expect(store.state.persons[0].email).toBe('Aino@example.com');
    expect(input.element.value).toBe('Aino@example.com');
    expect(wrapper.find('.notices').text()).toContain('This is not an email address.');
    // A new name keeps the address, and an empty address removes it.
    await wrapper.find('[aria-label="Name of Aino Virtanen"]').setValue('Aino Laine');
    expect(store.state.persons[0]).toMatchObject({ name: 'Aino Laine', email: 'Aino@example.com' });
    await wrapper.find('[aria-label="Email address of Aino Laine"]').setValue('');
    expect(store.state.persons[0]).not.toHaveProperty('email');
    await store.flush();
  });

  it('exports and imports a backup, refusing a broken one', async () => {
    const { wrapper, store } = await start(withPlan());
    await go(wrapper, '#/settings');
    await button(wrapper, 'Export backup').trigger('click');
    await flushPromises();
    expect(downloads[0].type).toBe('application/json');
    const input = wrapper.find('input[type=file]');

    const broken = new File(['{"format":"business-calendar-backup","version":1,"settings":{}}'], 'b.json', { type: 'application/json' });
    Object.defineProperty(input.element, 'files', { value: [broken], configurable: true });
    await input.trigger('change');
    await flushPromises();
    expect(wrapper.find('[role=alert]').text()).toContain('settings.language');

    const other = initialData('fi');
    other.activities = [newActivity({ title: 'Tuotu', categoryId: 'sales', date: '2027-08-01' })];
    const file = new File([JSON.stringify(createBackup(other))], 'ok.json', { type: 'application/json' });
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true });
    await input.trigger('change');
    await flushPromises();
    expect(wrapper.find('[role=dialog]').text()).toContain('1 activities');
    await button(wrapper, 'Replace').trigger('click');
    await vi.waitFor(() => expect(store.state.activities.map((a) => a.title)).toEqual(['Tuotu']));
    await flushPromises();
    expect(store.state.settings.language).toBe('fi');
    expect(wrapper.find('h1').text()).toBe('Asetukset');
  });

  it('loads sample data and clears everything', async () => {
    const { wrapper, store } = await start();
    await go(wrapper, '#/settings');
    await button(wrapper, 'Load sample data').trigger('click');
    await flushPromises();
    expect(store.state.persons).toHaveLength(4);
    expect(window.location.hash).toBe('#/');
    await go(wrapper, '#/settings');
    await button(wrapper, 'Clear all data').trigger('click');
    await wrapper.find('[role=dialog]').findAll('button').find((b) => b.text() === 'Clear all data').trigger('click');
    await vi.waitFor(() => expect(store.state.activities).toEqual([]));
    expect(store.state.persons).toEqual([]);
  });

  it('saves a year as a template', async () => {
    const { wrapper, store } = await start(withPlan());
    await go(wrapper, '#/templates');
    await button(wrapper, 'Save a year as a template').trigger('click');
    await wrapper.find('#save-template-form').trigger('submit');
    expect(wrapper.find('[role=alert]').text()).toBe('Enter a name.');
    await wrapper.find('#template-name').setValue('Our year');
    await wrapper.find('#save-template-form').trigger('submit');
    expect(store.state.templates).toHaveLength(1);
    expect(store.state.templates[0].items).toHaveLength(3);
    expect(wrapper.text()).toContain('Our year');
  });

  it('closes dialogs with Escape and keeps focus inside', async () => {
    const { wrapper } = await start(withPlan());
    const opener = button(wrapper, 'New activity');
    opener.element.focus();
    await opener.trigger('click');
    await flushPromises();
    const dialog = wrapper.find('[role=dialog]');
    expect(dialog.element.contains(document.activeElement)).toBe(true);
    await dialog.trigger('keydown', { key: 'Escape' });
    expect(wrapper.find('[role=dialog]').exists()).toBe(false);
    expect(document.activeElement).toBe(opener.element);
  });
});
