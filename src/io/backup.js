// JSON backups. Importing validates every field, drops unknown ones and refuses the whole file when anything is
// wrong, so a damaged or hand-edited file never leaves half-imported data behind. The server (server mode) checks
// every record it stores with the same functions.

import { isIsoDate } from '../domain/dates.js';
import { LANGUAGES, THEMES } from '../domain/defaults.js';
import { RECURRENCES } from '../domain/recurrence.js';

export const BACKUP_FORMAT = 'business-calendar-backup';
export const BACKUP_VERSION = 1;

export const LIMITS = {
  title: 200,
  description: 4000,
  name: 100,
  email: 254,
  categories: 50,
  persons: 200,
  activities: 5000,
  templates: 100,
  templateItems: 1000,
  doneEntries: 5000,
  suiteTasks: 20000,
  backupBytes: 20 * 1024 * 1024,
};

/** The statuses of a task in another app: '' before the app has been asked. */
export const TASK_STATUSES = ['', 'open', 'done', 'cancelled'];
const APP_ID = /^[a-z0-9-]{1,40}$/;

/** Identifiers of categories, people, activities and templates. */
export const ID = /^[A-Za-z0-9_-]{1,64}$/;
const EMAIL = /^[^\s@]+@[^\s@]+$/;
const COLOR = /^#[0-9a-fA-F]{6}$/;
// Control characters other than tab and line breaks are refused in text.
// eslint-disable-next-line no-control-regex -- control characters are exactly what this pattern looks for
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

export class BackupError extends Error {
  /** @param {'notJson' | 'notBackup' | 'newerVersion' | 'tooLarge' | 'invalid'} code */
  constructor(code, path = '') {
    super(path ? `${code} at ${path}` : code);
    this.code = code;
    this.path = path;
  }
}

export function createBackup(data, now = new Date()) {
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: now.toISOString(), ...data };
}

export function backupFileName(now = new Date()) {
  return `business-calendar-backup-${now.toISOString().slice(0, 10)}.json`;
}

function fail(path) {
  throw new BackupError('invalid', path);
}

function object(value, path) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(path);
  return value;
}

function string(o, key, path, max, { pattern, required = false } = {}) {
  const v = o[key];
  const at = `${path}.${key}`;
  if (typeof v !== 'string' || v.length > max || CONTROL.test(v) || (pattern && !pattern.test(v)) || (required && !v.trim())) fail(at);
  return v;
}

function array(o, key, path, max) {
  const v = o[key];
  if (!Array.isArray(v) || v.length > max) fail(`${path}.${key}`);
  return v;
}

function oneOf(o, key, path, values) {
  if (!values.includes(o[key])) fail(`${path}.${key}`);
  return o[key];
}

function int(o, key, path, min, max) {
  const v = o[key];
  if (!Number.isInteger(v) || v < min || v > max) fail(`${path}.${key}`);
  return v;
}

function bool(o, key, path) {
  if (typeof o[key] !== 'boolean') fail(`${path}.${key}`);
  return o[key];
}

function date(o, key, path, optional = false) {
  const v = o[key];
  if (optional && v === '') return '';
  if (!isIsoDate(v)) fail(`${path}.${key}`);
  return v;
}

function timestamp(o, key, path) {
  const v = o[key];
  if (typeof v !== 'string' || v.length > 40 || Number.isNaN(Date.parse(v))) fail(`${path}.${key}`);
  return v;
}

function unique(list, path) {
  if (new Set(list.map((x) => x.id)).size !== list.length) fail(path);
}

/** A valid category, or BackupError('invalid'). */
export function readCategory(value, path) {
  const o = object(value, path);
  return { id: string(o, 'id', path, 64, { pattern: ID }), name: string(o, 'name', path, LIMITS.name, { required: true }), color: string(o, 'color', path, 7, { pattern: COLOR }).toLowerCase() };
}

