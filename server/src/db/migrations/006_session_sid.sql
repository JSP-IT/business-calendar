-- The provider's session (the ID token's sid) that each session comes from, so that signing out of JSP-IT Business Suite
-- ends the right ones (POST /auth/oidc/backchannel-logout). Empty for sessions from before this column until the app
-- starts, which fills it from the kept ID token.
ALTER TABLE sessions ADD COLUMN sid TEXT NOT NULL DEFAULT '';
CREATE INDEX sessions_sid ON sessions (sid);
