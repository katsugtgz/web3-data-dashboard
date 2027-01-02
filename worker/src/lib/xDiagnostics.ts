/** Only retry a statement which failed to prepare for the additive diagnostic columns. */
export function isMissingXDiagnosticsColumn(error: unknown): boolean {
  return error instanceof Error &&
    /(?:no such column:\s*|has no column named\s+)(?:sources\.)?x_failure_(?:mask|recorded_at)\b/i.test(error.message);
}

/** The normal path performs the exact same source-row write as before, with two unindexed columns.
 * A local/staged DB without the migration still gets its legacy health/cursor update.
 */
export async function runXSourceUpdate(
  db: D1Database,
  sqlFor: (diagnosticClause: string) => string,
  args: unknown[],
  mask: number,
  nowMs: number,
): Promise<void> {
  const diagnosticClause = `, x_failure_mask = ?${args.length + 1}, x_failure_recorded_at = ?${args.length + 2}`;
  try {
    await db.prepare(sqlFor(diagnosticClause)).bind(...args, mask, nowMs).run();
  } catch (error) {
    if (!isMissingXDiagnosticsColumn(error)) throw error;
    // SQLite reports an unknown column before mutation. Never retry an ambiguous
    // execution failure (e.g. timeout), which could double-write or change state.
    await db.prepare(sqlFor('')).bind(...args).run();
  }
}
