CREATE TABLE part_thumbnails (
  part_id TEXT PRIMARY KEY REFERENCES parts(id) ON DELETE CASCADE,
  jpeg BLOB NOT NULL
);
