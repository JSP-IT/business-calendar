// Local mode is a guarantee: nothing leaves the browser. This goes through the main work on the production build, served
// by a plain static web server, and records every request (integration contract of JSP-IT Business Suite, "Local mode").
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { serveStatic, watchRequests } from './static-site.js';

let site;

test.beforeAll(async () => {
  site = await serveStatic(resolve('dist'));
});
test.afterAll(() => site.close());

/** What a file that the person saves from the page contains. */
async function saved(page, save) {
  const downloading = page.waitForEvent('download');
  await save();
  const download = await downloading;
  return { name: download.suggestedFilename(), content: readFileSync(await download.path()) };
}

/** Fails when the page can connect to another origin: its own policy (the meta element) must refuse it. */
async function expectPolicy(page) {
  const violated = await page.evaluate(
    () =>
      new Promise((done) => {
        document.addEventListener('securitypolicyviolation', (e) => done(e.effectiveDirective), { once: true });
        fetch('https://other.example.test/').catch(() => undefined);
      }),
  );
  expect(violated).toBe('connect-src');
}

/** What the page's server saw in the whole test: only files, and the mode check. */
function expectOnlyFiles(requests) {
  expect(requests).toContain('GET /');
  expect(requests).toContain('GET /api/config');
  expect(requests.filter((r) => !r.startsWith('GET ') || (r.includes('/api/') && r !== 'GET /api/config'))).toEqual([]);
}

test('local mode sends nothing anywhere: sample data, activities, exports, backups, settings and both languages', async ({ context }) => {
  const forbidden = await watchRequests(context, site.origin);
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  const nav = page.getByRole('navigation', { name: 'Main' });

  await page.goto(`${site.origin}/`);
  await nav.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Load sample data' }).click();
  await expect(page.locator('.wheel svg')).toBeVisible();

  // Add an activity and change it.
  await page.getByRole('button', { name: 'New activity' }).click();
  await page.getByLabel('Title').fill('Board meeting');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('.upcoming').getByRole('button', { name: /Board meeting/ }).first().click();
  await page.getByLabel('Title').fill('Annual board meeting');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.upcoming')).toContainText('Annual board meeting');
  for (const view of ['year', 'quarter', 'month', 'wheel']) await page.locator(`#view-${view}`).click();

  // Files out: PDF, iCalendar and a backup.
  const pdf = await saved(page, () => page.getByRole('button', { name: 'PDF' }).click());
  expect(pdf.name).toMatch(/\.pdf$/);
  expect(pdf.content.subarray(0, 5).toString()).toBe('%PDF-');
  const ics = await saved(page, () => page.getByRole('button', { name: 'iCalendar' }).click());
  expect(ics.content.toString()).toContain('SUMMARY:Annual board meeting');
  await nav.getByRole('link', { name: 'Templates' }).click();
  await nav.getByRole('link', { name: 'Settings' }).click();
  const backup = await saved(page, () => page.getByRole('button', { name: 'Export backup' }).click());
  expect(backup.content.toString()).toContain('Annual board meeting');

  // Settings, a file in, and Finnish.
  await page.getByLabel('Theme').selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.locator('input[type=file]').setInputFiles(resolve('samples', 'backup-en.json'));
  await page.getByRole('dialog').getByRole('button', { name: 'Replace' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByLabel('Language').selectOption('fi');
  await expect(page.getByRole('heading', { level: 1, name: 'Asetukset' })).toBeVisible();

  // Everything is still there after a reload: it was kept in the browser.
  await expect(page.locator('.save-status')).toHaveText('Tallennettu tälle laitteelle');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Asetukset' })).toBeVisible();

  expect(errors).toEqual([]);
  expect(forbidden).toEqual([]);
  expectOnlyFiles(site.requests);
  await expectPolicy(page);
});
