const ORDERED_LIST_RE = /^(\s*\d+)([.)])(?=\s|$)/;
const THEMATIC_BREAK_RE = /^(\s*)([-*_])(?=(?:\s*\2){2,}\s*$)/;
const SETEXT_UNDERLINE_RE = /^(\s*)([-=])(?=\2*\s*$)/;
const BLOCK_MARKER_RE = /^(\s*)(\[[^\]]*\]:|<(?=[A-Za-z!/?])|[-*+](?=\s|$)|#{1,6}(?=\s|$)|>|`{3,}|~{3,})/;

/**
 * Escapes a leading Markdown block marker so a note line stays a paragraph
 * without altering inline formatting (`**bold**`, `*italic*`, `` `code` ``,
 * `~~strike~~`, `-10%`, `#tag`).
 */
export function escapeMarkdownMarker(line: string): string {
  if (ORDERED_LIST_RE.test(line)) return line.replace(ORDERED_LIST_RE, '$1\\$2');
  if (THEMATIC_BREAK_RE.test(line)) return line.replace(THEMATIC_BREAK_RE, '$1\\$2');
  if (SETEXT_UNDERLINE_RE.test(line)) return line.replace(SETEXT_UNDERLINE_RE, '$1\\$2');
  return line.replace(BLOCK_MARKER_RE, '$1\\$2');
}

/** Escapes backslashes and brackets so link text cannot break `[text](url)`. */
export function escapeMarkdownLinkText(text: string): string {
  return text.replace(/[\\[\]]/g, '\\$&');
}

/** Percent-encodes parentheses so a URL cannot close `[text](url)` early. */
export function escapeMarkdownLinkUrl(url: string): string {
  return url.replace(/\(/g, '%28').replace(/\)/g, '%29');
}
