export async function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to textarea fallback
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const prevActive = document.activeElement as HTMLElement | null;
    const activeDialog =
      typeof prevActive?.closest === 'function' ? (prevActive.closest('dialog[open]') as HTMLElement | null) : null;
    const mount = activeDialog ?? (document.querySelector('dialog[open]') as HTMLElement | null) ?? document.body;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    mount.appendChild(ta);
    try {
      ta.focus({ preventScroll: true });
      ta.select();
      if (document.activeElement !== ta) return false;
      return Boolean(document.execCommand('copy'));
    } finally {
      ta.remove();
      try {
        prevActive?.focus?.({ preventScroll: true });
      } catch {
        // Ignore focus restoration errors on detached/inert elements.
      }
    }
  } catch {
    return false;
  }
}

/** Downloads any payload. Binary data (xlsx, zip) passes as a Uint8Array. */
export function downloadBlob(filename: string, data: BlobPart | Uint8Array<ArrayBufferLike>, mimeType: string): void {
  const part = data instanceof Uint8Array ? new Uint8Array(data) : data;
  const blob = new Blob([part as BlobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Defer the revoke: browsers may not have started the download when
  // click() returns, and an immediate revoke can abort it.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function downloadMarkdown(filename: string, content: string): void {
  downloadBlob(filename, content, 'text/markdown;charset=utf-8');
}
