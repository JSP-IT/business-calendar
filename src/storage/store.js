// The application state and its persistence. Changes update the reactive state at once and are written to
// IndexedDB (local mode) or to the server (server mode) shortly after; flush() writes everything pending and runs
// when the page is hidden or closed.

import { reactive } from 'vue';
import { applyTemplate as fromTemplate, initialData, newId, sampleData } from '../domain/defaults.js';
import { setDone } from '../domain/plan.js';
import { Database } from './db.js';

export class Store {
  constructor(db, data, delay = 300) {
    this.db = db;
    this.delay = delay;
    this.pending = new Map();
    this.timer = undefined;
    this.retryTimer = undefined;
    this.writing = Promise.resolve();
    /** Grows with every change, so a reload from the server never overwrites a newer change. */
    this.revision = 0;
    /** Called with network, session, forbidden, conflict or invalid when a save to the server fails. */
    this.onProblem = null;
    // suiteTasks: the occurrences sent as tasks to other apps (server mode only; the server keeps them).
    this.state = reactive({ ...data, suiteTasks: data.suiteTasks ?? [], status: 'saved' });
    // Server mode: a record that someone else changed replaces the local one.
    db.subscribe?.((kind, id, record) => this.applyRemote(kind, id, record));
  }

  /** Opens the database and loads the saved data, or starts with defaults in the given language. */
  static async open(language, db, delay) {
    const database = db ?? (await Database.open());
    const saved = await database.load();
    if (saved) return new Store(database, saved, delay);
    const data = initialData(language);
    await database.replaceAll(data);
    return new Store(database, data, delay);
  }

  /** The stored data without the save status. */
  get data() {
    const { settings, categories, persons, activities, templates } = this.state;
    return JSON.parse(JSON.stringify({ settings, categories, persons, activities, templates }));
  }

