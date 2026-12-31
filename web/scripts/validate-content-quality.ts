/**
 * Content quality gate for the HLD and LLD articles.
 *
 * Hard failures (never baselined):
 *   - internal links and relatedConcepts slugs that do not resolve to real content
 *
 * Ratcheted checks (violations already present are recorded in scripts/baselines/content-quality.json,
 * the build only fails when a count grows or a new file violates):
 *   - templated-probe        senior-depth probes generated as "How would you design <scope bullet>?"
 *   - templated-answer       senior-depth answers that open with the generator's "Invariant:" prefix
 *   - generic-assumptions    boilerplate assumptions copied between problems
 *   - generic-scope          boilerplate in-scope bullet copied between problems
 *   - prose-em-dash          em dashes in rendered prose (see refactor-system-design-content skill)
 *   - prose-arrow            arrow chains in rendered prose
 *   - prose-semicolon        semicolons that splice clauses in rendered prose (code, template literals and <code> are exempt)
 *   - raw-number-ref         "#18" style references instead of descriptive Link elements
 *   - coaching-filler        "Next we walk through each box on the diagram." style openers that add no information
 *   - preview-paragraph      paragraphs that only list the headings beneath them ("Walk through each component in the architecture")
 *
 * Run: bun run validate:content-quality [--links-only] [--strict] [--no-baseline] [--update-baseline [--allow-grow]]
 *
 *   --links-only   only the hard-fail link check. `build` uses this so style ratchets never block a deploy.
 *   --strict       also fail when a baselined count improved, so the baseline must be tightened. CI uses this.
 *   --allow-grow   let --update-baseline record a higher count than the current baseline.
 *
 * The prose checks are a lower bound: they only see JSX text that sits directly between tags, not text
 * split up by {expressions}.
 */
import fs from "node:fs";
import path from "node:path";
import { diffAgainstBaseline, loadBaseline, saveBaseline, type Counts } from "./lib/baseline";
import { countProseSemicolons, textNodes } from "./lib/prose";

const ROOT = process.cwd();
const CONTENT = path.join(ROOT, "content");
const BASELINE_FILE = path.join(ROOT, "scripts/baselines/content-quality.json");
const useBaseline = !process.argv.includes("--no-baseline");
const updateBaseline = process.argv.includes("--update-baseline");
const linksOnly = process.argv.includes("--links-only");
const strict = process.argv.includes("--strict");
const allowGrow = process.argv.includes("--allow-grow");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

function dirNames(dir: string): Set<string> {
  return new Set(fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name));
}

function fileSlugs(dir: string): Set<string> {
  return new Set(
    fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".tsx"))
      .map((f) => f.replace(/\.tsx$/, "")),
  );
}

const hldProblems = dirNames(path.join(CONTENT, "system-design/problems"));
const coreConcepts = dirNames(path.join(CONTENT, "system-design/core-concepts"));
const lldProblems = new Set([...fileSlugs(path.join(CONTENT, "machine-coding/problems"))].filter((s) => /^\d/.test(s)));
const designPatterns = fileSlugs(path.join(CONTENT, "machine-coding/design-patterns"));

