// Moving the plan to another JSP-IT Business Suite installation: the export document of GET /api/suite/export and its
// import with POST /api/suite/import (integration contract version 1).
//
// `data` is the backup format (src/io/backup.js) without the personal settings, and every record carries the users
// who created and last changed it (`createdBy`, `updatedBy`) as refs into `users`. The import validates it with the
// backup import's own code. Records keep their ids and their order; their versions start again at 1. The occurrences
// sent as tasks to other apps (`suiteTasks`) carry the user who sent them (`sentBy`), and their task addresses are
// rewritten with `urlRewrites`.
import { BACKUP_FORMAT, BACKUP_VERSION, BackupError, readPlan } from '../../../src/io/backup.js';
import { APP_ID, APP_VERSION } from '../config.ts';
import { transaction, type Db } from '../db/database.ts';
import { KINDS, type Activity, type Kind, type Plan, type RecordStore, type Template } from './records.ts';
import { backupLinks, replaceTaskLinks, taskLinks, type TaskLink } from './task-links.ts';

export const EXPORT_FORMAT = `${APP_ID}-suite-export`;
export const EXPORT_FORMAT_VERSION = 1;

/** A person in the export document. The email address is the identity across installations. */
export interface ExportUser {
  ref: string;
  email: string;
  name: string;
  active: boolean;
  /** Per-person settings: the calendar keeps none on the server (language, theme and upcoming days stay in the browser). */
  prefs: Record<string, never>;
}

type Ref = string | null;
type WithRefs<T> = T & { createdBy: Ref; updatedBy: Ref };

export interface ExportData {
  format: typeof BACKUP_FORMAT;
  version: number;
  categories: WithRefs<Plan['categories'][number]>[];
  persons: WithRefs<Plan['persons'][number]>[];
  activities: WithRefs<Activity>[];
  templates: WithRefs<Template>[];
  suiteTasks: (TaskLink & { sentBy: Ref })[];
}

export type Counts = Record<Kind, number>;

export interface ExportDocument {
  contract: 1;
  app: typeof APP_ID;
  format: typeof EXPORT_FORMAT;
  formatVersion: number;
  appVersion: string;
  exportedAt: string;
  users: ExportUser[];
  data: ExportData;
  counts: Counts;
}

interface RecordRow {
  kind: Kind;
  id: string;
  data: string;
  demo: number;
  created_by: number | null;
  updated_by: number | null;
}

const refOf = (id: number) => `u${id}`;

/**
 * The organisation's own plan, as it would be after DELETE /api/suite/demo (RecordStore.removeDemo), without changing
 * anything: demo records are left out, an activity of a demo person has no responsible person, and activities and
 * template items in a demo category are in the first real category. With no real category, a demo category that own
 * records use stays, as removing the demo keeps it too. In the order the records were stored.
 */
function ownRecords(db: Db): Record<Kind, { data: Record<string, unknown>; createdBy: number | null; updatedBy: number | null }[]> {
  const rows = db.prepare('SELECT kind, id, data, demo, created_by, updated_by FROM records ORDER BY rowid').all() as unknown as RecordRow[];
  const demo = (kind: Kind) => new Set(rows.filter((r) => r.kind === kind && r.demo).map((r) => r.id));
  const demoPersons = demo('persons');
  const demoCategories = demo('categories');
  const target = rows.find((r) => r.kind === 'categories' && !r.demo)?.id ?? null;
  const parsed = rows.map((r) => JSON.parse(r.data) as Record<string, unknown>);

  const used = new Set<string>();
  rows.forEach((row, i) => {
    if (row.demo) return;
    if (row.kind === 'activities') used.add((parsed[i] as unknown as Activity).categoryId);
    if (row.kind === 'templates') for (const item of (parsed[i] as unknown as Template).items) used.add(item.categoryId);
  });
  const moveCategory = (id: string) => (target !== null && demoCategories.has(id) ? target : id);

  const out = Object.fromEntries(KINDS.map((k) => [k, []])) as unknown as ReturnType<typeof ownRecords>;
  for (const [i, row] of rows.entries()) {
    // Of the demo records, only a demo category that own records use stays, when there is no real one to move them to.
    if (row.demo && (row.kind !== 'categories' || target !== null || !used.has(row.id))) continue;
    let data = parsed[i]!;
    if (row.kind === 'activities') {
      const a = data as unknown as Activity;
      data = { ...a, personId: demoPersons.has(a.personId) ? '' : a.personId, categoryId: moveCategory(a.categoryId) };
    } else if (row.kind === 'templates') {
      const t = data as unknown as Template;
      data = { ...t, items: t.items.map((item) => ({ ...item, categoryId: moveCategory(item.categoryId) })) };
    }
    out[row.kind].push({ data, createdBy: row.created_by, updatedBy: row.updated_by });
  }
  return out;
}

