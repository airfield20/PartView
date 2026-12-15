CREATE TABLE folders (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'private'))
);

CREATE INDEX folders_owner ON folders(owner_id);
ALTER TABLE parts ADD COLUMN folder_id TEXT REFERENCES folders(id);
CREATE INDEX parts_folder ON parts(folder_id);