function linkResolves(href: string): boolean {
  const [pathname] = href.split(/[#?]/);
  const parts = pathname.replace(/\/+$/, "").split("/").filter(Boolean);
  if (parts.length < 3) return true;
  const [area, kind, slug] = parts;
  if (area === "system-design" && kind === "problems") return hldProblems.has(slug);
  if (area === "system-design" && kind === "core-concepts") return coreConcepts.has(slug);
  if (area === "machine-coding" && kind === "problems") return lldProblems.has(slug);
  if (area === "machine-coding" && kind === "design-patterns") return designPatterns.has(slug);
  return true;
}

/** These pages render their Markdown version, whose prose validate:articles checks. */
function hasMarkdownVersion(rel: string): boolean {
  const match = /^system-design\/(problems|core-concepts|playbooks|technologies)\/([^/.]+)/.exec(rel);
  if (!match) return false;
  const [, kind, slug] = match;
  const folder = kind === "problems" ? "articles" : `guides/${kind === "core-concepts" ? "concepts" : kind}`;
  return fs.existsSync(path.join(CONTENT, "system-design", folder, `${slug}.md`));
}

const brokenLinks: string[] = [];
const counts: Counts = {};
const bump = (check: string, file: string, n = 1) => {
  if (n > 0) counts[`${check}:${file}`] = (counts[`${check}:${file}`] ?? 0) + n;
};

for (const file of walk(CONTENT)) {
  const rel = path.relative(CONTENT, file);
  const src = fs.readFileSync(file, "utf8");

  for (const m of src.matchAll(/href="(\/(?:system-design|machine-coding)\/[^"]*)"/g)) {
    if (!linkResolves(m[1])) brokenLinks.push(`${rel}: ${m[1]}`);
  }
  const related = /relatedConcepts:\s*\[([^\]]*)\]/.exec(src);
  if (related) {
    for (const [, slug] of related[1].matchAll(/"([^"]+)"/g)) {
      if (!coreConcepts.has(slug)) brokenLinks.push(`${rel}: relatedConcepts slug "${slug}"`);
    }
  }

  if (path.basename(file) === "ascii.ts" || !file.endsWith(".tsx") || hasMarkdownVersion(rel)) continue;

  const isHldProblem = /^system-design\/problems\/[^/]+\/content\.tsx$/.test(rel);
  if (isHldProblem) {
    bump("templated-probe", rel, (src.match(/"?question"?:\s*"How would you design /g) ?? []).length);
    bump("templated-answer", rel, (src.match(/"?answer"?:\s*"Invariant:/g) ?? []).length);
    bump("generic-assumptions", rel, (src.match(/in the first 5 minutes|Standard reliability target 99\.9%/g) ?? []).length);
    bump("generic-scope", rel, (src.match(/Capacity estimation with shown math/g) ?? []).length);
  }

  const prose = textNodes(src).join("\n");
  bump("preview-paragraph", rel, (prose.match(/Walk through each (?:component|layer) (?:in|of) the/g) ?? []).length);
  bump("coaching-filler", rel, (prose.match(/Next we walk through each (?:box|component) on the diagram/g) ?? []).length);
  bump("prose-em-dash", rel, (prose.match(/—/g) ?? []).length);
  bump("prose-arrow", rel, (prose.match(/→/g) ?? []).length);
  bump("prose-semicolon", rel, countProseSemicolons(src));
  bump("raw-number-ref", rel, (prose.match(/(?<![&\w/])#\d{1,3}\b(?!;)/g) ?? []).length);
}

function main() {
  let failed = false;

  if (brokenLinks.length > 0) {
    failed = true;
    console.error(`Broken internal links (${brokenLinks.length}):`);
    brokenLinks.forEach((l) => console.error(`  - ${l}`));
  }

  if (linksOnly) {
    if (!failed) console.log("Internal link validation passed.");
    process.exit(failed ? 1 : 0);
  }

  if (updateBaseline) {
    if (failed) process.exit(1);
    const grown = diffAgainstBaseline(counts, loadBaseline(BASELINE_FILE)).regressions;
    if (grown.length > 0 && !allowGrow) {
      console.error(`Refusing to grow the baseline (${grown.length} entries would get worse). Fix the content, or pass --allow-grow:`);
      grown.sort().forEach((key) => console.error(`  - ${key}`));
      process.exit(1);
    }
    saveBaseline(
      BASELINE_FILE,
      counts,
      "Known content quality violations per check and file. Counts may only go down. Regenerate with: bun run validate:content-quality --update-baseline",
    );
    console.log(`Baseline updated: ${Object.keys(counts).length} file/check entries, ${Object.values(counts).reduce((a, b) => a + b, 0)} violations.`);
    return;
  }

  const baseline = useBaseline ? loadBaseline(BASELINE_FILE) : {};
  const diff = diffAgainstBaseline(counts, baseline);

  if (diff.regressions.length > 0) {
    failed = true;
    console.error(`\nContent quality regressions (${diff.regressions.length}):`);
    for (const key of diff.regressions.sort()) {
      const [check, ...rest] = key.split(":");
      console.error(`  - ${check} in ${rest.join(":")}: ${counts[key]} found, ${baseline[key] ?? 0} allowed`);
    }
    console.error("Fix the content, or see .agents/skills/refactor-system-design-content/SKILL.md for the style rules.");
  }

  const totals: Record<string, number> = {};
  for (const [key, n] of Object.entries(counts)) {
    const check = key.split(":")[0];
    totals[check] = (totals[check] ?? 0) + n;
  }
  console.log(
    `Content quality: ${Object.entries(totals)
      .map(([check, n]) => `${check}=${n}`)
      .join(", ") || "no violations"} (${diff.known} baselined file/check pairs).`,
  );
  if (diff.improvements.length > 0) {
    const message = `${diff.improvements.length} baselined entries improved. Lock in the progress with --update-baseline and commit the baseline.`;
    if (strict) {
      failed = true;
      console.error(message);
    } else {
      console.log(message);
    }
  }

  if (failed) process.exit(1);
  console.log("Content quality validation passed.");
}

main();
