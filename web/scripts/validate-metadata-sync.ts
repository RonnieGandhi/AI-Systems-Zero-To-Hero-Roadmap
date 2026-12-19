/**
 * Fails when content/machine-coding/problems/metadata.ts disagrees with the title, summary, category,
 * difficulty or keyFocus exported by each problem file, or when a problem has no metadata entry.
 * The problem files are the source of truth, so fix the metadata (or run with --fix to rewrite it).
 *
 * Run: bun run validate:metadata-sync [--fix]
 */
import fs from "node:fs";
import path from "node:path";

const FILE = path.join(process.cwd(), "content/machine-coding/problems/metadata.ts");
const FIELDS = ["title", "summary", "category", "keyFocus"] as const;
const fix = process.argv.includes("--fix");

async function main() {
  const { getAllProblems } = await import("../content/machine-coding/problems/registry");
  const { problemsMetadata } = await import("../content/machine-coding/problems/metadata");
  let src = fs.readFileSync(FILE, "utf8");
  const problems: string[] = [];
  let changed = 0;

  for (const problem of getAllProblems() as Array<Record<string, unknown> & { slug: string }>) {
    const meta = problemsMetadata[problem.slug] as unknown as Record<string, unknown> | undefined;
    if (!meta) {
      problems.push(`${problem.slug}: no entry in metadata.ts`);
      continue;
    }
    for (const field of FIELDS) {
      const exported = problem[field];
      if (typeof exported === "string" && exported !== meta[field]) {
        problems.push(`${problem.slug}: ${field} differs (export "${exported.slice(0, 60)}" vs metadata "${String(meta[field]).slice(0, 60)}")`);
        if (fix) {
          const block = new RegExp(`("${problem.slug}": \\{[\\s\\S]*?"${field}": ")((?:[^"\\\\]|\\\\.)*)(")`);
          src = src.replace(block, (_m, a, _b, c) => a + JSON.stringify(exported).slice(1, -1) + c);
          changed++;
        }
      }
    }
    if (typeof problem.difficulty === "number" && problem.difficulty !== meta.difficulty) {
      problems.push(`${problem.slug}: difficulty differs (${problem.difficulty} vs ${String(meta.difficulty)})`);
    }
  }

  if (fix && changed > 0) {
    fs.writeFileSync(FILE, src);
    console.log(`Rewrote ${changed} metadata field(s).`);
    return;
  }
  if (problems.length) {
    console.error(`metadata.ts is out of sync with the problem files (${problems.length}):`);
    problems.forEach((p) => console.error(`  - ${p}`));
    process.exit(1);
  }
  console.log("Metadata sync validation passed.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
