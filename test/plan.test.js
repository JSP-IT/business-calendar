import { describe, expect, it } from 'vitest';
import { applyTemplate, builtInTemplates, defaultCategories, initialData, newActivity, sampleData, templateFromActivities } from '../src/domain/defaults.js';
import { emptyFilter, occurrencesIn, progress, setDone, upcoming } from '../src/domain/plan.js';
import { occurrences } from '../src/domain/recurrence.js';

const activity = (values) => newActivity({ title: 'Task', categoryId: 'finance', ...values });

describe('filters and progress', () => {
  const list = [
    activity({ title: 'VAT', date: '2027-01-12', recurrence: 'monthly', personId: 'p1', deadline: true }),
    activity({ title: 'Campaign', categoryId: 'marketing', date: '2027-03-01' }),
    activity({ title: 'Review', categoryId: 'quality', date: '2027-02-10', personId: 'p2', done: { '2027-02-10': '2027-02-10T09:00:00.000Z' } }),
  ];

  it('filters by category, person and status', () => {
    const all = occurrencesIn(list, '2027-01-01', '2027-03-31', emptyFilter());
    expect(all).toHaveLength(5);
    expect(occurrencesIn(list, '2027-01-01', '2027-03-31', { ...emptyFilter(), categories: ['marketing', 'quality'] })).toHaveLength(2);
    expect(occurrencesIn(list, '2027-01-01', '2027-03-31', { ...emptyFilter(), person: 'p1' })).toHaveLength(3);
    expect(occurrencesIn(list, '2027-01-01', '2027-03-31', { ...emptyFilter(), person: '-' }).map((o) => o.activity.title)).toEqual(['Campaign']);
    expect(occurrencesIn(list, '2027-01-01', '2027-03-31', { ...emptyFilter(), status: 'done' }).map((o) => o.activity.title)).toEqual(['Review']);
    expect(occurrencesIn(list, '2027-01-01', '2027-03-31', { ...emptyFilter(), status: 'open' })).toHaveLength(4);
  });

  it('finds overdue and upcoming open occurrences', () => {
    const { overdue, soon } = upcoming(list, '2027-02-20', 21, emptyFilter());
    expect(overdue.map((o) => o.date)).toEqual(['2027-01-12', '2027-02-12']);
    expect(soon.map((o) => o.activity.title)).toEqual(['Campaign', 'VAT']);
  });

  it('counts progress', () => {
    expect(progress(list, '2027-01-01', '2027-03-31', { ...emptyFilter(), status: 'open' })).toEqual({ done: 1, total: 5 });
  });

  it('marks occurrences done and open without changing the original', () => {
    const a = list[0];
    const now = new Date('2027-01-12T12:00:00.000Z');
    const done = setDone(a, '2027-01-12', true, now);
    expect(done.done).toEqual({ '2027-01-12': '2027-01-12T12:00:00.000Z' });
    expect(a.done).toEqual({});
    expect(setDone(done, '2027-01-12', false, now).done).toEqual({});
  });
});

describe('templates and sample data', () => {
  it('has two built-in templates in both languages with valid categories', () => {
    for (const language of ['fi', 'en']) {
      const templates = builtInTemplates(language);
      expect(templates.map((t) => t.id)).toEqual(['builtin-annual', 'builtin-monthly']);
      const ids = new Set(defaultCategories(language).map((c) => c.id));
      for (const item of templates.flatMap((t) => t.items)) {
        expect(ids.has(item.categoryId)).toBe(true);
        expect(item.title).not.toBe('');
      }
    }
    expect(builtInTemplates('fi')[0].items.length).toBe(builtInTemplates('en')[0].items.length);
    expect(builtInTemplates('en')[1].items.every((i) => i.recurrence === 'monthly')).toBe(true);
  });

  it('applies a template to a year and restores deleted categories', () => {
    const categories = defaultCategories('en').filter((c) => c.id !== 'hr');
    const template = { id: 'x', name: 'T', description: '', items: [{ title: 'Payroll', description: '', categoryId: 'hr', month: 2, day: 30, recurrence: 'yearly', deadline: true }] };
    const result = applyTemplate(template, 2027, categories, 'en', () => 'p1');
    expect(result.categories.map((c) => c.id)).toContain('hr');
    expect(result.activities[0]).toMatchObject({ title: 'Payroll', date: '2027-02-28', categoryId: 'hr', personId: 'p1', deadline: true });
  });

  it('uses the first category for unknown categories in own templates', () => {
    const template = { id: 'x', name: 'T', description: '', items: [{ title: 'X', description: '', categoryId: 'gone', month: 1, day: 1, recurrence: 'none', deadline: false }] };
    expect(applyTemplate(template, 2027, defaultCategories('en'), 'en').activities[0].categoryId).toBe('finance');
  });

  it('turns activities into a template and back', () => {
    const list = [activity({ title: 'One', date: '2027-05-31', recurrence: 'monthly' })];
    const template = templateFromActivities('Mine', 'Desc', list);
    expect(template.items[0]).toEqual({ title: 'One', description: '', categoryId: 'finance', month: 5, day: 31, recurrence: 'monthly', deadline: false });
    const back = applyTemplate(template, 2028, defaultCategories('en'), 'en').activities[0];
    expect(occurrences(back, '2028-06-01', '2028-06-30')).toEqual(['2028-06-30']);
  });

  it('creates sample data for the current year with past items mostly done', () => {
    const now = new Date(2027, 5, 15, 12);
    const data = sampleData('fi', now);
    expect(data.persons).toHaveLength(4);
    expect(data.activities.every((a) => a.date.startsWith('2027-'))).toBe(true);
    expect(data.activities.every((a) => data.persons.some((p) => p.id === a.personId))).toBe(true);
    const { overdue } = upcoming(data.activities, '2027-06-15', 30, emptyFilter());
    expect(overdue).toHaveLength(2);
    expect(progress(data.activities, '2027-01-01', '2027-06-14', emptyFilter()).done).toBeGreaterThan(10);
  });

  it('starts with the default categories and settings', () => {
    const data = initialData('fi');
    expect(data.settings).toEqual({ language: 'fi', theme: 'system', upcomingDays: 30 });
    expect(data.categories[0].name).toBe('Taloushallinto');
  });
});
