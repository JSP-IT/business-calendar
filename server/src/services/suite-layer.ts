// The layer of other apps' deadlines: the calendar asks the agenda of the other JSP-IT Business Suite apps
// (`GET /api/suite/agenda`, integration contract version 1) from its server, with the signed-in person's own access
// token, and gives the web client the merged items. Nothing of it is stored: the items are never part of the plan,
// its backups or its exports.
//
// Answers from other apps are untrusted input: their shape, types and lengths are checked, text is cleaned of control
// characters (the web client shows it escaped, as all text), and only http(s) addresses are passed on as links.
import { addDays } from '../../../src/domain/dates.js';
import { APP_ID } from '../config.ts';
import { formatInZone } from './dates.ts';

/** The JSP-IT apps by id, with their names as the layer shows them. Other apps are shown by their id. */
export const SUITE_APP_NAMES: Readonly<Record<string, string>> = {
  'business-checklists': 'Business Checklists',
  'meeting-minutes': 'Meeting Minutes',
  'office-booking': 'Office Booking',
  'contract-reminder': 'Contract Reminder',
  'document-expiry-tracker': 'Document Expiry Tracker',
  'employee-onboarding': 'Employee Onboarding',
  'quotation-calculator': 'Quotation Calculator',
  'price-list-builder': 'Price List Builder',
  'equipment-checkout': 'Equipment Checkout',
  'handover-log': 'Handover Log',
  'cashflow-planner': 'Cashflow Planner',
  'staff-manager': 'JSP-StaffManager',
  timesheet: 'JSP-Timesheet',
};

/** The host names of the suite's modules (integration contract, "Host names"), for naming an app that did not answer. */
const SUITE_HOSTS: Readonly<Record<string, string>> = {
  checklists: 'business-checklists',
  meetings: 'meeting-minutes',
  booking: 'office-booking',
  contracts: 'contract-reminder',
  documents: 'document-expiry-tracker',
  onboarding: 'employee-onboarding',
  quotes: 'quotation-calculator',
  pricelists: 'price-list-builder',
  equipment: 'equipment-checkout',
  handovers: 'handover-log',
  cashflow: 'cashflow-planner',
  staff: 'staff-manager',
  timesheet: 'timesheet',
  calendar: APP_ID,
};

export type SourceState = 'ok' | 'forbidden' | 'unsupported' | 'unavailable';
export type Tone = 'neutral' | 'good' | 'warning' | 'danger';

export interface LayerItem {
  app: string;
  appName: string;
  id: string;
  kind: 'agenda';
  /** The day of the item in the calendar's time zone. */
  date: string;
  /** RFC 3339 in the calendar's time zone. */
  time: string;
  end?: string;
  allDay: boolean;
  title: string;
  detail?: string;
  tone: Tone;
  /** The item's page in its app (http or https only), or null. */
  url: string | null;
}

export interface LayerSource {
  app: string;
  appName: string;
  state: SourceState;
}

export interface LayerAnswer {
  items: LayerItem[];
  sources: LayerSource[];
  /** True when the person has to sign in again before the other apps can be asked. */
  signIn: boolean;
}

/** The longest range of one request of the web client, in days (both ends included). */
export const MAX_LAYER_DAYS = 400;
/** The longest range of one agenda request to another app, in days (both ends included). */
export const AGENDA_PART_DAYS = 92;
/** At most this many items in one answer to the web client; the earliest are kept. */
export const MAX_LAYER_ITEMS = 5000;
/** Time allowed for each call to another app. */
export const CALL_TIMEOUT_MS = 5000;
/** At most this many bytes in an app's answer. */
const MAX_ANSWER_BYTES = 2 * 1024 * 1024;
/** At most this many items are read from one answer (the contract allows 500). */
const MAX_ANSWER_ITEMS = 1000;

const APP_ID_RE = /^[a-z0-9-]{1,40}$/;
const ITEM_ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/i;
const TONES: readonly Tone[] = ['neutral', 'good', 'warning', 'danger'];

