import {
  D1_MAX_SQL_BYTES,
  buildErrorTelemetrySql,
  buildSuccessSnapshotSql,
  splitAirdropFeedForD1,
  utf8ByteLength,
} from '../worker/src/lib/snapshotChunks';
import { rmSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AirdropFeed, MarketSection } from '../shared/types';
import { FETCH_TIMEOUT_MS, USER_AGENT } from '../worker/src/lib/format';
import { extractDefiLlamaTokenlessAirdrops } from '../worker/src/sources/curated';
import { normalizeDefiProtocols, normalizeDefiYields } from '../worker/src/sources/markets';
import { resolveCuratedSourceUrl } from '../worker/src/sources/registry';
import {
  ARNDXT_SHEET_URL,
  ASSO7878_SHEET_URL,
  fetchArndxtSheet,
  fetchAsso7878Sheet,
} from '../worker/src/sources/sheets';

export const DEFILLAMA_PROTOCOLS_URL = 'https://api.llama.fi/protocols';
export const DEFILLAMA_YIELDS_URL = 'https://yields.llama.fi/pools';
const FETCH_RETRY_DELAY_MS = 5_000;

export interface HeavyIngestDeps {
  fetchJson?: (url: string) => Promise<unknown>;
  fetchAsso7878?: (url: string, nowMs: number) => Promise<AirdropFeed>;
  fetchArndxt?: (url: string, nowMs: number) => Promise<AirdropFeed>;
  includeSheets?: boolean;
  executeSqlFile?: (sqlPath: string) => Promise<void>;
  nowMs?: number;
  dryRun?: boolean;
  sleep?: (ms: number) => Promise<void>;
  log?: (msg: string) => void;
}

export interface HeavyIngestResult {
  statements: string[];
  okKeys: string[];
  failedKeys: { key: string; error: string }[];
}

async function defaultFetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS * 2),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function defaultExecuteSqlFile(sqlPath: string): Promise<void> {
  // Wrangler may echo SQL fragments on failure. Do not forward stdout/stderr or the file.
  const result = await Bun.$`npx wrangler d1 execute DB --remote --file ${sqlPath}`.cwd('worker').quiet().nothrow();
  if (result.exitCode !== 0) throw new Error(`D1 execution failed (exit ${result.exitCode}); see statement byte counts above`);
}

function formatErrorMessage(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).slice(0, 400);
}

interface SnapshotWriteBatch {
  key: string;
  required: boolean;
  isSuccess: boolean;
  statements: string[];
}

async function tryPushOptionalFeedBatch(
  batches: SnapshotWriteBatch[],
  okKeys: string[],
  summaryParts: string[],
  key: string,
  feed: AirdropFeed,
  summaryLabel: string,
  nowMs: number,
): Promise<void> {
  try {
    batches.push({
      key,
      required: false,
      isSuccess: true,
      statements: await splitAirdropFeedForD1(key, feed, nowMs),
    });
    okKeys.push(key);
    summaryParts.push(summaryLabel);
  } catch (err) {
    const errMsg = formatErrorMessage(err);
    console.warn(`Optional snapshot split failed for ${key} (continuing): ${errMsg}`);
    batches.push({
      key,
      required: false,
      isSuccess: false,
      statements: [buildErrorTelemetrySql(key, errMsg, nowMs)],
    });
    summaryParts.push(`${key}: FAILED`);
  }
}

type SectionSpec = {
  key: 'markets:defi' | 'markets:yields';
  label: string;
  url: string;
  normalize: (raw: unknown, nowMs: number) => MarketSection;
};

const SECTION_SPECS: readonly SectionSpec[] = [
  {
    key: 'markets:defi',
    label: 'DeFi',
    url: DEFILLAMA_PROTOCOLS_URL,
    normalize: normalizeDefiProtocols,
  },
  {
    key: 'markets:yields',
    label: 'Yields',
    url: DEFILLAMA_YIELDS_URL,
    normalize: normalizeDefiYields,
  },
];