/** An email address without the spaces around it, '' when there is none, or null when it is not an address. */
export function readEmail(value) {
  if (value === undefined) return '';
  if (typeof value !== 'string') return null;
  const email = value.trim();
  return email === '' || (email.length <= LIMITS.email && EMAIL.test(email) && !CONTROL.test(email)) ? email : null;
}

/**
 * A valid person, or BackupError('invalid'). The email address is optional: files made before it existed have none,
 * and a person without one is stored without the field.
 */
export function readPerson(value, path) {
  const o = object(value, path);
  const person = { id: string(o, 'id', path, 64, { pattern: ID }), name: string(o, 'name', path, LIMITS.name, { required: true }) };
  const email = readEmail(o.email);
  if (email === null) fail(`${path}.email`);
  return email ? { ...person, email } : person;
}

/** A valid activity whose category and person are among the given ids, or BackupError('invalid'). */
export function readActivity(value, path, categoryIds, personIds) {
  const o = object(value, path);
  const activity = {
    id: string(o, 'id', path, 64, { pattern: ID }),
    title: string(o, 'title', path, LIMITS.title, { required: true }),
    description: string(o, 'description', path, LIMITS.description),
    categoryId: string(o, 'categoryId', path, 64, { pattern: ID }),
    personId: string(o, 'personId', path, 64),
    date: date(o, 'date', path),
    recurrence: oneOf(o, 'recurrence', path, RECURRENCES),
    until: date(o, 'until', path, true),
    deadline: bool(o, 'deadline', path),
    done: {},
    createdAt: timestamp(o, 'createdAt', path),
    updatedAt: timestamp(o, 'updatedAt', path),
  };
  if (!categoryIds.has(activity.categoryId)) fail(`${path}.categoryId`);
  if (activity.personId && !personIds.has(activity.personId)) fail(`${path}.personId`);
  if (activity.until && activity.until < activity.date) fail(`${path}.until`);
  const done = object(o.done, `${path}.done`);
  const entries = Object.entries(done);
  if (entries.length > LIMITS.doneEntries) fail(`${path}.done`);
  for (const [day, at] of entries) {
    if (!isIsoDate(day) || typeof at !== 'string' || Number.isNaN(Date.parse(at))) fail(`${path}.done`);
    activity.done[day] = at;
  }
  return activity;
}

/** A valid user template whose items' categories are among the given ids, or BackupError('invalid'). */
export function readTemplate(value, path, categoryIds) {
  const o = object(value, path);
  const template = {
    id: string(o, 'id', path, 64, { pattern: ID }),
    builtIn: false,
    name: string(o, 'name', path, LIMITS.name, { required: true }),
    description: string(o, 'description', path, LIMITS.description),
    items: array(o, 'items', path, LIMITS.templateItems).map((item, i) => {
      const at = `${path}.items[${i}]`;
      const it = object(item, at);
      const month = int(it, 'month', at, 1, 12);
      const result = {
        title: string(it, 'title', at, LIMITS.title, { required: true }),
        description: string(it, 'description', at, LIMITS.description),
        categoryId: string(it, 'categoryId', at, 64, { pattern: ID }),
        month,
        day: int(it, 'day', at, 1, 31),
        recurrence: oneOf(it, 'recurrence', at, RECURRENCES),
        deadline: bool(it, 'deadline', at),
      };
      if (!categoryIds.has(result.categoryId)) fail(`${at}.categoryId`);
      return result;
    }),
  };
  if (template.id.startsWith('builtin-')) fail(`${path}.id`);
  return template;
}

