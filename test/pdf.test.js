import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { pdfText, renderPdf } from '../src/export/pdf.js';
import { defaultCategories, sampleData } from '../src/domain/defaults.js';
import { emptyFilter, occurrencesIn } from '../src/domain/plan.js';
import { en } from '../src/i18n/en.js';

const labels = {
  title: 'Annual plan',
  months: en.months.split(','),
  monthsShort: en.monthsShort.split(','),
  done: 'Done',
  progress: '{done} / {total} done',
  overdue: 'Overdue',
  deadline: 'Deadline',
  activity: 'Activity',
  empty: 'No activities.',
  page: 'Page {page} / {pages}',
};

function input(occurrences, extra = {}) {
  return { year: 2027, occurrences, categories: defaultCategories('en'), personName: () => 'Aino Virtanen', labels, language: 'en', filterText: '', today: '2027-06-15', ...extra };
}

describe('PDF export', () => {
  it('keeps text the standard fonts can show', () => {
    expect(pdfText('Työterveys – €100')).toBe('Työterveys – €100');
    expect(pdfText('Łódź')).toBe('?ód?');
    expect(pdfText(`a${String.fromCharCode(0x2212)}b`)).toBe('a-b');
    expect(pdfText('line\nbreak')).toBe('line break');
  });

  it('draws the wheel page and the list pages', async () => {
    const data = sampleData('fi', new Date(2027, 5, 15));
    const occurrences = occurrencesIn(data.activities, '2027-01-01', '2027-12-31', emptyFilter());
    const bytes = await renderPdf(input(occurrences, { language: 'fi', filterText: 'Suodatus: Myynti' }), { date: new Date('2027-06-15T12:00:00Z') });
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(3);
    const [first, second] = pdf.getPages();
    expect(first.getWidth()).toBeGreaterThan(first.getHeight());
    expect(second.getHeight()).toBeGreaterThan(second.getWidth());
    expect(pdf.getTitle()).toBe('Annual plan 2027');
    expect(pdf.getCreationDate()?.toISOString()).toBe('2027-06-15T12:00:00.000Z');
    expect(pdf.getCreator()).toBe('Vuosikello');
  });

  it('writes an empty plan', async () => {
    const pdf = await PDFDocument.load(await renderPdf(input([])));
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getCreator()).toBe('Business Calendar');
  });
});
