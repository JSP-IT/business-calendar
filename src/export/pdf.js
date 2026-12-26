// PDF export: the annual planning wheel on a landscape page, then the activities month by month. Made with pdf-lib
// entirely in the browser. The standard PDF fonts are used, so no fonts are embedded; they cover Western European
// letters, and other characters are replaced with "?".

import { PDFDocument, StandardFontEmbedder, StandardFonts, rgb } from 'pdf-lib';
import { appName } from '../domain/app-names.js';
import { WHEEL, angleOfDate, markerPositions, monthAngles, point, quarterAngles, ringSegment } from '../domain/wheel.js';
import { toIso, daysInMonth, parts } from '../domain/dates.js';

const A4 = { width: 595.28, height: 841.89 };

const encoding = StandardFontEmbedder.for(StandardFonts.Helvetica).encoding;

/** Text the standard fonts can show. */
export function pdfText(text) {
  let out = '';
  for (const ch of String(text).normalize('NFC').replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '')) {
    const c = { '\u2212': '-', '\u2010': '-', '\u2011': '-', '\u202f': ' ', '\u2009': ' ', '\t': ' ', '\n': ' ', '\r': ' ' }[ch] ?? ch;
    out += encoding.canEncodeUnicodeCodePoint(c.codePointAt(0)) ? c : '?';
  }
  return out;
}

function color(hex) {
  const n = parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function wrap(text, width, font, size) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= width || !line) line = candidate;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.map((l) => (font.widthOfTextAtSize(l, size) > width ? truncate(l, width, font, size) : l));
}

/** The text, shortened with "..." only when it does not fit. */
function truncate(text, width, font, size) {
  if (font.widthOfTextAtSize(text, size) <= width) return text;
  let n = text.length;
  while (n > 0 && font.widthOfTextAtSize(`${text.slice(0, n)}...`, size) > width) n--;
  return `${text.slice(0, n)}...`;
}

/**
 * @param {{ year: number, occurrences: { activity: object, date: string, done: boolean }[], categories: object[],
 *   personName: (id: string) => string, labels: object, language: string, filterText: string, today: string }} input
 */