function httpLink(o, key, path) {
  const v = string(o, key, path, 2000);
  if (v === '') return v;
  let url;
  try {
    url = new URL(v);
  } catch {
    fail(`${path}.${key}`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') fail(`${path}.${key}`);
  return v;
}

/**
 * A valid link of an occurrence sent as a task to another app of JSP-IT Business Suite (server mode), whose activity
 * is among the given ids, or BackupError('invalid'). `url` is '' or an http(s) address; `doneAt` is null unless the
 * task is done.
 */
export function readSuiteTask(value, path, activityIds) {
  const o = object(value, path);
  const task = {
    activityId: string(o, 'activityId', path, 64, { pattern: ID }),
    date: date(o, 'date', path),
    app: string(o, 'app', path, 40, { pattern: APP_ID }),
    appName: string(o, 'appName', path, 100, { required: true }),
    taskId: string(o, 'taskId', path, 200, { required: true }),
    title: string(o, 'title', path, 300),
    url: httpLink(o, 'url', path),
    sentAt: timestamp(o, 'sentAt', path),
    status: oneOf(o, 'status', path, TASK_STATUSES),
    doneAt: o.doneAt === null || o.doneAt === undefined ? null : timestamp(o, 'doneAt', path),
  };
  if (!activityIds.has(task.activityId)) fail(`${path}.activityId`);
  if (task.status !== 'done') task.doneAt = null;
  return task;
}

/** The task links of a backup (none in a backup from before them, or from local mode), validated. */
function readSuiteTasks(json, activityIds) {
  if (json.suiteTasks === undefined) return [];
  const list = array(json, 'suiteTasks', '', LIMITS.suiteTasks).map((t, i) => readSuiteTask(t, `suiteTasks[${i}]`, activityIds));
  if (new Set(list.map((t) => `${t.activityId} ${t.date} ${t.app}`)).size !== list.length) fail('suiteTasks');
  return list;
}

/** Valid personal settings (language, theme, upcoming days), or BackupError('invalid'). */
export function readSettings(value, path) {
  const s = object(value, path);
  return { language: oneOf(s, 'language', path, LANGUAGES), theme: oneOf(s, 'theme', path, THEMES), upcomingDays: int(s, 'upcomingDays', path, 1, 365) };
}

/** Validates the text of a backup file and returns its data. Throws BackupError. */
export function parseBackup(text) {
  if (text.length > LIMITS.backupBytes) throw new BackupError('tooLarge');
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new BackupError('notJson');
  }
  if (typeof json !== 'object' || json === null || json.format !== BACKUP_FORMAT) throw new BackupError('notBackup');
  if (!Number.isInteger(json.version) || json.version < 1) throw new BackupError('notBackup');
  if (json.version > BACKUP_VERSION) throw new BackupError('newerVersion');

  const settings = readSettings(json.settings, 'settings');
  return { settings, ...readPlan(json) };
}

/**
 * The shared plan of a parsed backup (categories, people, activities and own templates, and in server mode the
 * occurrences sent as tasks to other apps), validated as in parseBackup. A backup always has a category; the plan of
 * a server nobody has opened yet (`requireCategory: false`) may have none. Throws BackupError.
 */
export function readPlan(json, { requireCategory = true } = {}) {
  const categories = array(json, 'categories', '', LIMITS.categories).map((c, i) => readCategory(c, `categories[${i}]`));
  if (requireCategory && categories.length === 0) fail('categories');
  const persons = array(json, 'persons', '', LIMITS.persons).map((p, i) => readPerson(p, `persons[${i}]`));
  unique(categories, 'categories');
  unique(persons, 'persons');
  const categoryIds = new Set(categories.map((c) => c.id));
  const personIds = new Set(persons.map((p) => p.id));
  const activities = array(json, 'activities', '', LIMITS.activities).map((a, i) => readActivity(a, `activities[${i}]`, categoryIds, personIds));
  const templates = array(json, 'templates', '', LIMITS.templates).map((t, i) => readTemplate(t, `templates[${i}]`, categoryIds));
  unique(activities, 'activities');
  unique(templates, 'templates');
  const suiteTasks = readSuiteTasks(json, new Set(activities.map((a) => a.id)));
  return { categories, persons, activities, templates, suiteTasks };
}
