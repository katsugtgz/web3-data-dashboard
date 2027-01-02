/**
 * Channels run by the same people. A drop posted on a publisher's X account and
 * repeated on its Telegram channel has one witness, not two, so these count once
 * wherever sources are counted as confirmation.
 */
const PUBLISHER_CHANNELS: Readonly<Record<string, readonly string[]>> = {
  'airdrops.io': ['x:airdrops_io', 'telegram:airdrops_io', 'feed:airdrops_io_rss'],
  airdropalert: ['x:airdropalertcom', 'feed:airdropalert_calendar', 'telegram:airdrop_alert_dot_com'],
  alpha_insiders: ['x:alphainsiders', 'telegram:alpha_insiders'],
  arndxt: ['sheet:arndxt_sheet', 'feed:threading_substack', 'telegram:threadingontheedge'],
  asso7878: ['x:asso7878', 'sheet:asso7878_sheet'],
  atoms: ['x:atoms_res', 'telegram:atoms_research'],
  layergg: ['x:layerggofficial', 'telegram:layergg'],
  the_defi_investor: ['x:thedefinvestor', 'feed:definvestor_substack'],
};

const PUBLISHER_BY_CHANNEL: ReadonlyMap<string, string> = new Map(
  Object.entries(PUBLISHER_CHANNELS).flatMap(([publisher, ids]) => ids.map(id => [id, publisher] as const)),
);

/** The publisher behind a `platform:handle` source id. An unlisted channel is its own publisher. */
export function publisherOf(sourceId: string): string {
  const id = sourceId.toLowerCase();
  return PUBLISHER_BY_CHANNEL.get(id) ?? id;
}

/** How many independent publishers stand behind these source ids. */
export function countPublishers(sourceIds: Iterable<string>): number {
  return new Set([...sourceIds].map(publisherOf)).size;
}

/** SQL twin of `publisherOf` for a source id column. The ids above are constants, never user input. */
export function publisherSql(column: string): string {
  const cases = [...PUBLISHER_BY_CHANNEL].map(([id, publisher]) => `WHEN '${id}' THEN '${publisher}'`).join(' ');
  return `CASE lower(${column}) ${cases} ELSE lower(${column}) END`;
}
