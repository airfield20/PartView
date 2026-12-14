-- Portable Parts Cloud, first schema (plan §4). Temporary username-and-password sign-in:
-- this database is deleted and recreated before WorkOS replaces it (plan §6).

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass_salt TEXT NOT NULL,
  pass_hash TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT 'free',          -- 'free' | 'pro'
  created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,                -- SHA-256 of the cookie's token; the token itself is never stored
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE parts (
  id TEXT PRIMARY KEY,                        -- 22 random base62 characters: the link
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'private', -- 'public' | 'private'
  encrypted INTEGER NOT NULL DEFAULT 0,
  current_version INTEGER NOT NULL DEFAULT 1,
  bytes INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER,                         -- free plan: 90 days after first upload; NULL on Pro
  reminded_at INTEGER,
  deleted_at INTEGER
);
CREATE INDEX parts_owner ON parts(owner_id, deleted_at, updated_at);

CREATE TABLE versions (
  part_id TEXT NOT NULL REFERENCES parts(id) ON DELETE CASCADE,
  n INTEGER NOT NULL,
  r2_key TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,          -- Pro: kept permanently
  created_at INTEGER NOT NULL,
  PRIMARY KEY (part_id, n)
);
