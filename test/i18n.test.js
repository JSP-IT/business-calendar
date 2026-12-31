import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { APP_NAMES, appName } from '../src/domain/app-names.js';
import { formatDate, language, messageKeys, months, monthsShort, t, weekdaysShort } from '../src/i18n/index.js';

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

/** The apps by id: the English and the Finnish name. The two languages never mix. */
const NAMES = {
  'business-checklists': ['Business Checklists', 'Tarkistuslistat'],
  'meeting-minutes': ['Meeting Minutes', 'Kokousmuistio'],
  'office-booking': ['Office Booking', 'Tilavaraus'],
  'contract-reminder': ['Contract Reminder', 'Sopimusmuistuttaja'],
  'document-expiry-tracker': ['Document Expiry Tracker', 'Asiakirjaseuranta'],
  'employee-onboarding': ['Employee Onboarding', 'Perehdytys'],
  'quotation-calculator': ['Quotation Calculator', 'Tarjouslaskuri'],
  'business-calendar': ['Business Calendar', 'Vuosikello'],
  'price-list-builder': ['Price List Builder', 'Hinnastotyökalu'],
  'equipment-checkout': ['Equipment Checkout', 'Lainausrekisteri'],
  'handover-log': ['Handover Log', 'Vuoronvaihto'],
  'cashflow-planner': ['Cashflow Planner', 'Kassavirtasuunnittelu'],
  'staff-manager': ['Staff Manager', 'Henkilöstö'],
  timesheet: ['Timesheet', 'Tuntikirjaus'],
  'expense-calculator': ['Expense Calculator', 'Kululaskuri'],
  'csv-excel-toolbox': ['CSV and Excel Toolbox', 'CSV- ja Excel-työkalut'],
  'stock-counter': ['Stock Counter', 'Inventaariolaskuri'],
  'mileage-tracker': ['Mileage Tracker', 'Ajopäiväkirja'],
  'customer-management': ['Customer Management', 'Asiakkuudenhallinta'],
  'project-management': ['Project Management', 'Projektinhallinta'],
  invoicing: ['Invoicing', 'Laskutus'],
};

describe('the names of the apps', () => {
  afterEach(() => {
    language.value = 'en';
  });

  it('are known for all 21 apps in both languages', () => {
    expect(Object.fromEntries(Object.entries(APP_NAMES).map(([id, n]) => [id, [n.en, n.fi]]))).toEqual(NAMES);
    expect(Object.keys(APP_NAMES)).toHaveLength(21);
    expect(appName('timesheet', 'fi')).toBe('Tuntikirjaus');
    expect(appName('timesheet', 'en')).toBe('Timesheet');
    expect(appName('other-app', 'fi')).toBe('other-app');
    expect(appName('other-app', 'fi', 'Other App')).toBe('Other App');
    expect(appName('constructor', 'fi')).toBe('constructor');
  });

  it('are never mixed in the texts, and neither an app nor the suite has "JSP" in front', () => {
    const found = (lang, names) => {
      language.value = lang;
      return messageKeys(lang)
        .map((key) => t(key).replace(/https?:\/\/\S+/g, ''))
        .filter((text) => names.some((name) => text.includes(name)) || /JSP-(?!IT Solutions)/.test(text));
    };
    expect(found('fi', Object.values(NAMES).map(([en]) => en))).toEqual([]);
    expect(found('en', Object.values(NAMES).map(([, fi]) => fi))).toEqual([]);
  });
});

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
