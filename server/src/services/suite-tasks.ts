// Occurrences of activities as tasks in other JSP-IT Business Suite apps (SUITE_TASK_URLS), such as Business
// Checklists and Employee Onboarding (integration contract, "Task endpoints"): where a task can go
// (GET /api/suite/tasks/targets), sending one (POST /api/suite/tasks) and how the tasks are doing
// (GET /api/suite/tasks?ids=). This server calls the apps with the signed-in person's own access token.
//
// Answers from the other apps are untrusted: their shape is checked, text is only ever shown escaped, and only
// http(s) URLs are linked.
import { createHash } from 'node:crypto';
import { appName, isKnownApp } from '../../../src/domain/app-names.js';
import { occurrences } from '../../../src/domain/recurrence.js';
import { APP_ID } from '../config.ts';
import { transaction, type Db } from '../db/database.ts';
import type { Lang } from '../auth/sso-messages.ts';
import { InvalidRecordError, RecordRuleError, type Activity, type RecordStore } from './records.ts';
import { appOfUrl, CALL_TIMEOUT_MS, readJson, safeLink } from './suite-layer.ts';
import { formatDate } from './suite.ts';
import { clientLinks, taskLinks, type TaskStatus } from './task-links.ts';

/** Ids of apps and of targets and tasks, as the contract defines them. */
const APP_ID_PATTERN = /^[a-z0-9-]{1,40}$/;
const TARGET_ID_PATTERN = /^[A-Za-z0-9_.:-]{1,80}$/;
const MAX_TARGETS = 100;
const TITLE_MAX = 160;
const DETAIL_MAX = 2000;
const SOURCE_TITLE_MAX = 200;
const SOURCE_URL_MAX = 500;
const KEY_MAX = 80;
/** At most this many task ids in one status request, as the contract allows. */
const STATUS_BATCH = 50;
/** Each task is asked about at most once in this time. */
export const STATUS_INTERVAL_MS = 60_000;
/** At most this many tasks in one status refresh; the ones asked about longest ago come first. */
export const MAX_STATUS_LINKS = 500;

/**
 * How another app answered: `ok`; `sign_in` when the person must sign in again (401); `forbidden` when the person has
 * no role there (403); `unsupported` when that app's version does not have the endpoint (404, 405); `unavailable` for
 * anything else, a network error, a timeout or an answer that is not JSON.
 */
export type CallState = 'ok' | 'sign_in' | 'forbidden' | 'unsupported' | 'unavailable';

interface CallResult {
  state: CallState;
  /** HTTP status of the answer, 0 without one. */
  status: number;
  body?: unknown;
}

export interface TaskLog {
  warn(obj: object, msg: string): void;
}

export interface TaskTarget {
  id: string;
  title: string;
  detail: string;
}

/** One configured app in the "Send as a task" dialog. `app` is null when the app did not tell its id. */
export interface TaskSource {
  app: string | null;
  name: string;
  state: Exclude<CallState, 'sign_in'>;
  targets: TaskTarget[];
}

export interface TargetsAnswer {
  /** The person must sign in again before any app can be asked. */
  signIn: boolean;
  sources: TaskSource[];
}

/** What sending an occurrence as a task gave. `not_found`: the target is gone in that app. */
export type SendState = CallState | 'not_found' | 'unknown_app';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Plain text of at most `max` characters without control characters other than tab and newline, else null. */
const plainText = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.length <= max && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(v) ? v.trim() : null;

/** The name of a configured app before (or without) its answer: the JSP-IT app its host name names, else the host. */
export const nameForUrl = (base: string, lang: Lang): string => appName(appOfUrl(base), lang);

/** Shortens text to `max` characters (code points), ending with an ellipsis when it was longer. */
export function shorten(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('').trimEnd()}…`;
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/**
 * The Idempotency-Key of sending an occurrence to an app: `business-calendar:activity:<activity id>:<date>:<app>`.
 * The contract allows 80 characters, so a long activity id (the web client makes UUIDs) is replaced by a short hash
 * of it, and the whole key by a hash when even that is too long. The same occurrence and app always give the same key.
 */
export function idempotencyKey(activityId: string, date: string, app: string): string {
  const prefix = `${APP_ID}:activity:`;
  const direct = `${prefix}${activityId}:${date}:${app}`;
  if (direct.length <= KEY_MAX) return direct;
  const short = `${prefix}x${sha256(activityId).slice(0, 15)}:${date}:${app}`;
  if (short.length <= KEY_MAX) return short;
  return `${prefix}x${sha256(`${activityId}:${date}:${app}`).slice(0, 40)}`;
}

/** The calendar's page of an occurrence: it opens the occurrence's activity. */
export function occurrenceUrl(publicUrl: string, activityId: string, date: string): string {
  const url = `${publicUrl}/#/activity/${encodeURIComponent(activityId)}/${date}`;
  return url.length <= SOURCE_URL_MAX ? url : `${publicUrl}/#/`;
}