  schedule(key, write) {
    this.revision += 1;
    this.pending.set(key, write);
    this.state.status = 'saving';
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.delay);
  }

  /**
   * Writes all pending changes. In server mode a change that could not be saved because the server or the session
   * was not available stays pending (and visible) and is tried again; one that the server refused is replaced by
   * what the server has.
   */
  flush() {
    clearTimeout(this.timer);
    clearTimeout(this.retryTimer);
    const writes = [...this.pending.entries()];
    this.pending.clear();
    this.writing = this.writing
      .then(() => Promise.allSettled(writes.map(([, write]) => write())))
      .then((results) => {
        let failed = false;
        let reload = false;
        const problems = new Set();
        results.forEach((result, i) => {
          if (result.status === 'fulfilled') return;
          const err = result.reason;
          if (err?.problem) problems.add(err.problem);
          if (err?.retry) {
            const [key, write] = writes[i];
            if (!this.pending.has(key)) this.pending.set(key, write);
            failed = true;
          } else if (err?.problem) {
            // Refused by the server: a conflict has already brought the current record; otherwise reload.
            if (err.problem !== 'conflict') reload = true;
          } else {
            failed = true;
          }
        });
        if (failed) this.state.status = 'error';
        else if (this.pending.size === 0) this.state.status = 'saved';
        for (const problem of problems) this.onProblem?.(problem);
        if (problems.has('network')) this.retryTimer = setTimeout(() => void this.flush(), 10_000);
        if (reload) void this.refresh();
      });
    return this.writing;
  }

  /** Calls fn with network, session, forbidden, conflict or invalid when a save to the server fails. */
  watchProblems(fn) {
    this.onProblem = fn;
  }

  /** Server mode: shows what others have changed, unless there are changes of this browser still to save. */
  async refresh() {
    if (!this.db.remote) return false;
    await this.writing;
    if (this.pending.size || this.state.status === 'error') return false;
    const revision = this.revision;
    let data;
    try {
      data = await this.db.load();
    } catch (err) {
      if (err?.problem) this.onProblem?.(err.problem);
      return false;
    }
    if (revision !== this.revision || this.pending.size) return false;
    const { categories, persons, activities, templates, suiteTasks = [] } = data;
    Object.assign(this.state, { categories, persons, activities, templates, suiteTasks });
    return true;
  }

  /** Server mode: an occurrence sent as a task, as the server recorded it, replaces the one it had for that app. */
  setSuiteTask(task) {
    const same = (t) => t.activityId === task.activityId && t.date === task.date && t.app === task.app;
    this.state.suiteTasks = [...this.state.suiteTasks.filter((t) => !same(t)), task];
  }

  /** Server mode, when the page is shown again: saves what is waiting, or else shows the latest plan. */
  resume() {
    if (this.pending.size) return this.flush();
    return this.refresh();
  }

  /** A record as the server has it now (null: deleted). */
  applyRemote(kind, id, record) {
    const list = this.state[kind];
    if (!Array.isArray(list)) return;
    if (record === null) this.state[kind] = list.filter((x) => x.id !== id);
    else if (list.some((x) => x.id === id)) this.state[kind] = list.map((x) => (x.id === id ? record : x));
    else this.state[kind] = [...list, record];
  }

  // Settings, categories and people

  updateSettings(values) {
    this.state.settings = { ...this.state.settings, ...values };
    this.schedule('settings', () => this.db.putMeta('settings', this.state.settings));
  }

  saveCategories() {
    this.schedule('categories', () => this.db.putMeta('categories', this.state.categories));
  }

  savePersons() {
    this.schedule('persons', () => this.db.putMeta('persons', this.state.persons));
  }

  addCategory(name, color) {
    const category = { id: newId(), name, color };
    this.state.categories = [...this.state.categories, category];
    this.saveCategories();
    return category;
  }

  updateCategory(id, values) {
    this.state.categories = this.state.categories.map((c) => (c.id === id ? { ...c, ...values } : c));
    this.saveCategories();
  }

  /** Deletes a category. Its activities and template items move to another category. */
  deleteCategory(id, moveTo) {
    if (id === moveTo || this.state.categories.length < 2) return;
    this.state.categories = this.state.categories.filter((c) => c.id !== id);
    this.saveCategories();
    const moved = this.state.activities.filter((a) => a.categoryId === id).map((a) => ({ ...a, categoryId: moveTo, updatedAt: new Date().toISOString() }));
    this.replaceActivities(moved);
    for (const t of this.state.templates.filter((x) => x.items.some((i) => i.categoryId === id))) {
      this.saveTemplate({ ...t, items: t.items.map((i) => (i.categoryId === id ? { ...i, categoryId: moveTo } : i)) });
    }
  }

  addPerson(name) {
    const person = { id: newId(), name };
    this.state.persons = [...this.state.persons, person];
    this.savePersons();
    return person;
  }

  /** Changes the name or the email address; an empty address removes it. */
  updatePerson(id, changes) {
    this.state.persons = this.state.persons.map((p) => {
      if (p.id !== id) return p;
      const { email, ...person } = { ...p, ...changes };
      return email ? { ...person, email } : person;
    });
    this.savePersons();
  }

  /** Deletes a person. Their activities become unassigned. */
  deletePerson(id) {
    this.state.persons = this.state.persons.filter((p) => p.id !== id);
    this.savePersons();
    this.replaceActivities(this.state.activities.filter((a) => a.personId === id).map((a) => ({ ...a, personId: '', updatedAt: new Date().toISOString() })));
  }

  // Activities

  replaceActivities(changed) {
    if (changed.length === 0) return;
    const byId = new Map(changed.map((a) => [a.id, a]));
    this.state.activities = this.state.activities.map((a) => byId.get(a.id) ?? a);
    const copies = [...changed];
    this.schedule(`activities:${newId()}`, () => this.db.putActivities(copies));
  }

  saveActivity(activity) {
    const saved = { ...activity, updatedAt: new Date().toISOString() };
    const exists = this.state.activities.some((a) => a.id === saved.id);
    this.state.activities = exists ? this.state.activities.map((a) => (a.id === saved.id ? saved : a)) : [...this.state.activities, saved];
    this.schedule(`activity:${saved.id}`, () => this.db.putActivity(saved));
    return saved;
  }

  addActivities(list) {
    this.state.activities = [...this.state.activities, ...list];
    const copies = [...list];
    this.schedule(`activities:${newId()}`, () => this.db.putActivities(copies));
  }

  deleteActivity(id) {
    this.state.activities = this.state.activities.filter((a) => a.id !== id);
    this.schedule(`activity:${id}`, () => this.db.deleteActivity(id));
  }

  setDone(id, date, done) {
    const activity = this.state.activities.find((a) => a.id === id);
    if (activity) this.saveActivity(setDone(activity, date, done));
  }

  // Templates

  saveTemplate(template) {
    if (template.builtIn || template.id.startsWith('builtin-')) return;
    const exists = this.state.templates.some((t) => t.id === template.id);
    this.state.templates = exists ? this.state.templates.map((t) => (t.id === template.id ? template : t)) : [...this.state.templates, template];
    this.schedule(`template:${template.id}`, () => this.db.putTemplate(template));
  }

  deleteTemplate(id) {
    this.state.templates = this.state.templates.filter((t) => t.id !== id);
    this.schedule(`template:${id}`, () => this.db.deleteTemplate(id));
  }

  /** Adds a template's activities for a year, restoring default categories it needs. Returns the number added. */
  applyTemplate(template, year, language) {
    const { activities, categories } = fromTemplate(template, year, this.state.categories, language);
    if (categories.length !== this.state.categories.length) {
      this.state.categories = categories;
      this.saveCategories();
    }
    this.addActivities(activities);
    return activities.length;
  }

  /** Adds the sample people and annual plan for this year. Existing data is kept. */
  loadSamples(language, now = new Date()) {
    const sample = sampleData(language, now);
    const missing = sample.categories.filter((c) => !this.state.categories.some((x) => x.id === c.id));
    if (missing.length) {
      this.state.categories = [...this.state.categories, ...missing];
      this.saveCategories();
    }
    this.state.persons = [...this.state.persons, ...sample.persons];
    this.savePersons();
    this.addActivities(sample.activities);
    return sample.activities.length;
  }

  /** Replaces all data, for example from a backup, in one transaction. */
  async replaceAll(data) {
    await this.flush();
    this.state.status = 'saving';
    let stored;
    try {
      stored = await this.db.replaceAll(data);
    } catch (e) {
      this.state.status = 'error';
      throw e;
    }
    // In server mode the server returns what it stores now; the personal settings stay as they were. This browser
    // keeps no task links of its own.
    Object.assign(this.state, stored ?? { ...data, suiteTasks: [] }, { status: 'saved' });
  }
}
