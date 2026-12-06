// Captures the README screenshots and the sample files from a running copy of the application.
//   npm run build && npx vite preview --port 4173
//   npm install --no-save playwright-core
//   node scripts/screenshots.mjs http://localhost:4173
// Uses the locally installed Microsoft Edge (set BROWSER_CHANNEL=chrome for Google Chrome). Every run starts from an
// empty browser profile, sets the clock to 14 April 2027 and loads the sample data through the user interface.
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

// English

const en = await session('en-GB');
await en.page.waitForSelector('.empty-state');
await loadSamples(en.page, 'Settings', 'Load sample data');
await save(en.page, 'wheel.png');

await en.page.getByRole('tab', { name: 'Year' }).click();
await save(en.page, 'year.png');

await en.page.getByRole('tab', { name: 'Month' }).click();
await save(en.page, 'month.png');

await en.page.getByRole('tab', { name: 'Wheel' }).click();
await en.page.locator('.upcoming .occurrence-main').filter({ hasText: 'VAT return' }).first().click();
await en.page.waitForSelector('[role=dialog]');
await save(en.page, 'activity.png');
await en.page.keyboard.press('Escape');

await downloadFrom(en.page, () => en.page.getByRole('button', { name: 'PDF' }).click(), `${samples}annual-plan-en.pdf`);
await downloadFrom(en.page, () => en.page.getByRole('button', { name: 'iCalendar' }).click(), `${samples}annual-plan-en.ics`);

await en.page.getByRole('link', { name: 'Templates' }).click();
await en.page.locator('.template-card details').first().evaluate((d) => (d.open = true));
await save(en.page, 'templates.png');

await en.page.getByRole('link', { name: 'Settings' }).click();
await downloadFrom(en.page, () => en.page.getByRole('button', { name: 'Export backup' }).click(), `${samples}backup-en.json`);
await en.page.evaluate(() => window.scrollTo(0, 0));
await save(en.page, 'settings.png');
await en.context.close();

// Finnish

const fi = await session('fi-FI');
await loadSamples(fi.page, 'Asetukset', 'Lataa esimerkkiaineisto');
await save(fi.page, 'wheel-fi.png');
await downloadFrom(fi.page, () => fi.page.getByRole('button', { name: 'PDF' }).click(), `${samples}annual-plan-fi.pdf`);
await downloadFrom(fi.page, () => fi.page.getByRole('button', { name: 'iCalendar' }).click(), `${samples}annual-plan-fi.ics`);
await fi.page.getByRole('tab', { name: 'Kvartaali' }).click();
await save(fi.page, 'quarter-fi.png');
await fi.context.close();

// Dark theme and phone

const dark = await session('en-GB', desktop, 'dark');
await loadSamples(dark.page, 'Settings', 'Load sample data');
await save(dark.page, 'wheel-dark.png');
await dark.context.close();

const mobile = await session('fi-FI', phone);
await loadSamples(mobile.page, 'Asetukset', 'Lataa esimerkkiaineisto');
await save(mobile.page, 'phone-fi.png');
await mobile.context.close();

for (const b of Object.values(browsers)) await b.close();
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
