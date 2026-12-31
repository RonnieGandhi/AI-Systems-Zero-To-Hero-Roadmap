/**
 * Checks Markdown articles: shape, length, guide links, diagrams and text that must not be published.
 * Usage: bun scripts/validate-articles.ts [slug...]
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseArticle } from "../lib/articles/parse";
import { renderBoard } from "../lib/diagrams/board";

const root = process.cwd();
const dir = path.join(root, "content/system-design/articles");
const GUIDES: Record<string, string> = {
  "core-concepts": "content/system-design/core-concepts",
  playbooks: "content/system-design/playbooks",
  technologies: "content/system-design/technologies",
};
const BANNED = /hello ?interview|content\.txt|\blinkedin interview|\breported by\b|\d+ reports?\)|interviewbit|\(assume\)/i;
const CORE_WORDS = { min: 2200, max: 4000 };
const DEEP_DIVE_MIN_WORDS = 1000;
const GUIDE_WORDS = { min: 1300, max: 3500 };
const GUIDE_SECTIONS: Record<string, string[]> = {
  concepts: ["Why it matters", "How it works", "Choosing and trade-offs", "Failure modes"],
  playbooks: ["The problem", "Solutions, simplest first", "Hard parts", "Trade-offs"],
  technologies: ["When to reach for it", "How it works", "Scaling and failure", "When not to use it"],
};
const SECTIONS = [
  "Functional requirements",
  "Non-functional requirements",
  "Capacity estimates",
  "Core entities",
  "API design",
  "High-level design",
  "Deep dives",
  "Trade-offs",
  "What costs candidates the offer",
  "60-second recall",
];
const MAX_DIAGRAM_COLUMNS = 84;

const LINK_N = new Set("│║┊┆└┘├┤┴┼╰╯╚╝╠╣╩╬▲△");
const LINK_S = new Set("│║┊┆┌┐├┤┬┼╭╮╔╗╠╣╦╬▼▽");
const LINK_E = new Set("─━═┄┌└├┬┴┼╭╰╔╚╠╦╩╬▶▷");
const LINK_W = new Set("─━═┄┐┘┤┬┴┼╮╯╗╝╣╦╩╬◀◁");

/** Finds line characters that point at empty space, the usual sign of a misaligned box or arrow. */
function danglingLines(diagram: string): string[] {
  const grid = diagram.split("\n").map((line) => Array.from(line));
  const problems: string[] = [];
  grid.forEach((row, r) =>
    row.forEach((ch, c) => {
      // Arrowheads are targets, so only true line characters are checked.
      if ("▲△▼▽▶▷◀◁".includes(ch)) return;
      const gap = (nr: number, nc: number) => (grid[nr]?.[nc] ?? " ") === " ";
      if (
        (LINK_N.has(ch) && gap(r - 1, c)) ||
        (LINK_S.has(ch) && gap(r + 1, c)) ||
        (LINK_E.has(ch) && gap(r, c + 1)) ||
        (LINK_W.has(ch) && gap(r, c - 1))
      ) {
        problems.push(`row ${r + 1} col ${c + 1} '${ch}'`);
      }
    }),
  );
  return problems;
}

/** Rules every published page must meet. */
function checkCommon(source: string, fail: (message: string) => void) {
  const banned = source.match(BANNED);
  if (banned) fail(`contains "${banned[0]}"`);

  const prose = source.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "").replace(/&[a-z]+;/g, "");
  if (prose.includes("—")) fail("em dash in prose");
  if (prose.includes(";")) fail("semicolon in prose");

  const guideLinks = [...source.matchAll(/\]\(\/system-design\/(core-concepts|playbooks|technologies)\/([a-z0-9-]+)/g)];
  for (const [, kind, guide] of guideLinks) {
    const base = path.join(root, GUIDES[kind], guide);
    if (!existsSync(base) && !existsSync(`${base}.tsx`)) fail(`broken guide link ${kind}/${guide}`);
  }
  for (const [, problem] of source.matchAll(/\]\(\/system-design\/problems\/([a-z0-9-]+)/g)) {
    if (!existsSync(path.join(root, "content/system-design/problems", problem))) fail(`broken problem link ${problem}`);
  }

  const images = [...source.matchAll(/\/diagrams\/[A-Za-z0-9/_.-]+\.svg/g)];
  for (const [asset] of images) {
    if (!existsSync(path.join(root, "public", asset))) fail(`missing diagram ${asset}`);
  }
  const diagrams = [...source.matchAll(/^```diagram\n([\s\S]*?)^```$/gm)].map((match) => match[1].replace(/\n$/, ""));
  const boards = [...source.matchAll(/^```board\n([\s\S]*?)^```$/gm)].map((match) => match[1]);
  boards.forEach((board, index) => {
    for (const problem of renderBoard(board).problems) fail(`board ${index + 1}: ${problem}`);
  });
  diagrams.forEach((diagram, index) => {
    const columns = Math.max(...diagram.split("\n").map((line) => Array.from(line).length));
    if (columns > MAX_DIAGRAM_COLUMNS) fail(`diagram ${index + 1} is ${columns} columns, max ${MAX_DIAGRAM_COLUMNS}`);
    const dangling = danglingLines(diagram);
    if (dangling.length) fail(`diagram ${index + 1} has loose lines at ${dangling.slice(0, 4).join(", ")}`);
  });
}

function countWords(text: string) {
  return text.replace(/```[\s\S]*?```/g, " ").split(/\s+/).filter(Boolean).length;
}

const wanted = process.argv.slice(2);
const files = readdirSync(dir)
  .filter((file) => file.endsWith(".md"))
  .filter((file) => wanted.length === 0 || wanted.includes(file.replace(/\.md$/, "")));
