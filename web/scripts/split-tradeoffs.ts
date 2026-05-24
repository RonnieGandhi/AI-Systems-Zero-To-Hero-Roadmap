import fs from "node:fs";
import path from "node:path";

const PROBLEMS_DIR = path.join(process.cwd(), "content/system-design/problems");

function getFiles(dir: string): string[] {
  const results: string[] = [];
  const list = fs.readdirSync(dir);
  for (const file of list) {
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);
    if (stat && stat.isDirectory()) {
      results.push(...getFiles(filePath));
    } else if (file === "content.tsx") {
      results.push(filePath);
    }
  }
  return results;
}

function processFile(filePath: string) {
  const rawText = fs.readFileSync(filePath, "utf8");
  
  // Find the index of type: "trade-offs"
  const tradeOffsIndex = rawText.indexOf('type: "trade-offs"');
  if (tradeOffsIndex === -1) {
    return;
  }

  const beforeTradeOffs = rawText.substring(0, tradeOffsIndex);
  let tradeOffsContent = rawText.substring(tradeOffsIndex);

  let modified = false;
  
  // Replace each <p> block in tradeOffsContent
  tradeOffsContent = tradeOffsContent.replace(/<p style=\{\{[\s\S]*?\}\}>([\s\S]*?)<\/p>|<p>([\s\S]*?)<\/p>/g, (pBlock, styleInner, noStyleInner) => {
    const innerContent = styleInner || noStyleInner;
    if (!innerContent) return pBlock;

    const strongRegex = /<strong>([\s\S]*?)<\/strong>/g;
    const matches = Array.from(innerContent.matchAll(strongRegex));
    if (matches.length < 2) {
      return pBlock;
    }

    const splitPoints: number[] = [];
    strongRegex.lastIndex = 0;
    let match;
    
    while ((match = strongRegex.exec(innerContent)) !== null) {
      const idx = match.index;
      // Skip the first strong tag if it's at the start of the paragraph
      if (idx === 0 || innerContent.substring(0, idx).trim() === "") {
        continue;
      }
      
      // Heuristic: only split if the strong tag is preceded by punctuation and spaces (like . or : or —)
      const prefix = innerContent.substring(0, idx);
      if (/[.!?—:]\s*$/.test(prefix)) {
        splitPoints.push(idx);
      }
    }

    if (splitPoints.length === 0) {
      return pBlock;
    }

    // Split the innerContent at the splitPoints
    const parts: string[] = [];
    let lastIdx = 0;
    for (const point of splitPoints) {
      parts.push(innerContent.substring(lastIdx, point).trim());
      lastIdx = point;
    }
    parts.push(innerContent.substring(lastIdx).trim());

    const cleanedParts = parts.filter(p => p.length > 0);

    // Reconstruct as multiple <p> tags, adding a margin-top style to all subsequent parts to create an intuitive 1-line gap
    const newPBlocks = cleanedParts.map((part, index) => {
      if (index === 0) {
        // Keep the original style if there was one, or default to no style for the first paragraph
        return pBlock.startsWith("<p style=") ? `<p style={{ marginTop: "1rem" }}>${part}</p>` : `<p>${part}</p>`;
      }
      return `<p style={{ marginTop: "1rem" }}>${part}</p>`;
    }).join("\n            ");
    
    modified = true;
    return newPBlocks;
  });

  if (modified) {
    const finalContent = beforeTradeOffs + tradeOffsContent;
    fs.writeFileSync(filePath, finalContent, "utf8");
    console.log("Processed and updated:", path.basename(path.dirname(filePath)));
  }
}

function main() {
  console.log("Scanning system-design problems directory:", PROBLEMS_DIR);
  const files = getFiles(PROBLEMS_DIR);
  console.log(`Found ${files.length} content.tsx files.`);
  
  for (const file of files) {
    try {
      processFile(file);
    } catch (e) {
      console.error(`Error processing file ${file}:`, e);
    }
  }
  console.log("Done!");
}

main();
