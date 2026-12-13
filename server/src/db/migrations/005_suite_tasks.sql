-- Occurrences of activities sent as tasks to other JSP-IT Business Suite apps (SUITE_TASK_URLS), such as Business
-- Checklists and Employee Onboarding: one row per occurrence (the activity and its date) and app. Sending again to the
-- same app returns the same task there (idempotency key) and updates this row. Deleted with the activity.
--
-- task_status is what the app last told about the task ('' before it was asked): open, done or cancelled.
-- status_checked_at is when it was last asked (at most once a minute). done_applied is 1 once a done task has marked
-- the occurrence done, so that a person who opens it again in the calendar keeps it open.
CREATE TABLE activity_tasks (
  activity_id       TEXT    NOT NULL,
  date              TEXT    NOT NULL,
  app               TEXT    NOT NULL,
  app_name          TEXT    NOT NULL,
  task_id           TEXT    NOT NULL,
  task_title        TEXT    NOT NULL DEFAULT '',
  task_url          TEXT    NOT NULL DEFAULT '',
  sent_at           TEXT    NOT NULL,
  sent_by           INTEGER REFERENCES users (id) ON DELETE SET NULL,
  task_status       TEXT    NOT NULL DEFAULT '' CHECK (task_status IN ('', 'open', 'done', 'cancelled')),
  task_done_at      TEXT,
  status_checked_at TEXT,
  done_applied      INTEGER NOT NULL DEFAULT 0 CHECK (done_applied IN (0, 1)),
  PRIMARY KEY (activity_id, date, app)
);
