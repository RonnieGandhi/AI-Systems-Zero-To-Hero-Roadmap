/**
 * Validates the quick recall cards on HLD and LLD problems.
 *
 * Hard failures (never baselined): a card that exists but breaks a shape, length, style or grounding rule.
 * Ratcheted: problems that have no card yet are listed in scripts/baselines/quick-cards.json. A new
 * problem without a card fails, and with --strict a problem that gained a card must leave the baseline.
 *
 * Also checks `variantOf` banners: the base problem must exist in the same area with the exact title.
 *
 * Run: bun run validate:quick-cards [--strict] [--update-baseline [--allow-grow]]
 *      bun run validate:quick-cards --cards=<folder>   check <slug>.json files before applying them
 */
import fs from "node:fs";
import path from "node:path";
import type { HldQuickCard, LldQuickCard, ProblemContent, QuickCard, VariantOf } from "../content/content-types";
import { getAllSlugs, getContent } from "../content/registry";
import { getAllProblems as getAllLldProblems } from "../content/machine-coding/problems/registry";
import { diffAgainstBaseline, loadBaseline, saveBaseline, type Counts } from "./lib/baseline";

const ROOT = process.cwd();
const BASELINE_FILE = path.join(ROOT, "scripts/baselines/quick-cards.json");
const strict = process.argv.includes("--strict");
const updateBaseline = process.argv.includes("--update-baseline");
const allowGrow = process.argv.includes("--allow-grow");
const cardsFolder = process.argv.find((a) => a.startsWith("--cards="))?.split("=")[1];

const errors: string[] = [];
const fail = (slug: string, message: string) => errors.push(`${slug}: ${message}`);

const HLD = { archetype: 170, choice: 80, why: 150, label: 45, value: 24, what: 80, fix: 150, followUp: 130, words: 300 };
const LLD = { entity: 36, pattern: 30, where: 140, keyIdea: 280, hazard: 240, extension: 140, words: 230 };

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

