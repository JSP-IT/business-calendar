// The occurrences of activities sent as tasks to other apps of JSP-IT Business Suite (table activity_tasks): one link
// per occurrence (the activity and its date) and app, with the task's id, title and address there and the status the
// app last told. The links go with their activity: deleting it deletes them, and backups and the suite's export and
// import carry them (`suiteTasks`).
import type { Db } from '../db/database.ts';

export type TaskStatus = 'open' | 'done' | 'cancelled';

/** A link as backups and exports have it. `status` is '' before the app has been asked. */
export interface TaskLink {
  activityId: string;
  date: string;
  app: string;
  appName: string;
  taskId: string;
  title: string;
  url: string;
  sentAt: string;
  status: TaskStatus | '';
  doneAt: string | null;
}

/** A link with the user who sent it (their id, and their name for the web client; '' when unknown). */
export interface StoredTaskLink extends TaskLink {
  sentBy: number | null;
  sentByName: string;
}

interface Row {
  activity_id: string;
  date: string;
  app: string;
  app_name: string;
  task_id: string;
  task_title: string;
  task_url: string;
  sent_at: string;
  sent_by: number | null;
  sent_by_name: string | null;
  task_status: TaskStatus | '';
  task_done_at: string | null;
}

const toLink = (r: Row): StoredTaskLink => ({
  activityId: r.activity_id,
  date: r.date,
  app: r.app,
  appName: r.app_name,
  taskId: r.task_id,
  title: r.task_title,
  url: r.task_url,
  sentAt: r.sent_at,
  status: r.task_status,
  doneAt: r.task_status === 'done' ? r.task_done_at : null,
  sentBy: r.sent_by,
  sentByName: r.sent_by_name ?? '',
});

/** Every link, by activity, date and app; `activityId` limits them to one activity. */
export function taskLinks(db: Db, activityId?: string): StoredTaskLink[] {
  const rows = db
    .prepare(
      `SELECT t.activity_id, t.date, t.app, t.app_name, t.task_id, t.task_title, t.task_url, t.sent_at, t.sent_by,
              u.name AS sent_by_name, t.task_status, t.task_done_at
         FROM activity_tasks t LEFT JOIN users u ON u.id = t.sent_by
        WHERE (? IS NULL OR t.activity_id = ?)
        ORDER BY t.activity_id, t.date, t.app`,
    )
    .all(activityId ?? null, activityId ?? null) as unknown as Row[];
  return rows.map(toLink);
}

/** The links without the users, as a backup file has them. */
export const backupLinks = (links: StoredTaskLink[]): TaskLink[] => links.map(({ sentBy: _id, sentByName: _name, ...link }) => link);

/** The links as the web client gets them: who sent each one by name. */
export const clientLinks = (links: StoredTaskLink[]) => links.map(({ sentBy: _id, sentByName, ...link }) => ({ ...link, sentBy: sentByName }));

/** Deletes the links of an activity (when it is deleted). */
export function deleteTaskLinks(db: Db, activityId: string): void {
  db.prepare('DELETE FROM activity_tasks WHERE activity_id = ?').run(activityId);
}

/**
 * Replaces every link (a backup or an import), inside the caller's transaction. A link that was already there with the
 * same task keeps the user who sent it; `sentBy` names it for the others. A done task counts as applied: the
 * occurrence's own done state came with the same data.
 */
export function replaceTaskLinks(db: Db, links: TaskLink[], sentBy: (link: TaskLink, index: number) => number | null = () => null): void {
  const before = new Map(
    (db.prepare('SELECT activity_id, date, app, task_id, sent_by FROM activity_tasks').all() as { activity_id: string; date: string; app: string; task_id: string; sent_by: number | null }[]).map(
      (r) => [`${r.activity_id} ${r.date} ${r.app}`, r],
    ),
  );
  db.prepare('DELETE FROM activity_tasks').run();
  const insert = db.prepare(
    `INSERT INTO activity_tasks (activity_id, date, app, app_name, task_id, task_title, task_url, sent_at, sent_by, task_status, task_done_at, done_applied)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  links.forEach((link, i) => {
    const old = before.get(`${link.activityId} ${link.date} ${link.app}`);
    const by = old && old.task_id === link.taskId ? old.sent_by : sentBy(link, i);
    insert.run(
      link.activityId,
      link.date,
      link.app,
      link.appName,
      link.taskId,
      link.title,
      link.url,
      link.sentAt,
      by,
      link.status,
      link.status === 'done' ? link.doneAt : null,
      link.status === 'done' ? 1 : 0,
    );
  });
}
