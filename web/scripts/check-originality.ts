/**
 * Fails if any published Markdown page shares a 9-word run with a reference text.
 * Usage: bun scripts/check-originality.ts <reference-file> [slug...]
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const [reference, ...wanted] = process.argv.slice(2);
if (!reference) {
  console.error("Usage: bun scripts/check-originality.ts <reference-file> [slug...]");
  process.exit(1);
}
const RUN = 9;
const words = (text: string) => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
const runs = (list: string[]) => list.slice(0, Math.max(0, list.length - RUN + 1)).map((_, i) => list.slice(i, i + RUN).join(" "));
const known = new Set(runs(words(readFileSync(reference, "utf8"))));

const files: string[] = [];
(function walk(dir: string) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (name.endsWith(".md") && (wanted.length === 0 || wanted.includes(name.replace(/\.md$/, "")))) files.push(full);
  }
})(path.join(process.cwd(), "content/system-design"));

let shared = 0;
for (const file of files) {
  const hits = runs(words(readFileSync(file, "utf8").replace(/```[\s\S]*?```/g, " "))).filter((run) => known.has(run));
  if (hits.length) {
    shared++;
    console.error(`${path.relative(process.cwd(), file)}: "${hits[0]}"${hits.length > 1 ? ` (+${hits.length - 1} more)` : ""}`);
  }
}
console.log(`Checked ${files.length} page(s): ${shared} share a ${RUN}-word run with the reference.`);
process.exit(shared ? 1 : 0);