/** The export document: the whole own plan and every user, deterministic apart from exportedAt. */
export function exportDocument(db: Db, now: Date): ExportDocument {
  return transaction(db, () => {
    const records = ownRecords(db);
    const users = db.prepare('SELECT id, email, name, disabled FROM users ORDER BY id').all() as { id: number; email: string; name: string; disabled: number }[];
    const known = new Set(users.map((u) => u.id));
    const ref = (id: number | null): Ref => (id !== null && known.has(id) ? refOf(id) : null);
    const withRefs = (kind: Kind) => records[kind].map((r) => ({ ...r.data, createdBy: ref(r.createdBy), updatedBy: ref(r.updatedBy) }));
    // The links of the own activities: those of demo activities go with the demo.
    const own = new Set(records.activities.map((r) => r.data.id as string));
    const links = taskLinks(db).filter((l) => own.has(l.activityId));
    const sent = backupLinks(links).map((link, i) => ({ ...link, sentBy: ref(links[i]!.sentBy) }));
    const data = {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      categories: withRefs('categories'),
      persons: withRefs('persons'),
      activities: withRefs('activities'),
      templates: withRefs('templates'),
      suiteTasks: sent,
    } as ExportData;
    return {
      contract: 1,
      app: APP_ID,
      format: EXPORT_FORMAT,
      formatVersion: EXPORT_FORMAT_VERSION,
      appVersion: APP_VERSION,
      exportedAt: now.toISOString(),
      users: users.map((u) => ({ ref: refOf(u.id), email: u.email.toLowerCase(), name: u.name, active: !u.disabled, prefs: {} })),
      data,
      counts: Object.fromEntries(KINDS.map((k) => [k, records[k].length])) as Counts,
    };
  });
}

/**
 * The own records that make the calendar non-empty, per kind. Categories do not count: they are the plan's shared
 * set-up (every plan has them, and the web client adds the defaults when an editor first opens an empty plan), and an
 * import replaces them like the settings of other apps. Demo data does not count either.
 */
export function blockingCounts(db: Db): Partial<Counts> {
  const rows = db
    .prepare("SELECT kind, COUNT(*) AS n FROM records WHERE demo = 0 AND kind <> 'categories' GROUP BY kind ORDER BY kind")
    .all() as { kind: Kind; n: number }[];
  return Object.fromEntries(rows.filter((r) => r.n > 0).map((r) => [r.kind, r.n]));
}

/** The id of the export imported last, or null. */
export function importedFrom(db: Db): string | null {
  return (db.prepare('SELECT export_id FROM suite_import WHERE id = 1').get() as { export_id: string } | undefined)?.export_id ?? null;
}

/** An import refused: the status and the body of the answer. */
export class ImportError extends Error {
  readonly status: number;
  readonly body: Record<string, unknown>;

  constructor(status: number, body: Record<string, unknown>) {
    super(String(body.detail ?? body.error));
    this.status = status;
    this.body = body;
  }
}

const invalid = (detail: string) => new ImportError(400, { error: 'invalid_document', detail });
const unsupported = () => new ImportError(400, { error: 'unsupported_format' });

