import fs from "fs";
import path from "path";
import { HLD_SECTION_META } from "../content/system-design/hld-section-meta";

const ROOT = process.cwd();
const PROBLEMS_DIR = path.join(ROOT, "content/system-design/problems");

const dirs = fs
  .readdirSync(PROBLEMS_DIR)
  .filter((d) => fs.statSync(path.join(PROBLEMS_DIR, d)).isDirectory());

let totalFixed = 0;

for (const dir of dirs) {
  const filePath = path.join(PROBLEMS_DIR, dir, "content.tsx");
  if (!fs.existsSync(filePath)) continue;
  let content = fs.readFileSync(filePath, "utf8");
  let modified = false;

  for (const [type, meta] of Object.entries(HLD_SECTION_META)) {
    if (!meta || type === "component-deep-dive" || type === "preamble") continue;
    const count = (content.match(new RegExp(`type: "${type}"`, "g")) || []).length;
    if (count !== 1) continue;

    if (!content.includes(`title: "${meta.title}"`) && content.includes(`type: "${type}"`)) {
      // Look for the block of text around type: "..."
      // Find the index of type: "the-type"
      const typeIndex = content.indexOf(`type: "${type}"`);
      if (typeIndex !== -1) {
        // Search backwards and forwards 200 chars for title: "..."
        const start = Math.max(0, typeIndex - 200);
        const end = Math.min(content.length, typeIndex + 200);
        const snippet = content.substring(start, end);
        
        const updatedSnippet = snippet.replace(/title:\s*".*?"/, `title: "${meta.title}"`);
        if (snippet !== updatedSnippet) {
          content = content.substring(0, start) + updatedSnippet + content.substring(end);
          modified = true;
        }
      }
    }
  }

  if (modified) {
    fs.writeFileSync(filePath, content, "utf8");
    console.log(`Fixed titles in ${dir}`);
    totalFixed++;
  }
}
console.log(`Done. Fixed ${totalFixed} files.`);