export async function renderPdf(input, { date = new Date() } = {}) {
  const { year, occurrences, categories } = input;
  // Finnish month names are written in lower case; at the start of a heading or label they are capitalised.
  const capital = (list) => list.map((m) => m.charAt(0).toUpperCase() + m.slice(1));
  const labels = { ...input.labels, months: capital(input.labels.months), monthsShort: capital(input.labels.monthsShort) };
  const pdf = await PDFDocument.create();
  pdf.setTitle(pdfText(`${labels.title} ${year}`), { showInWindowTitleBar: true });
  pdf.setLanguage(input.language === 'fi' ? 'fi-FI' : 'en-GB');
  const creator = appName('business-calendar', input.language);
  pdf.setCreator(creator);
  pdf.setProducer(creator);
  pdf.setCreationDate(date);
  pdf.setModificationDate(date);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = color('#1f2937');
  const muted = color('#6b7280');
  const line = color('#d1d5db');

  // Page 1: the wheel and the legend.
  const page = pdf.addPage([A4.height, A4.width]);
  const scale = 520 / WHEEL.size;
  const ox = 36;
  const oy = A4.width - 38;
  const at = (x, y) => ({ x: ox + x * scale, y: oy - y * scale });
  const heading = pdfText(`${labels.title} ${year}`);
  const headingSize = Math.max(12, Math.min(22, (A4.height - 36 - 600) / (bold.widthOfTextAtSize(heading, 1) || 1)));
  page.drawText(heading, { x: 600, y: A4.width - 60, size: headingSize, font: bold, color: ink });
  if (input.filterText) page.drawText(truncate(pdfText(input.filterText), A4.height - 36 - 600, regular, 9), { x: 600, y: A4.width - 80, size: 9, font: regular, color: muted });

  for (let m = 1; m <= 12; m++) {
    const a = monthAngles(year, m);
    page.drawSvgPath(ringSegment(WHEEL.monthInner, WHEEL.monthOuter, a.start, a.end), { x: ox, y: oy, scale, color: color(m % 2 ? '#eef2f7' : '#e2e8f0'), borderColor: color('#ffffff'), borderWidth: 1.5 });
    const label = pdfText(labels.monthsShort[m - 1]);
    const c = point((WHEEL.monthInner + WHEEL.monthOuter) / 2, a.mid);
    const p = at(c.x, c.y);
    page.drawText(label, { x: p.x - bold.widthOfTextAtSize(label, 9) / 2, y: p.y - 3, size: 9, font: bold, color: ink });
  }
  for (let q = 1; q <= 4; q++) {
    const a = quarterAngles(year, q);
    page.drawSvgPath(ringSegment(WHEEL.quarterInner, WHEEL.quarterOuter, a.start, a.end), { x: ox, y: oy, scale, color: color('#24527a'), borderColor: color('#ffffff'), borderWidth: 1.5 });
    const c = point((WHEEL.quarterInner + WHEEL.quarterOuter) / 2, a.mid);
    const p = at(c.x, c.y);
    page.drawText(`Q${q}`, { x: p.x - bold.widthOfTextAtSize(`Q${q}`, 7) / 2, y: p.y - 2.5, size: 7, font: bold, color: color('#ffffff') });
  }
  const { markers, rings } = markerPositions(occurrences, categories);
  rings.forEach((ring, i) => {
    page.drawSvgPath(ringSegment(ring.inner, ring.outer, 0, 360), { x: ox, y: oy, scale, color: color(categories[i].color), opacity: 0.08, borderColor: line, borderWidth: 0.4 });
  });
  for (let m = 1; m <= 12; m++) {
    const a = monthAngles(year, m).start;
    const p1 = point(WHEEL.ringsInner, a);
    const p2 = point(WHEEL.ringsOuter, a);
    page.drawLine({ start: at(p1.x, p1.y), end: at(p2.x, p2.y), thickness: 0.4, color: line });
  }
  if (input.today.startsWith(String(year))) {
    const angle = angleOfDate(input.today);
    const p1 = point(WHEEL.ringsInner - 6, angle);
    const p2 = point(WHEEL.monthOuter + 6, angle);
    page.drawLine({ start: at(p1.x, p1.y), end: at(p2.x, p2.y), thickness: 1.2, color: color('#dc2626') });
  }
  for (const m of markers) {
    const p = at(m.x, m.y);
    const size = m.size * scale;
    if (m.activity.deadline) {
      page.drawSvgPath(`M 0 ${-size * 1.3} L ${size * 1.3} 0 L 0 ${size * 1.3} L ${-size * 1.3} 0 Z`, { x: p.x, y: p.y, color: m.done ? color('#ffffff') : color(m.color), borderColor: color(m.color), borderWidth: 1 });
    } else {
      page.drawCircle({ x: p.x, y: p.y, size, color: m.done ? color('#ffffff') : color(m.color), borderColor: color(m.color), borderWidth: 1 });
    }
  }
  const center = at(WHEEL.center, WHEEL.center);
  const yearText = String(year);
  page.drawText(yearText, { x: center.x - bold.widthOfTextAtSize(yearText, 26) / 2, y: center.y - 4, size: 26, font: bold, color: ink });
  const done = occurrences.filter((o) => o.done).length;
  const progressText = pdfText(labels.progress.replace('{done}', String(done)).replace('{total}', String(occurrences.length)));
  page.drawText(progressText, { x: center.x - regular.widthOfTextAtSize(progressText, 8) / 2, y: center.y - 18, size: 8, font: regular, color: muted });

  // Legend
  let ly = A4.width - 115;
  for (const c of categories) {
    const count = occurrences.filter((o) => o.activity.categoryId === c.id).length;
    page.drawRectangle({ x: 600, y: ly - 1, width: 10, height: 10, color: color(c.color) });
    const name = pdfText(c.name);
    page.drawText(regular.widthOfTextAtSize(name, 10) > 170 ? truncate(name, 170, regular, 10) : name, { x: 616, y: ly, size: 10, font: regular, color: ink });
    page.drawText(String(count), { x: 800 - regular.widthOfTextAtSize(String(count), 10), y: ly, size: 10, font: regular, color: muted });
    ly -= 18;
  }
  ly -= 10;
  page.drawCircle({ x: 605, y: ly + 3.5, size: 4, color: muted });
  page.drawText(pdfText(labels.activity), { x: 616, y: ly, size: 9, font: regular, color: muted });
  ly -= 15;
  page.drawSvgPath('M 0 -5 L 5 0 L 0 5 L -5 0 Z', { x: 605, y: ly + 3.5, color: muted });
  page.drawText(pdfText(labels.deadline), { x: 616, y: ly, size: 9, font: regular, color: muted });
  ly -= 15;
  page.drawCircle({ x: 605, y: ly + 3.5, size: 4, color: color('#ffffff'), borderColor: muted, borderWidth: 1 });
  page.drawText(pdfText(labels.done), { x: 616, y: ly, size: 9, font: regular, color: muted });

  // Following pages: activities month by month.
  let list = null;
  let y = 0;
  const left = 48;
  const right = A4.width - 48;
  const cols = { date: left, title: left + 46, category: left + 290, person: left + 390, status: right };
  const newPage = () => {
    list = pdf.addPage([A4.width, A4.height]);
    y = A4.height - 56;
  };
  newPage();
  list.drawText(pdfText(`${labels.title} ${year}`), { x: left, y, size: 16, font: bold, color: ink });
  y -= 26;
  for (let m = 1; m <= 12; m++) {
    const from = toIso(year, m, 1);
    const to = toIso(year, m, daysInMonth(year, m));
    const month = occurrences.filter((o) => o.date >= from && o.date <= to);
    if (month.length === 0) continue;
    if (y < 120) newPage();
    y -= 8;
    list.drawText(pdfText(labels.months[m - 1]), { x: left, y, size: 12, font: bold, color: color('#24527a') });
    y -= 6;
    list.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.8, color: color('#24527a') });
    y -= 14;
    for (const o of month) {
      const category = categories.find((c) => c.id === o.activity.categoryId);
      const title = wrap(pdfText((o.activity.deadline ? `${labels.deadline}: ` : '') + o.activity.title), cols.category - cols.title - 8, o.activity.deadline ? bold : regular, 9);
      const height = title.length * 12 + 4;
      if (y - height < 56) newPage();
      const { day } = parts(o.date);
      list.drawText(input.language === 'fi' ? `${day}.${m}.` : `${day} ${input.labels.monthsShort[m - 1]}`, { x: cols.date, y, size: 9, font: regular, color: muted });
      title.forEach((t, i) => list.drawText(t, { x: cols.title, y: y - i * 12, size: 9, font: o.activity.deadline ? bold : regular, color: ink }));
      if (category) {
        list.drawRectangle({ x: cols.category, y: y - 0.5, width: 7, height: 7, color: color(category.color) });
        list.drawText(truncate(pdfText(category.name), 85, regular, 8), { x: cols.category + 11, y, size: 8, font: regular, color: ink });
      }
      const person = o.activity.personId ? pdfText(input.personName(o.activity.personId)) : '';
      if (person) list.drawText(wrap(person, 80, regular, 8)[0], { x: cols.person, y, size: 8, font: regular, color: ink });
      const status = pdfText(o.done ? labels.done : o.date < input.today ? labels.overdue : '');
      if (status) list.drawText(status, { x: cols.status - regular.widthOfTextAtSize(status, 8), y, size: 8, font: o.done ? regular : bold, color: o.done ? color('#15803d') : color('#b91c1c') });
      y -= height;
      list.drawLine({ start: { x: left, y: y + 8 }, end: { x: right, y: y + 8 }, thickness: 0.3, color: line });
    }
    y -= 6;
  }
  if (occurrences.length === 0) list.drawText(pdfText(labels.empty), { x: left, y, size: 10, font: regular, color: muted });

  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    const text = pdfText(labels.page.replace('{page}', String(i + 1)).replace('{pages}', String(pages.length)));
    const { width } = p.getSize();
    p.drawText(text, { x: width - 48 - regular.widthOfTextAtSize(text, 8), y: 24, size: 8, font: regular, color: muted });
  });
  return pdf.save();
}