export async function runHeavyIngest(deps: HeavyIngestDeps = {}): Promise<HeavyIngestResult> {
  const fetchJson = deps.fetchJson ?? defaultFetchJson;
  const executeSqlFile = deps.executeSqlFile ?? defaultExecuteSqlFile;
  const nowMs = deps.nowMs ?? Date.now();
  const dryRun = deps.dryRun ?? process.argv.includes('--dry-run');
  const sleep = deps.sleep ?? Bun.sleep;
  const log = deps.log ?? ((msg: string) => console.log(msg));
  const includeSheets =
    deps.includeSheets ?? (deps.fetchJson === undefined || deps.fetchAsso7878 !== undefined || deps.fetchArndxt !== undefined);

  const assoSheetUrl = resolveCuratedSourceUrl(
    process.env.ASSO7878_SHEET_URL,
    'sheet:asso7878_sheet',
    ASSO7878_SHEET_URL,
  );
  const arndxtSheetUrl = resolveCuratedSourceUrl(
    process.env.ARNDXT_SHEET_URL,
    'sheet:arndxt_sheet',
    ARNDXT_SHEET_URL,
  );
  const fetchAsso = deps.fetchAsso7878 ?? fetchAsso7878Sheet;
  const fetchArndxt = deps.fetchArndxt ?? fetchArndxtSheet;

  // Fetch heavy DefiLlama payloads and optional Google Sheets concurrently
  // outside the Worker's 10 ms free-tier CPU budget; sheet failures are
  // non-fatal so DefiLlama snapshots still refresh.
  const [settled, asso7878Feed, arndxtFeed] = await Promise.all([
    Promise.allSettled(
      SECTION_SPECS.map(async spec => {
        const raw = await fetchJson(spec.url).catch(async (err: unknown) => {
          // Retry only the idempotent GET timeout, not normalization failures
          // or ambiguous Wrangler exit codes from remote SQL writes.
          if (!(err instanceof DOMException) || err.name !== 'TimeoutError') throw err;
          log(`Heavy ingest ${spec.key} fetch timed out; retrying once in ${FETCH_RETRY_DELAY_MS} ms.`);
          await sleep(FETCH_RETRY_DELAY_MS);
          return fetchJson(spec.url);
        });
        const section = spec.normalize(raw, nowMs);
        if (section.rows.length === 0) {
          throw new Error(`Empty ${spec.label} section (0 rows) — refusing to overwrite D1 snapshot`);
        }
        return { raw, section };
      }),
    ),
    includeSheets
      ? fetchAsso(assoSheetUrl, nowMs).catch(() => {
          console.warn('Optional ASSO7878 sheet fetch failed (continuing with other snapshots)');
          return null;
        })
      : Promise.resolve(null),
    includeSheets
      ? fetchArndxt(arndxtSheetUrl, nowMs).catch(() => {
          console.warn('Optional arndxt sheet fetch failed (continuing with other snapshots)');
          return null;
        })
      : Promise.resolve(null),
  ]);

  const batches: SnapshotWriteBatch[] = [];
  const okKeys: string[] = [];
  const failedKeys: { key: string; error: string }[] = [];
  const summaryParts: string[] = [];

  for (let i = 0; i < SECTION_SPECS.length; i++) {
    const spec = SECTION_SPECS[i];
    const outcome = settled[i];
    if (outcome.status === 'fulfilled') {
      batches.push({
        key: spec.key,
        required: true,
        isSuccess: true,
        statements: [await buildSuccessSnapshotSql(spec.key, outcome.value.section, nowMs)],
      });
      okKeys.push(spec.key);
      summaryParts.push(`${spec.label}: ${outcome.value.section.rows.length} rows`);
      if (spec.key === 'markets:defi') {
        // Zero extra requests: reuse protocolsRaw to extract tokenless protocols (symbol === "-", TVL >= $5M).
        const defiLlamaAirdrops = extractDefiLlamaTokenlessAirdrops(outcome.value.raw, nowMs);
        if (defiLlamaAirdrops.cards.length > 0) {
          await tryPushOptionalFeedBatch(
            batches,
            okKeys,
            summaryParts,
            'airdrops:defillama',
            defiLlamaAirdrops,
            `Tokenless Airdrops: ${defiLlamaAirdrops.cards.length} cards`,
            nowMs,
          );
        }
      }
    } else {
      const errMsg = formatErrorMessage(outcome.reason);
      batches.push({
        key: spec.key,
        required: true,
        isSuccess: false,
        statements: [buildErrorTelemetrySql(spec.key, errMsg, nowMs)],
      });
      failedKeys.push({ key: spec.key, error: errMsg });
      summaryParts.push(`${spec.label}: FAILED`);
    }
  }

  if (asso7878Feed && (asso7878Feed.cards.length > 0 || asso7878Feed.tge.length > 0)) {
    await tryPushOptionalFeedBatch(
      batches,
      okKeys,
      summaryParts,
      'airdrops:asso7878',
      asso7878Feed,
      `ASSO7878: ${asso7878Feed.cards.length} cards/${asso7878Feed.tge.length} tge`,
      nowMs,
    );
  }
  if (arndxtFeed && (arndxtFeed.cards.length > 0 || arndxtFeed.tge.length > 0)) {
    await tryPushOptionalFeedBatch(
      batches,
      okKeys,
      summaryParts,
      'airdrops:arndxt',
      arndxtFeed,
      `arndxt: ${arndxtFeed.cards.length} cards/${arndxtFeed.tge.length} tge`,
      nowMs,
    );
  }
  // Note: Dune snapshot ingestion (worker/src/sources/dune.ts) is deferred until
  // a Worker/frontend response consumer reads the airdrops:dune snapshot body.

  const statements = batches.flatMap(b => b.statements);
  for (let i = 0; i < statements.length; i++) {
    const bytes = utf8ByteLength(statements[i]);
    if (bytes > D1_MAX_SQL_BYTES) {
      throw new Error(`D1 statement ${i + 1} exceeds safe SQL byte limit (${bytes} > ${D1_MAX_SQL_BYTES} bytes)`);
    }
  }

  log(`Heavy ingest summary — ${summaryParts.join(', ')}`);

  // Measure the exact escaped SQL, not UTF-16 code units or unquoted JSON.
  statements.forEach((sql, i) => log(`D1 statement ${i+1}: ${Buffer.byteLength(sql, 'utf8')} UTF-8 bytes`));

  if (dryRun) {
    const errorTelemetryKeys = batches.filter(b => !b.isSuccess).map(b => b.key);
    log(
      `Dry-run complete (skipping D1 remote write; would execute ${statements.length} statements: ok=[${okKeys.join(', ')}], errorTelemetry=[${errorTelemetryKeys.join(', ')}], requiredFailed=[${failedKeys.map(f => f.key).join(', ')}]).`,
    );
  } else {
    // known_domains is NOT touched here: without the surf input this loop
    // relabelled surf-owned domains (origin surf -> defi) every 30 minutes;
    // the Worker's 5-minute cron reseeds the table from both feeds.
    const tmpDir = await mkdtemp(join(tmpdir(), 'web3-radar-heavy-'));
    const cleanupSync = () => {
      try {
        rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // Best-effort cleanup on signal
      }
    };
    const onSigInt = () => {
      cleanupSync();
      process.exit(130);
    };
    const onSigTerm = () => {
      cleanupSync();
      process.exit(143);
    };
    process.once('SIGINT', onSigInt);
    process.once('SIGTERM', onSigTerm);

    try {
      let errorTelemetryWrites = 0;
      for (let i = 0; i < batches.length; i++) {
        const batch = batches[i];
        const sqlPath = join(tmpDir, `ingest-${i}.sql`);
        await writeFile(sqlPath, batch.statements.join('\n'), 'utf8');
        try {
          await executeSqlFile(sqlPath);
          if (!batch.isSuccess) errorTelemetryWrites++;
        } catch (err) {
          const errMsg = formatErrorMessage(err);
          const idx = okKeys.indexOf(batch.key);
          if (idx >= 0) okKeys.splice(idx, 1);
          if (batch.required) {
            if (!failedKeys.some(f => f.key === batch.key)) {
              failedKeys.push({ key: batch.key, error: errMsg });
            }
          } else {
            console.warn(`Optional D1 write failed for ${batch.key} (continuing): ${errMsg}`);
          }
        }
      }
      log(`Updated snapshots in remote D1 (ok=${okKeys.length}, errorTelemetry=${errorTelemetryWrites}).`);
    } finally {
      process.off('SIGINT', onSigInt);
      process.off('SIGTERM', onSigTerm);
      await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  if (failedKeys.length > 0) {
    const detail = failedKeys.map(f => `${f.key}: ${f.error}`).join('; ');
    throw new Error(`Heavy ingest failed for ${failedKeys.length}/${SECTION_SPECS.length} section(s): ${detail}`);
  }

  return { statements, okKeys, failedKeys };
}

if (import.meta.main) {
  await runHeavyIngest();
}
