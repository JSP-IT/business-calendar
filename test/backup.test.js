import { describe, expect, it } from 'vitest';
import { BACKUP_FORMAT, BackupError, backupFileName, createBackup, parseBackup, readPlan } from '../src/io/backup.js';
import { initialData, newActivity, sampleData } from '../src/domain/defaults.js';

function valid() {
  const data = initialData('en');
  const sample = sampleData('en', new Date(2027, 5, 15));
  data.persons = sample.persons;
  data.activities = sample.activities;
  data.templates = [{ id: 'own-1', builtIn: false, name: 'Mine', description: '', items: [{ title: 'X', description: '', categoryId: 'finance', month: 1, day: 31, recurrence: 'monthly', deadline: false }] }];
  return createBackup(data, new Date('2027-06-15T12:00:00.000Z'));
}

function codeOf(fn) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(BackupError);
    return `${e.code}${e.path ? `:${e.path}` : ''}`;
  }
  return 'ok';
}

const mutate = (change) => {
  const b = valid();
  change(b);
  return () => parseBackup(JSON.stringify(b));
};

describe('backups', () => {
  it('round-trips the data', () => {
    const backup = valid();
    const data = parseBackup(JSON.stringify(backup));
    const { format, version, exportedAt, ...rest } = backup;
    expect(format).toBe(BACKUP_FORMAT);
    expect(version).toBe(1);
    expect(exportedAt).toBe('2027-06-15T12:00:00.000Z');
    expect(data).toEqual(rest);
    expect(backupFileName(new Date('2027-06-15T12:00:00.000Z'))).toBe('business-calendar-backup-2027-06-15.json');
  });

  it('drops unknown fields', () => {
    const b = valid();
    b.activities[0].extra = '<script>';
    b.settings.extra = 1;
    const data = parseBackup(JSON.stringify(b));
    expect(data.activities[0]).not.toHaveProperty('extra');
    expect(data.settings).not.toHaveProperty('extra');
  });

  it('reads the plan alone, which may have no category only when asked', () => {
    const backup = valid();
    const { settings, ...plan } = parseBackup(JSON.stringify(backup));
    expect(settings.language).toBe('en');
    expect(readPlan(backup)).toEqual(plan);
    const empty = { categories: [], persons: [{ id: 'p1', name: 'Aino' }], activities: [], templates: [] };
    expect(codeOf(() => readPlan(empty))).toBe('invalid:categories');
    expect(readPlan(empty, { requireCategory: false })).toEqual(empty);
    expect(codeOf(() => readPlan({ ...empty, activities: backup.activities.slice(0, 1) }, { requireCategory: false }))).toBe('invalid:activities[0].categoryId');
  });

  it('refuses files that are not backups', () => {
    expect(codeOf(() => parseBackup('not json'))).toBe('notJson');
    expect(codeOf(() => parseBackup('[]'))).toBe('notBackup');
    expect(codeOf(() => parseBackup(JSON.stringify({ format: 'other' })))).toBe('notBackup');
    expect(codeOf(mutate((b) => (b.version = 2)))).toBe('newerVersion');
    expect(codeOf(mutate((b) => (b.version = '1')))).toBe('notBackup');
    expect(codeOf(() => parseBackup(' '.repeat(21 * 1024 * 1024)))).toBe('tooLarge');
  });

  it('refuses invalid values and names where they are', () => {
    expect(codeOf(mutate((b) => (b.settings.language = 'sv')))).toBe('invalid:settings.language');
    expect(codeOf(mutate((b) => (b.settings.upcomingDays = 0)))).toBe('invalid:settings.upcomingDays');
    expect(codeOf(mutate((b) => (b.categories = [])))).toBe('invalid:categories');
    expect(codeOf(mutate((b) => (b.categories[0].color = 'red')))).toBe('invalid:categories[0].color');
    expect(codeOf(mutate((b) => (b.categories[1].id = b.categories[0].id)))).toBe('invalid:categories');
    expect(codeOf(mutate((b) => (b.persons[0].name = ' ')))).toBe('invalid:persons[0].name');
    expect(codeOf(mutate((b) => (b.activities[0].title = 'a\u0007b')))).toBe('invalid:activities[0].title');
    expect(codeOf(mutate((b) => (b.activities[0].title = 'x'.repeat(201))))).toBe('invalid:activities[0].title');
    expect(codeOf(mutate((b) => (b.activities[0].date = '2027-02-30')))).toBe('invalid:activities[0].date');
    expect(codeOf(mutate((b) => (b.activities[0].recurrence = 'weekly')))).toBe('invalid:activities[0].recurrence');
    expect(codeOf(mutate((b) => (b.activities[0].categoryId = 'nope')))).toBe('invalid:activities[0].categoryId');
    expect(codeOf(mutate((b) => (b.activities[0].personId = 'nobody')))).toBe('invalid:activities[0].personId');
    expect(codeOf(mutate((b) => Object.assign(b.activities[0], { date: '2027-05-01', until: '2027-04-01' })))).toBe('invalid:activities[0].until');
    expect(codeOf(mutate((b) => (b.activities[0].done = { tomorrow: 'x' })))).toBe('invalid:activities[0].done');
    expect(codeOf(mutate((b) => (b.activities[0].deadline = 'yes')))).toBe('invalid:activities[0].deadline');
    expect(codeOf(mutate((b) => b.activities.push({ ...b.activities[0] })))).toBe('invalid:activities');
    expect(codeOf(mutate((b) => (b.templates[0].id = 'builtin-annual')))).toBe('invalid:templates[0].id');
    expect(codeOf(mutate((b) => (b.templates[0].items[0].month = 13)))).toBe('invalid:templates[0].items[0].month');
    expect(codeOf(mutate((b) => (b.templates[0].items[0].categoryId = 'nope')))).toBe('invalid:templates[0].items[0].categoryId');
  });

  it('accepts an empty end date and unassigned activities', () => {
    const b = valid();
    b.activities = [newActivity({ title: 'One', categoryId: 'finance', date: '2027-03-03' })];
    expect(parseBackup(JSON.stringify(b)).activities[0]).toMatchObject({ until: '', personId: '' });
  });
});