function checkText(slug: string, field: string, text: unknown, max: number): text is string {
  if (typeof text !== "string" || text.trim() === "") {
    fail(slug, `${field} must be a non-empty string`);
    return false;
  }
  if (text.length > max) fail(slug, `${field} is ${text.length} chars, limit ${max}: "${text.slice(0, 50)}..."`);
  if (/[—–→]/.test(text)) fail(slug, `${field} uses an em dash, en dash or arrow: "${text.slice(0, 50)}"`);
  if (text.includes(";")) fail(slug, `${field} uses a semicolon: "${text.slice(0, 50)}"`);
  if ((text.match(/`/g) ?? []).length % 2 !== 0) fail(slug, `${field} has an unbalanced backtick`);
  if (text !== text.trim() || /\s{2,}/.test(text)) fail(slug, `${field} has stray whitespace`);
  return true;
}

function checkCount(slug: string, field: string, items: unknown, min: number, max: number): items is unknown[] {
  if (!Array.isArray(items) || items.length < min || items.length > max) {
    fail(slug, `${field} needs ${min === max ? min : `${min} to ${max}`} entries, found ${Array.isArray(items) ? items.length : "none"}`);
    return false;
  }
  return true;
}

function checkUnique(slug: string, field: string, values: string[]) {
  if (new Set(values.map((v) => v.toLowerCase())).size !== values.length) fail(slug, `${field} has duplicates`);
}

function checkNoTrailingPunctuation(slug: string, field: string, text: string) {
  if (/[.!?:,]$/.test(text)) fail(slug, `${field} must not end in punctuation (the page adds it): "${text}"`);
}

function stripNonProse(src: string): string {
  return src.replace(/quickCard: \{[\s\S]*?\n  \},\n/, "");
}

function checkHld(slug: string, card: HldQuickCard, source: string) {
  const all: string[] = [];
  const text = (field: string, value: unknown, max: number) => {
    if (checkText(slug, field, value, max)) all.push(value);
    return typeof value === "string" ? value : "";
  };

  text("archetype", card.archetype, HLD.archetype);
  if (checkCount(slug, "decisions", card.decisions, 4, 6)) {
    card.decisions.forEach((d, i) => {
      checkNoTrailingPunctuation(slug, `decisions[${i}].choice`, text(`decisions[${i}].choice`, d.choice, HLD.choice));
      text(`decisions[${i}].why`, d.why, HLD.why);
    });
    checkUnique(slug, "decisions", card.decisions.map((d) => d.choice));
  }
  if (checkCount(slug, "numbers", card.numbers, 3, 4)) {
    const article = stripNonProse(source);
    card.numbers.forEach((n, i) => {
      text(`numbers[${i}].label`, n.label, HLD.label);
      const value = text(`numbers[${i}].value`, n.value, HLD.value);
      if (!/\d/.test(value)) fail(slug, `numbers[${i}].value "${value}" has no figure`);
      for (const token of value.match(/\d[\d,]*(?:\.\d+)?/g) ?? []) {
        const present = new RegExp(`(?<![\\d.,])${token.replace(/[.,]/g, "\\$&")}(?![\\d])`).test(article);
        if (!present) fail(slug, `numbers[${i}].value "${value}" quotes ${token}, which does not appear in the article`);
      }
    });
    checkUnique(slug, "numbers", card.numbers.map((n) => n.label));
  }
  if (checkCount(slug, "failures", card.failures, 3, 3)) {
    card.failures.forEach((f, i) => {
      checkNoTrailingPunctuation(slug, `failures[${i}].what`, text(`failures[${i}].what`, f.what, HLD.what));
      text(`failures[${i}].fix`, f.fix, HLD.fix);
    });
    checkUnique(slug, "failures", card.failures.map((f) => f.what));
  }
  if (checkCount(slug, "followUps", card.followUps, 3, 3)) {
    card.followUps.forEach((q, i) => text(`followUps[${i}]`, q, HLD.followUp));
  }
  const total = words(all.join(" "));
  if (total > HLD.words) fail(slug, `card is ${total} words, budget ${HLD.words} for a 60-second read`);
}

function checkLld(slug: string, card: LldQuickCard, source: string) {
  const all: string[] = [];
  const text = (field: string, value: unknown, max: number) => {
    if (checkText(slug, field, value, max)) all.push(value);
    return typeof value === "string" ? value : "";
  };

  if (checkCount(slug, "entities", card.entities, 2, 8)) {
    card.entities.forEach((e, i) => {
      if (!/^[A-Za-z][A-Za-z0-9_<>]*$/.test(text(`entities[${i}]`, e, LLD.entity))) fail(slug, `entities[${i}] "${e}" should be a bare class or interface name`);
      if (e === "Main") fail(slug, `entities[${i}] "Main" is the demo driver, not part of the design`);
      if (source && !new RegExp(`\\b(?:class|interface|enum|struct|record|type)\\s+${e}\\b`).test(source)) {
        fail(slug, `entities[${i}] "${e}" is not declared in the problem's code blueprint (list only real classes, even if there are only two or three)`);
      }
    });
    checkUnique(slug, "entities", card.entities);
  }
  if (checkCount(slug, "patterns", card.patterns, 2, 4)) {
    card.patterns.forEach((p, i) => {
      checkNoTrailingPunctuation(slug, `patterns[${i}].pattern`, text(`patterns[${i}].pattern`, p.pattern, LLD.pattern));
      text(`patterns[${i}].where`, p.where, LLD.where);
    });
    checkUnique(slug, "patterns", card.patterns.map((p) => p.pattern));
  }
  text("keyIdea", card.keyIdea, LLD.keyIdea);
  text("hazard", card.hazard, LLD.hazard);
  if (checkCount(slug, "extensions", card.extensions, 3, 3)) {
    card.extensions.forEach((x, i) => text(`extensions[${i}]`, x, LLD.extension));
  }
  const total = words(all.join(" "));
  if (total > LLD.words) fail(slug, `card is ${total} words, budget ${LLD.words} for a 60-second read`);
}

const VARIANT = { same: 170, change: 150 };

function checkVariant(slug: string, area: "hld" | "lld", variant: VariantOf, titles: Map<string, string>) {
  const baseTitle = titles.get(variant.slug);
  if (variant.slug === slug) fail(slug, "variantOf points at the problem itself");
  else if (baseTitle === undefined) fail(slug, `variantOf.slug "${variant.slug}" is not a ${area.toUpperCase()} problem`);
  else if (baseTitle !== variant.baseTitle) fail(slug, `variantOf.baseTitle is "${variant.baseTitle}" but the base problem is titled "${baseTitle}"`);
  if (variant.relation !== "variant" && variant.relation !== "extension") fail(slug, `variantOf.relation must be "variant" or "extension"`);
  checkText(slug, "variantOf.same", variant.same, VARIANT.same);
  if (/[.!?]$/.test(variant.same ?? "") === false) fail(slug, "variantOf.same should be a complete sentence ending in a period");
  if (checkCount(slug, "variantOf.changes", variant.changes, 2, 4)) {
    variant.changes.forEach((c, i) => checkText(slug, `variantOf.changes[${i}]`, c, VARIANT.change));
  }
}

function checkCard(slug: string, area: "hld" | "lld", card: QuickCard, source: string) {
  if (card.kind !== area) return fail(slug, `kind is "${card.kind}" but this is a ${area} problem`);
  if (card.kind === "hld") checkHld(slug, card, source);
  else checkLld(slug, card, source);
}

