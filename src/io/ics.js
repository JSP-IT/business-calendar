// iCalendar (RFC 5545) export. Each activity becomes an all-day event; recurring activities get a recurrence rule
// that matches the application: a monthly activity on the 31st falls on the last day of shorter months, and a yearly
// one on 29 February on 28 February in other years.

import { addDays, parts } from '../domain/dates.js';

/** Escapes text values: backslash, semicolon, comma and line breaks. */
export function escapeText(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
}

/** Folds a content line to at most 75 octets, never splitting a UTF-8 character. */
export function foldLine(line) {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const out = [];
  let current = '';
  let bytes = 0;
  let limit = 75;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    if (bytes + size > limit) {
      out.push(current);
      current = '';
      bytes = 0;
      limit = 74; // continuation lines start with a space
    }
    current += ch;
    bytes += size;
  }
  out.push(current);
  return out.join('\r\n ');
}

function compactDate(iso) {
  return iso.replace(/-/g, '');
}

function stamp(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** The RRULE for an activity, or '' when it does not repeat. */
export function recurrenceRule(activity) {
  if (activity.recurrence === 'none') return '';
  const { month, day } = parts(activity.date);
  const until = activity.until ? `;UNTIL=${compactDate(activity.until)}` : '';
  if (activity.recurrence === 'monthly') {
    if (day <= 28) return `FREQ=MONTHLY;BYMONTHDAY=${day}${until}`;
    if (day === 31) return `FREQ=MONTHLY;BYMONTHDAY=-1${until}`;
    const days = Array.from({ length: day - 27 }, (_, i) => 28 + i).join(',');
    return `FREQ=MONTHLY;BYMONTHDAY=${days};BYSETPOS=-1${until}`;
  }
  if (month === 2 && day === 29) return `FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=28,29;BYSETPOS=-1${until}`;
  return `FREQ=YEARLY;BYMONTH=${month};BYMONTHDAY=${day}${until}`;
}

/**
 * Writes a calendar.
 * @param {object[]} activities
 * @param {{ name: string, categoryName: (id: string) => string, personName: (id: string) => string, labels: { responsible: string, deadline: string }, now?: Date }} options
 */
export function writeCalendar(activities, options) {
  const now = options.now ?? new Date();
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//JSP-IT//Business Calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${escapeText(options.name)}`];
  for (const a of activities) {
    const description = [a.description, a.personId ? `${options.labels.responsible}: ${options.personName(a.personId)}` : ''].filter(Boolean).join('\n');
    const rule = recurrenceRule(a);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${a.id}@business-calendar`,
      `DTSTAMP:${stamp(now)}`,
      `LAST-MODIFIED:${stamp(new Date(a.updatedAt))}`,
      `DTSTART;VALUE=DATE:${compactDate(a.date)}`,
      `DTEND;VALUE=DATE:${compactDate(addDays(a.date, 1))}`,
      `SUMMARY:${escapeText((a.deadline ? `${options.labels.deadline}: ` : '') + a.title)}`,
    );
    if (rule) lines.push(`RRULE:${rule}`);
    if (description) lines.push(`DESCRIPTION:${escapeText(description)}`);
    const category = options.categoryName(a.categoryId);
    if (category) lines.push(`CATEGORIES:${escapeText(category)}`);
    lines.push('TRANSP:TRANSPARENT', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}