/**
 * Reads a targets answer; null when its shape is wrong. Targets of a wrong shape are left out. A JSP-IT app is called
 * by its name in the person's language, another app by the name it gives.
 */
export function parseTargets(body: unknown, lang: Lang): { app: string; name: string; targets: TaskTarget[] } | null {
  if (!isRecord(body) || body.contract !== 1 || typeof body.app !== 'string' || !APP_ID_PATTERN.test(body.app)) return null;
  if (!Array.isArray(body.targets)) return null;
  const name = isKnownApp(body.app) ? appName(body.app, lang) : plainText(body.name, 100) || body.app;
  const targets: TaskTarget[] = [];
  const seen = new Set<string>();
  for (const t of body.targets.slice(0, MAX_TARGETS)) {
    if (!isRecord(t) || typeof t.id !== 'string' || !TARGET_ID_PATTERN.test(t.id) || seen.has(t.id)) continue;
    const title = plainText(t.title, 300);
    const detail = t.detail === undefined || t.detail === null ? '' : plainText(t.detail, 500);
    if (!title || detail === null) continue;
    seen.add(t.id);
    targets.push({ id: t.id, title, detail });
  }
  return { app: body.app, name, targets };
}

/** The created task in a task answer; null when its shape is wrong. A URL that is not http(s) is dropped. */
export function parseTask(body: unknown, app: string): { id: string; title: string; url: string } | null {
  if (!isRecord(body) || body.contract !== 1 || body.app !== app || !isRecord(body.task)) return null;
  const id = body.task.id;
  if ((typeof id !== 'string' && typeof id !== 'number') || String(id).length === 0 || String(id).length > 200) return null;
  if (/[\u0000-\u001F\u007F]/.test(String(id))) return null;
  const url = safeLink(body.task.url);
  return { id: String(id), title: plainText(body.task.title, 300) ?? '', url: url && url.length <= 2000 ? url : '' };
}

/** An RFC 3339 time with an offset. */
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/i;

/**
 * Reads a task status answer (`GET /api/suite/tasks?ids=`); null when its shape is wrong. Tasks of a wrong shape are
 * left out. `doneAt` is kept only for a done task, as an ISO time in UTC.
 */
export function parseTaskStatuses(body: unknown, app: string): Map<string, { status: TaskStatus; doneAt: string | null }> | null {
  if (!isRecord(body) || body.contract !== 1 || body.app !== app || !Array.isArray(body.tasks)) return null;
  const tasks = new Map<string, { status: TaskStatus; doneAt: string | null }>();
  for (const t of body.tasks.slice(0, STATUS_BATCH)) {
    if (!isRecord(t) || typeof t.id !== 'string' || !TARGET_ID_PATTERN.test(t.id) || tasks.has(t.id)) continue;
    if (t.status !== 'open' && t.status !== 'done' && t.status !== 'cancelled') continue;
    const doneAt = t.status === 'done' && typeof t.doneAt === 'string' && RFC3339.test(t.doneAt) && !Number.isNaN(Date.parse(t.doneAt));
    tasks.set(t.id, { status: t.status, doneAt: doneAt ? new Date(t.doneAt as string).toISOString() : null });
  }
  return tasks;
}

/** The request body of POST /api/suite/tasks for an occurrence of an activity. */
export function taskRequest(activity: Activity, date: string, assignee: string | null, lang: Lang, publicUrl: string, target: string) {
  const title = activity.title.trim();
  const short = shorten(title, TITLE_MAX);
  const detail = [short === title ? '' : title, activity.description.trim()].filter(Boolean).join('\n\n');
  return {
    target,
    title: short,
    detail: shorten(detail, DETAIL_MAX),
    due: date,
    assignee,
    source: {
      app: APP_ID,
      title: shorten(`${title} ${formatDate(date, lang)}`, SOURCE_TITLE_MAX),
      url: occurrenceUrl(publicUrl, activity.id, date),
    },
  };
}

/** The occurrence of an activity on a date; RecordRuleError('not_found') when there is no such activity or date. */
export function occurrenceOf(records: RecordStore, activityId: string, date: string): { activity: Activity; version: number } {
  const stored = records.get<Activity>('activities', activityId);
  if (!stored || occurrences(stored.data, date, date).length === 0) throw new RecordRuleError('not_found', 'No such occurrence');
  return { activity: stored.data, version: stored.version };
}

