/** Decode common HTML entities in TS string literals (not JSX text nodes). */
export function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, "\u00a0");
}

/**
 * Split prose into clauses on "; " when it reads like a list, not a single sentence.
 * Skips decimals, URLs, and very short fragments.
 */
export function splitSemicolonClauses(text: string): string[] | null {
  const decoded = decodeHtmlEntities(text);
  if (!decoded.includes(";")) return null;

  const parts = decoded
    .split(/;\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  if (parts.length < 2 || parts.length > 10) return null;

  // e.g. "p99 < 10ms; 99.9% availability" — keep as one sentence
  if (/\d\.\d/.test(decoded) && parts.length === 2) return null;

  const minLen = Math.min(...parts.map((p) => p.length));
  if (minLen < 8) return null;

  return parts;
}
