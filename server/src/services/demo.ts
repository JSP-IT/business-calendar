// Demo data for JSP-IT Business Suite (POST and DELETE /api/suite/demo): the annual plan of a small Finnish company,
// "Esimerkki Oy" / "Example Ltd", with dates relative to today. Every record is saved through RecordStore.put, so it
// is validated like any other change, and marked as demo data, so removing the demo touches nothing else.
import { addDays, daysInMonth, parts, toIso } from '../../../src/domain/dates.js';
import { DEFAULT_CATEGORIES, defaultCategory, newId } from '../../../src/domain/defaults.js';
import { occurrences } from '../../../src/domain/recurrence.js';
import type { Lang } from '../auth/sso-messages.ts';
import { transaction, type Db } from '../db/database.ts';
import { instantInZone, startOfDayInZone } from './dates.ts';
import type { Activity, Person, RecordStore } from './records.ts';

type CategoryId = 'finance' | 'hr' | 'marketing' | 'sales' | 'maintenance' | 'quality' | 'development';
type Text = { fi: string; en: string };

/** When occurrences were marked done. */
type Done =
  /** Nothing is done. */
  | 'open'
  /** Every occurrence before today, in the afternoon of its day. */
  | 'history'
  /** The occurrence on `date` was done `minutesAgo` minutes ago, but not before today started. */
  | { today: number }
  /** The occurrence was done `daysLater` days after its date (a one-off activity in the past). */
  | { daysLater: number };

interface DemoActivity {
  title: Text;
  description?: Text;
  category: CategoryId;
  /** 0: the person who added the demo; 1–4: the invented people; null: nobody. */
  person: number | null;
  /** Monthly: the date of one occurrence. Yearly: month and day. One-off: the date. */
  when: { day: number } | { monthly: number } | { yearly: [number, number] };
  deadline?: boolean;
  done: Done;
}

/** The people of the suite's example company, in the order of `person`: the same names as in the other apps. */
const PEOPLE = ['Maija Virtanen', 'Juha Nieminen', 'Laura Hämäläinen', 'Timo Korhonen'];

/**
 * The activities, relative to today: some overdue, two due today (one of them done this morning), several in the
 * next week and month, some later, and done occurrences in the past. Titles follow the built-in annual plan.
 */
