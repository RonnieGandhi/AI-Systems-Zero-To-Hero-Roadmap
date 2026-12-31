/**
 * Checks the study notes in tracks/<track>/<module>/README.md against the roadmap and the site renderer.
 *
 *   tsx scripts/validate-track-modules.ts                 all modules
 *   tsx scripts/validate-track-modules.ts engineering/02- only paths containing a filter
 */
import fs from "node:fs";
import path from "node:path";
import { renderMermaid } from "../lib/diagrams/mermaid";
import { readRoadmap, TRACK_SOURCES } from "./lib/roadmap";

const REQUIRED_SECTIONS = [
  "Mental model",
  "How it works",
  "Trade-offs",
  "Failure modes and debugging",
  "Check your understanding",
  "Related topics",
];
const LANGUAGES = new Set([
  "mermaid", "text", "python", "bash", "yaml", "json", "sql", "go", "cpp", "c", "rust", "java", "http",
  "javascript", "typescript", "protobuf",
]);
const MIN_WORDS = 850;
const MAX_WORDS = 2800;

const PROSE_RULES: Array<[RegExp, string]> = [
  [/[—–]/, "em or en dash in prose"],
  [/→| -> | => /, "arrow in prose"],
  [/;\s+[A-Za-z]/, "semicolon joining clauses"],
  [/<\/?[a-z][^>]*>/i, "raw HTML does not render"],
  [/\$(?=\S)[^$\n]*(?<=\S)\$/, "LaTeX math does not render"],
  [/\[!(NOTE|TIP|WARNING|IMPORTANT|CAUTION)\]/, "GitHub alert syntax does not render"],
  [/https?:\/\//, "external URL"],
];
const FIGURE = /\d(?:[\d,.]*)\s?(?:ms|µs|seconds?|GB\/s|GB|GiB|TB|QPS|tokens\/s|%)(?![a-z])|\$\d/;

const filters = process.argv.slice(2);
const errors: string[] = [];
const review: string[] = [];
let checked = 0;

for (const track of TRACK_SOURCES) {
  for (const topic of readRoadmap(track.dir)) {
    if (filters.length && !filters.some((filter) => topic.file.includes(filter))) continue;
    const report = (message: string) => errors.push(`${topic.file}: ${message}`);
    if (!fs.existsSync(topic.file)) {
      report("missing");
      continue;
    }
    checked += 1;

    const lines = fs.readFileSync(topic.file, "utf8").split("\n");
    if (lines[0] !== `# ${topic.title}`) report(`line 1 must be "# ${topic.title}"`);
    if (!lines.slice(1, 5).some((line) => line.startsWith("> Study notes"))) {
      report('missing the "> Study notes" line under the title');
    }

    let fence: string | null = null;
    let words = 0;
    let diagrams = 0;
    const sections: Array<{ title: string; text: string }> = [{ title: "opening", text: "" }];

    lines.forEach((line, index) => {
      const marker = line.match(/^\s*```(\S*)\s*$/);
      if (marker) {
        if (fence === null) {
          fence = marker[1];
          if (!LANGUAGES.has(fence)) report(`line ${index + 1}: unsupported or missing code language "${fence}"`);
          if (fence === "mermaid") diagrams += 1;
        } else {
          fence = null;
        }
        return;
      }
      if (line.startsWith("## ")) {
        if (fence !== null) report(`line ${index + 1}: "## " inside a code block splits the page`);
        else sections.push({ title: line.slice(3).trim(), text: "" });
      }
      sections[sections.length - 1].text += `${line}\n`;
      if (fence !== null) return;

      const prose = line.replace(/`[^`]*`/g, "code");
      words += prose.split(/\s+/).filter((word) => /[A-Za-z0-9]/.test(word)).length;
      for (const [pattern, message] of PROSE_RULES) {
        if (pattern.test(prose)) report(`line ${index + 1}: ${message}`);
      }
      for (const [, target] of prose.matchAll(/\]\(([^)\s]+)\)/g)) {
        if (target.startsWith("#") || /^https?:/.test(target)) continue;
        const resolved = path.join(path.dirname(topic.file), target.split("#")[0]);
        if (!fs.existsSync(resolved)) report(`line ${index + 1}: broken link ${target}`);
      }
    });

    if (fence !== null) report("unclosed code fence");
    for (const [, source] of lines.join("\n").matchAll(/^```mermaid\n([\s\S]*?)^```/gm)) {
      for (const problem of renderMermaid(source).problems) report(`diagram: ${problem}`);
    }
    if (!diagrams) report("needs at least one mermaid diagram");
    if (words < MIN_WORDS || words > MAX_WORDS) report(`${words} words, expected ${MIN_WORDS} to ${MAX_WORDS}`);
    const titles = new Set(sections.map((section) => section.title.toLowerCase()));
    for (const required of REQUIRED_SECTIONS) {
      if (!titles.has(required.toLowerCase())) report(`missing section "## ${required}"`);
    }
    for (const section of sections) {
      if (FIGURE.test(section.text) && !section.text.includes("[SIMULATED]")) {
        review.push(`${topic.file} (${section.title}): figure without [SIMULATED]`);
      }
    }
  }
}

if (review.length) console.log(`Review (${review.length}):\n  ${review.join("\n  ")}`);
if (errors.length) console.log(`Errors (${errors.length}):\n  ${errors.join("\n  ")}`);
console.log(`${checked} modules checked, ${errors.length} errors, ${review.length} to review`);
process.exit(errors.length ? 1 : 0);
