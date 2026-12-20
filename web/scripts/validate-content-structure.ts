/**
 * Validates HLD content structure consistency.
 * Run: npx tsx scripts/validate-content-structure.ts
 */
import fs from "fs";
import path from "path";
import { HLD_SECTION_META } from "../content/system-design/hld-section-meta";
import { findMojibake } from "./encoding-fix-lib";

const ROOT = process.cwd();
const PROBLEMS_DIR = path.join(ROOT, "content/system-design/problems");

function main() {
  const dirs = fs
    .readdirSync(PROBLEMS_DIR)
    .filter((d) => fs.statSync(path.join(PROBLEMS_DIR, d)).isDirectory());

  const warnings: string[] = [];
  const errors: string[] = [];

  for (const dir of dirs) {
    const filePath = path.join(PROBLEMS_DIR, dir, "content.tsx");
    const content = fs.readFileSync(filePath, "utf8");

    const mojibake = findMojibake(content);
    if (mojibake.length > 0) {
      errors.push(`${dir}/content.tsx: mojibake (${mojibake.slice(0, 3).join(", ")}${mojibake.length > 3 ? "…" : ""})`);
    }

    if (content.includes("ContentSection") && !content.includes("<ContentSection")) {
      warnings.push(`${dir}: unused ContentSection import`);
    }

    if (content.includes("\\u2726")) {
      warnings.push(`${dir}: escaped unicode icons remain`);
    }

    for (const [type, meta] of Object.entries(HLD_SECTION_META)) {
      if (!meta || type === "component-deep-dive" || type === "preamble") continue;
      const count = (content.match(new RegExp(`type: "${type}"`, "g")) || []).length;
      if (count !== 1) continue;

      if (!content.includes(`title: "${meta.title}"`) && content.includes(`type: "${type}"`)) {
        warnings.push(`${dir}: non-canonical title for ${type} (fixed at render)`);
      }
    }

    if (content.includes("capacityRows")) {
      const hasCalcCol = content.includes('headers={["Metric", "Calculation", "Value"]}') ||
        content.includes("<CapacityTable");
      const hasOldCol = content.includes('headers={["Metric", "Value"]}');
      if (hasOldCol && !hasCalcCol) {
        warnings.push(`${dir}: capacity table missing Calculation column`);
      }
    }

    const deepDiveCount = (content.match(/type:\s*"component-deep-dive"/g) || []).length;
    if (deepDiveCount > 1) {
      const stackedDeepDiveH3 =
        /type:\s*"component-deep-dive"[\s\S]{0,120}?title:\s*"([^"]+)"[\s\S]{0,200}?content:\s*\(\s*(?:<div[^>]*>\s*)?(?:<section[^>]*>\s*)?<h3>([^<]+)<\/h3>/g;
      for (const match of content.matchAll(stackedDeepDiveH3)) {
        warnings.push(`${dir}: stacked h3 under component-deep-dive "${match[1]}" ("${match[2]}")`);
      }
    }

  }

  if (errors.length > 0) {
    console.error(`Encoding errors (${errors.length}):`);
    errors.forEach((e) => console.error("  -", e));
    process.exit(1);
  }

  if (warnings.length > 0) {
    console.warn(`Structure warnings (${warnings.length}):`);
    warnings.slice(0, 20).forEach((w) => console.warn("  -", w));
    if (warnings.length > 20) console.warn(`  ... and ${warnings.length - 20} more`);
  }

  console.log(`Structure validation passed for ${dirs.length} problems (${warnings.length} warnings).`);
}

main();