const ACTIVITIES: DemoActivity[] = [
  // The person who added the demo.
  { title: { fi: 'Arvonlisäveroilmoitus ja maksu', en: 'VAT return and payment' }, category: 'finance', person: 0, when: { monthly: 0 }, deadline: true, done: 'history' },
  {
    title: { fi: 'Avainasiakastapaaminen', en: 'Key account meeting' },
    description: { fi: 'Ensi vuoden sopimus ja hinnat.', en: 'Next year’s contract and prices.' },
    category: 'sales',
    person: 0,
    when: { day: 0 },
    done: { today: 75 },
  },
  { title: { fi: 'Kuitit ja laskut tilitoimistolle', en: 'Receipts and invoices to the accounting firm' }, category: 'finance', person: 0, when: { day: -2 }, deadline: true, done: { today: 180 } },
  { title: { fi: 'Johdon katselmus', en: 'Management review' }, category: 'quality', person: 0, when: { day: -6 }, done: { daysLater: 1 } },
  { title: { fi: 'Strategiapäivä', en: 'Strategy day' }, category: 'development', person: 0, when: { day: 25 }, done: 'open' },
  { title: { fi: 'Varsinainen yhtiökokous', en: 'Annual general meeting' }, category: 'finance', person: 0, when: { yearly: [6, 30] }, deadline: true, done: 'history' },
  { title: { fi: 'Seuraavan vuoden vuosisuunnittelu', en: 'Planning for next year' }, category: 'development', person: 0, when: { yearly: [11, 2] }, done: 'history' },
  // Maija Virtanen: financial administration.
  { title: { fi: 'Edellisen kuukauden kirjanpidon täsmäytys', en: 'Reconcile last month’s bookkeeping' }, category: 'finance', person: 1, when: { monthly: 4 }, done: 'history' },
  {
    title: { fi: 'Vakuutusten uusiminen', en: 'Insurance renewal' },
    description: { fi: 'Vertaa vähintään kahta tarjousta.', en: 'Compare at least two offers.' },
    category: 'finance',
    person: 1,
    when: { day: -3 },
    deadline: true,
    done: 'open',
  },
  { title: { fi: 'Tilinpäätös ja veroilmoitus', en: 'Annual accounts and tax return' }, category: 'finance', person: 1, when: { yearly: [4, 30] }, deadline: true, done: 'history' },
  // Juha Nieminen: marketing and sales.
  { title: { fi: 'Uutiskirje asiakkaille', en: 'Customer newsletter' }, category: 'marketing', person: 2, when: { monthly: 3 }, done: 'history' },
  { title: { fi: 'Hinnasto päivitetty seuraavalle vuodelle', en: 'Price list updated for next year' }, category: 'sales', person: 2, when: { day: 14 }, deadline: true, done: 'open' },
  { title: { fi: 'Asiakastyytyväisyyskysely', en: 'Customer satisfaction survey' }, category: 'sales', person: 2, when: { day: -20 }, done: { daysLater: 2 } },
  { title: { fi: 'Verkkosivujen ja hakukoneoptimoinnin katsaus', en: 'Website and search review' }, category: 'marketing', person: 2, when: { day: 45 }, done: 'open' },
  // Laura Hämäläinen: human resources and quality.
  { title: { fi: 'Palkanmaksu', en: 'Payroll' }, category: 'hr', person: 3, when: { monthly: 6 }, done: 'history' },
  {
    title: { fi: 'Uuden työntekijän perehdytys', en: 'Induction for a new employee' },
    description: { fi: 'Työpiste, tunnukset ja työterveyshuolto.', en: 'Workstation, accounts and occupational health care.' },
    category: 'hr',
    person: 3,
    when: { day: 0 },
    done: 'open',
  },
  { title: { fi: 'Kehityskeskustelut', en: 'Performance and development reviews' }, category: 'hr', person: 3, when: { day: 20 }, done: 'open' },
  { title: { fi: 'Sisäinen auditointi', en: 'Internal audit' }, category: 'quality', person: 3, when: { yearly: [5, 12] }, done: 'history' },
  { title: { fi: 'Pikkujoulut', en: 'Christmas party' }, category: 'hr', person: 3, when: { yearly: [12, 11] }, done: 'history' },
  // Timo Korhonen: maintenance.
  { title: { fi: 'Paloturvallisuus- ja ensiaputarkastus', en: 'Fire safety and first aid check' }, category: 'maintenance', person: 4, when: { day: -10 }, done: 'open' },
  { title: { fi: 'Varmuuskopioiden palautustesti', en: 'Backup restore test' }, category: 'maintenance', person: 4, when: { monthly: 5 }, done: 'history' },
  { title: { fi: 'Ohjelmistolisenssien uusiminen', en: 'Software licence renewals' }, category: 'maintenance', person: 4, when: { day: 9 }, deadline: true, done: 'open' },
  { title: { fi: 'Talvirenkaat', en: 'Winter tyres' }, category: 'maintenance', person: 4, when: { yearly: [10, 15] }, done: 'history' },
  // Nobody yet.
  { title: { fi: 'Toimiston muuton suunnittelu', en: 'Planning the office move' }, category: 'development', person: null, when: { day: 60 }, done: 'open' },
];

/** The start of a monthly activity a few months back, with an occurrence on `date` and the same day of the month. */
function monthlyStart(date: string): string {
  const { year, month, day } = parts(date);
  for (let back = 5; back >= 1; back--) {
    const m = month - back;
    const y = m < 1 ? year - 1 : year;
    const mm = m < 1 ? m + 12 : m;
    if (day <= daysInMonth(y, mm)!) return toIso(y, mm, day);
  }
  return date;
}

