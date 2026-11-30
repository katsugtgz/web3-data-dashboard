-- Additive only. A legacy failed attempt time cannot be inferred from the last success.
ALTER TABLE snapshots ADD COLUMN last_attempt_at INTEGER;
