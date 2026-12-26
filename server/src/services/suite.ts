// The numbers, the "Today" feed and the agenda this app gives JSP-IT Business Suite (integration contract version 1).
// Occurrences come from the app's own recurrence code (src/domain/recurrence.js, shared with the web client), so the
// dashboard counts exactly what the calendar shows. Everyone with a role in the app sees the whole plan, so the
// answers are the same for every role, with and without the agenda's `scope=all`; only `mine` depends on the person.
import { createHash } from 'node:crypto';
import { addDays } from '../../../src/domain/dates.js';
import { emptyFilter, upcoming } from '../../../src/domain/plan.js';
import { expand } from '../../../src/domain/recurrence.js';
import type { Lang } from '../auth/sso-messages.ts';
import { formatInZone, startOfDayInZone } from './dates.ts';
import type { Activity, Plan } from './records.ts';

export type Tone = 'neutral' | 'good' | 'warning' | 'danger';

export interface SummaryItem {
  id: string;
  label: string;
  value: number;
  tone: Tone;
  url: string;
}

export interface FeedItem {
  id: string;
  kind: 'agenda' | 'activity';
  time: string;
  allDay: boolean;
  end?: string;
  title: string;
  detail?: string;
  tone: Tone;
  url: string;
  /** Whether the activity is the signed-in person's own (see ownActivity). */
  mine: boolean;
}

/** The day of the feed: a calendar date and the IANA time zone that defines it. */
export interface FeedDay {
  date: string;
  tz: string;
}

/** A range of days for the agenda: from and to inclusive, in the IANA time zone that defines them. */
export interface AgendaRange {
  from: string;
  to: string;
  tz: string;
}

/** At most this many items in a feed answer. */
export const MAX_FEED_ITEMS = 50;
/** At most this many items in an agenda answer, and at most this many days in its range. */
export const MAX_AGENDA_ITEMS = 500;
export const MAX_AGENDA_DAYS = 92;
/** The summary's window of upcoming activities, in days after today. */
export const UPCOMING_DAYS = 7;

const labels = {
  en: {
    overdue: 'Overdue activities',
    due_today: 'Due today',
    upcoming: `Due in the next ${UPCOMING_DAYS} days`,
    this_year: 'Activities this year',
    deadline: 'Deadline: {title}',
    activity: 'Activity: {title}',
    done: 'Done: {title}',
    isDone: 'done',
    planned: 'planned for {date}',
  },
  fi: {
    overdue: 'Myöhässä olevat tehtävät',
    due_today: 'Erääntyy tänään',
    upcoming: `Erääntyy ${UPCOMING_DAYS} päivän sisällä`,
    this_year: 'Tehtäviä tänä vuonna',
    deadline: 'Määräpäivä: {title}',
    activity: 'Tehtävä: {title}',
    done: 'Tehty: {title}',
    isDone: 'tehty',
    planned: 'suunniteltu {date}',
  },
} satisfies Record<Lang, Record<string, string>>;

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const fill = (template: string, vars: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));

/** Plain text of at most `max` characters, cut with an ellipsis. */
export const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);

/** "15.3.2027" or "15 Mar 2027", like the web client. */
export function formatDate(iso: string, lang: Lang): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  if (lang === 'fi') return `${d}.${m}.${y}`;
  return `${d} ${MONTHS_SHORT[m - 1]} ${y}`;
}

/** The calendar date of a moment in a time zone. */
const dateInZone = (now: Date, tz: string) => formatInZone(now.getTime(), tz).slice(0, 10);

/** Warning and danger only for a value that is not zero. */
const tone = (value: number, nonZero: Tone): Tone => (value === 0 ? 'neutral' : nonZero);

/** The calendar page: it shows the year, the overdue activities and the coming ones. */
const calendarUrl = (publicUrl: string) => `${publicUrl}/#/`;

/**
 * Up to four numbers: overdue activities, activities due today and in the next seven days that are not done yet,
 * and all activities of the year (every occurrence counts, as in the calendar's progress). What is open comes from the
 * calendar's own "Needs attention" list.
 */
export function suiteSummaryItems(plan: Plan, today: string, lang: Lang, publicUrl: string): SummaryItem[] {
  const l = labels[lang];
  const { activities } = plan;
  const attention = upcoming(activities, today, UPCOMING_DAYS, emptyFilter());
  const overdue = attention.overdue.length;
  const dueToday = attention.soon.filter((o) => o.date === today).length;
  const next = attention.soon.length - dueToday;
  const year = today.slice(0, 4);
  const thisYear = expand(activities, `${year}-01-01`, `${year}-12-31`).length;
  const url = calendarUrl(publicUrl);
  return [
    { id: 'overdue', label: l.overdue, value: overdue, tone: tone(overdue, 'danger'), url },
    { id: 'due_today', label: l.due_today, value: dueToday, tone: tone(dueToday, 'warning'), url },
    { id: 'due_next_7_days', label: l.upcoming, value: next, tone: 'neutral', url },
    { id: 'this_year', label: l.this_year, value: thisYear, tone: 'neutral', url },
  ];
}

/** A feed id part from a record id: record ids may have capital letters, feed ids may not, and ids are short. */
function feedId(id: string, max = 64): string {
  return id.length <= max && /^[a-z0-9_-]+$/.test(id) ? id : `x${createHash('sha256').update(id).digest('hex').slice(0, 40)}`;
}

