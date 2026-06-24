/**
 * Fixes UTF-8 mojibake (Latin-1 / Windows-1252 misinterpretation) in content files.
 */

/** Known corrupted sequences → correct Unicode (longest first). */
export const MOJIBAKE_REPLACEMENTS: [string, string][] = [
  // Double-encoded em / en dash (UTF-8 read as Latin-1, saved again as UTF-8)
  ["Ã¢€\u201c", "—"],
  ["Ã¢€\u201d", "—"],
  ["Ã¢€\"", "—"],
  // Single mojibake em dash (E2 80 94 → â € ")
  ["â€\u201d", "—"],
  ["â€\u201c", "—"],
  ["â€\"", "—"],
  // En dash mojibake (E2 80 93)
  ["â€\u2013", "–"],
  ["â€“", "–"],
  // Greek-cap mojibake (common in problems-metadata.ts)
  ["ΓÇö", "—"],
  ["ΓåÆ", "→"],
  ["Γåö", "↔"],
  ["ΓåÉ", "←"],
  // Latin-1 prefix corruption (UTF-8 C2 xx misread as Â + char)
  ["Â±", "±"],
  ["Âµ", "µ"],
  ["Â°", "°"],
  ["Â²", "²"],
  ["Â³", "³"],
  ["Â·", "·"],
  // Math / symbols
  ["Ã—", "×"],
  ["Ã·", "÷"],
  ["â†'", "→"],
  ["â†\u0090", "←"],
  ["â†\u0094", "↔"],
  ["â‰¥", "≥"],
  ["â‰¤", "≤"],
  ["â‰ˆ", "≈"],
  ["â‰ ", "≠"],
  ["Î»", "λ"],
  // Check / cross marks in code blocks (UTF-8 for ✓/✗ misread as Latin-1)
  ["âœ\u201c", "✓"],
  ["âœ\u201d", "✓"],
  ["âœ—", "✗"],
  ["âœ…", "✓"],
  ["âœ¦", "✦"],
];

/** Regex matching any known mojibake fragment (for validation). */
export const MOJIBAKE_PATTERN =
  /â€[\u201c\u201d"]|â€"|Ã¢€|ΓÇ|Γå|Â[±µ°²³·]|Ã[—×÷]|â†|â‰|âœ|Î»/;

export function fixMojibake(text: string): string {
  let out = text;
  for (const [bad, good] of MOJIBAKE_REPLACEMENTS) {
    out = out.split(bad).join(good);
  }
  // Numeric ranges: en dash reads better than em dash (5—20 → 5–20)
  out = out.replace(/(\d)—(\d)/g, "$1–$2");
  return out;
}

export function findMojibake(text: string): string[] {
  const hits = new Set<string>();
  for (const [bad] of MOJIBAKE_REPLACEMENTS) {
    if (text.includes(bad)) hits.add(bad);
  }
  if (MOJIBAKE_PATTERN.test(text)) {
    const m = text.match(new RegExp(MOJIBAKE_PATTERN.source, "g"));
    m?.forEach((s) => hits.add(s));
  }
  return [...hits];
}
