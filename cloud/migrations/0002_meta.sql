-- Small key/value store for service state: the last measured R2 size and which storage
-- warnings have been emailed (owner: stay under the 10 GB free R2 allowance, 2026-12-14).
CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
