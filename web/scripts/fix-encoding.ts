/**
 * One-shot fix for UTF-8 mojibake across HLD content.
 * Run: npx tsx scripts/fix-encoding.ts
 */
import fs from "fs";
import path from "path";
import { fixMojibake, findMojibake } from "./encoding-fix-lib";

const ROOT = process.cwd();
const CONTENT_ROOT = path.join(ROOT, "content/system-design");

const TARGETS = [
  path.join(CONTENT_ROOT, "problems-metadata.ts"),
  path.join(CONTENT_ROOT, "common-api-errors.ts"),
];

function walk(dir: string, ext: RegExp, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, ext, out);
    else if (ext.test(entry.name)) out.push(full);
  }
  return out;
}

function main() {
  const files = [
    ...TARGETS,
    ...walk(path.join(CONTENT_ROOT, "problems"), /\.(tsx|ts)$/),
    ...walk(path.join(CONTENT_ROOT, "senior-depth"), /\.(tsx|ts)$/),
  ].filter((f, i, a) => a.indexOf(f) === i);

  let fixedFiles = 0;
  let totalReplacements = 0;

  for (const filePath of files) {
    const before = fs.readFileSync(filePath, "utf8");
    const after = fixMojibake(before);
    if (after === before) continue;

    const hitsBefore = findMojibake(before).length;
    const hitsAfter = findMojibake(after).length;
    fixedFiles++;
    totalReplacements += hitsBefore - hitsAfter;

    fs.writeFileSync(filePath, after, "utf8");
    const rel = path.relative(ROOT, filePath);
    console.log(`Fixed ${rel} (${hitsBefore - hitsAfter} patterns)`);

    if (hitsAfter > 0) {
      console.warn(`  Remaining: ${findMojibake(after).join(", ")}`);
    }
  }

  console.log(`\nDone: ${fixedFiles} files updated, ~${totalReplacements} mojibake patterns fixed.`);
}

main();
