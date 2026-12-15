-- Sign-in moves to WorkOS AuthKit (plan §6). As planned, password accounts don't carry over:
-- every part, project, version, thumbnail, session and account is deleted (owner, 2026-12-15).
-- Their R2 files are deleted separately (the stored keys are gone after this runs).
DELETE FROM part_thumbnails;
DELETE FROM versions;
DELETE FROM parts;
DELETE FROM folders;
DELETE FROM sessions;
DROP TABLE sessions;
DELETE FROM users;
DROP TABLE users;

-- An account is a WorkOS user; no passwords are stored anywhere.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  workos_id TEXT NOT NULL UNIQUE,             -- WorkOS user ID (user_…)
  email TEXT NOT NULL,                        -- from WorkOS, refreshed at each sign-in
  name TEXT,                                  -- first and last name from WorkOS, when given
  plan TEXT NOT NULL DEFAULT 'free',          -- 'free' | 'pro'
  brand_json TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,                -- SHA-256 of the cookie's token; the token itself is never stored
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL                 -- 90 days, renewed while the account is in use
);
CREATE INDEX sessions_user ON sessions(user_id);

-- A sign-in in progress: the random state sent to WorkOS (only its SHA-256 is kept), whether a
-- valid invitation code was given, and when it expires (10 minutes). Each is used once.
CREATE TABLE auth_states (
  state_hash TEXT PRIMARY KEY,
  invite INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL
);
