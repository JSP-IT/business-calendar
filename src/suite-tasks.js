// "Send as a task" (server mode with SUITE_TASK_URLS): an occurrence of an activity as a task in another app of
// JSP-IT Business Suite, such as a one-off checklist in Business Checklists or a task in an onboarding in Employee
// Onboarding. The browser only asks its own server; the server calls the other apps with the person's own sign-in and
// records the link, which the plan's data brings back with the task's status (`suiteTasks`).
//
// Text from the other apps is only ever shown as text, and only http(s) addresses are linked.

import { appName } from './domain/app-names.js';
import { isIsoDate, toIso } from './domain/dates.js';
import { language } from './i18n/index.js';
import { request } from './storage/api.js';
import { canEdit, isServer, safeUrl, session } from './session.js';

/** Statuses of a task that can still change. */
const FINAL = ['done', 'cancelled'];
/** The page asks the server about the tasks' status at most this often (the server asks each task once a minute). */
export const STATUS_INTERVAL_MS = 60_000;

/** Whether the person can send occurrences as tasks: server mode with the setting, and the right to edit the plan. */
export const tasksAvailable = () => isServer() && session.suiteTasks === true && canEdit();

const str = (v, max) => (typeof v === 'string' && v.length <= max ? v : null);
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/**
 * One link of the plan's data, checked again here; null when it is not usable. The app has its name in the page's
 * language, whatever the language was when the task was sent.
 */
export function readTask(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const activityId = str(raw.activityId, 64);
  const app = str(raw.app, 40);
  const sentAt = str(raw.sentAt, 40);
  if (!activityId || !app || !isIsoDate(raw.date) || !sentAt || !TIME.test(sentAt)) return null;
  const status = ['open', 'done', 'cancelled'].includes(raw.status) ? raw.status : '';
  const doneAt = status === 'done' ? str(raw.doneAt, 40) : null;
  return {
    activityId,
    date: raw.date,
    app,
    appName: appName(app, language.value, str(raw.appName, 100) || app),
    title: str(raw.title, 300) ?? '',
    url: safeUrl(raw.url),
    sentAt,
    sentBy: str(raw.sentBy, 200) ?? '',
    status,
    doneAt: doneAt && TIME.test(doneAt) ? doneAt : null,
  };
}

/** The links of one occurrence, by app name. */
export function tasksOf(list, activityId, date) {
  return (list ?? [])
    .map(readTask)
    .filter((t) => t && t.activityId === activityId && t.date === date)
    .sort((a, b) => a.appName.localeCompare(b.appName));
}

/** Whether any of the links has a task whose status can still change. */
export const hasOpenTasks = (list) => (list ?? []).some((t) => t && !FINAL.includes(t.status));

/** The local calendar date of a time, as YYYY-MM-DD. */
export function localDay(time) {
  const d = new Date(time);
  return Number.isNaN(d.getTime()) ? '' : toIso(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

/** The server's answer of the targets in a shape the dialog can trust. */
export function readTargets(data) {
  const sources = Array.isArray(data?.sources) ? data.sources : [];
  return {
    signIn: data?.signIn === true,
    sources: sources
      .filter((s) => s && typeof s === 'object' && ['ok', 'forbidden', 'unsupported', 'unavailable'].includes(s.state))
      .map((s) => ({
        app: str(s.app, 40),
        name: str(s.name, 100) || str(s.app, 40) || '?',
        state: s.state,
        targets: (Array.isArray(s.targets) ? s.targets : [])
          .filter((x) => x && str(x.id, 80) && str(x.title, 300))
          .map((x) => ({ id: x.id, title: x.title, detail: str(x.detail, 500) ?? '' })),
      })),
  };
}

/** Where the person can send a task: every configured app's targets. */
export async function loadTargets(lang) {
  return readTargets(await request('GET', '/api/suite-tasks/targets', undefined, { 'Accept-Language': lang }));
}

/**
 * Sends an occurrence as a task. `{ state: 'ok', task, appName }` or `{ state }` with sign_in, forbidden, unsupported,
 * unavailable, not_found or unknown_app. Throws ApiError when the calendar's own server refuses or cannot be reached.
 */
export async function sendTask(activityId, date, app, target, lang) {
  const res = await request('POST', `/api/activities/${encodeURIComponent(activityId)}/suite-task`, { date, app, target }, { 'Accept-Language': lang });
  if (res?.state === 'ok') {
    const task = readTask(res.task);
    return task ? { state: 'ok', task, appName: task.appName } : { state: 'unavailable' };
  }
  return { state: typeof res?.state === 'string' ? res.state : 'unavailable' };
}

/**
 * Asks the server to check the status of the plan's tasks in the other apps. Returns whether something changed, so
 * that the page loads the plan again. Failures are left silent: the page shows what it knew.
 */
export async function refreshTaskStatus(lang) {
  try {
    const res = await request('POST', '/api/suite-tasks/status', {}, { 'Accept-Language': lang });
    return Number(res?.changed) > 0;
  } catch {
    return false;
  }
}