const failures: string[] = [];


for (const file of files) {
  const source = readFileSync(path.join(dir, file), "utf8");
  const slug = file.replace(/\.md$/, "");
  const fail = (message: string) => failures.push(`${file}: ${message}`);
  let parsed;
  try {
    parsed = parseArticle(source);
  } catch (error) {
    fail((error as Error).message);
    continue;
  }
  const { core, depth } = parsed;

  if (!existsSync(path.join(root, "content/system-design/problems", slug))) fail("no problem with this slug");
  const words = countWords(core);
  if (words < CORE_WORDS.min || words > CORE_WORDS.max) fail(`core is ${words} words, expected ${CORE_WORDS.min}-${CORE_WORDS.max}`);
  if (depth.length < 3 || depth.length > 7) fail(`${depth.length} depth blocks, expected 3-7`);
  if (!core.includes("**The answer in 30 seconds.**")) fail("missing the 30-second answer");
  const headings = [...core.replace(/```[\s\S]*?```/g, "").matchAll(/^## (.+)$/gm)].map((match) => match[1].trim());
  if (headings.join("|") !== SECTIONS.join("|")) {
    const missing = SECTIONS.filter((name) => !headings.includes(name));
    const extra = headings.filter((name) => !SECTIONS.includes(name));
    fail(`## headings must be exactly the standard set in order. Missing: ${missing.join(", ") || "none"}. Extra: ${extra.join(", ") || "none"}`);
  }
  checkCommon(source, fail);
  const guideLinks = [...source.matchAll(/\]\(\/system-design\/(core-concepts|playbooks|technologies)\/([a-z0-9-]+)/g)];
  if (guideLinks.length < 3) fail("link at least 3 primitives, playbooks or field guides");
  const dives = core.slice(core.indexOf("\n## Deep dives"), core.indexOf("\n## Trade-offs"));
  const diveWords = countWords(dives);
  if (diveWords < DEEP_DIVE_MIN_WORDS) fail(`deep dives are ${diveWords} words, expected at least ${DEEP_DIVE_MIN_WORDS}`);
  if ((dives.match(/^### /gm) ?? []).length < 4) fail("deep dives need at least 4 '###' questions");
  if (!/^```(board|diagram)$|!\[|^\|---/m.test(dives)) fail("deep dives need at least one figure or table");
  const design = core.slice(core.indexOf("\n## High-level design"), core.indexOf("\n## Deep dives"));
  if (!/^```board$/m.test(design) && !design.includes(`/diagrams/hld/${slug}/architecture`)) {
    fail("'## High-level design' needs a ```board whiteboard under '### Draw this'");
  }
  if (!/^### Draw this$/m.test(design)) fail("missing '### Draw this' in High-level design");
}

const guideRoot = path.join(root, "content/system-design/guides");
const guideFiles: { kind: string; file: string }[] = Object.keys(GUIDE_SECTIONS).flatMap((kind) => {
  const folder = path.join(guideRoot, kind);
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((file) => file.endsWith(".md") && (wanted.length === 0 || wanted.includes(file.replace(/\.md$/, ""))))
    .map((file) => ({ kind, file }));
});

for (const { kind, file } of guideFiles) {
  const source = readFileSync(path.join(guideRoot, kind, file), "utf8");
  const slug = file.replace(/\.md$/, "");
  const fail = (message: string) => failures.push(`guides/${kind}/${file}: ${message}`);
  let parsed;
  try {
    parsed = parseArticle(source);
  } catch (error) {
    fail((error as Error).message);
    continue;
  }
  const { core, depth } = parsed;
  const base = path.join(root, GUIDES[kind === "concepts" ? "core-concepts" : kind], slug);
  if (!existsSync(base) && !existsSync(`${base}.tsx`)) fail("no page with this slug");

  const words = countWords(core);
  if (words < GUIDE_WORDS.min || words > GUIDE_WORDS.max) fail(`core is ${words} words, expected ${GUIDE_WORDS.min}-${GUIDE_WORDS.max}`);
  if (depth.length < 3 || depth.length > 6) fail(`${depth.length} depth blocks, expected 3-6`);
  if (!core.includes("**The answer in 30 seconds.**")) fail("missing the 30-second answer");

  const headings = [...core.replace(/```[\s\S]*?```/g, "").matchAll(/^## (.+)$/gm)].map((match) => match[1].trim());
  const required = [...GUIDE_SECTIONS[kind], "Common interview mistakes", "60-second recall"];
  const positions = required.map((name) => headings.indexOf(name));
  const missing = required.filter((_, i) => positions[i] < 0);
  if (missing.length) fail(`missing ## headings: ${missing.join(", ")}`);
  else if (positions.some((p, i) => i > 0 && p < positions[i - 1])) fail(`## headings out of order, expected: ${required.join(", ")}`);

  checkCommon(source, fail);
  const related = [...source.matchAll(/\]\(\/system-design\/(?:core-concepts|playbooks|technologies)\/([a-z0-9-]+)/g)];
  if (new Set(related.map((match) => match[1])).size < 2) fail("link at least 2 related guides");
  if (!/^```(board|diagram)$/m.test(source)) fail("no figure");
  const problemLinks = new Set([...source.matchAll(/\]\(\/system-design\/problems\/([a-z0-9-]+)/g)].map((match) => match[1]));
  if (problemLinks.size < 2) fail("link at least 2 problems where this is applied");
}

for (const slug of wanted) {
  if (!files.includes(`${slug}.md`) && !guideFiles.some((guide) => guide.file === `${slug}.md`)) failures.push(`${slug}.md: missing`);
}

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`Checked ${files.length} article(s) and ${guideFiles.length} guide(s).`);
