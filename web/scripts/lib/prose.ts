/** Helpers that look at the rendered English in a content .tsx file (not code, ASCII diagrams or <code> spans). */

/** Template literals hold code and ASCII diagrams, so remove them before looking at prose. */
export function stripTemplateLiterals(src: string): string {
  return src.replace(/`(?:\\[\s\S]|[^`\\])*`/g, "``");
}

export function textNodes(src: string): string[] {
  return [...stripTemplateLiterals(src).matchAll(/>([^<>{}]+)</g)].map((m) => m[1]);
}

/** Count prose semicolons: JSX text outside <code>/<pre>, plus long double-quoted data strings that read as sentences. */
export function countProseSemicolons(src: string): number {
  const stripped = stripTemplateLiterals(src);
  const clean = (t: string) => t.replace(/&(?:amp;)*#?\w+;/g, "");
  let n = 0;
  for (const m of stripped.matchAll(/<([A-Za-z][A-Za-z0-9]*)\b[^<>]*>([^<>{}]+)</g)) {
    if (m[1] === "code" || m[1] === "pre") continue;
    if (/&(?:lt|gt);/.test(m[2])) continue; // generics and HTML shown as text are code, not prose
    if (/\bconst \[|\buse(?:State|Effect|Memo)\b|=>|\n\s*\/\/|\bfunction\s*\w*\(/.test(m[2])) continue; // source code fragments split by generics
    n += (clean(m[2]).match(/;(?=\s)/g) ?? []).length;
  }
  for (const m of stripped.matchAll(/"((?:[^"\\\n]|\\.){50,})"/g)) {
    const t = m[1];
    if (/[{}]|=>|\bimport\b|^\s*(?:GET|POST|PUT|DELETE)\s|^\s*\//.test(t) || !/ [a-z]+ [a-z]+ /.test(t)) continue;
    n += (clean(t).match(/;(?=\s)/g) ?? []).length;
  }
  return n;
}
