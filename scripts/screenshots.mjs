// Captures the README screenshots and the sample files from a running copy of the application.
//   npm run build && npx vite preview --port 4173
//   npm install --no-save playwright-core
//   node scripts/screenshots.mjs http://localhost:4173
// Uses the locally installed Microsoft Edge (set BROWSER_CHANNEL=chrome for Google Chrome). Every run starts from an
// empty browser profile, sets the clock to 14 April 2027 and loads the sample data through the user interface.
// One run takes both languages: every English image also gets a Finnish twin with the same file name in
// docs/screenshots/fi/, showing the same sample data in Finnish. Images named -fi are Finnish only.
import { chromium } from 'playwright-core';
import { copyFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const base = process.argv[2] ?? 'http://localhost:4173';
const shots = fileURLToPath(new URL('../docs/screenshots/', import.meta.url));
const samples = fileURLToPath(new URL('../samples/', import.meta.url));
await mkdir(shots, { recursive: true });
await mkdir(samples, { recursive: true });

const NOW = new Date('2027-04-14T09:30:00');
const problems = [];
const desktop = { viewport: { width: 1440, height: 1000 } };
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const browsers = {};
const browserFor = async (locale) => (browsers[locale] ??= await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', args: [`--lang=${locale}`] }));

async function session(locale, device = desktop, colorScheme = 'light') {
  const context = await (await browserFor(locale)).newContext({ ...device, locale, colorScheme, acceptDownloads: true });
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && problems.push(`[${locale}] console ${m.type()}: ${m.text()}`));
  page.on('pageerror', (e) => problems.push(`[${locale}] page error: ${e.message}`));
  page.on('response', (r) => r.status() >= 400 && problems.push(`[${locale}] HTTP ${r.status()} ${r.url()}`));
  await page.goto(base);
  await page.waitForSelector('.app-header');
  return { context, page };
}

// Notifications would cover the screenshots. Styles are set through the DOM, because the Content-Security-Policy
// refuses inline style sheets.
const hideToasts = (page) => page.evaluate(() => document.querySelectorAll('.notices').forEach((e) => (e.style.display = 'none')));

async function save(page, name, options = {}) {
  await hideToasts(page);
  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}${name}`, fullPage: options.fullPage ?? false });
  console.log('saved', name);
}

async function loadSamples(page, settings, label) {
  await page.getByRole('link', { name: settings }).click();
  await page.getByRole('button', { name: label }).click();
  await page.waitForSelector('.wheel-marker');
  await page.waitForTimeout(500);
}

async function downloadFrom(page, click, target) {
  const [download] = await Promise.all([page.waitForEvent('download'), click()]);
  await copyFile(await download.path(), target);
  console.log('saved', target.replace(/^.*[\\/]/, ''));
}

// The English set, and its Finnish twin in docs/screenshots/fi/ with the same file names, the same sample data and
// the same steps. Only the English run writes the sample files.

const LABELS = {
  en: { locale: 'en-GB', dir: '', settings: 'Settings', load: 'Load sample data', wheel: 'Wheel', year: 'Year', month: 'Month', templates: 'Templates', vat: 'VAT return', backup: 'Export backup' },
  fi: { locale: 'fi-FI', dir: 'fi/', settings: 'Asetukset', load: 'Lataa esimerkkiaineisto', wheel: 'Vuosikello', year: 'Vuosi', month: 'Kuukausi', templates: 'Pohjat', vat: 'Arvonlisäveroilmoitus', backup: 'Vie varmuuskopio' },
};
await mkdir(`${shots}fi`, { recursive: true });

async function mainSet(language) {
  const l = LABELS[language];
  const writeSamples = language === 'en';
  const { context, page } = await session(l.locale);
  await page.waitForSelector('.empty-state');
  await loadSamples(page, l.settings, l.load);
  await save(page, `${l.dir}wheel.png`);

  await page.getByRole('tab', { name: l.year, exact: true }).click();
  await save(page, `${l.dir}year.png`);

  await page.getByRole('tab', { name: l.month, exact: true }).click();
  await save(page, `${l.dir}month.png`);

  await page.getByRole('tab', { name: l.wheel, exact: true }).click();
  await page.locator('.upcoming .occurrence-main').filter({ hasText: l.vat }).first().click();
  await page.waitForSelector('[role=dialog]');
  await save(page, `${l.dir}activity.png`);
  await page.keyboard.press('Escape');

  if (writeSamples) {
    await downloadFrom(page, () => page.getByRole('button', { name: 'PDF' }).click(), `${samples}annual-plan-en.pdf`);
    await downloadFrom(page, () => page.getByRole('button', { name: 'iCalendar' }).click(), `${samples}annual-plan-en.ics`);
  }

  await page.getByRole('link', { name: l.templates }).click();
  await page.locator('.template-card details').first().evaluate((d) => (d.open = true));
  await save(page, `${l.dir}templates.png`);

  await page.getByRole('link', { name: l.settings }).click();
  if (writeSamples) await downloadFrom(page, () => page.getByRole('button', { name: l.backup }).click(), `${samples}backup-en.json`);
  await page.evaluate(() => window.scrollTo(0, 0));
  await save(page, `${l.dir}settings.png`);
  await context.close();
}

await mainSet('en');
await mainSet('fi');

// Finnish-only images and the Finnish sample files

const fi = await session('fi-FI');
await loadSamples(fi.page, 'Asetukset', 'Lataa esimerkkiaineisto');
await save(fi.page, 'wheel-fi.png');
await downloadFrom(fi.page, () => fi.page.getByRole('button', { name: 'PDF' }).click(), `${samples}annual-plan-fi.pdf`);
await downloadFrom(fi.page, () => fi.page.getByRole('button', { name: 'iCalendar' }).click(), `${samples}annual-plan-fi.ics`);
await fi.page.getByRole('tab', { name: 'Kvartaali' }).click();
await save(fi.page, 'quarter-fi.png');
await fi.context.close();

// Dark theme and phone

for (const language of ['en', 'fi']) {
  const l = LABELS[language];
  const dark = await session(l.locale, desktop, 'dark');
  await loadSamples(dark.page, l.settings, l.load);
  await save(dark.page, `${l.dir}wheel-dark.png`);
  await dark.context.close();
}

const mobile = await session('fi-FI', phone);
await loadSamples(mobile.page, 'Asetukset', 'Lataa esimerkkiaineisto');
await save(mobile.page, 'phone-fi.png');
await mobile.context.close();

for (const b of Object.values(browsers)) await b.close();
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
