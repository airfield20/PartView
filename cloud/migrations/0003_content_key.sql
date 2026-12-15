-- What a part contains (SHA-256 of its manifest and files, from the app), so the app can tell
-- whether the part on screen is already in the owner's cloud (Upload to Cloud button).
ALTER TABLE parts ADD COLUMN content_key TEXT;
CREATE INDEX parts_content ON parts(owner_id, content_key);
