interface MarkIdentity {
  name?: string | null;
  domain?: string | null;
  url?: string | null;
  allowReviewedMark?: boolean;
}

const REVIEWED_MARKS = [
  { file: 'make-fun.svg', names: ['makefun', 'make'], hosts: ['make.fun'] },
  { file: 'elgora.svg', names: ['elgora'], hosts: ['elgora.ai', 'docs.elgora.ai'] },
  { file: 'giwa.svg', names: ['giwa', 'giwachain', 'giwasepolia', 'giwaplayground', 'giwasepoliaplayground'], hosts: ['giwa.io', 'docs.giwa.io', 'sepolia-playground.giwa.io'] },
] as const;

function identityHost(domainOrUrl?: string | null): string | null {
  const raw = domainOrUrl?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw.includes('://') ? raw : `https://${raw}`);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    return url.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

function brandName(name?: string | null): string {
  return name?.toLowerCase().replace(/[^a-z0-9]/g, '') ?? '';
}

export function resolveReviewedProjectMark(identity: MarkIdentity): string | null {
  if (identity.allowReviewedMark === false) return null;
  const name = brandName(identity.name);
  const host = identityHost(identity.domain ?? identity.url);
  if (!host) return null;
  const match = REVIEWED_MARKS.find(entry =>
    entry.names.some(alias => alias === name) && entry.hosts.some(alias => alias === host),
  );
  const base = import.meta.env?.BASE_URL ?? '/';
  return match ? `${base}project-marks/${match.file}` : null;
}

/** Gensyn §6.1 restricts logo reuse without express consent. Keep its geometric identity. */
export function usesProjectFallbackOnly(identity: MarkIdentity): boolean {
  const name = brandName(identity.name);
  const host = identityHost(identity.domain ?? identity.url);
  return name === 'gensyn' || name === 'gensynai' || host === 'gensyn.ai' || Boolean(host?.endsWith('.gensyn.ai'));
}
