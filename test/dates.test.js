import { describe, expect, it } from 'vitest';
import { addDays, dayOfYear, daysBetween, daysInMonth, isIsoDate, quarterOf, today, weekday } from '../src/domain/dates.js';
import { expand, occurrences } from '../src/domain/recurrence.js';
import { newActivity } from '../src/domain/defaults.js';

describe('dates', () => {
  it('accepts real dates only', () => {
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('2027-02-29')).toBe(false);
    expect(isIsoDate('2100-02-29')).toBe(false);
    expect(isIsoDate('2000-02-29')).toBe(true);
    expect(isIsoDate('2027-13-01')).toBe(false);
    expect(isIsoDate('2027-1-01')).toBe(false);
    expect(isIsoDate('1899-12-31')).toBe(false);
    expect(isIsoDate('2201-01-01')).toBe(false);
    expect(isIsoDate(20270101)).toBe(false);
  });

  it('counts days across months, years and leap days', () => {
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2027, 2)).toBe(28);
    expect(addDays('2027-12-31', 1)).toBe('2028-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(daysBetween('2027-03-28', '2027-03-29')).toBe(1);
    expect(daysBetween('2027-10-30', '2027-11-01')).toBe(2);
    expect(dayOfYear('2027-01-01')).toBe(1);
    expect(dayOfYear('2028-12-31')).toBe(366);
  });

  it('gives weekdays starting from Monday and quarters', () => {
    expect(weekday('2027-03-15')).toBe(0);
    expect(weekday('2027-03-21')).toBe(6);
    expect(quarterOf(1)).toBe(1);
    expect(quarterOf(6)).toBe(2);
    expect(quarterOf(12)).toBe(4);
  });

  it('uses the local date for today', () => {
    expect(today(new Date(2027, 4, 9, 23, 59))).toBe('2027-05-09');
  });
});

describe('recurrence', () => {
  const activity = (values) => newActivity({ title: 'A', categoryId: 'finance', ...values });

  it('returns a single date for one-off activities', () => {
    const a = activity({ date: '2027-05-12' });
    expect(occurrences(a, '2027-01-01', '2027-12-31')).toEqual(['2027-05-12']);
    expect(occurrences(a, '2027-06-01', '2027-12-31')).toEqual([]);
  });

  it('repeats monthly and moves the 31st to the end of shorter months', () => {
    const a = activity({ date: '2027-01-31', recurrence: 'monthly' });
    const list = occurrences(a, '2027-01-01', '2027-06-30');
    expect(list).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31', '2027-06-30']);
    expect(occurrences(activity({ date: '2027-11-30', recurrence: 'monthly' }), '2028-02-01', '2028-02-29')).toEqual(['2028-02-29']);
  });

  it('does not repeat before the first date and stops at the end date', () => {
    const a = activity({ date: '2027-04-12', recurrence: 'monthly', until: '2027-07-12' });
    expect(occurrences(a, '2027-01-01', '2027-12-31')).toEqual(['2027-04-12', '2027-05-12', '2027-06-12', '2027-07-12']);
    expect(occurrences(a, '2027-06-01', '2027-06-30')).toEqual(['2027-06-12']);
  });

  it('repeats yearly, with 29 February on 28 February in other years', () => {
    const a = activity({ date: '2028-02-29', recurrence: 'yearly' });
    expect(occurrences(a, '2028-01-01', '2032-12-31')).toEqual(['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
    expect(occurrences(activity({ date: '2026-12-31', recurrence: 'yearly' }), '2027-01-01', '2027-12-31')).toEqual(['2027-12-31']);
  });

  it('expands activities sorted by date and title, with done state', () => {
    const a = activity({ title: 'B', date: '2027-03-05', done: { '2027-03-05': '2027-03-05T10:00:00.000Z' } });
    const b = activity({ title: 'A', date: '2027-03-05' });
    const c = activity({ title: 'C', date: '2027-01-15', recurrence: 'monthly' });
    const list = expand([a, b, c], '2027-03-01', '2027-03-31');
    expect(list.map((o) => [o.date, o.activity.title, o.done])).toEqual([
      ['2027-03-05', 'A', false],
      ['2027-03-05', 'B', true],
      ['2027-03-15', 'C', false],
    ]);
  });
});
