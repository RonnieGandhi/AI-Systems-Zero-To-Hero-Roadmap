import { readdirSync, readFileSync, writeFileSync, statSync } from "fs";
import { join } from "path";

const dir = "c:\\Users\\Ronnie R Gandhi\\Documents\\HLD-Prep\\web\\content\\system-design\\core-concepts";

function processDirectory(currentDir: string) {
  const files = readdirSync(currentDir);
  for (const file of files) {
    const fullPath = join(currentDir, file);
    if (statSync(fullPath).isDirectory()) {
      processDirectory(fullPath);
    } else if (file === "content.tsx") {
      let content = readFileSync(fullPath, "utf-8");
      
      // Regex to find the spans we previously aligned and replace them with a p tag using mt-1 and regular bold text
      const spanRegex = /<span\s+className="text-xs\s+font-bold\s+(?:text-accent-2|text-accent|text-blue-400|tracking-wider\s+uppercase\s+text-accent)\s+font-sans">([^<]*)<\/span>/g;
      
      if (spanRegex.test(content)) {
        console.log(`Converting span to p tag in: ${fullPath}`);
        const updatedContent = content.replace(spanRegex, '<p className="text-xs font-bold mt-1">$1</p>');
        writeFileSync(fullPath, updatedContent, "utf-8");
      }
    }
  }
}

processDirectory(dir);
console.log("Span-to-p tag layout conversion complete!");
