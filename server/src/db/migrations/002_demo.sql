-- Demo data of JSP Business Suite (POST /api/suite/demo). Every record the demo adds is marked here, so removing the
-- demo (DELETE /api/suite/demo) removes exactly those records and nothing else. Records saved in the app are 0.
ALTER TABLE records ADD COLUMN demo INTEGER NOT NULL DEFAULT 0 CHECK (demo IN (0, 1));
CREATE INDEX records_demo ON records (demo) WHERE demo = 1;
