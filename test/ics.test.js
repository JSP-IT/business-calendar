import { describe, expect, it } from 'vitest';
import { escapeText, foldLine, recurrenceRule, writeCalendar } from '../src/io/ics.js';
import { newActivity } from '../src/domain/defaults.js';

const activity = (values) => newActivity({ title: 'Task', categoryId: 'finance', updatedAt: '2027-01-02T10:00:00.000Z', ...values });

describe('iCalendar export', () => {
  it('escapes text values', () => {
    expect(escapeText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
  });

  it('folds long lines at 75 octets without splitting characters', () => {
    const line = `SUMMARY:${'ä'.repeat(60)}`;
    const folded = foldLine(line);
    const parts = folded.split('\r\n');
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    expect(parts.map((p, i) => (i ? p.slice(1) : p)).join('')).toBe(line);
    expect(foldLine('SHORT')).toBe('SHORT');
  });

  it('writes recurrence rules that match the app', () => {
    expect(recurrenceRule(activity({ date: '2027-01-12' }))).toBe('');
    expect(recurrenceRule(activity({ date: '2027-01-12', recurrence: 'monthly' }))).toBe('FREQ=MONTHLY;BYMONTHDAY=12');
    expect(recurrenceRule(activity({ date: '2027-01-31', recurrence: 'monthly' }))).toBe('FREQ=MONTHLY;BYMONTHDAY=-1');
    expect(recurrenceRule(activity({ date: '2027-01-30', recurrence: 'monthly' }))).toBe('FREQ=MONTHLY;BYMONTHDAY=28,29,30;BYSETPOS=-1');
    expect(recurrenceRule(activity({ date: '2028-02-29', recurrence: 'yearly', until: '2035-12-31' }))).toBe('FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=28,29;BYSETPOS=-1;UNTIL=20351231');
    expect(recurrenceRule(activity({ date: '2027-04-30', recurrence: 'yearly' }))).toBe('FREQ=YEARLY;BYMONTH=4;BYMONTHDAY=30');
  });

  it('writes all-day events with CRLF line endings', () => {
    const a = activity({ id: 'abc', title: 'VAT return, January', date: '2027-02-12', recurrence: 'monthly', deadline: true, personId: 'p1', description: 'Online' });
    const text = writeCalendar([a], {
      name: 'Plan',
      categoryName: () => 'Finance',
      personName: () => 'Aino',
      labels: { responsible: 'Responsible', deadline: 'Deadline' },
      now: new Date('2027-01-05T08:00:00.000Z'),
    });
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(text.split('\r\n').every((l) => !l.includes('\n'))).toBe(true);
    const lines = text.split('\r\n');
    expect(lines).toContain('UID:abc@business-calendar');
    expect(lines).toContain('DTSTAMP:20270105T080000Z');
    expect(lines).toContain('DTSTART;VALUE=DATE:20270212');
    expect(lines).toContain('DTEND;VALUE=DATE:20270213');
    expect(lines).toContain('SUMMARY:Deadline: VAT return\\, January');
    expect(lines).toContain('RRULE:FREQ=MONTHLY;BYMONTHDAY=12');
    expect(lines).toContain('DESCRIPTION:Online\\nResponsible: Aino');
    expect(lines).toContain('CATEGORIES:Finance');
  });
});
