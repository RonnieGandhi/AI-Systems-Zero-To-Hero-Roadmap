/**
 * Checks an article's whiteboards and writes a PNG of each so the layout can be looked at.
 * Usage: bun scripts/render-board.ts <slug> [outDir]
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { boardPanels } from "../lib/articles/panels";
import { parseArticle } from "../lib/articles/parse";
import { renderBoard } from "../lib/diagrams/board";

const [slug, outDir = "/tmp/boards"] = process.argv.slice(2);
if (!slug) {
  console.error("Usage: bun scripts/render-board.ts <slug> [outDir]");
  process.exit(1);
}
const source = readFileSync(path.join(process.cwd(), "content/system-design", slug.startsWith("guides/") ? "" : "articles", `${slug}.md`), "utf8");
const { core, depth } = parseArticle(source);
const all = [core, ...depth.map((block) => block.markdown)].join("\n");
const boards = [...all.matchAll(/^```board\n([\s\S]*?)^```$/gm)].map((match) => match[1]);
mkdirSync(outDir, { recursive: true });

for (const [index, text] of boards.entries()) {
  const board = renderBoard(text, index === 0 ? boardPanels(core) : []);
  const [, , width, height] = board.focus.split(" ").map(Number);
  const svg = path.join(outDir, `${path.basename(slug)}-${index + 1}.svg`);
  const png = svg.replace(/svg$/, "png");
  writeFileSync(svg, board.svg.replace("<svg ", `<svg width="${width}" height="${height}" `));
  const chrome = spawnSync(
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    [
      "--headless=new",
      `--user-data-dir=${path.join(outDir, `.chrome-${path.basename(slug)}`)}`,
      `--window-size=${width},${height}`,
      `--screenshot=${png}`,
      `file://${svg}`,
    ],
    { stdio: "ignore", timeout: 30000 },
  );
  console.log(`board ${index + 1}: ${chrome.status === 0 ? png : svg}`);
  for (const problem of board.problems) console.log(`  problem: ${problem}`);
}
if (boards.length === 0) console.log("no board blocks");