/** The name shown for an app id. */
export function appName(app: string): string {
  return SUITE_APP_NAMES[app] ?? app;
}

/** The app an address most likely belongs to, for naming it when it did not answer: by its host name. */
export function appOfUrl(base: string): string {
  const url = new URL(base);
  const first = url.hostname.toLowerCase().split('.')[0] ?? '';
  if (first in SUITE_APP_NAMES || first === APP_ID) return first;
  return SUITE_HOSTS[first] ?? url.host;
}

/** A range split into consecutive parts of at most AGENDA_PART_DAYS days. */
export function splitRange(from: string, to: string): { from: string; to: string }[] {
  const parts: { from: string; to: string }[] = [];
  for (let start = from; start <= to; start = addDays(start, AGENDA_PART_DAYS)) {
    const end = addDays(start, AGENDA_PART_DAYS - 1);
    parts.push({ from: start, to: end < to ? end : to });
  }
  return parts;
}

/** Plain text: control characters become spaces, surrounding white space goes. Null when not a string or too long. */
export function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]+/g, ' ').trim();
  return clean.length <= max ? clean : null;
}

function instant(value: unknown): number | null {
  if (typeof value !== 'string' || value.length > 40 || !RFC3339.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/** An absolute http(s) address, or null. */
export function safeLink(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2000) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Checks an app's agenda answer for a part of the range. Returns the app's id and its valid items, the times put in
 * the calendar's time zone; null when the answer is not a contract 1 agenda at all. Items that are not valid, are not
 * agenda items or fall outside the part are left out one by one.
 */
export function readAgenda(body: unknown, part: { from: string; to: string }, tz: string): { app: string; items: LayerItem[] } | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (b.contract !== 1 || typeof b.app !== 'string' || !APP_ID_RE.test(b.app) || !Array.isArray(b.items)) return null;
  const app = b.app;
  const name = appName(app);
  const items: LayerItem[] = [];
  for (const raw of b.items.slice(0, MAX_ANSWER_ITEMS)) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    if (r.kind !== 'agenda' || typeof r.id !== 'string' || !ITEM_ID_RE.test(r.id) || typeof r.allDay !== 'boolean') continue;
    const start = instant(r.time);
    const title = text(r.title, 160);
    if (start === null || !title) continue;
    const detail = r.detail === undefined || r.detail === null ? '' : text(r.detail, 200);
    if (detail === null) continue;
    const end = r.end === undefined || r.end === null ? null : instant(r.end);
    if (end === null && r.end !== undefined && r.end !== null) continue;
    const time = formatInZone(start, tz);
    const date = time.slice(0, 10);
    if (date < part.from || date > part.to) continue;
    items.push({
      app,
      appName: name,
      id: r.id,
      kind: 'agenda',
      date,
      time,
      ...(end !== null && end >= start && !r.allDay ? { end: formatInZone(end, tz) } : {}),
      allDay: r.allDay,
      title,
      ...(detail ? { detail } : {}),
      tone: TONES.includes(r.tone as Tone) ? (r.tone as Tone) : 'neutral',
      url: safeLink(r.url),
    });
  }
  return { app, items };
}

