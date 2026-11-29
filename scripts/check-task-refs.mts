// Integrity gate for data/tasks: the manifest, each reference it pins by hash,
// and the files that must stay in step with them. Run with `bun run check:tasks`.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { PREFLIGHT_LINES } from '../src/lib/agentBrief';
import { MAX_TASK_FILE_BYTES, parseManifest, parseRunReport, parseStrictJson, parseTaskRef, scanSecrets } from '../shared/taskContract';

export interface TaskRefsResult {
  ok: boolean;
  problems: string[];
  /** With `fix`: each manifest hash that was rewritten, as "<ref_path> -> <sha256>". */
  fixed: string[];
}

const MANIFEST = 'data/tasks/manifest.json';
const TASKS_DIR = 'data/tasks';
const GOLDEN_TASK = 'flop-testnet-voucher';
const GOLDEN_REPORT = `skills/web3-radar-task/tests/golden/${GOLDEN_TASK}.v1.blocked_not_active.json`;
const SKILL_MD = 'skills/web3-radar-task/SKILL.md';
const TASK_REGISTRY = 'src/lib/taskRegistry.ts';
// Values that may hold a hash, a reviewed date, a URL, or prose that cites a block height.
const EXEMPT_PATHS = new Set([
  '$.tasks[*].ref_sha256',
  '$.review.reviewed_at',
  '$.steps[*].check.pins.*',
  '$.proof.pins.*',
  '$.checkpoints[*].action',
  '$.checkpoints[*].resume_when',
  '$.fixture.cases.*.page_origin',
]);

type Failure = { ok: false; error: string; path?: string };
type Loaded = { bytes: Buffer; text: string } | null;

const describeFailure = (failure: Failure): string => `${failure.error}${failure.path ? ` at ${failure.path}` : ''}`;

function skipTrivia(source: string, i: number): number {
  while (i < source.length) {
    const ch = source[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++;
    } else if (source.startsWith('//', i)) {
      const nl = source.indexOf('\n', i + 2);
      i = nl === -1 ? source.length : nl + 1;
    } else if (source.startsWith('/*', i)) {
      const end = source.indexOf('*/', i + 2);
      i = end === -1 ? source.length : end + 2;
    } else {
      break;
    }
  }
  return i;
}

