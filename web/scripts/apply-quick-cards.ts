/**
 * Renders quick card JSON files into the problem content files.
 *
 * Authoring happens in a scratch folder of <slug>.json files so a card can be validated before it
 * touches source. Applying is idempotent: an existing quickCard block is replaced, never duplicated.
 *
 * Run: bun run apply:quick-cards <folder-of-json>
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const HLD_DIR = path.join(ROOT, "content/system-design/problems");
const LLD_DIR = path.join(ROOT, "content/machine-coding/problems");

const js = (value: string) => JSON.stringify(value);

function renderCard(card: Record<string, unknown>): string {
  const out: string[] = ["  quickCard: {", `    kind: ${js(card.kind as string)},`];
  const strings = (items: unknown) => (items as string[]).map((s) => `      ${js(s)},`);
  const pairs = (items: unknown, a: string, b: string) =>
    (items as Array<Record<string, string>>).map((o) => `      { ${a}: ${js(o[a])}, ${b}: ${js(o[b])} },`);

  if (card.kind === "hld") {
    out.push(`    archetype: ${js(card.archetype as string)},`);
    out.push("    decisions: [", ...pairs(card.decisions, "choice", "why"), "    ],");
    out.push("    numbers: [", ...pairs(card.numbers, "label", "value"), "    ],");
    out.push("    failures: [", ...pairs(card.failures, "what", "fix"), "    ],");
    out.push("    followUps: [", ...strings(card.followUps), "    ],");
  } else {
    out.push("    entities: [", ...strings(card.entities), "    ],");
    out.push("    patterns: [", ...pairs(card.patterns, "pattern", "where"), "    ],");
    out.push(`    keyIdea: ${js(card.keyIdea as string)},`);
    out.push(`    hazard: ${js(card.hazard as string)},`);
    out.push("    extensions: [", ...strings(card.extensions), "    ],");
  }
  out.push("  },");
  return out.join("\n") + "\n";
}

function contentFile(slug: string, kind: string): string {
  return kind === "hld" ? path.join(HLD_DIR, slug, "content.tsx") : path.join(LLD_DIR, `${slug}.tsx`);
}

function main() {
  const folder = process.argv[2];
  if (!folder) throw new Error("usage: apply-quick-cards <folder-of-json>");
  const files = fs.readdirSync(folder).filter((f) => f.endsWith(".json")).sort();
  let applied = 0;

  for (const file of files) {
    const slug = file.replace(/\.json$/, "");
    const card = JSON.parse(fs.readFileSync(path.join(folder, file), "utf8")) as Record<string, unknown>;
    const target = contentFile(slug, card.kind as string);
    if (!fs.existsSync(target)) throw new Error(`${slug}: no content file at ${target}`);

    let src = fs.readFileSync(target, "utf8");
    src = src.replace(/\n  quickCard: \{\n[\s\S]*?\n  \},\n/, "\n");
    const anchor = new RegExp(`(export const content: ProblemContent = \\{\\n  slug: "${slug}",\\n)`);
    if (!anchor.test(src)) throw new Error(`${slug}: could not find the content export anchor`);
    src = src.replace(anchor, (m) => m + renderCard(card));
    fs.writeFileSync(target, src);
    applied++;
  }
  console.log(`Applied ${applied} quick card(s).`);
}

main();
