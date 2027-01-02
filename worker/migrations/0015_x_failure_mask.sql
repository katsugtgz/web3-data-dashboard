-- Bounded unindexed bitmask: NULL means no diagnostic recorded yet; 0 means
-- the latest poll verified fresh coverage. Updated in the existing sources UPDATE.
ALTER TABLE sources ADD COLUMN x_failure_mask INTEGER;
-- Timestamp prevents stale diagnostics from being misattributed after a rollback.
ALTER TABLE sources ADD COLUMN x_failure_recorded_at INTEGER;