function readQuotedString(source: string, start: number): { value: string | null; end: number } {
  const quote = source[start];
  let out = '';
  let interpolated = false;
  let i = start + 1;
  while (i < source.length) {
    const ch = source[i];
    if (ch === quote) return { value: interpolated ? null : out, end: i + 1 };
    if (ch === '\\' && i + 1 < source.length) {
      out += source[i + 1];
      i += 2;
      continue;
    }
    if (quote === '`' && source.startsWith('${', i)) {
      interpolated = true;
      i += 2;
      let braceDepth = 1;
      while (i < source.length && braceDepth > 0) {
        if (source[i] === "'" || source[i] === '"' || source[i] === '`') {
          i = readQuotedString(source, i).end;
          continue;
        }
        if (source.startsWith('//', i) || source.startsWith('/*', i)) {
          i = skipTrivia(source, i);
          continue;
        }
        if (source[i] === '{') braceDepth++;
        else if (source[i] === '}') braceDepth--;
        i++;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return { value: null, end: i };
}

/** Finds the index right after `{` in `RAW_REFS [: Type] = {`, or -1 if absent. */
function findRawRefsObjectStart(source: string): number {
  let i = 0;
  while (i < source.length) {
    i = skipTrivia(source, i);
    if (i >= source.length) return -1;
    const ch = source[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      i = readQuotedString(source, i).end;
      continue;
    }
    if (!/[A-Za-z_$]/.test(ch)) {
      i++;
      continue;
    }
    let end = i + 1;
    while (end < source.length && /[A-Za-z0-9_$]/.test(source[end])) end++;
    if (source.slice(i, end) === 'RAW_REFS') {
      let j = skipTrivia(source, end);
      if (source[j] === ':') {
        j++;
        let typeDepth = 0;
        while (j < source.length) {
          j = skipTrivia(source, j);
          const tc = source[j];
          if (tc === "'" || tc === '"' || tc === '`') {
            j = readQuotedString(source, j).end;
            continue;
          }
          if ((tc === '=' && source[j + 1] !== '>' || tc === ';') && typeDepth === 0) break;
          if (tc === '{' || tc === '(' || tc === '[' || tc === '<') typeDepth++;
          else if ((tc === '}' || tc === ')' || tc === ']' || tc === '>') && source[j - 1] !== '=') {
            typeDepth = Math.max(0, typeDepth - 1);
          }
          j++;
        }
      }
      if (source[j] === '=') {
        j = skipTrivia(source, j + 1);
        if (source[j] === '{') return j + 1;
      }
    }
    i = end;
  }
  return -1;
}

/** Extracts top-level quoted property keys from the `RAW_REFS` object literal. */
function extractRawRefsKeys(source: string): Set<string> {
  const keys = new Set<string>();
  const objectStart = findRawRefsObjectStart(source);
  if (objectStart === -1) return keys;

  let depth = 1;
  let expectKey = true;
  let i = objectStart;
  while (i < source.length && depth > 0) {
    i = skipTrivia(source, i);
    if (i >= source.length) break;
    const ch = source[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      const { value, end } = readQuotedString(source, i);
      i = end;
      if (depth === 1) {
        if (expectKey && value !== null && source[skipTrivia(source, i)] === ':') keys.add(value);
        expectKey = false;
      }
      continue;
    }
    if (depth === 1) {
      if (ch === '}') break;
      if (ch === ',') {
        expectKey = true;
        i++;
        continue;
      }
      if (ch === ':') {
        expectKey = false;
        i++;
        continue;
      }
    }
    if (ch === '{' || ch === '(' || ch === '[') {
      depth++;
      if (depth === 2) expectKey = false;
    } else if (ch === '}' || ch === ')' || ch === ']') {
      depth--;
    }
    i++;
  }
  return keys;
}

/** Reads one task file and reports anything that makes its bytes differ between checkouts. */
async function loadTaskFile(rootDir: string, relPath: string, problems: string[]): Promise<Loaded> {
  let bytes: Buffer;
  try {
    bytes = await readFile(join(rootDir, relPath));
  } catch {
    problems.push(`${relPath}: missing or unreadable`);
    return null;
  }
  if (bytes.includes(0x0d)) problems.push(`${relPath}: holds CR bytes; write it with LF line endings`);
  if (bytes.at(-1) !== 0x0a) problems.push(`${relPath}: does not end with a newline`);
  try {
    return { bytes, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    problems.push(`${relPath}: is not valid UTF-8`);
    return null;
  }
}

/**
 * Checks the task manifest and references under `rootDir`. With `fix`, a stale
 * `ref_sha256` in the manifest is rewritten from the file bytes, then the check
 * runs again; every other problem is reported, never repaired.
 */
export async function checkTaskRefs(options: { rootDir?: string; fix?: boolean } = {}): Promise<TaskRefsResult> {
  const rootDir = resolve(options.rootDir ?? '.');
  const problems: string[] = [];
  const manifestFile = await loadTaskFile(rootDir, MANIFEST, problems);
  if (!manifestFile) return { ok: false, problems, fixed: [] };
  const manifestJson = parseStrictJson(manifestFile.text, MAX_TASK_FILE_BYTES);
  const parsedManifest = manifestJson.ok ? parseManifest(manifestJson.value) : manifestJson;
  if (!parsedManifest.ok) {
    problems.push(`${MANIFEST}: ${describeFailure(parsedManifest)}`);
    return { ok: false, problems, fixed: [] };
  }
  const { manifest } = parsedManifest;
  const manifestFinding = scanSecrets(manifest, EXEMPT_PATHS);
  if (manifestFinding) problems.push(`${MANIFEST}: ${manifestFinding}`);

  const stale: [entry: (typeof manifest.tasks)[number], sha256: string][] = [];
  for (const entry of manifest.tasks) {
    const relPath = `${TASKS_DIR}/${entry.ref_path}`;
    const file = await loadTaskFile(rootDir, relPath, problems);
    if (!file) continue;
    const sha256 = createHash('sha256').update(file.bytes).digest('hex');
    if (sha256 !== entry.ref_sha256) {
      stale.push([entry, sha256]);
      if (!options.fix) problems.push(`${relPath}: ref_sha256 in the manifest does not match the file (actual ${sha256})`);
    }
    const refJson = parseStrictJson(file.text, MAX_TASK_FILE_BYTES);
    const parsedRef = refJson.ok ? parseTaskRef(refJson.value) : refJson;
    if (!parsedRef.ok) {
      problems.push(`${relPath}: ${describeFailure(parsedRef)}`);
      continue;
    }
    if (parsedRef.ref.mode === 'synthetic_fixture') {
      const bound = Object.entries(entry.bindings).filter(([, ids]) => ids.length > 0).map(([field]) => field);
      if (bound.length > 0) {
        problems.push(`${MANIFEST}: ${entry.task_id} is a synthetic fixture and must leave ${bound.join(', ')} empty`);
      }
    }
    const refFinding = scanSecrets(parsedRef.ref, EXEMPT_PATHS);
    if (refFinding) problems.push(`${relPath}: ${refFinding}`);
  }

  // The manifest itself is the one JSON file in data/tasks that is not a reference.
  const listed = new Set(['manifest.json', ...manifest.tasks.map((entry) => entry.ref_path)]);
  for (const name of await readdir(join(rootDir, TASKS_DIR)).catch(() => [])) {
    if (name.endsWith('.json') && !listed.has(name)) problems.push(`${TASKS_DIR}/${name}: not listed in ${MANIFEST}`);
  }

  const goldenFile = await loadTaskFile(rootDir, GOLDEN_REPORT, problems);
  if (goldenFile) {
    const goldenJson = parseStrictJson(goldenFile.text, MAX_TASK_FILE_BYTES);
    const parsedGolden = goldenJson.ok ? parseRunReport(goldenJson.value) : goldenJson;
    if (!parsedGolden.ok) problems.push(`${GOLDEN_REPORT}: ${describeFailure(parsedGolden)}`);
    else if (parsedGolden.report.ref_sha256 !== manifest.tasks.find((entry) => entry.task_id === GOLDEN_TASK)?.ref_sha256) {
      problems.push(`${GOLDEN_REPORT}: ref_sha256 is stale for ${GOLDEN_TASK}; regenerate it with scripts/run.py`);
    }
  }

  const skillLines = (await readFile(join(rootDir, SKILL_MD), 'utf8').catch(() => '')).split(/\r?\n/);
  PREFLIGHT_LINES.forEach((line, index) => {
    if (!skillLines.includes(line)) problems.push(`${SKILL_MD}: PREFLIGHT_LINES[${index}] is missing or changed`);
  });

  // The task registry bundles every reference by file name.
  const registryPath = join(rootDir, TASK_REGISTRY);
  if (existsSync(registryPath)) {
    const bundledKeys = extractRawRefsKeys(await readFile(registryPath, 'utf8'));
    const manifestPaths = new Set(manifest.tasks.map((entry) => entry.ref_path));
    for (const entry of manifest.tasks) {
      if (!bundledKeys.has(entry.ref_path)) problems.push(`${TASK_REGISTRY}: does not bundle ${entry.ref_path}`);
    }
    for (const key of bundledKeys) {
      if (!manifestPaths.has(key)) problems.push(`${TASK_REGISTRY}: bundles ${key}, which is not in ${MANIFEST}`);
    }
  }

  if (options.fix && stale.length > 0) {
    for (const [entry, sha256] of stale) entry.ref_sha256 = sha256;
    await writeFile(join(rootDir, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    const fixed = stale.map(([entry]) => `${TASKS_DIR}/${entry.ref_path} -> ${entry.ref_sha256}`);
    return { ...(await checkTaskRefs({ rootDir })), fixed };
  }
  return { ok: problems.length === 0, problems, fixed: [] };
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const [rootDir] = argv.filter((argument) => !argument.startsWith('--'));
  const result = await checkTaskRefs({ rootDir, fix: argv.includes('--fix') });
  for (const line of result.fixed) console.log(`Updated: ${line}`);
  if (!result.ok) {
    console.error(`ERROR: ${result.problems.length} task reference problem(s):`);
    for (const problem of result.problems) console.error(` - ${problem}`);
    process.exit(1);
  }
  console.log('OK: task manifest, references, golden report, and skill preflight agree.');
}
