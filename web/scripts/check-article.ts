/**
 * Style and figure report for one HLD article or core concept, used while rewriting content.
 *
 * Run: npx tsx scripts/check-article.ts <slug> [--base=<dir>]
 *   <slug>        a folder under content/system-design/problems or content/system-design/core-concepts
 *   --base=<dir>  a saved copy of content/system-design to compare figures against (reports removed and added figures)
 */
import fs from "node:fs";
import path from "node:path";
import { countProseSemicolons, stripTemplateLiterals, textNodes } from "./lib/prose";

const slug = process.argv[2];
const base = process.argv.find((a) => a.startsWith("--base="))?.split("=")[1];
if (!slug) {
  console.error("usage: check-article.ts <slug> [--base=<dir>]");
  process.exit(2);
}
const ROOT = path.join(process.cwd(), "content/system-design");
const kind = fs.existsSync(path.join(ROOT, "problems", slug)) ? "problems" : "core-concepts";
const read = (root: string) =>
  ["content.tsx", "ascii.ts"].map((f) => path.join(root, kind, slug, f)).filter(fs.existsSync).map((f) => fs.readFileSync(f, "utf8")).join("\n");

const src = read(ROOT);
const prose = textNodes(src).join("\n");
const rows: [string, number][] = [
  ["em/en dash in prose", (prose.match(/[—–]/g) ?? []).length],
  ["arrow in prose", (prose.match(/→/g) ?? []).length],
  ["semicolon in prose", countProseSemicolons(src)],
  ["raw #N reference", (prose.match(/(?<![&\w/])#\d{1,3}\b(?!;)/g) ?? []).length],
  ["dash divider ' - '", (prose.match(/ - /g) ?? []).length],
  ["CodeBlock without language", (src.match(/<CodeBlock(?![^>]*language=)/g) ?? []).length],
  ["templated probe", (src.match(/"?question"?:\s*"How would you design /g) ?? []).length],
  ["templated answer", (src.match(/"?answer"?:\s*"Invariant:/g) ?? []).length],
  ["probes in seniorDepth", (src.match(/"?question"?:\s*"/g) ?? []).length],
];
console.log(`## ${slug}`);
for (const [label, n] of rows) console.log(`  ${label.padEnd(28)} ${n}`);

if (base) {
  const figures = (text: string) => {
    const m = new Map<string, number>();
    for (const x of stripTemplateLiterals(text).matchAll(/\b\d[\d,]*\.?\d*\b/g)) {
      const v = x[0].replace(/,/g, "");
      if (v.replace(".", "").length >= 2) m.set(v, (m.get(v) ?? 0) + 1);
    }
    return m;
  };
  const before = figures(read(base));
  const after = figures(src);
  const removed = [...before.keys()].filter((k) => !after.has(k));
  const added = [...after.keys()].filter((k) => !before.has(k));
  console.log(`  figures removed (${removed.length}): ${removed.slice(0, 40).join(", ")}`);
  console.log(`  figures added   (${added.length}): ${added.slice(0, 40).join(", ")}`);
}
