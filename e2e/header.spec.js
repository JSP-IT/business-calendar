// The header in server mode, where it is fullest: the link to the suite, the menu, the bell and the signed-in person. The
// browser answers the server's API itself, so this needs no single sign-on provider.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { serveStatic } from './static-site.js';

const SUITE = 'https://suite.example.com';
const { categories, persons, activities, templates } = JSON.parse(readFileSync(new URL('../samples/backup-en.json', import.meta.url), 'utf8'));
const KINDS = { categories, persons, activities, templates };
const PLAN = { ...KINDS, versions: Object.fromEntries(Object.entries(KINDS).map(([kind, list]) => [kind, Object.fromEntries(list.map((r) => [r.id, 1]))])), suiteTasks: [] };
const user = { name: 'Suite Admin', email: 'admin@example.com', role: 'admin' };

let site;

test.beforeAll(async () => {
  site = await serveStatic(resolve('dist'));
});
test.afterAll(() => site.close());

/** The app as an administrator of a full plan sees it, with 120 unread notifications. */
async function open(context) {
  const answers = {
    '/api/config': { mode: 'server', providerName: 'Example SSO', suiteUrl: SUITE },
    '/api/auth/status': { user, sso: { providerName: 'Example SSO' }, suiteUrl: SUITE, suiteBar: true, ssoAuto: true, signedOut: false },
    '/api/data': PLAN,
    '/api/suite-bar': { unread: 120, unreadText: '120 unread', complete: true, panelUrl: `${SUITE}/notifications`, messages: [] },
  };
  await context.route('**/api/**', (route) => {
    const body = answers[new URL(route.request().url()).pathname];
    return body ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }) : route.fulfill({ status: 404 });
  });
  const page = await context.newPage();
  await page.goto(`${site.origin}/`);
  return page;
}

/**
 * What is wrong with the header at the page's width: a part that is cut or outside the screen, two parts on top of each
 * other, more rows than two and the thin one of the link to the suite, or a page that scrolls sideways.
 */
const headerProblems = (page) =>
  page.evaluate(() => {
    const problems = [];
    const shown = (e) => e.checkVisibility() && e.getBoundingClientRect().width > 2;
    const name = (e) => `"${(e.textContent || e.getAttribute('aria-label') || e.className).trim()}"`;
    const items = [...document.querySelectorAll('header a, header button, header select, header .save-status, header .account-name, header .suite-bell-badge')].filter(shown);
    items.forEach((item, i) => {
      const a = item.getBoundingClientRect();
      if (a.left < 0 || a.right > innerWidth + 1) problems.push(`${name(item)} is outside the screen`);
      if (item.scrollWidth > item.clientWidth + 6 && !item.matches('.suite-bell')) problems.push(`${name(item)} is cut`);
      for (const other of items.slice(i + 1)) {
        if (item.contains(other)) continue;
        const b = other.getBoundingClientRect();
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) problems.push(`${name(item)} is on top of ${name(other)}`);
      }
    });
    const height = document.querySelector('header').getBoundingClientRect().height;
    if (height > 110) problems.push(`the header is ${height} px high`);
    if (document.documentElement.scrollWidth > innerWidth) problems.push(`the page is ${document.documentElement.scrollWidth} px wide`);
    return problems;
  });

const WIDTHS = [320, 360, 390, 480, 560, 640, 700, 768, 820, 900, 1024, 1100, 1200, 1280, 1366, 1500, 1680, 1920];

for (const [locale, name] of [['fi-FI', 'Vuosikello'], ['en-GB', 'Business Calendar']]) {
  test(`the header fits at every width for an administrator, the link to the suite first (${locale})`, async ({ browser }) => {
    const context = await browser.newContext({ locale, serviceWorkers: 'block' });
    const page = await open(context);
    await expect(page.locator('.suite-bell-badge')).toHaveText('99+');
    const problems = {};
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      const found = await headerProblems(page);
      if (found.length) problems[width] = found;
      // Visible at every width without opening a menu, before the app's name.
      const link = page.getByRole('link', { name: 'Business Suite', exact: true });
      await expect(link).toBeVisible();
      const [suite, brand] = [await link.boundingBox(), await page.getByRole('link', { name, exact: true }).boundingBox()];
      // On the same row, or on a thin row of its own above it.
      expect(suite.x + suite.width < brand.x || suite.y + suite.height <= brand.y, `${width} px`).toBe(true);
      expect(suite.height, `${width} px`).toBeGreaterThanOrEqual(24);
      await expect(link).toHaveText('Business Suite');
      if (process.env.HEADER_PICTURES) await page.screenshot({ path: `${process.env.HEADER_PICTURES}/${locale}-${width}.png`, clip: { x: 0, y: 0, width, height: 200 } });
    }
    expect(problems).toEqual({});
    await context.close();
  });
}

for (const locale of ['fi-FI', 'en-GB']) {
  test(`no page is wider than the screen (${locale})`, async ({ browser }) => {
    const context = await browser.newContext({ locale, serviceWorkers: 'block' });
    const page = await open(context);
    const tooWide = [];
    for (const path of ['/', '/templates', '/settings']) {
      await page.goto(`${site.origin}/#${path}`);
      await expect(page.locator(`header nav a[href="#${path}"]`)).toHaveAttribute('aria-current', 'page');
      for (const width of [320, 390, 768]) {
        await page.setViewportSize({ width, height: 800 });
        const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
        if (pageWidth > width) tooWide.push(`${path} is ${pageWidth} px wide at ${width} px`);
      }
    }
    expect(tooWide).toEqual([]);
    await context.close();
  });
}