interface Ranked {
  at: number;
  rank: number;
  title: string;
  item: FeedItem;
}

/** The category and the responsible person of an activity. */
function describer(plan: Plan): (a: Activity) => string[] {
  const category = new Map(plan.categories.map((c) => [c.id, c.name]));
  const person = new Map(plan.persons.map((p) => [p.id, p.name]));
  return (a) => [category.get(a.categoryId) ?? '', person.get(a.personId) ?? ''].filter(Boolean);
}

/**
 * Tells whether an activity is the signed-in person's own: its responsible person has the email address the person
 * signs in with, in any letter case. Never compared by name, as two people can have the same one.
 */
function ownActivity(plan: Plan, email: string): (a: Activity) => boolean {
  const own = new Set(plan.persons.filter((p) => p.email?.toLowerCase() === email.toLowerCase()).map((p) => p.id));
  return (a) => own.has(a.personId);
}

/**
 * The tone of an occurrence: done is good, open before today is overdue (danger) whether it is a deadline or not, as in
 * the calendar, and open today is a warning. A coming deadline is a warning too, any other coming activity neutral.
 */
function occurrenceTone(date: string, done: boolean, deadline: boolean, today: string): Tone {
  if (done) return 'good';
  if (date < today) return 'danger';
  return date === today || deadline ? 'warning' : 'neutral';
}

/**
 * Every occurrence between two dates (inclusive), all day at the start of its day in the zone. The detail names the
 * category and the responsible person. The feed and the agenda share these items, so an occurrence has the same id in
 * both: the activity and the date.
 */
function agendaEntries(plan: Plan, lang: Lang, publicUrl: string, range: AgendaRange, today: string, email: string): Ranked[] {
  const l = labels[lang];
  const url = calendarUrl(publicUrl);
  const who = describer(plan);
  const isOwn = ownActivity(plan, email);
  const starts = new Map<string, number>();
  const startOf = (date: string) => {
    let start = starts.get(date);
    if (start === undefined) {
      start = startOfDayInZone(date, range.tz);
      starts.set(date, start);
    }
    return start;
  };
  return expand(plan.activities, range.from, range.to).map((o) => {
    const a = o.activity as Activity;
    const start = startOf(o.date);
    const detail = [...who(a), ...(o.done ? [l.isDone] : [])].join(' · ');
    return {
      at: start,
      rank: o.done ? 2 : a.deadline ? 0 : 1,
      title: a.title,
      item: {
        // "activity:" + id + ":" + date stays within the 80 characters of a feed id.
        id: `activity:${feedId(a.id, 60)}:${o.date}`,
        kind: 'agenda',
        time: formatInZone(start, range.tz),
        allDay: true,
        title: clip(fill(a.deadline ? l.deadline : l.activity, { title: a.title }), 160),
        ...(detail ? { detail: clip(detail, 200) } : {}),
        tone: occurrenceTone(o.date, o.done, a.deadline, today),
        url,
        mine: isOwn(a),
      },
    };
  });
}

/**
 * The day in the calendar:
 *
 * - agenda: every activity that occurs on the date (see agendaEntries).
 * - activity: occurrences marked done during the day, up to now (good).
 */
export function suiteFeedItems(plan: Plan, lang: Lang, publicUrl: string, day: FeedDay, now: Date, email: string): FeedItem[] {
  const l = labels[lang];
  const url = calendarUrl(publicUrl);
  const who = describer(plan);
  const isOwn = ownActivity(plan, email);

  const start = startOfDayInZone(day.date, day.tz);
  const end = Math.min(startOfDayInZone(addDays(day.date, 1), day.tz), now.getTime() + 1);
  const ranked = agendaEntries(plan, lang, publicUrl, { from: day.date, to: day.date, tz: day.tz }, dateInZone(now, day.tz), email);

  for (const a of plan.activities) {
    for (const [date, stamp] of Object.entries(a.done)) {
      const at = Date.parse(stamp);
      if (!(at >= start && at < end)) continue;
      const detail = [...who(a), ...(date !== day.date ? [fill(l.planned, { date: formatDate(date, lang) })] : [])].join(' · ');
      ranked.push({
        at,
        rank: 3,
        title: a.title,
        item: {
          id: `done:${feedId(a.id)}:${date}`,
          kind: 'activity',
          time: formatInZone(at, day.tz),
          allDay: false,
          title: clip(fill(l.done, { title: a.title }), 160),
          ...(detail ? { detail: clip(detail, 200) } : {}),
          tone: 'good',
          url,
          mine: isOwn(a),
        },
      });
    }
  }

  return ranked
    .sort((a, b) => a.at - b.at || a.rank - b.rank || a.title.localeCompare(b.title))
    .slice(0, MAX_FEED_ITEMS)
    .map((r) => r.item);
}

/** The agenda items of every day of a range, as in the feed, sorted by time and id; at most MAX_AGENDA_ITEMS. */
export function suiteAgendaItems(plan: Plan, lang: Lang, publicUrl: string, range: AgendaRange, now: Date, email: string): FeedItem[] {
  return agendaEntries(plan, lang, publicUrl, range, dateInZone(now, range.tz), email)
    .sort((a, b) => a.at - b.at || (a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0))
    .slice(0, MAX_AGENDA_ITEMS)
    .map((r) => r.item);
}
