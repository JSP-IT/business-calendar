// The numbers and the "Today" feed this app gives the JSP Business Suite dashboard (integration contract version 1).
// Occurrences come from the app's own recurrence code (src/domain/recurrence.js, shared with the web client), so the
// dashboard counts exactly what the calendar shows. Everyone with a role in the app sees the whole plan, so the
// answers are the same for every role.
import { createHash } from 'node:crypto';
import { addDays } from '../../../src/domain/dates.js';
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
}

/** The day of the feed: a calendar date and the IANA time zone that defines it. */
export interface FeedDay {
  date: string;
  tz: string;
}

/** At most this many items in a feed answer. */
export const MAX_FEED_ITEMS = 50;
/** The summary's window of upcoming activities, in days after today. */
export const UPCOMING_DAYS = 7;
/** Overdue activities are counted up to a year back, like the calendar's "Needs attention" list. */
const OVERDUE_DAYS = 365;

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
    upcoming: `Erääntyy ${UPCOMING_DAYS} päivän kuluessa`,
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
function formatDate(iso: string, lang: Lang): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  if (lang === 'fi') return `${d}.${m}.${y}`;
  return `${d} ${MONTHS_SHORT[m - 1]} ${y}`;
}

/** Warning and danger only for a value that is not zero. */
const tone = (value: number, nonZero: Tone): Tone => (value === 0 ? 'neutral' : nonZero);

/** The calendar page: it shows the year, the overdue activities and the coming ones. */
const calendarUrl = (publicUrl: string) => `${publicUrl}/#/`;

/** Open (not done) occurrences between two dates. */
function open(activities: Activity[], from: string, to: string): number {
  return expand(activities, from, to).filter((o) => !o.done).length;
}

/**
 * Up to four numbers: overdue activities, activities due today and in the next seven days that are not done yet,
 * and all activities of the year (every occurrence counts, as in the calendar's progress).
 */
export function suiteSummaryItems(plan: Plan, today: string, lang: Lang, publicUrl: string): SummaryItem[] {
  const l = labels[lang];
  const { activities } = plan;
  const overdue = open(activities, addDays(today, -OVERDUE_DAYS), addDays(today, -1));
  const dueToday = open(activities, today, today);
  const upcoming = open(activities, addDays(today, 1), addDays(today, UPCOMING_DAYS));
  const year = today.slice(0, 4);
  const thisYear = expand(activities, `${year}-01-01`, `${year}-12-31`).length;
  const url = calendarUrl(publicUrl);
  return [
    { id: 'overdue', label: l.overdue, value: overdue, tone: tone(overdue, 'danger'), url },
    { id: 'due_today', label: l.due_today, value: dueToday, tone: tone(dueToday, 'warning'), url },
    { id: 'due_next_7_days', label: l.upcoming, value: upcoming, tone: 'neutral', url },
    { id: 'this_year', label: l.this_year, value: thisYear, tone: 'neutral', url },
  ];
}

/** A feed id part from a record id: record ids may have capital letters, feed ids may not. */
function feedId(id: string): string {
  return /^[a-z0-9_-]{1,64}$/.test(id) ? id : `x${createHash('sha256').update(id).digest('hex').slice(0, 40)}`;
}

/**
 * The day in the calendar:
 *
 * - agenda: every activity that occurs on the date, all day; a deadline that is not done yet is a warning, a done
 *   occurrence is good. The detail names the category and the responsible person.
 * - activity: occurrences marked done during the day, up to now (good).
 */
export function suiteFeedItems(plan: Plan, lang: Lang, publicUrl: string, day: FeedDay, now: Date): FeedItem[] {
  const l = labels[lang];
  const url = calendarUrl(publicUrl);
  const category = new Map(plan.categories.map((c) => [c.id, c.name]));
  const person = new Map(plan.persons.map((p) => [p.id, p.name]));
  const who = (a: Activity) => [category.get(a.categoryId) ?? '', person.get(a.personId) ?? ''].filter(Boolean);

  const start = startOfDayInZone(day.date, day.tz);
  const end = Math.min(startOfDayInZone(addDays(day.date, 1), day.tz), now.getTime() + 1);
  const ranked: { at: number; rank: number; title: string; item: FeedItem }[] = [];

  for (const o of expand(plan.activities, day.date, day.date)) {
    const a = o.activity as Activity;
    const detail = [...who(a), ...(o.done ? [l.isDone] : [])].join(' · ');
    ranked.push({
      at: start,
      rank: a.deadline && !o.done ? 0 : 1,
      title: a.title,
      item: {
        id: `activity:${feedId(a.id)}`,
        kind: 'agenda',
        time: formatInZone(start, day.tz),
        allDay: true,
        title: clip(fill(a.deadline ? l.deadline : l.activity, { title: a.title }), 160),
        ...(detail ? { detail: clip(detail, 200) } : {}),
        tone: o.done ? 'good' : a.deadline ? 'warning' : 'neutral',
        url,
      },
    });
  }

  for (const a of plan.activities) {
    for (const [date, stamp] of Object.entries(a.done)) {
      const at = Date.parse(stamp);
      if (!(at >= start && at < end)) continue;
      const detail = [...who(a), ...(date !== day.date ? [fill(l.planned, { date: formatDate(date, lang) })] : [])].join(' · ');
      ranked.push({
        at,
        rank: 2,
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
        },
      });
    }
  }

  return ranked
    .sort((a, b) => a.at - b.at || a.rank - b.rank || a.title.localeCompare(b.title))
    .slice(0, MAX_FEED_ITEMS)
    .map((r) => r.item);
}
