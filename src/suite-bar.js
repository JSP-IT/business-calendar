// The suite bar of JSP-IT Business Suite (server mode with SUITE_URL): a bell with the person's unread notifications
// in the header, and the administrators' messages as banners under the header. The page asks
// its own server (GET /api/suite-bar), which asks the dashboard with the person's own sign-in; the browser never gets
// a token. On any error nothing is shown, and the link back to the dashboard stays as it is. Texts are shown as plain
// text (Vue escapes them).

import { reactive } from 'vue';
import { LANGUAGES } from './domain/defaults.js';
import { request } from './storage/api.js';
import { safeUrl, session } from './session.js';

/** The page waits at most this long for the bar. */
export const SUITE_BAR_TIMEOUT_MS = 3_000;
/** The count is asked again this often while the page is open and visible. */
export const SUITE_BAR_REFRESH_MS = 5 * 60_000;

const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Whether this server may show the bar at all: server mode with SUITE_URL and a signed-in person. */
export const suiteBarAvailable = () => session.mode === 'server' && Boolean(session.suiteUrl) && session.suiteBar === true && Boolean(session.user);

/** The bar from the server's answer, checked once more; null when it is not usable. */
export function checkSuiteBar(body) {
  if (!isRecord(body)) return null;
  const { unread, unreadText } = body;
  const panelUrl = safeUrl(body.panelUrl);
  if (typeof unread !== 'number' || !Number.isSafeInteger(unread) || unread < 0) return null;
  if (typeof unreadText !== 'string' || !panelUrl) return null;
  const messages = [];
  for (const m of Array.isArray(body.messages) ? body.messages.slice(0, 10) : []) {
    if (!isRecord(m) || typeof m.id !== 'number' || !Number.isSafeInteger(m.id) || m.id <= 0) continue;
    if (typeof m.text !== 'string' || !m.text.trim() || m.text.length > 500) continue;
    messages.push({ id: m.id, severity: m.severity === 'warning' ? 'warning' : 'info', text: m.text, link: safeUrl(m.link) });
  }
  return { unread, unreadText: unreadText.slice(0, 40), complete: body.complete !== false, panelUrl, messages, language: LANGUAGES.includes(body.language) ? body.language : null };
}

/** "3", or "99+" above 99. */
export const badgeText = (unread) => (unread > 99 ? '99+' : String(unread));

/** Asks this app's server for the bar in `lang`, waiting at most 3 seconds. Null on anything but a usable 200. */
export async function loadSuiteBar(lang) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SUITE_BAR_TIMEOUT_MS);
  try {
    const res = await fetch('/api/suite-bar', {
      headers: { Accept: 'application/json', 'Accept-Language': lang },
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (res.status !== 200) return null;
    return checkSuiteBar(await res.json());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The bar of the page: `start(lang)` asks it (after the page has appeared) and again every five minutes while the tab
 * is visible. `announcement` is the count in words when it grew while the page was open, for a polite live region.
 *
 * The suite has one language for a person. When the answer has another one than the page, `onLanguage` takes it into
 * use. `changeLanguage(lang)` is called after every change of the page's language: a person's own choice is told to the
 * suite first, and then the bar is asked again for its texts.
 */
export function createSuiteBar({ onLanguage } = {}) {
  const state = reactive({ bar: null, dismissed: [], announcement: '' });
  let timer = null;
  let lang = 'en';
  let lastUnread = null;
  let ticket = 0;
  /** The language the suite told last. Followed only when it changes, so that a choice the suite did not get stays. */
  let suiteLanguage = null;
  /** The language that `onLanguage` was given and `changeLanguage` has not seen yet. */
  let followed = null;
  /** Choices are told one after another, so that the last one stays. */
  let telling = Promise.resolve();
  let choices = 0;

  async function load(follow = true) {
    if (!suiteBarAvailable()) {
      state.bar = null;
      return;
    }
    const mine = ++ticket;
    const next = await loadSuiteBar(lang);
    if (mine !== ticket) return;
    if (next) {
      if (lastUnread !== null && next.unread > lastUnread) state.announcement = next.unreadText;
      lastUnread = next.unread;
    }
    state.bar = next;
    const told = next?.language;
    if (!told || told === suiteLanguage) return;
    suiteLanguage = told;
    if (!follow || told === lang) return;
    followed = told;
    onLanguage?.(told);
  }

  function start(language) {
    if (timer !== null) return;
    lang = language;
    void load();
    timer = setInterval(() => {
      // Not while a choice is being told: the answer could be from before it.
      if (document.visibilityState !== 'hidden' && !choices) void load();
    }, SUITE_BAR_REFRESH_MS);
  }

  async function changeLanguage(language) {
    const chosen = language !== followed;
    followed = null;
    if (timer === null || language === lang) return;
    lang = language;
    // An answer that is still on its way is in the old language, and from before the choice.
    const mine = ++ticket;
    if (chosen && suiteBarAvailable()) {
      choices++;
      telling = telling.then(() => request('PUT', '/api/suite-bar/language', { language })).catch(() => undefined);
      await telling;
      choices--;
      if (mine !== ticket) return;
    }
    // The answer to this question never changes the language again, so the page and the suite cannot take turns.
    await load(false);
  }

  function stop() {
    if (timer !== null) clearInterval(timer);
    timer = null;
    ticket++;
  }

  /** The messages still shown on this page. */
  const messages = () => (state.bar ? state.bar.messages.filter((m) => !state.dismissed.includes(m.id)) : []);

  /** Removes the banner on this page at once and tells the dashboard; a failure changes nothing here. */
  function dismiss(id) {
    state.dismissed.push(id);
    void request('POST', `/api/suite-bar/messages/${encodeURIComponent(id)}/dismiss`, undefined, { 'Accept-Language': lang }).catch(() => undefined);
  }

  return { state, start, stop, changeLanguage, messages, dismiss };
}