const missing: Counts = {};
let cards = 0;

function scanRegistries() {
  const hldTitles = new Map<string, string>();
  const lldTitles = new Map<string, string>();
  for (const slug of getAllSlugs()) hldTitles.set(slug, (getContent(slug) as ProblemContent).title);
  for (const problem of getAllLldProblems()) {
    const content = (problem as unknown as { content: ProblemContent | string }).content;
    if (typeof content !== "string") lldTitles.set(problem.slug, content.title);
  }

  for (const slug of getAllSlugs()) {
    const content = getContent(slug) as ProblemContent;
    if (!content.quickCard) {
      missing[`hld:${slug}`] = 1;
      continue;
    }
    cards++;
    const source = fs.readFileSync(path.join(ROOT, "content/system-design/problems", slug, "content.tsx"), "utf8");
    checkCard(slug, "hld", content.quickCard, source);
  }
  for (const slug of getAllSlugs()) {
    const variant = (getContent(slug) as ProblemContent).variantOf;
    if (variant) checkVariant(slug, "hld", variant, hldTitles);
  }

  for (const problem of getAllLldProblems()) {
    const content = (problem as unknown as { content: ProblemContent | string }).content;
    if (typeof content === "string" || !content.quickCard) {
      missing[`lld:${problem.slug}`] = 1;
      continue;
    }
    cards++;
    checkCard(problem.slug, "lld", content.quickCard, fs.readFileSync(path.join(ROOT, "content/machine-coding/problems", `${problem.slug}.tsx`), "utf8"));
  }
  for (const problem of getAllLldProblems()) {
    const content = (problem as unknown as { content: ProblemContent | string }).content;
    if (typeof content !== "string" && content.variantOf) checkVariant(problem.slug, "lld", content.variantOf, lldTitles);
  }
}

function scanFolder(folder: string) {
  const files = fs.readdirSync(folder).filter((f) => f.endsWith(".json")).sort();
  for (const file of files) {
    const slug = file.replace(/\.json$/, "");
    let card: QuickCard;
    try {
      card = JSON.parse(fs.readFileSync(path.join(folder, file), "utf8")) as QuickCard;
    } catch (err) {
      fail(slug, `invalid JSON: ${(err as Error).message}`);
      continue;
    }
    const sourceFile = card.kind === "hld" ? path.join(ROOT, "content/system-design/problems", slug, "content.tsx") : path.join(ROOT, "content/machine-coding/problems", `${slug}.tsx`);
    if (!fs.existsSync(sourceFile)) {
      fail(slug, `no problem found at ${path.relative(ROOT, sourceFile)}`);
      continue;
    }
    cards++;
    checkCard(slug, card.kind, card, fs.readFileSync(sourceFile, "utf8"));
  }
  console.log(`Checked ${files.length} card file(s) in ${folder}.`);
}

function main() {
  if (cardsFolder) scanFolder(cardsFolder);
  else scanRegistries();

  if (errors.length > 0) {
    console.error(`Quick card errors (${errors.length}):`);
    errors.forEach((e) => console.error(`  - ${e}`));
    process.exit(1);
  }

  if (cardsFolder) {
    console.log(`All ${cards} card file(s) are valid.`);
    return;
  }

  if (updateBaseline) {
    const grown = diffAgainstBaseline(missing, loadBaseline(BASELINE_FILE)).regressions;
    if (grown.length > 0 && !allowGrow) {
      console.error(`Refusing to grow the baseline. These problems have no card: ${grown.sort().join(", ")}`);
      process.exit(1);
    }
    saveBaseline(BASELINE_FILE, missing, "Problems that do not have a quick card yet. Entries may only be removed. Regenerate with: bun run validate:quick-cards --update-baseline");
    console.log(`Baseline updated: ${Object.keys(missing).length} problem(s) still without a card.`);
    return;
  }

  const diff = diffAgainstBaseline(missing, loadBaseline(BASELINE_FILE));
  let failed = false;
  if (diff.regressions.length > 0) {
    failed = true;
    console.error(`Problems without a quick card that are not in the baseline (${diff.regressions.length}):`);
    diff.regressions.sort().forEach((key) => console.error(`  - ${key}`));
    console.error("Add a card (see content-types.ts QuickCard), or the problem will not pass CI.");
  }
  if (diff.improvements.length > 0) {
    const message = `${diff.improvements.length} baselined problem(s) now have a card. Lock in the progress with --update-baseline and commit the baseline.`;
    if (strict) {
      failed = true;
      console.error(message);
    } else {
      console.log(message);
    }
  }
  console.log(`Quick cards: ${cards} present and valid, ${Object.keys(missing).length} problem(s) still without one.`);
  if (failed) process.exit(1);
  console.log("Quick card validation passed.");
}

main();
