// Storage on the server, for server mode. RemoteDatabase has the same methods as Database (db.js), so the Store works
// on either. The plan (categories, people, activities and templates) is shared by the organisation; the settings
// (language, theme, upcoming days) are personal and stay in this browser.
//
// Every record is sent with the version it was last seen at. When someone else has changed it since, the server
// refuses the change (409) and sends the current record, which then replaces the local one.

import { createBackup, readSettings } from '../io/backup.js';
import { defaultCategories, defaultSettings } from '../domain/defaults.js';
import { request } from './api.js';

export const KINDS = ['categories', 'persons', 'activities', 'templates'];
export const SETTINGS_KEY = 'business-calendar:settings';

/** Order of the writes of one save: what others refer to is stored first and deleted last. */
const PHASE = { settings: 0, saveListed: 1, records: 2, deleteListed: 3 };

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

export class RemoteDatabase {
  /**
   * @param {{ role?: string, language?: string, storage?: Storage }} options
   *   role: the person's role (viewer, editor or admin); language: of the default categories of an empty plan;
   *   storage: where the personal settings are kept.
   */
  constructor({ role = 'viewer', language = 'en', storage = globalThis.localStorage } = {}) {
    this.remote = true;
    this.role = role;
    this.language = language;
    this.storage = storage;
    /** kind → id → { json, version }: each record as the server last had it. */
    this.known = Object.fromEntries(KINDS.map((k) => [k, new Map()]));
    this.listeners = new Set();
    this.waiting = [];
    this.chain = Promise.resolve();
  }

  close() {}

  /** Calls fn(kind, id, data) when the server sends a newer record (data null: it was deleted). */
  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  get canEdit() {
    return this.role === 'editor' || this.role === 'admin';
  }

  settings() {
    try {
      const saved = this.storage?.getItem(SETTINGS_KEY);
      if (saved) return readSettings(JSON.parse(saved), 'settings');
    } catch {
      // Missing, damaged or blocked: the defaults are used.
    }
    return defaultSettings(this.language);
  }

  remember(data) {
    for (const kind of KINDS) {
      this.known[kind] = new Map((data[kind] ?? []).map((r) => [r.id, { json: JSON.stringify(r), version: data.versions?.[kind]?.[r.id] ?? 1 }]));
    }
  }

  /** The shared plan and the personal settings. An empty plan gets the default categories, if the person may edit. */
  async load() {
    let data = await request('GET', '/api/data');
    if (data.categories.length === 0 && this.canEdit) {
      for (const category of defaultCategories(this.language)) {
        // Someone else may be doing the same at the same moment; their category is as good.
        await request('PUT', `/api/categories/${encodeURIComponent(category.id)}`, { data: category, version: 0 }).catch((err) => {
          if (err.status !== 409) throw err;
        });
      }
      data = await request('GET', '/api/data');
    }
    this.remember(data);
    return { ...this.plan(data), settings: this.settings() };
  }

  /** The shared plan of a server answer, with the occurrences sent as tasks to other apps (read-only here). */
  plan(data) {
    return {
      categories: data.categories,
      persons: data.persons,
      activities: data.activities,
      templates: data.templates,
      suiteTasks: Array.isArray(data.suiteTasks) ? data.suiteTasks : [],
    };
  }

  /**
   * Queues a write. The writes of one save (made in the same tick) run in the order of their phase, so that, for
   * example, the activities of a deleted category are moved before the category is deleted.
   */
  enqueue(phase, fn) {
    return new Promise((resolve, reject) => {
      if (this.waiting.length === 0) queueMicrotask(() => this.drain());
      this.waiting.push({ phase, fn, resolve, reject });
    });
  }

  drain() {
    const batch = this.waiting.sort((a, b) => a.phase - b.phase);
    this.waiting = [];
    this.chain = this.chain.then(async () => {
      for (const op of batch) {
        try {
          op.resolve(await op.fn());
        } catch (err) {
          op.reject(err);
        }
      }
    });
  }

  async put(kind, record) {
    const value = plain(record);
    const json = JSON.stringify(value);
    const known = this.known[kind].get(value.id);
    if (known?.json === json) return;
    try {
      const saved = await request('PUT', `/api/${kind}/${encodeURIComponent(value.id)}`, { data: value, version: known?.version ?? 0 });
      this.known[kind].set(value.id, { json: JSON.stringify(saved.data), version: saved.version });
    } catch (err) {
      if (err.status === 409 && err.body && 'current' in err.body) {
        const current = err.body.current;
        if (current) this.known[kind].set(value.id, { json: JSON.stringify(current.data), version: current.version });
        else this.known[kind].delete(value.id);
        for (const fn of this.listeners) fn(kind, value.id, current ? current.data : null);
      }
      throw err;
    }
  }

  async remove(kind, id) {
    // Never stored, or deleted already.
    if (!this.known[kind].has(id)) return;
    try {
      await request('DELETE', `/api/${kind}/${encodeURIComponent(id)}`);
    } catch (err) {
      if (err.status !== 404) throw err;
    }
    this.known[kind].delete(id);
  }

  putActivity(activity) {
    return this.enqueue(PHASE.records, () => this.put('activities', activity));
  }

  putActivities(list) {
    return this.enqueue(PHASE.records, () => Promise.all(list.map((a) => this.put('activities', a))));
  }

  deleteActivity(id) {
    return this.enqueue(PHASE.records, () => this.remove('activities', id));
  }

  putTemplate(template) {
    return this.enqueue(PHASE.records, () => this.put('templates', template));
  }

  deleteTemplate(id) {
    return this.enqueue(PHASE.records, () => this.remove('templates', id));
  }

  /** Settings are kept in this browser; categories and people are stored one by one, only those that changed. */
  putMeta(key, value) {
    if (key === 'settings') {
      return this.enqueue(PHASE.settings, () => this.storage?.setItem(SETTINGS_KEY, JSON.stringify(value)));
    }
    const list = plain(value);
    const ids = new Set(list.map((x) => x.id));
    return Promise.all([
      this.enqueue(PHASE.saveListed, () => Promise.all(list.map((x) => this.put(key, x)))),
      this.enqueue(PHASE.deleteListed, async () => {
        for (const id of [...this.known[key].keys()].filter((id) => !ids.has(id))) await this.remove(key, id);
      }),
    ]);
  }

  /**
   * Replaces the shared plan with the data of a backup (admins only), in one transaction on the server. The
   * personal settings stay as they are. Returns what is stored now.
   */
  async replaceAll(data) {
    const file = createBackup({ ...data, settings: data.settings ?? defaultSettings(this.language) });
    await this.enqueue(PHASE.records, () => request('POST', '/api/backup', JSON.stringify(file)));
    const stored = await request('GET', '/api/data');
    this.remember(stored);
    return { ...this.plan(stored), settings: this.settings() };
  }

  /** The shared plan as a backup file, with this person's settings. */
  async backup() {
    const file = await request('GET', '/api/backup');
    return { ...file, settings: this.settings() };
  }
}
