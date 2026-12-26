// The organisation's plan in server mode: categories, people, activities and user templates, stored as JSON
// documents with a version each. Every write is checked with the same validation as a backup import (src/io/backup.js,
// shared with the web client), so the server never holds anything that a backup could not restore.
import {
  BackupError,
  createBackup,
  ID,
  LIMITS,
  readActivity,
  readCategory,
  readPerson,
  readTemplate,
} from '../../../src/io/backup.js';
import { defaultSettings } from '../../../src/domain/defaults.js';
import { transaction, type Db } from '../db/database.ts';
import { backupLinks, deleteTaskLinks, replaceTaskLinks, taskLinks, type TaskLink } from './task-links.ts';

export const KINDS = ['categories', 'persons', 'activities', 'templates'] as const;
export type Kind = (typeof KINDS)[number];

export interface Category {
  id: string;
  name: string;
  color: string;
}
export interface Person {
  id: string;
  name: string;
  /** Tells which signed-in user the person is, for `mine` in the suite's Today; never written to. */
  email?: string;
}
export interface Activity {
  id: string;
  title: string;
  description: string;
  categoryId: string;
  personId: string;
  date: string;
  recurrence: 'none' | 'monthly' | 'yearly';
  until: string;
  deadline: boolean;
  done: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}
export interface TemplateItem {
  title: string;
  description: string;
  categoryId: string;
  month: number;
  day: number;
  recurrence: string;
  deadline: boolean;
}
export interface Template {
  id: string;
  builtIn: false;
  name: string;
  description: string;
  items: TemplateItem[];
}

export interface Plan {
  categories: Category[];
  persons: Person[];
  activities: Activity[];
  templates: Template[];
}

/** A plan as a backup or an import brings it: with the occurrences sent as tasks to other apps, if any. */
export type PlanWithTasks = Plan & { suiteTasks?: TaskLink[] };

/** A stored record: its data and the version a change has to name. */
export interface StoredRecord<T = unknown> {
  id: string;
  data: T;
  version: number;
  createdAt: string;
  updatedAt: string;
  createdBy: number | null;
  updatedBy: number | null;
}

/** The record was changed (or deleted) by someone else since the version the change was made from. */
export class VersionConflictError extends Error {
  readonly current: { data: unknown; version: number } | null;

  constructor(current: { data: unknown; version: number } | null) {
    super('The record has been changed by someone else');
    this.current = current;
  }
}

/** The data breaks a rule of the backup format; `path` names the field. */
export class InvalidRecordError extends Error {
  readonly path: string;

  constructor(path: string) {
    super(path ? `Invalid value at ${path}` : 'Invalid value');
    this.path = path;
  }
}

/** A change that would break the plan, such as deleting a category that activities still use. */
export class RecordRuleError extends Error {
  readonly code: 'in_use' | 'last_category' | 'limit' | 'not_found';

  constructor(code: RecordRuleError['code'], message: string) {
    super(message);
    this.code = code;
  }
}

interface Row {
  id: string;
  data: string;
  version: number;
  created_at: string;
  updated_at: string;
  created_by: number | null;
  updated_by: number | null;
}

const toRecord = <T>(r: Row): StoredRecord<T> => ({
  id: r.id,
  data: JSON.parse(r.data) as T,
  version: r.version,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  createdBy: r.created_by,
  updatedBy: r.updated_by,
});

export function isKind(value: string): value is Kind {
  return (KINDS as readonly string[]).includes(value);
}

export function isRecordId(value: string): boolean {
  return ID.test(value);
}

export class RecordStore {
  private readonly db: Db;
  private readonly now: () => Date;

  constructor(db: Db, now: () => Date) {
    this.db = db;
    this.now = now;
  }

  /** Every record of a kind, in the order they were first stored. */
  list<T = unknown>(kind: Kind): StoredRecord<T>[] {
    const rows = this.db.prepare('SELECT id, data, version, created_at, updated_at, created_by, updated_by FROM records WHERE kind = ? ORDER BY rowid').all(kind) as unknown as Row[];
    return rows.map((r) => toRecord<T>(r));
  }

  get<T = unknown>(kind: Kind, id: string): StoredRecord<T> | null {
    const row = this.db
      .prepare('SELECT id, data, version, created_at, updated_at, created_by, updated_by FROM records WHERE kind = ? AND id = ?')
      .get(kind, id) as unknown as Row | undefined;
    return row ? toRecord<T>(row) : null;
  }

  /** The whole plan with the version of every record. */
  load(): Plan & { versions: Record<Kind, Record<string, number>> } {
    const versions = {} as Record<Kind, Record<string, number>>;
    const plan = {} as Record<Kind, unknown[]>;
    for (const kind of KINDS) {
      const list = this.list(kind);
      plan[kind] = list.map((r) => r.data);
      versions[kind] = Object.fromEntries(list.map((r) => [r.id, r.version]));
    }
    return { ...(plan as unknown as Plan), versions };
  }

