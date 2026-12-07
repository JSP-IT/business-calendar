import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { formatDate, language, messageKeys, months, monthsShort, t, weekdaysShort } from '../src/i18n/index.js';

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

describe('translations', () => {
  afterEach(() => {
    language.value = 'en';
  });

  it('has the same keys in Finnish and English', () => {
    expect(messageKeys('fi').sort()).toEqual(messageKeys('en').sort());
  });

  it('has every key used in the source code', () => {
    const keys = new Set(messageKeys('en'));
    const used = new Set();
    for (const file of files('src').filter((f) => /\.(js|vue)$/.test(f))) {
      for (const m of readFileSync(file, 'utf8').matchAll(/\bt\('([a-zA-Z]+\.[a-zA-Z.]+)'/g)) used.add(m[1]);
    }
    const dynamic = ['view.wheel', 'view.year', 'view.quarter', 'view.month', 'save.saving', 'save.saved', 'save.error', 'theme.system', 'theme.light', 'theme.dark', 'language.fi', 'language.en', 'filter.open', 'filter.done', 'recurrence.none', 'recurrence.monthly', 'recurrence.yearly', 'activity.deleteMessage', 'activity.deleteRecurring'];
    for (const code of ['notJson', 'notBackup', 'newerVersion', 'tooLarge', 'invalid']) dynamic.push(`backup.error.${code}`);
    for (const problem of ['network', 'conflict', 'forbidden', 'invalid']) dynamic.push(`remote.${problem}`);
    for (const role of ['viewer', 'editor', 'admin']) dynamic.push(`role.${role}`);
    for (const key of [...used, ...dynamic]) expect(keys.has(key), key).toBe(true);
    expect(used.size).toBeGreaterThan(100);
  });

  it('has twelve months and seven weekdays', () => {
    for (const lang of ['fi', 'en']) {
      expect(months(lang)).toHaveLength(12);
      expect(monthsShort(lang)).toHaveLength(12);
      expect(weekdaysShort(lang)).toHaveLength(7);
    }
  });

  it('fills in parameters and formats dates', () => {
    language.value = 'fi';
    expect(t('upcoming.soon', { days: 30 })).toBe('Seuraavat 30 päivää');
    expect(formatDate('2027-03-05')).toBe('5.3.2027');
    expect(formatDate('2027-03-05', false)).toBe('5.3.');
    language.value = 'en';
    expect(formatDate('2027-03-05')).toBe('5 Mar 2027');
    expect(t('missing.key')).toBe('missing.key');
  });
});
