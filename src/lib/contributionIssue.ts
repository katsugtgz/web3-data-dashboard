import { CONTRIBUTION_REPO } from '../../shared/constants';
import { contributionIdMarker, type ContributionPreview } from '../../shared/contribution';
import { SHA256_RE } from '../../shared/taskContract';

export const CONTRIBUTION_STORAGE_KEY = 'radar.contributions.v1';
export const MAX_RECORDED_CONTRIBUTIONS = 50;
/** GitHub rejects very long links. Past this length the dialog offers the issue body to copy instead. */
export const MAX_ISSUE_URL_LENGTH = 8000;
const ISSUE_TEMPLATE = 'task-contribution.md';
const ISSUE_LABELS = 'task-contribution,needs-review';

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const SHA256_INIT = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
] as const;

const rotr = (value: number, bits: number): number => (value >>> bits) | (value << (32 - bits));

/** Pure-JS FIPS 180-4 SHA-256 fallback when browsers withhold SubtleCrypto (e.g. plain HTTP). */
function sha256Hex(bytes: Uint8Array): string {
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  const bitLength = bytes.length * 8;
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000), false);
  view.setUint32(paddedLength - 4, bitLength >>> 0, false);

  const hash = new Uint32Array(SHA256_INIT);
  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let t = 0; t < 16; t++) w[t] = view.getUint32(offset + t * 4, false);
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let a = hash[0];
    let b = hash[1];
    let c = hash[2];
    let d = hash[3];
    let e = hash[4];
    let f = hash[5];
    let g = hash[6];
    let h = hash[7];
    for (let t = 0; t < 64; t++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[t] + w[t]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    hash[0] = (hash[0] + a) >>> 0;
    hash[1] = (hash[1] + b) >>> 0;
    hash[2] = (hash[2] + c) >>> 0;
    hash[3] = (hash[3] + d) >>> 0;
    hash[4] = (hash[4] + e) >>> 0;
    hash[5] = (hash[5] + f) >>> 0;
    hash[6] = (hash[6] + g) >>> 0;
    hash[7] = (hash[7] + h) >>> 0;
  }
  return Array.from(hash, word => word.toString(16).padStart(8, '0')).join('');
}

/**
 * Lowercase SHA-256 hex of the canonical report. Uses SubtleCrypto when available and falls back
 * to a pure-JS SHA-256 digest when crypto.subtle is withheld (e.g. non-localhost HTTP).
 */
export async function contributionId(canonical: string): Promise<string> {
  const bytes = new TextEncoder().encode(canonical);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  }
  return sha256Hex(bytes);
}

export interface ContributionIssue {
  /** The prefilled GitHub form, or null when it would be too long. */
  url: string | null;
  title: string;
  body: string;
  tooLong: boolean;
}

/** One Markdown table cell. Reviewed text may hold a pipe, which would open a new cell. */
const cell = (value: string): string => value.replace(/\|/g, '\\|');

/** The form with no fields filled in, for a contributor who pastes the body by hand. */
export const blankIssueUrl = (repo: string = CONTRIBUTION_REPO): string =>
  `https://github.com/${repo}/issues/new?template=${ISSUE_TEMPLATE}`;

/**
 * Builds the prefilled GitHub issue link for one validated report. Every value comes from the
 * preview, which the validator filled from the reviewed ref, or from the canonical JSON.
 */
export function buildIssueUrl(
  preview: ContributionPreview,
  canonical: string,
  id: string,
  repo: string = CONTRIBUTION_REPO,
): ContributionIssue {
  const title = `[contribution] ${preview.task_id} v${preview.revision} (${preview.status})`;
  const checkpoint = preview.checkpoint;
  // Escape backticks as \u0060 so JSON strings cannot break out of the ```json fence.
  const safeCanonical = canonical.replace(/`/g, '\\u0060');
  const body = [
    'Read-only task run offered for maintainer review. A maintainer reviews it by hand.',
    '',
    '| Field | Value |',
    '| --- | --- |',
    `| Task | ${cell(preview.title)} |`,
    `| Task ID | ${preview.task_id} |`,
    `| Revision | ${preview.revision} |`,
    `| Status | ${preview.status} |`,
    `| Ref SHA-256 | ${preview.ref_sha256} |`,
    `| Evidence | ${Object.entries(preview.evidence)
      .map(([key, value]) => `${key}: ${value}`)
      .join(', ')} |`,
    `| Attempted steps | ${
      preview.attempted_steps.map(step => `${cell(step.title)} (${step.outcome})`).join('; ') || 'none'
    } |`,
    `| Checkpoint | ${
      checkpoint
        ? `${checkpoint.id} (${checkpoint.type}). ${cell(checkpoint.action)} Resume when: ${cell(checkpoint.resume_when)}`
        : 'none'
    } |`,
    '',
    '```json',
    safeCanonical,
    '```',
    '',
    '## Reviewer checklist',
    '',
    '- [ ] Valid schema v1 & matching revision/ref_sha256',
    '- [ ] No secrets, PII, or unreviewed URLs',
    '- [ ] Official sources verified',
    '- [ ] Fixture report not submitted live claim',
    ...(id ? ['', contributionIdMarker(id)] : []),
  ].join('\n');
  const url = `https://github.com/${repo}/issues/new?${new URLSearchParams({ template: ISSUE_TEMPLATE, labels: ISSUE_LABELS, title, body })}`;
  const tooLong = url.length > MAX_ISSUE_URL_LENGTH;
  return { url: tooLong ? null : url, title, body, tooLong };
}

/** Ids this browser opened an issue for. Advisory only: blocked storage reads as none. */
export function loadRecordedContributionIds(): string[] {
  try {
    const raw = localStorage.getItem(CONTRIBUTION_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string' && SHA256_RE.test(id)) : [];
  } catch {
    return [];
  }
}

export function recordContributionId(id: string): void {
  try {
    const others = loadRecordedContributionIds().filter(stored => stored !== id);
    localStorage.setItem(CONTRIBUTION_STORAGE_KEY, JSON.stringify([...others, id].slice(-MAX_RECORDED_CONTRIBUTIONS)));
  } catch {
    // Blocked storage only costs the duplicate hint.
  }
}