  plan(): Plan {
    const { categories, persons, activities, templates } = this.load();
    return { categories, persons, activities, templates };
  }

  private ids(kind: Kind): Set<string> {
    return new Set((this.db.prepare('SELECT id FROM records WHERE kind = ?').all(kind) as { id: string }[]).map((r) => r.id));
  }

  private count(kind: Kind): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM records WHERE kind = ?').get(kind) as { n: number }).n;
  }

  /** Checks a record with the backup validation; unknown fields are dropped. */
  validate(kind: Kind, id: string, data: unknown): unknown {
    if (!isRecordId(id)) throw new InvalidRecordError('id');
    if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new InvalidRecordError('data');
    const given = (data as { id?: unknown }).id;
    if (given !== undefined && given !== id) throw new InvalidRecordError('data.id');
    const value = { ...data, id };
    try {
      switch (kind) {
        case 'categories':
          return readCategory(value, 'data');
        case 'persons':
          return readPerson(value, 'data');
        case 'activities':
          return readActivity(value, 'data', this.ids('categories'), this.ids('persons'));
        case 'templates':
          return readTemplate(value, 'data', this.ids('categories'));
      }
    } catch (err) {
      if (err instanceof BackupError) throw new InvalidRecordError(err.path);
      throw err;
    }
  }

  /**
   * Creates (version 0) or changes a record. The version must be the stored one; otherwise nothing changes and
   * VersionConflictError carries the current record (null when it has been deleted). `demo` marks a new record as
   * demo data; a change keeps the mark the record has.
   */
  put(kind: Kind, id: string, data: unknown, version: number, userId: number | null, options: { demo?: boolean } = {}): { data: unknown; version: number } {
    return transaction(this.db, () => {
      const valid = this.validate(kind, id, data);
      const current = this.get(kind, id);
      if ((current?.version ?? 0) !== version) {
        throw new VersionConflictError(current ? { data: current.data, version: current.version } : null);
      }
      const ts = this.now().toISOString();
      const json = JSON.stringify(valid);
      if (current) {
        this.db
          .prepare('UPDATE records SET data = ?, version = version + 1, updated_at = ?, updated_by = ? WHERE kind = ? AND id = ?')
          .run(json, ts, userId, kind, id);
        return { data: valid, version: current.version + 1 };
      }
      if (this.count(kind) >= LIMITS[kind]) throw new RecordRuleError('limit', `At most ${LIMITS[kind]} ${kind}`);
      this.db
        .prepare('INSERT INTO records (kind, id, data, version, created_at, created_by, updated_at, updated_by, demo) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?)')
        .run(kind, id, json, ts, userId, ts, userId, options.demo ? 1 : 0);
      return { data: valid, version: 1 };
    });
  }

  /**
   * Deletes a record. A category that activities or templates still use, and the last category, are kept; the
   * activities of a deleted person stay without a responsible person, as in the app.
   */
  delete(kind: Kind, id: string, userId: number | null): void {
    transaction(this.db, () => {
      if (!this.get(kind, id)) throw new RecordRuleError('not_found', 'Not found');
      if (kind === 'categories') {
        if (this.count('categories') <= 1) throw new RecordRuleError('last_category', 'The last category cannot be deleted');
        const used = this.db
          .prepare(
            `SELECT 1 FROM records
              WHERE (kind = 'activities' AND json_extract(data, '$.categoryId') = ?)
                 OR (kind = 'templates' AND EXISTS (SELECT 1 FROM json_each(data, '$.items') WHERE json_extract(value, '$.categoryId') = ?))
              LIMIT 1`,
          )
          .get(id, id);
        if (used) throw new RecordRuleError('in_use', 'Activities or templates still use this category');
      }
      if (kind === 'persons') {
        const ts = this.now().toISOString();
        const rows = this.db
          .prepare("SELECT id, data FROM records WHERE kind = 'activities' AND json_extract(data, '$.personId') = ?")
          .all(id) as { id: string; data: string }[];
        const update = this.db.prepare(
          "UPDATE records SET data = ?, version = version + 1, updated_at = ?, updated_by = ? WHERE kind = 'activities' AND id = ?",
        );
        for (const row of rows) {
          const activity = JSON.parse(row.data) as Activity;
          update.run(JSON.stringify({ ...activity, personId: '', updatedAt: ts }), ts, userId, row.id);
        }
      }
      // The links of an activity's occurrences to tasks in other apps go with it; the tasks stay in those apps.
      if (kind === 'activities') deleteTaskLinks(this.db, id);
      this.db.prepare('DELETE FROM records WHERE kind = ? AND id = ?').run(kind, id);
    });
  }

  /**
   * The plan as a backup file, with the occurrences sent as tasks to other apps. Settings are personal and not stored
   * on the server: the defaults are used.
   */
  backup(language: 'en' | 'fi'): ReturnType<typeof createBackup> {
    return createBackup({ settings: defaultSettings(language), ...this.plan(), suiteTasks: backupLinks(taskLinks(this.db)) }, this.now());
  }

  /**
   * Replaces the whole plan with validated backup data in one transaction. A record that existed before gets a
   * higher version than it had, so a change made from the old data is refused. It also keeps its demo mark, so demo
   * data that comes back from a backup can still be removed. The task links are replaced by the backup's.
   */
  replaceAll(plan: PlanWithTasks, userId: number | null): void {
    transaction(this.db, () => {
      const old = new Map(
        (this.db.prepare('SELECT kind, id, version, demo FROM records').all() as { kind: string; id: string; version: number; demo: number }[]).map(
          (r) => [`${r.kind}:${r.id}`, r],
        ),
      );
      this.db.prepare('DELETE FROM records').run();
      const ts = this.now().toISOString();
      const insert = this.db.prepare(
        'INSERT INTO records (kind, id, data, version, created_at, created_by, updated_at, updated_by, demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      );
      for (const kind of KINDS) {
        for (const item of plan[kind] as { id: string }[]) {
          const before = old.get(`${kind}:${item.id}`);
          insert.run(kind, item.id, JSON.stringify(item), (before?.version ?? 0) + 1, ts, userId, ts, userId, before?.demo ?? 0);
        }
      }
      replaceTaskLinks(this.db, plan.suiteTasks ?? []);
    });
  }

  /** The number of records that are demo data. */
  demoCount(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM records WHERE demo = 1').get() as { n: number }).n;
  }

  private demoIds(kind: Kind): string[] {
    return (this.db.prepare('SELECT id FROM records WHERE kind = ? AND demo = 1 ORDER BY rowid').all(kind) as { id: string }[]).map((r) => r.id);
  }

  /**
   * Removes every demo record and nothing else, in one transaction. What real records refer to is handled as when the
   * thing is deleted in the app: activities of a demo person stay without a responsible person, and activities and
   * template items in a demo category move to the first real category. When there is no real category, a demo
   * category that real records use is kept and becomes a real one, as every activity needs a category.
   */
  removeDemo(userId: number | null): void {
    transaction(this.db, () => {
      // Only the task links refer to activities, and nothing to templates.
      this.db.prepare("DELETE FROM activity_tasks WHERE activity_id IN (SELECT id FROM records WHERE demo = 1 AND kind = 'activities')").run();
      this.db.prepare("DELETE FROM records WHERE demo = 1 AND kind IN ('activities', 'templates')").run();
      for (const id of this.demoIds('persons')) this.delete('persons', id, userId);

      const demoCategories = this.demoIds('categories');
      if (demoCategories.length === 0) return;
      const target = this.db.prepare("SELECT id FROM records WHERE kind = 'categories' AND demo = 0 ORDER BY rowid LIMIT 1").get() as
        | { id: string }
        | undefined;
      const ts = this.now().toISOString();
      const update = this.db.prepare('UPDATE records SET data = ?, version = version + 1, updated_at = ?, updated_by = ? WHERE kind = ? AND id = ?');
      for (const id of demoCategories) {
        const activities = this.db
          .prepare("SELECT id, data FROM records WHERE kind = 'activities' AND json_extract(data, '$.categoryId') = ?")
          .all(id) as { id: string; data: string }[];
        const templates = this.db
          .prepare(
            "SELECT id, data FROM records WHERE kind = 'templates' AND EXISTS (SELECT 1 FROM json_each(data, '$.items') WHERE json_extract(value, '$.categoryId') = ?)",
          )
          .all(id) as { id: string; data: string }[];
        if (!target && (activities.length || templates.length)) {
          this.db.prepare("UPDATE records SET demo = 0 WHERE kind = 'categories' AND id = ?").run(id);
          continue;
        }
        for (const row of activities) {
          const activity = JSON.parse(row.data) as Activity;
          update.run(JSON.stringify({ ...activity, categoryId: target!.id, updatedAt: ts }), ts, userId, 'activities', row.id);
        }
        for (const row of templates) {
          const template = JSON.parse(row.data) as Template;
          const items = template.items.map((item) => (item.categoryId === id ? { ...item, categoryId: target!.id } : item));
          update.run(JSON.stringify({ ...template, items }), ts, userId, 'templates', row.id);
        }
        this.db.prepare("DELETE FROM records WHERE kind = 'categories' AND id = ?").run(id);
      }
    });
  }
}