/** A validated import request. */
export interface ImportRequest {
  exportId: string;
  users: Omit<ExportUser, 'prefs'>[];
  plan: Plan;
  /** Per kind, in the order of `plan`: the refs of the users who created and last changed each record. */
  refs: Record<Kind, { createdBy: Ref; updatedBy: Ref }[]>;
  /** The occurrences sent as tasks to other apps, their addresses rewritten, and the refs of who sent them. */
  suiteTasks: TaskLink[];
  taskRefs: Ref[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const CONTROL = /[\u0000-\u001f\u007f]/;
const EXPORT_ID = /^[A-Za-z0-9_.:-]{1,100}$/;
const EMAIL = /^[^\s@]+@[^\s@]+$/;

type Rewrite = { from: string; to: string };

function readUrlRewrites(value: unknown): Rewrite[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 100) throw invalid('urlRewrites');
  return value.map((r, i) => {
    if (!isObject(r)) throw invalid(`urlRewrites[${i}]`);
    for (const key of ['from', 'to'] as const) {
      const v = r[key];
      if (typeof v !== 'string' || v.length > 2000 || !/^https?:\/\/\S+$/i.test(v)) throw invalid(`urlRewrites[${i}].${key}`);
    }
    return { from: r.from as string, to: r.to as string };
  });
}

/** An address with the longest matching `from` prefix replaced by its `to`; unchanged when none matches. */
export function rewriteUrl(url: string, rewrites: Rewrite[]): string {
  const hit = [...rewrites].sort((a, b) => b.from.length - a.from.length).find((r) => url.startsWith(r.from));
  return hit ? `${hit.to}${url.slice(hit.from.length)}` : url;
}

const isHttpUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && value.length <= 2000;
  } catch {
    return false;
  }
};

/**
 * Checks an import request completely before anything is written: the envelope, the users, the plan with the backup
 * import's validation, and every user ref. Throws ImportError (400).
 */
export function readImport(body: unknown): ImportRequest {
  if (!isObject(body)) throw invalid('body');
  if (body.contract !== 1) throw invalid('contract');
  if (typeof body.exportId !== 'string' || !EXPORT_ID.test(body.exportId)) throw invalid('exportId');
  // The only addresses of other apps the calendar stores are those of the tasks its occurrences were sent to.
  const rewrites = readUrlRewrites(body.urlRewrites);
  const doc = body.document;
  if (!isObject(doc)) throw invalid('document');
  if (doc.format !== EXPORT_FORMAT) throw unsupported();
  if (typeof doc.formatVersion !== 'number' || !Number.isInteger(doc.formatVersion) || doc.formatVersion < 1) throw invalid('document.formatVersion');
  if (doc.formatVersion > EXPORT_FORMAT_VERSION) throw unsupported();

  if (!Array.isArray(doc.users) || doc.users.length > 100_000) throw invalid('document.users');
  const refs = new Set<string>();
  const emails = new Set<string>();
  const users = doc.users.map((u: unknown, i: number) => {
    const at = `document.users[${i}]`;
    if (!isObject(u)) throw invalid(at);
    const { ref, email, name, active, prefs } = u;
    if (typeof ref !== 'string' || ref.length < 1 || ref.length > 100 || refs.has(ref)) throw invalid(`${at}.ref`);
    if (typeof email !== 'string' || email.length > 254 || !EMAIL.test(email) || emails.has(email.toLowerCase())) throw invalid(`${at}.email`);
    if (typeof name !== 'string' || name.length > 200 || CONTROL.test(name)) throw invalid(`${at}.name`);
    if (typeof active !== 'boolean') throw invalid(`${at}.active`);
    if (prefs !== undefined && !isObject(prefs)) throw invalid(`${at}.prefs`);
    refs.add(ref);
    emails.add(email.toLowerCase());
    return { ref, email: email.toLowerCase(), name: name.trim(), active };
  });

  const data = doc.data;
  if (!isObject(data)) throw invalid('document.data');
  if (data.format !== BACKUP_FORMAT) throw invalid('document.data.format');
  if (typeof data.version !== 'number' || !Number.isInteger(data.version) || data.version < 1) throw invalid('document.data.version');
  if (data.version > BACKUP_VERSION) throw unsupported();
  let plan: Plan;
  let suiteTasks: TaskLink[];
  try {
    const { suiteTasks: links, ...rest } = readPlan(data, { requireCategory: false });
    plan = rest as Plan;
    suiteTasks = links as TaskLink[];
  } catch (err) {
    if (err instanceof BackupError) throw invalid(`document.data${err.path.startsWith('.') ? '' : '.'}${err.path}`);
    throw err;
  }
  suiteTasks = suiteTasks.map((link, i) => {
    const url = rewriteUrl(link.url, rewrites);
    if (url && !isHttpUrl(url)) throw invalid(`document.data.suiteTasks[${i}].url`);
    return { ...link, url };
  });
  // readPlan keeps the order of the links too.
  const taskRefs = suiteTasks.map((_link, i): Ref => {
    const v = (data.suiteTasks as Record<string, unknown>[])[i]!.sentBy;
    if (v === undefined || v === null) return null;
    if (typeof v !== 'string' || !refs.has(v)) throw invalid(`document.data.suiteTasks[${i}].sentBy`);
    return v;
  });

  const recordRefs = {} as ImportRequest['refs'];
  for (const kind of KINDS) {
    // readPlan keeps the order and the number of records, so the refs are read from the same positions.
    recordRefs[kind] = (data[kind] as Record<string, unknown>[]).map((record, i) => {
      const read = (key: 'createdBy' | 'updatedBy'): Ref => {
        const v = record[key];
        if (v === undefined || v === null) return null;
        if (typeof v !== 'string' || !refs.has(v)) throw invalid(`document.data.${kind}[${i}].${key}`);
        return v;
      };
      return { createdBy: read('createdBy'), updatedBy: read('updatedBy') };
    });
  }
  return { exportId: body.exportId, users, plan, refs: recordRefs, suiteTasks, taskRefs };
}

