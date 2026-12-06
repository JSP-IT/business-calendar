// Filtering, upcoming deadlines and progress.

import { addDays } from './dates.js';
import { expand } from './recurrence.js';

/**
 * @typedef {{ categories: string[], person: string, status: 'all' | 'open' | 'done' }} Filter
 * categories: ids to show (empty = all); person: '' for everyone, '-' for unassigned, or a person id.
 */
export function emptyFilter() {
  return { categories: [], person: '', status: 'all' };
}

export function matchesActivity(activity, filter) {
  if (filter.categories.length && !filter.categories.includes(activity.categoryId)) return false;
  if (filter.person === '-' && activity.personId) return false;
  if (filter.person && filter.person !== '-' && activity.personId !== filter.person) return false;
  return true;
}

/** Occurrences in a period that match the filter. */
export function occurrencesIn(activities, from, to, filter) {
  const list = expand(
    activities.filter((a) => matchesActivity(a, filter)),
    from,
    to,
  );
  if (filter.status === 'open') return list.filter((o) => !o.done);
  if (filter.status === 'done') return list.filter((o) => o.done);
  return list;
}

/**
 * What needs attention: open occurrences that are overdue (up to a year back) and those due in the next `days` days.
 */
export function upcoming(activities, today, days, filter) {
  const open = { ...filter, status: 'open' };
  const overdue = occurrencesIn(activities, addDays(today, -365), addDays(today, -1), open);
  const soon = occurrencesIn(activities, today, addDays(today, days), open);
  return { overdue, soon };
}

/** Done and total occurrences in a period. */
export function progress(activities, from, to, filter) {
  const list = occurrencesIn(activities, from, to, { ...filter, status: 'all' });
  return { done: list.filter((o) => o.done).length, total: list.length };
}

/** Marks one occurrence done or open, returning a changed copy of the activity. */
export function setDone(activity, date, done, now = new Date()) {
  const map = { ...activity.done };
  if (done) map[date] = now.toISOString();
  else delete map[date];
  return { ...activity, done: map, updatedAt: now.toISOString() };
}
