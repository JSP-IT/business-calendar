// Storage in the browser's IndexedDB. Nothing leaves the device: there is no server, account or external service.

export const DB_NAME = 'business-calendar';
const DB_VERSION = 1;
const ACTIVITIES = 'activities';
const TEMPLATES = 'templates';
const META = 'meta';

function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

/** Plain copies: IndexedDB cannot store Vue's reactive proxies. */
function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

export class Database {
  constructor(db) {
    this.db = db;
  }

  static async open(name = DB_NAME, factory = indexedDB) {
    const req = factory.open(name, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      // Version 1. Later versions add their changes below, keyed on the old version.
      if (!db.objectStoreNames.contains(ACTIVITIES)) db.createObjectStore(ACTIVITIES, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(TEMPLATES)) db.createObjectStore(TEMPLATES, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
    };
    const db = await request(req);
    db.onversionchange = () => db.close();
    return new Database(db);
  }

  close() {
    this.db.close();
  }

  /** Everything, or null when nothing has been saved yet. */
  async load() {
    const tx = this.db.transaction([ACTIVITIES, TEMPLATES, META], 'readonly');
    const meta = tx.objectStore(META);
    const [activities, templates, settings, categories, persons] = await Promise.all([
      request(tx.objectStore(ACTIVITIES).getAll()),
      request(tx.objectStore(TEMPLATES).getAll()),
      request(meta.get('settings')),
      request(meta.get('categories')),
      request(meta.get('persons')),
    ]);
    if (!settings || !categories || !persons) return null;
    return { settings, categories, persons, activities, templates };
  }

  async write(stores, fn) {
    const tx = this.db.transaction(stores, 'readwrite');
    fn(tx);
    await done(tx);
  }

  putActivity(activity) {
    return this.write([ACTIVITIES], (tx) => tx.objectStore(ACTIVITIES).put(plain(activity)));
  }

  putActivities(list) {
    return this.write([ACTIVITIES], (tx) => list.forEach((a) => tx.objectStore(ACTIVITIES).put(plain(a))));
  }

  deleteActivity(id) {
    return this.write([ACTIVITIES], (tx) => tx.objectStore(ACTIVITIES).delete(id));
  }

  putTemplate(template) {
    return this.write([TEMPLATES], (tx) => tx.objectStore(TEMPLATES).put(plain(template)));
  }

  deleteTemplate(id) {
    return this.write([TEMPLATES], (tx) => tx.objectStore(TEMPLATES).delete(id));
  }

  putMeta(key, value) {
    return this.write([META], (tx) => tx.objectStore(META).put(plain(value), key));
  }

  /** Replaces all data in one transaction: either everything is written or nothing changes. */
  replaceAll(data) {
    return this.write([ACTIVITIES, TEMPLATES, META], (tx) => {
      const activities = tx.objectStore(ACTIVITIES);
      const templates = tx.objectStore(TEMPLATES);
      const meta = tx.objectStore(META);
      activities.clear();
      templates.clear();
      meta.clear();
      for (const a of data.activities) activities.put(plain(a));
      for (const t of data.templates) templates.put(plain(t));
      meta.put(plain(data.settings), 'settings');
      meta.put(plain(data.categories), 'categories');
      meta.put(plain(data.persons), 'persons');
    });
  }
}
