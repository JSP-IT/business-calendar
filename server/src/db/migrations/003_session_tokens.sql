-- The signed-in person's tokens from the single sign-on provider (access token, refresh token and the access token's
-- expiry), for calling other JSP-IT Business Suite apps on their behalf. Encrypted with a key derived from the client
-- secret (see src/auth/tokens.ts); '' when the session has none. They go with the session row: signing out or the
-- session ending deletes them.
ALTER TABLE sessions ADD COLUMN suite_tokens TEXT NOT NULL DEFAULT '';
