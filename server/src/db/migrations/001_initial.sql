-- Schema of server mode. Timestamps are UTC ISO 8601 strings ("YYYY-MM-DDTHH:MM:SS.sssZ").

-- People who have signed in with single sign-on. The provider decides their role at every sign-in; there are no
-- passwords.
CREATE TABLE users (
  id           INTEGER PRIMARY KEY,
  oidc_subject TEXT    UNIQUE,
  email        TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  name         TEXT    NOT NULL,
  role         TEXT    NOT NULL CHECK (role IN ('viewer', 'editor', 'admin')),
  disabled     INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)),
  created_at   TEXT    NOT NULL,
  updated_at   TEXT    NOT NULL
);

-- Only the SHA-256 hash of a session token is stored. id_token is the provider's ID token, for signing out there.
CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at   TEXT    NOT NULL,
  last_seen_at TEXT    NOT NULL,
  expires_at   TEXT    NOT NULL,
  id_token     TEXT    NOT NULL DEFAULT ''
);
CREATE INDEX sessions_user ON sessions (user_id);

-- The organisation's plan: the same entities as the backup file (categories, persons, activities and user
-- templates), each a JSON document validated like a backup. version starts at 1 and grows with every change, so a
-- change made from an older version is refused instead of overwriting someone else's.
CREATE TABLE records (
  kind       TEXT    NOT NULL CHECK (kind IN ('categories', 'persons', 'activities', 'templates')),
  id         TEXT    NOT NULL,
  data       TEXT    NOT NULL,
  version    INTEGER NOT NULL CHECK (version >= 1),
  created_at TEXT    NOT NULL,
  created_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
  updated_at TEXT    NOT NULL,
  updated_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
  PRIMARY KEY (kind, id)
);
CREATE INDEX records_updated ON records (kind, updated_at);
