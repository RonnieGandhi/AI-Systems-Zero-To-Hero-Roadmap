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

const SKIP_API_ERROR_CHECK = new Set([
  "02-api-rate-limiter",
  "16-distributed-stream-processing",
  "31-distributed-worker-queue",
  "32-distributed-message-broker",
]);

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

    if (
      content.includes('type: "api-design"') &&
      !content.includes("buildApiErrorsForProblem") &&
      !content.includes("commonApiErrors") &&
      !content.includes("Common Error") &&
      !SKIP_API_ERROR_CHECK.has(dir)
    ) {
      warnings.push(`${dir}: API section missing error response documentation`);
    }
  }

  const metaPath = path.join(ROOT, "content/system-design/problems-metadata.ts");
  const metaMojibake = findMojibake(fs.readFileSync(metaPath, "utf8"));
  if (metaMojibake.length > 0) {
    errors.push(`problems-metadata.ts: mojibake (${metaMojibake.join(", ")})`);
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
