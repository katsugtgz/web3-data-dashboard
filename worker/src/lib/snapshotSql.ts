// Shared by bound Worker/SQLite writes and the quoted SQL file for manual heavy ingest.
// A late success may improve the available body without erasing a newer failed attempt.
const attempt = 'max(coalesce(snapshots.last_attempt_at, 0), snapshots.fetched_at)';
export const SNAPSHOT_COLUMNS = '(key, body, etag, fetched_at, ok, error, last_attempt_at)';
export const ON_SUCCESS = `ON CONFLICT(key) DO UPDATE SET
  body = excluded.body, etag = excluded.etag, fetched_at = excluded.fetched_at,
  ok = CASE WHEN excluded.last_attempt_at >= ${attempt} THEN 1 ELSE snapshots.ok END,
  error = CASE WHEN excluded.last_attempt_at >= ${attempt} THEN NULL ELSE snapshots.error END,
  last_attempt_at = max(excluded.last_attempt_at, ${attempt})
WHERE excluded.fetched_at >= snapshots.fetched_at`;
export const ON_FAILURE = `ON CONFLICT(key) DO UPDATE SET
  ok = 0, error = excluded.error, last_attempt_at = excluded.last_attempt_at
WHERE excluded.last_attempt_at >= ${attempt}`;
