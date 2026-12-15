-- Autosave (owner, 2026-12-15): saves from one editing session update that session's version in place.
ALTER TABLE versions ADD COLUMN session TEXT;
