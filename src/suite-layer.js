// The layer of other apps' deadlines (server mode with SUITE_AGENDA_URLS): read-only items from the other apps of
// JSP-IT Business Suite, shown on top of the plan. The server asks the apps with the person's own sign-in; the
// browser only asks its own server (GET /api/suite-layer) for the range that is visible.
//
// The items are never part of the plan: they are not saved, edited, backed up or exported. The layer loads after the
// plan is drawn and never holds it up.

import { reactive } from 'vue';
import { isIsoDate } from './domain/dates.js';
import { request } from './storage/api.js';
import { safeUrl, session } from './session.js';

/** Key prefix of the person's choice in this browser; the email address of the person follows. */
export const LAYER_KEY = 'business-calendar:suite-layer:';
/** Answers are reused for this long when the person moves back and forth between views. */
const CACHE_MS = 60_000;

/** Whether this server shows the layer at all. */
export const layerAvailable = () => session.mode === 'server' && session.suiteLayer === true;

const preferenceKey = () => `${LAYER_KEY}${(session.user?.email ?? '').toLowerCase()}`;

/** Whether the person has the layer on: on unless they turned it off in this browser. */
export function layerPreference(storage = globalThis.localStorage) {
  try {
    return storage?.getItem(preferenceKey()) !== 'off';
  } catch {
    return true;
  }
}

export function setLayerPreference(on, storage = globalThis.localStorage) {
  try {
    if (on) storage?.removeItem(preferenceKey());
    else storage?.setItem(preferenceKey(), 'off');
  } catch {
    // Storage blocked: the choice lasts until the page is closed.
  }
}

/** Up to two capital letters for an app: "Business Checklists" → "BC". */
export function monogram(name) {
  const words = String(name).split(/[\s\-_.]+/).filter(Boolean);
  const letters = (words.length > 1 ? words.slice(0, 2).map((w) => w[0]) : [...(words[0] ?? '?')].slice(0, 2)).join('');
  return letters.toUpperCase();
}

const str = (v, max) => (typeof v === 'string' && v.length <= max ? v : null);
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** One item of the server's answer, checked again here; null when it is not usable. */
function readItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const app = str(raw.app, 80);
  const id = str(raw.id, 80);
  const title = str(raw.title, 160);
  const time = str(raw.time, 40);
  if (!app || !id || !title || !time || !TIME.test(time) || !isIsoDate(raw.date)) return null;
  const appName = str(raw.appName, 80) || app;
  const end = str(raw.end, 40);
  return {
    key: `${app}\n${id}`,
    app,
    appName,
    monogram: monogram(appName),
    id,
    date: raw.date,
    time,
    end: end && TIME.test(end) ? end : '',
    allDay: raw.allDay === true,
    title,
    detail: str(raw.detail, 200) ?? '',
    tone: ['neutral', 'good', 'warning', 'danger'].includes(raw.tone) ? raw.tone : 'neutral',
    url: safeUrl(raw.url),
  };
}

/** The server's answer in a shape the views can trust. */
export function readLayer(data) {
  const items = Array.isArray(data?.items) ? data.items.map(readItem).filter(Boolean) : [];
  const sources = Array.isArray(data?.sources) ? data.sources.filter((s) => s && typeof s.app === 'string') : [];
  return {
    items,
    // Apps where the person has no role, or that are too old for this, are left out without a word.
    unavailable: sources.filter((s) => s.state === 'unavailable').map((s) => (typeof s.appName === 'string' && s.appName) || s.app),
    signIn: data?.signIn === true,
  };
}

/**
 * The layer of one calendar page. `show(from, to, lang)` loads the items of the range in the background; when the
 * person moves on before the answer comes, the late answer is ignored. With the layer off it only clears the items.
 */
export function createSuiteLayer({ storage = globalThis.localStorage, now = () => Date.now() } = {}) {
  const state = reactive({
    available: layerAvailable(),
    on: layerAvailable() && layerPreference(storage),
    loading: false,
    items: [],
    unavailable: [],
    signIn: false,
    failed: false,
  });
  const cache = new Map();
  let ticket = 0;

  function apply(result) {
    state.items = result.items;
    state.unavailable = result.unavailable;
    state.signIn = result.signIn;
    state.failed = false;
  }

  async function show(from, to, lang) {
    const mine = ++ticket;
    if (!state.on) {
      apply({ items: [], unavailable: [], signIn: false });
      state.loading = false;
      return;
    }
    const key = `${from} ${to} ${lang}`;
    const hit = cache.get(key);
    if (hit && now() - hit.at < CACHE_MS) {
      apply(hit.result);
      state.loading = false;
      return;
    }
    state.loading = true;
    try {
      const data = await request('GET', `/api/suite-layer?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, undefined, { 'Accept-Language': lang });
      if (mine !== ticket) return;
      const result = readLayer(data);
      // An answer that asks to sign in again or misses an app is asked again next time.
      if (!result.signIn && result.unavailable.length === 0) cache.set(key, { at: now(), result });
      apply(result);
    } catch {
      if (mine !== ticket) return;
      apply({ items: [], unavailable: [], signIn: false });
      state.failed = true;
    } finally {
      if (mine === ticket) state.loading = false;
    }
  }

  /** Turns the layer on or off and remembers it for the person; the page then shows or hides the items. */
  function toggle(on) {
    state.on = Boolean(on) && state.available;
    setLayerPreference(state.on, storage);
  }

  return { state, show, toggle };
}

/** "10 Jun 2027", or with the time: "10 Jun 2027 10:00–11:00" (times as the server gives them, in its time zone). */
export function whenText(item, format) {
  const clock = (s) => s.slice(11, 16);
  const date = format(item.date);
  if (item.allDay) return date;
  if (!item.end) return `${date} ${clock(item.time)}`;
  const endDate = item.end.slice(0, 10);
  return endDate === item.date ? `${date} ${clock(item.time)}–${clock(item.end)}` : `${date} ${clock(item.time)} – ${format(endDate)} ${clock(item.end)}`;
}
