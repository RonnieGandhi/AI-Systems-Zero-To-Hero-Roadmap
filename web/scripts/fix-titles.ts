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
  let lines = fs.readFileSync(filePath, "utf8").split('\n');
  let modified = false;

  for (const [type, meta] of Object.entries(HLD_SECTION_META)) {
    if (!meta || type === "component-deep-dive" || type === "preamble") continue;
    
    // find all lines with type: "the-type"
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes(`type: "${type}"`)) {
        // We found the type. Now search around this line (say +/- 10 lines) for the title: "..."
        // But only within the same object block.
        let foundTitle = false;
        
        // Search backwards
        for (let j = i; j >= Math.max(0, i - 10); j--) {
          if (lines[j].includes('title:')) {
            if (!lines[j].includes(`title: "${meta.title}"`)) {
              lines[j] = lines[j].replace(/title:\s*".*?"/, `title: "${meta.title}"`);
              modified = true;
            }
            foundTitle = true;
            break;
          }
          if (lines[j].includes('{') && j !== i) break; // Reached start of object
        }
        
        // Search forwards if not found backwards
        if (!foundTitle) {
          for (let j = i + 1; j <= Math.min(lines.length - 1, i + 10); j++) {
            if (lines[j].includes('title:')) {
              if (!lines[j].includes(`title: "${meta.title}"`)) {
                lines[j] = lines[j].replace(/title:\s*".*?"/, `title: "${meta.title}"`);
                modified = true;
              }
              break;
            }
            if (lines[j].includes('}') && j !== i) break; // Reached end of object
          }
        }
      }
    }
  }

  if (modified) {
    fs.writeFileSync(filePath, lines.join('\n'), "utf8");
    console.log(`Fixed titles in ${dir}`);
    totalFixed++;
  }
}
console.log(`Done. Fixed ${totalFixed} files.`);