export interface DemoDay {
  /** Today in `tz`, as YYYY-MM-DD. */
  today: string;
  tz: string;
  now: Date;
}

/** The demo activities for a day, with the ids of their categories and people. */
export function demoActivities(lang: Lang, day: DemoDay, people: (string | null)[]): Activity[] {
  const { today, tz, now } = day;
  const nowMs = now.getTime();
  const iso = (ms: number) => new Date(Math.min(ms, nowMs)).toISOString();
  const year = parts(today).year;
  return ACTIVITIES.map((d) => {
    let date: string;
    let recurrence: Activity['recurrence'] = 'none';
    if ('day' in d.when) date = addDays(today, d.when.day);
    else if ('monthly' in d.when) {
      date = monthlyStart(addDays(today, d.when.monthly));
      recurrence = 'monthly';
    } else {
      const [month, dayOfMonth] = d.when.yearly;
      date = toIso(year - 1, month, Math.min(dayOfMonth, daysInMonth(year - 1, month)!));
      recurrence = 'yearly';
    }
    const done: Record<string, string> = {};
    if (d.done === 'history') {
      for (const o of occurrences({ date, recurrence }, date, addDays(today, -1))) done[o] = iso(instantInZone(o, '15:00', tz));
    } else if (typeof d.done === 'object' && 'today' in d.done) {
      done[date] = iso(Math.max(startOfDayInZone(today, tz), nowMs - d.done.today * 60_000));
    } else if (typeof d.done === 'object') {
      done[date] = iso(instantInZone(addDays(date, d.done.daysLater), '10:30', tz));
    }
    // Planned some weeks before the first occurrence, or at least before today.
    const createdAt = iso(Math.min(instantInZone(date, '09:00', tz) - 30 * 86_400_000, nowMs - 45 * 86_400_000));
    const stamps = Object.values(done).sort();
    return {
      id: newId(),
      title: d.title[lang],
      description: d.description?.[lang] ?? '',
      categoryId: d.category,
      personId: d.person === null ? '' : (people[d.person] ?? ''),
      date,
      recurrence,
      until: '',
      deadline: d.deadline ?? false,
      done,
      createdAt,
      updatedAt: stamps.length && stamps[stamps.length - 1]! > createdAt ? stamps[stamps.length - 1]! : createdAt,
    };
  });
}

/**
 * Replaces the demo data with a fresh set in one transaction and returns the number of demo records.
 *
 * - Categories: the plan's own categories with the default ids are used; a missing one is added as demo data.
 * - People: four invented people, and the person who added the demo, who is responsible for a share of the activities.
 *   A real person with their email address is used as they are; otherwise one with their name and address is added as
 *   demo data, so that these activities are their own in the suite's Today. A real person is never found by name.
 * - Activities: see ACTIVITIES.
 */
export function addDemo(db: Db, records: RecordStore, lang: Lang, day: DemoDay, user: { id: number; name: string; email: string }): number {
  return transaction(db, () => {
    records.removeDemo(user.id);
    const put = <T extends { id: string }>(kind: 'categories' | 'persons' | 'activities', data: T) => records.put(kind, data.id, data, 0, user.id, { demo: true });

    const categories = new Set(records.list<{ id: string }>('categories').map((c) => c.id));
    const used = new Set<string>(ACTIVITIES.map((a) => a.category));
    for (const { id } of DEFAULT_CATEGORIES) {
      if (used.has(id) && !categories.has(id)) put('categories', defaultCategory(id, lang)!);
    }

    const own = records.list<Person>('persons').find((p) => p.data.email?.toLowerCase() === user.email.toLowerCase());
    let callerId = own?.id;
    if (!callerId) {
      callerId = newId();
      put('persons', { id: callerId, name: user.name.trim().slice(0, 100), email: user.email });
    }
    const people: (string | null)[] = [callerId];
    for (const name of PEOPLE) {
      const id = newId();
      put('persons', { id, name });
      people.push(id);
    }

    for (const activity of demoActivities(lang, day, people)) put('activities', activity);
    return records.demoCount();
  });
}
