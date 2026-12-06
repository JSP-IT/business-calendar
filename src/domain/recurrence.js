// Recurring activities. An activity happens once, every month or every year from its start date, optionally until
// an end date. A monthly activity on the 31st happens on the last day of shorter months, and a yearly activity on
// 29 February happens on 28 February in other years, so no month or year is skipped.

import { daysInMonth, parts, toIso } from './dates.js';

export const RECURRENCES = ['none', 'monthly', 'yearly'];

/**
 * The dates on which an activity happens between from and to (inclusive), in order.
 * @param {{ date: string, recurrence: string, until?: string }} activity
 */
export function occurrences(activity, from, to) {
  const start = activity.date;
  const end = activity.until && activity.until < to ? activity.until : to;
  if (start > end) return [];
  if (activity.recurrence === 'none') return start >= from ? [start] : [];

  const { month: sm, day: sd } = parts(start);
  const { year: fy, month: fm } = parts(from > start ? from : start);
  const result = [];
  if (activity.recurrence === 'monthly') {
    let y = fy;
    let m = fm;
    for (;;) {
      const date = toIso(y, m, Math.min(sd, daysInMonth(y, m)));
      if (date > end) break;
      if (date >= from && date >= start) result.push(date);
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  } else if (activity.recurrence === 'yearly') {
    for (let y = fy; ; y++) {
      const date = toIso(y, sm, Math.min(sd, daysInMonth(y, sm)));
      if (date > end) break;
      if (date >= from && date >= start) result.push(date);
    }
  }
  return result;
}

/** All occurrences of many activities in a period, sorted by date and title. */
export function expand(activities, from, to) {
  const list = [];
  for (const activity of activities) {
    for (const date of occurrences(activity, from, to)) {
      list.push({ activity, date, done: Boolean(activity.done?.[date]) });
    }
  }
  return list.sort((a, b) => (a.date === b.date ? a.activity.title.localeCompare(b.activity.title) : a.date < b.date ? -1 : 1));
}