type ClientLink = ReturnType<typeof clientLinks>[number];

export class SuiteTasks {
  private readonly db: Db;
  private readonly records: RecordStore;
  private readonly urls: string[];
  private readonly publicUrl: string;
  private readonly now: () => Date;
  private readonly timeoutMs: number;
  /** Which configured URL answered as which app, and the name of an app that is not JSP-IT's, learned from the targets answers. */
  private readonly appUrls = new Map<string, string>();
  private readonly names = new Map<string, string>();

  constructor(deps: { db: Db; records: RecordStore; urls: string[]; publicUrl: string; now: () => Date; timeoutMs?: number }) {
    this.db = deps.db;
    this.records = deps.records;
    this.urls = deps.urls;
    this.publicUrl = deps.publicUrl;
    this.now = deps.now;
    this.timeoutMs = deps.timeoutMs ?? CALL_TIMEOUT_MS;
  }

  /** Calls another app's task endpoint with the person's access token. Never throws; no redirects followed. */
  private async call(
    url: string,
    opts: { method: 'GET' | 'POST'; token: string; lang: Lang; body?: unknown; headers?: Record<string, string> },
    log?: TaskLog,
  ): Promise<CallResult> {
    const headers: Record<string, string> = { Accept: 'application/json', 'Accept-Language': opts.lang, Authorization: `Bearer ${opts.token}`, ...opts.headers };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    let res: Response;
    try {
      res = await fetch(url, {
        method: opts.method,
        headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        // The token is never sent anywhere else: an app that redirects counts as not reachable.
        redirect: 'error',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      log?.warn({ url, reason: err instanceof Error && err.name === 'TimeoutError' ? 'timeout' : 'network' }, 'JSP-IT Business Suite app not reachable');
      return { state: 'unavailable', status: 0 };
    }
    const status = res.status;
    const drain = (result: CallResult): CallResult => {
      void res.body?.cancel().catch(() => {});
      return result;
    };
    if (status === 401) return drain({ state: 'sign_in', status });
    if (status === 403) return drain({ state: 'forbidden', status });
    if (status === 404 || status === 405) return drain({ state: 'unsupported', status });
    if (status !== 200 && status !== 201) {
      log?.warn({ url, status }, 'JSP-IT Business Suite app answered with an error');
      return drain({ state: 'unavailable', status });
    }
    try {
      return { state: 'ok', status, body: await readJson(res) };
    } catch {
      log?.warn({ url, status }, 'JSP-IT Business Suite app sent an answer that is not JSON');
      return { state: 'unavailable', status };
    }
  }

  /** Asks every configured app, in parallel, where the person can send a task. One app failing hides nothing else. */
  async targets(token: string, lang: Lang, log?: TaskLog): Promise<TargetsAnswer> {
    const answers = await Promise.all(
      this.urls.map(async (base): Promise<TaskSource & { signIn?: true }> => {
        const res = await this.call(`${base}/api/suite/tasks/targets`, { method: 'GET', token, lang }, log);
        const fallback = { app: null, name: nameForUrl(base, lang), targets: [] };
        if (res.state === 'sign_in') return { ...fallback, state: 'unavailable', signIn: true };
        if (res.state !== 'ok') return { ...fallback, state: res.state };
        const parsed = parseTargets(res.body, lang);
        if (!parsed) {
          log?.warn({ url: base }, 'JSP-IT Business Suite app sent targets of the wrong shape');
          return { ...fallback, state: 'unavailable' };
        }
        // The first URL that answers as an app is that app; another URL that claims to be it, or the calendar itself,
        // is left out.
        const known = this.appUrls.get(parsed.app);
        if ((known && known !== base) || parsed.app === APP_ID) {
          log?.warn({ url: base, app: parsed.app }, 'a SUITE_TASK_URLS address answers as another app');
          return { ...fallback, state: 'unsupported' };
        }
        this.appUrls.set(parsed.app, base);
        if (!isKnownApp(parsed.app)) this.names.set(parsed.app, parsed.name);
        return { ...parsed, state: 'ok' };
      }),
    );
    return {
      signIn: answers.some((a) => a.signIn),
      sources: answers.filter((a) => !a.signIn).map(({ app, name, state, targets }) => ({ app, name, state, targets })),
    };
  }

  /**
   * The email address of the activity's responsible person: the active user of the calendar with exactly that name,
   * when there is one such user. People in the plan are names, so the other app gets no assignee otherwise.
   */
  assigneeEmail(activity: Activity): string | null {
    if (!activity.personId) return null;
    const name = this.records.get<{ name: string }>('persons', activity.personId)?.data.name.trim();
    if (!name) return null;
    const users = this.db.prepare('SELECT email FROM users WHERE disabled = 0 AND name = ? COLLATE NOCASE LIMIT 2').all(name) as { email: string }[];
    return users.length === 1 ? users[0]!.email : null;
  }

  /**
   * Sends the occurrence of `activityId` on `date` as a task to the app `app`, target `target`, and records it. The
   * idempotency key makes sending again to the same app return the task created the first time.
   */
  async send(
    activityId: string,
    date: string,
    app: string,
    target: string,
    user: { id: number },
    token: string,
    lang: Lang,
    log?: TaskLog,
  ): Promise<{ state: SendState; task?: ClientLink; appName?: string }> {
    const { activity } = occurrenceOf(this.records, activityId, date);
    if (!this.appUrls.has(app)) await this.targets(token, lang, log);
    const base = this.appUrls.get(app);
    if (!base) return { state: 'unknown_app' };
    const body = taskRequest(activity, date, this.assigneeEmail(activity), lang, this.publicUrl, target);
    const res = await this.call(
      `${base}/api/suite/tasks`,
      { method: 'POST', token, lang, body, headers: { 'Idempotency-Key': idempotencyKey(activity.id, date, app) } },
      log,
    );
    // For a task, 404 means that the target is gone (the targets answer showed that the endpoint is there).
    if (res.status === 404) return { state: 'not_found' };
    if (res.state !== 'ok') return { state: res.state };
    const task = parseTask(res.body, app);
    if (!task) {
      log?.warn({ url: base }, 'JSP-IT Business Suite app sent a task answer of the wrong shape');
      return { state: 'unavailable' };
    }
    // Saved with the English name; people are shown the name in their own language.
    const name = this.names.get(app) ?? appName(app, 'en');
    const shown = appName(app, lang, name);
    // The same task again (a repeated key) keeps the time and person of the first sending; a new task there (the old
    // one was deleted) replaces the link. The activity may have been deleted meanwhile: then 404.
    transaction(this.db, () => {
      occurrenceOf(this.records, activityId, date);
      this.db
        .prepare(
          `INSERT INTO activity_tasks (activity_id, date, app, app_name, task_id, task_title, task_url, sent_at, sent_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (activity_id, date, app) DO UPDATE SET app_name = excluded.app_name, task_id = excluded.task_id,
             task_title = excluded.task_title, task_url = excluded.task_url,
             sent_at = CASE WHEN task_id = excluded.task_id THEN sent_at ELSE excluded.sent_at END,
             sent_by = CASE WHEN task_id = excluded.task_id THEN sent_by ELSE excluded.sent_by END,
             task_status = CASE WHEN task_id = excluded.task_id THEN task_status ELSE '' END,
             task_done_at = CASE WHEN task_id = excluded.task_id THEN task_done_at ELSE NULL END,
             status_checked_at = CASE WHEN task_id = excluded.task_id THEN status_checked_at ELSE NULL END,
             done_applied = CASE WHEN task_id = excluded.task_id THEN done_applied ELSE 0 END`,
        )
        .run(activityId, date, app, name, task.id, task.title || body.title, task.url, this.now().toISOString(), user.id);
    });
    const link = clientLinks(taskLinks(this.db, activityId)).find((l) => l.date === date && l.app === app)!;
    return { state: 'ok', task: { ...link, appName: shown }, appName: shown };
  }

  /** Whether any task may still change: one that is not yet done or cancelled. */
  hasOpenTasks(): boolean {
    return this.db.prepare("SELECT 1 FROM activity_tasks WHERE task_status NOT IN ('done', 'cancelled') LIMIT 1").get() !== undefined;
  }

  /**
   * Asks the apps how the tasks of the plan's occurrences are doing (`GET /api/suite/tasks?ids=`), with the person's
   * token, and records it. Only tasks that are not yet done or cancelled, whose occurrence still exists and that were
   * not asked about in the last minute are asked about (at most MAX_STATUS_LINKS), in batches of 50 per app, the apps
   * in parallel. A task that is done marks its occurrence done, once (with the time it was done there): a person who
   * opens the occurrence again keeps it open. A task the app no longer shows keeps what was known. Never throws for
   * the other apps. `changed` counts the links whose status or occurrence changed; `signIn` tells that an app did not
   * accept the token.
   */
  async refreshStatus(token: string, lang: Lang, userId: number, log?: TaskLog): Promise<{ signIn: boolean; changed: number }> {
    const now = this.now();
    const due = this.db
      .prepare(
        `SELECT t.activity_id AS activityId, t.date, t.app, t.task_id AS taskId, t.task_status AS status, t.task_done_at AS doneAt, r.data
           FROM activity_tasks t JOIN records r ON r.kind = 'activities' AND r.id = t.activity_id
          WHERE t.task_status NOT IN ('done', 'cancelled')
            AND (t.status_checked_at IS NULL OR t.status_checked_at <= ?)
          ORDER BY t.status_checked_at IS NOT NULL, t.status_checked_at, t.activity_id, t.date, t.app`,
      )
      .all(new Date(now.getTime() - STATUS_INTERVAL_MS).toISOString()) as unknown as {
      activityId: string;
      date: string;
      app: string;
      taskId: string;
      status: TaskStatus | '';
      doneAt: string | null;
      data: string;
    }[];
    const rows = due
      .filter((r) => TARGET_ID_PATTERN.test(r.taskId) && occurrences(JSON.parse(r.data) as Activity, r.date, r.date).length > 0)
      .slice(0, MAX_STATUS_LINKS);
    if (rows.length === 0) return { signIn: false, changed: 0 };
    // Whatever the answers, each task waits a minute before it is asked about again. Marked before asking, so that a
    // second page asking at the same moment does not ask about the same tasks.
    const checked = this.db.prepare('UPDATE activity_tasks SET status_checked_at = ? WHERE activity_id = ? AND date = ? AND app = ?');
    transaction(this.db, () => {
      for (const r of rows) checked.run(now.toISOString(), r.activityId, r.date, r.app);
    });
    // The apps' addresses are learned from their targets answers (as when sending).
    if (rows.some((r) => !this.appUrls.has(r.app))) await this.targets(token, lang, log);

    const byApp = new Map<string, typeof rows>();
    for (const r of rows) byApp.set(r.app, [...(byApp.get(r.app) ?? []), r]);
    const record = this.db.prepare('UPDATE activity_tasks SET task_status = ?, task_done_at = ? WHERE activity_id = ? AND date = ? AND app = ? AND task_id = ?');
    let signIn = false;
    const changed = new Set<string>();
    await Promise.all(
      [...byApp].map(async ([app, list]) => {
        const base = this.appUrls.get(app);
        if (!base) return;
        for (let i = 0; i < list.length; i += STATUS_BATCH) {
          const batch = list.slice(i, i + STATUS_BATCH);
          const ids = [...new Set(batch.map((r) => r.taskId))];
          const res = await this.call(`${base}/api/suite/tasks?${new URLSearchParams({ ids: ids.join(',') }).toString()}`, { method: 'GET', token, lang }, log);
          if (res.state === 'sign_in') signIn = true;
          if (res.state !== 'ok') continue;
          const tasks = parseTaskStatuses(res.body, app);
          if (!tasks) {
            log?.warn({ url: base }, 'JSP-IT Business Suite app sent a task status answer of the wrong shape');
            continue;
          }
          for (const r of batch) {
            const task = tasks.get(r.taskId);
            if (!task) continue;
            const key = `${r.activityId} ${r.date} ${r.app}`;
            if (task.status !== r.status || task.doneAt !== r.doneAt) {
              record.run(task.status, task.doneAt, r.activityId, r.date, app, r.taskId);
              changed.add(key);
            }
            if (task.status === 'done' && this.applyDone(r.activityId, r.date, app, task.doneAt, userId)) changed.add(key);
          }
        }
      }),
    );
    return { signIn, changed: changed.size };
  }

  /** A done task marks its occurrence done, once. Returns whether the activity changed. */
  private applyDone(activityId: string, date: string, app: string, doneAt: string | null, userId: number): boolean {
    return transaction(this.db, () => {
      const first = this.db
        .prepare('UPDATE activity_tasks SET done_applied = 1 WHERE activity_id = ? AND date = ? AND app = ? AND done_applied = 0')
        .run(activityId, date, app);
      if (first.changes === 0) return false;
      const stored = this.records.get<Activity>('activities', activityId);
      if (!stored || stored.data.done[date] || occurrences(stored.data, date, date).length === 0) return false;
      const now = this.now().toISOString();
      const at = doneAt && doneAt < now ? doneAt : now;
      try {
        this.records.put('activities', activityId, { ...stored.data, done: { ...stored.data.done, [date]: at }, updatedAt: now }, stored.version, userId);
      } catch (err) {
        // A plan at its limits (e.g. too many done dates) keeps the occurrence open; the status is still shown.
        if (err instanceof InvalidRecordError) return false;
        throw err;
      }
      return true;
    });
  }
}