export interface ImportResult {
  contract: 1;
  app: typeof APP_ID;
  imported: Counts;
  users: { matched: number; created: number };
}

/**
 * Imports a validated request in one transaction: refuses a calendar that is not empty (409), removes the demo data
 * as DELETE /api/suite/demo does, replaces the categories, links or creates the users and stores the records with
 * their own ids. Nothing is sent to anyone.
 */
export function importDocument(db: Db, records: RecordStore, request: ImportRequest, adminId: number, now: Date): ImportResult {
  const ts = now.toISOString();
  return transaction(db, () => {
    const blocking = blockingCounts(db);
    if (Object.keys(blocking).length) throw new ImportError(409, { error: 'not_empty', blocking });
    records.removeDemo(adminId);
    db.prepare('DELETE FROM records').run();

    // People: the local user with the same email address, or a new user without a sign-in, with the lowest role. The
    // provider links them at their first single sign-on and gives them their role then.
    const ids = new Map<string, number>();
    let matched = 0;
    const find = db.prepare('SELECT id FROM users WHERE email = ?');
    const create = db.prepare('INSERT INTO users (oidc_subject, email, name, role, disabled, created_at, updated_at) VALUES (NULL, ?, ?, ?, ?, ?, ?)');
    for (const u of request.users) {
      const local = find.get(u.email) as { id: number } | undefined;
      if (local) matched += 1;
      const id = local ? local.id : Number(create.run(u.email, u.name.slice(0, 120) || u.email, 'viewer', u.active ? 0 : 1, ts, ts).lastInsertRowid);
      ids.set(u.ref, id);
    }
    const userId = (ref: Ref) => (ref === null ? null : ids.get(ref)!);

    const insert = db.prepare(
      'INSERT INTO records (kind, id, data, version, created_at, created_by, updated_at, updated_by, demo) VALUES (?, ?, ?, 1, ?, ?, ?, ?, 0)',
    );
    for (const kind of KINDS) {
      (request.plan[kind] as { id: string; createdAt?: string; updatedAt?: string }[]).forEach((item, i) => {
        const { createdBy, updatedBy } = request.refs[kind][i]!;
        // Activities know when they were created and changed; the other records are stored now.
        insert.run(kind, item.id, JSON.stringify(item), item.createdAt ?? ts, userId(createdBy), item.updatedAt ?? ts, userId(updatedBy));
      });
    }
    replaceTaskLinks(db, request.suiteTasks, (_link, i) => userId(request.taskRefs[i] ?? null));

    db.prepare(
      'INSERT INTO suite_import (id, export_id, imported_at, imported_by) VALUES (1, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET export_id = excluded.export_id, imported_at = excluded.imported_at, imported_by = excluded.imported_by',
    ).run(request.exportId, ts, adminId);

    return {
      contract: 1,
      app: APP_ID,
      imported: Object.fromEntries(KINDS.map((k) => [k, request.plan[k].length])) as Counts,
      users: { matched, created: request.users.length - matched },
    };
  });
}