/** Reads a response body as JSON, refusing one larger than MAX_ANSWER_BYTES. */
export async function readJson(res: Response): Promise<unknown> {
  const declared = Number(res.headers.get('content-length') ?? '0');
  if (declared > MAX_ANSWER_BYTES) throw new Error('answer too large');
  if (!res.body) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > MAX_ANSWER_BYTES) throw new Error('answer too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

type PartResult =
  | { state: 'ok'; app: string; items: LayerItem[] }
  | { state: 'signIn' | 'forbidden' | 'unsupported' | 'unavailable'; reason: string };

export interface LayerLog {
  warn(obj: object, msg: string): void;
}

export interface LayerOptions {
  /** Internal base URLs of the apps, without trailing slashes. */
  urls: string[];
  /** The calendar's time zone, which defines the days. */
  timeZone: () => string;
  timeoutMs?: number;
}

/** Calls the other apps and merges their agendas. */
export class SuiteLayer {
  readonly urls: string[];
  private readonly timeZone: () => string;
  private readonly timeoutMs: number;
  /** The app id each address answered with last time, for naming it when it does not answer. */
  private readonly known = new Map<string, string>();

  constructor(options: LayerOptions) {
    this.urls = options.urls;
    this.timeZone = options.timeZone;
    this.timeoutMs = options.timeoutMs ?? CALL_TIMEOUT_MS;
  }

  private async callPart(base: string, part: { from: string; to: string }, tz: string, token: string, lang: string): Promise<PartResult> {
    const url = `${base}/api/suite/agenda?${new URLSearchParams({ from: part.from, to: part.to, tz })}`;
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Accept-Language': lang },
        // The token is never sent anywhere else: an app that redirects counts as not reachable.
        redirect: 'error',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      return { state: 'unavailable', reason: err instanceof Error && err.name === 'TimeoutError' ? 'timeout' : 'network' };
    }
    if (res.status === 401) return { state: 'signIn', reason: '401' };
    if (res.status === 403) return { state: 'forbidden', reason: '403' };
    if (res.status === 404 || res.status === 405) return { state: 'unsupported', reason: String(res.status) };
    if (res.status !== 200) {
      void res.body?.cancel().catch(() => {});
      return { state: 'unavailable', reason: String(res.status) };
    }
    let body: unknown;
    try {
      body = await readJson(res);
    } catch {
      return { state: 'unavailable', reason: 'body' };
    }
    const agenda = readAgenda(body, part, tz);
    return agenda ? { state: 'ok', ...agenda } : { state: 'unavailable', reason: 'shape' };
  }

  /** Every app's agenda for the range (at most MAX_LAYER_DAYS days), asked in parallel with the person's token. */
  async load(token: string, lang: string, from: string, to: string, log?: LayerLog): Promise<LayerAnswer> {
    const tz = this.timeZone();
    const parts = splitRange(from, to);
    const perApp = await Promise.all(
      this.urls.map(async (base) => {
        const results = await Promise.all(parts.map((part) => this.callPart(base, part, tz, token, lang)));
        const ok = results.filter((r): r is Extract<PartResult, { state: 'ok' }> => r.state === 'ok');
        const app = ok[0]?.app ?? this.known.get(base) ?? appOfUrl(base);
        if (ok[0]) this.known.set(base, ok[0].app);
        const failed = results.filter((r) => r.state !== 'ok') as Exclude<PartResult, { state: 'ok' }>[];
        for (const f of failed) {
          if (f.state === 'unavailable' || f.state === 'signIn') log?.warn({ app, base, reason: f.reason }, 'another app did not give its agenda');
        }
        // One failing part is enough to say so; the parts that worked are still shown.
        const worst = (['signIn', 'unavailable', 'forbidden', 'unsupported'] as const).find((s) => failed.some((f) => f.state === s));
        const state: SourceState | 'signIn' = worst ?? 'ok';
        return { app, items: ok.flatMap((r) => r.items), state };
      }),
    );

    const seen = new Set<string>();
    const items: LayerItem[] = [];
    const sources: LayerSource[] = [];
    let signIn = false;
    for (const result of perApp) {
      // The calendar's own agenda is already the plan.
      if (result.app === APP_ID) continue;
      if (result.state === 'signIn') signIn = true;
      const state: SourceState = result.state === 'signIn' ? 'unavailable' : result.state;
      const existing = sources.find((s) => s.app === result.app);
      if (!existing) sources.push({ app: result.app, appName: appName(result.app), state });
      else if (existing.state !== 'ok' && state === 'ok') existing.state = 'ok';
      for (const item of result.items) {
        const key = `${item.app}\n${item.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        items.push(item);
      }
    }
    items.sort((a, b) => Date.parse(a.time) - Date.parse(b.time) || a.appName.localeCompare(b.appName) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return { items: items.slice(0, MAX_LAYER_ITEMS), sources, signIn };
  }
}
