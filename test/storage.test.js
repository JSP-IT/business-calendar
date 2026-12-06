import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { Database } from '../src/storage/db.js';
import { Store } from '../src/storage/store.js';
import { builtInTemplates, initialData, newActivity } from '../src/domain/defaults.js';

async function open(language = 'en') {
  const factory = new IDBFactory();
  const db = await Database.open('test', factory);
  const store = await Store.open(language, db, 5);
  return { factory, db, store };
}

async function reopen(factory) {
  const db = await Database.open('test', factory);
  return Store.open('fi', db, 5);
}

describe('storage', () => {
  it('starts with defaults in the given language and keeps them', async () => {
    const { factory, store } = await open('fi');
    expect(store.state.settings.language).toBe('fi');
    expect(store.state.categories).toHaveLength(7);
    const again = await reopen(factory);
    expect(again.state.categories[0].name).toBe('Taloushallinto');
  });

  it('saves activities, completions, people and categories', async () => {
    const { factory, store } = await open();
    const person = store.addPerson('Aino');
    const category = store.addCategory('Board', '#123456');
    const a = store.saveActivity(newActivity({ title: 'Meeting', categoryId: category.id, personId: person.id, date: '2027-03-04', recurrence: 'monthly' }));
    store.setDone(a.id, '2027-04-04', true);
    store.updateSettings({ theme: 'dark', upcomingDays: 14 });
    await store.flush();
    expect(store.state.status).toBe('saved');
    const again = await reopen(factory);
    expect(again.state.settings).toEqual({ language: 'en', theme: 'dark', upcomingDays: 14 });
    expect(again.state.persons).toEqual([person]);
    expect(again.state.categories.at(-1)).toEqual(category);
    expect(again.state.activities).toHaveLength(1);
    expect(Object.keys(again.state.activities[0].done)).toEqual(['2027-04-04']);
  });

  it('moves activities and template items when a category is deleted', async () => {
    const { factory, store } = await open();
    store.saveActivity(newActivity({ title: 'Ad', categoryId: 'marketing', date: '2027-03-04' }));
    store.saveTemplate({ id: 'own', builtIn: false, name: 'T', description: '', items: [{ title: 'X', description: '', categoryId: 'marketing', month: 1, day: 1, recurrence: 'none', deadline: false }] });
    store.deleteCategory('marketing', 'sales');
    await store.flush();
    const again = await reopen(factory);
    expect(again.state.categories.some((c) => c.id === 'marketing')).toBe(false);
    expect(again.state.activities[0].categoryId).toBe('sales');
    expect(again.state.templates[0].items[0].categoryId).toBe('sales');
  });

  it('does not delete the last category or move to itself', async () => {
    const { store } = await open();
    store.deleteCategory('finance', 'finance');
    expect(store.state.categories).toHaveLength(7);
  });

  it('unassigns activities when a person is deleted', async () => {
    const { factory, store } = await open();
    const p = store.addPerson('Mikko');
    store.saveActivity(newActivity({ title: 'Inventory', categoryId: 'finance', personId: p.id, date: '2027-12-31' }));
    store.deletePerson(p.id);
    await store.flush();
    const again = await reopen(factory);
    expect(again.state.persons).toEqual([]);
    expect(again.state.activities[0].personId).toBe('');
  });

  it('applies templates and refuses to store built-in ones', async () => {
    const { factory, store } = await open();
    store.deleteCategory('hr', 'finance');
    const template = builtInTemplates('en')[0];
    const count = store.applyTemplate(template, 2027, 'en');
    expect(count).toBe(template.items.length);
    expect(store.state.categories.some((c) => c.id === 'hr')).toBe(true);
    store.saveTemplate(template);
    await store.flush();
    const again = await reopen(factory);
    expect(again.state.activities).toHaveLength(count);
    expect(again.state.templates).toEqual([]);
  });

  it('deletes activities and templates', async () => {
    const { factory, store } = await open();
    const a = store.saveActivity(newActivity({ title: 'A', categoryId: 'finance', date: '2027-01-01' }));
    store.saveTemplate({ id: 'own', builtIn: false, name: 'T', description: '', items: [] });
    await store.flush();
    store.deleteActivity(a.id);
    store.deleteTemplate('own');
    await store.flush();
    const again = await reopen(factory);
    expect(again.state.activities).toEqual([]);
    expect(again.state.templates).toEqual([]);
  });

  it('loads sample data and replaces everything', async () => {
    const { factory, store } = await open();
    const count = store.loadSamples('en', new Date(2027, 2, 1));
    expect(count).toBeGreaterThan(20);
    expect(store.state.persons).toHaveLength(4);
    await store.replaceAll(initialData('fi'));
    const again = await reopen(factory);
    expect(again.state.activities).toEqual([]);
    expect(again.state.persons).toEqual([]);
    expect(again.state.settings.language).toBe('fi');
  });

  it('shows an error status when writing fails', async () => {
    const { store, db } = await open();
    db.putActivity = () => Promise.reject(new Error('quota'));
    store.saveActivity(newActivity({ title: 'A', categoryId: 'finance', date: '2027-01-01' }));
    await store.flush();
    expect(store.state.status).toBe('error');
  });

  it('gives plain data copies', async () => {
    const { store } = await open();
    const data = store.data;
    expect(Object.keys(data)).toEqual(['settings', 'categories', 'persons', 'activities', 'templates']);
    data.categories.pop();
    expect(store.state.categories).toHaveLength(7);
  });
});
