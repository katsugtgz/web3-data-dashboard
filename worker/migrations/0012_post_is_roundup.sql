-- Additive only. Legacy rows leave is_roundup NULL so readback falls back to URL-level detection.
ALTER TABLE posts ADD COLUMN is_roundup INTEGER;
