import fs from "node:fs";
import path from "node:path";

const PROBLEMS_DIR = path.resolve(process.cwd(), "..", "machine-coding", "problems");
const TARGET_DIR = path.resolve(process.cwd(), "content", "machine-coding", "problems");

function toSlug(filename: string): string {
  return filename
    .replace(/\.md$/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

if (!fs.existsSync(TARGET_DIR)) {
  fs.mkdirSync(TARGET_DIR, { recursive: true });
}

const files = fs.readdirSync(PROBLEMS_DIR).filter(f => f.endsWith(".md") && f.toLowerCase() !== "readme.md");

const imports: string[] = [];
const registrations: string[] = [];

files.forEach(file => {
  const sourcePath = path.join(PROBLEMS_DIR, file);
  const markdown = fs.readFileSync(sourcePath, "utf8");
  
  const parts = markdown.split("---");
  let category = "Other";
  let difficulty = 0;
  let keyFocus = "";
  let body = markdown;
  
  if (parts.length >= 3) {
    const frontmatter = parts[1];
    body = parts.slice(2).join("---").trim();
    
    category = frontmatter.match(/^category:\s*(.+)$/m)?.[1]?.trim() ?? "Other";
    difficulty = Number(frontmatter.match(/^difficulty:\s*(.+)$/m)?.[1]?.trim() ?? "0");
    keyFocus = frontmatter.match(/^keyFocus:\s*(.+)$/m)?.[1]?.trim() ?? "";
    
    // Remove quotes if present
    keyFocus = keyFocus.replace(/^["']|["']$/g, "");
    category = category.replace(/^["']|["']$/g, "");
  }
  
  const title = body.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? file.replace(/\.md$/i, "");
  const lines = body.split("\n").map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith("#"));
  const summary = lines[0] ?? "Machine coding problem statement.";
  
  // Escape backticks and dollar signs for template literals
  const escapedContent = body.replace(/`/g, "\\`").replace(/\$/g, "\\$");
  
  const slug = toSlug(file);
  const targetPath = path.join(TARGET_DIR, `${slug}.ts`);
  
  const code = `export const title = ${JSON.stringify(title)};
export const summary = ${JSON.stringify(summary)};
export const category = ${JSON.stringify(category)};
export const difficulty = ${difficulty};
export const keyFocus = ${JSON.stringify(keyFocus)};
export const content = \`${escapedContent}\`;
`;

  fs.writeFileSync(targetPath, code, "utf8");
  console.log(`Converted ${file} -> ${slug}.ts`);
  
  const varName = `problem_${slug.replace(/-/g, "_")}`;
  imports.push(`import * as ${varName} from "./${slug}";`);
  registrations.push(`registry.set("${slug}", ${varName});`);
});

const registryCode = `${imports.join("\n")}

const registry = new Map<string, { title: string, summary: string, category: string, difficulty: number, keyFocus: string, content: string }>();

${registrations.join("\n")}

export function getProblem(slug: string) {
  return registry.get(slug);
}

export function getAllProblems() {
  return Array.from(registry.entries()).map(([slug, data]) => ({ slug, ...data }));
}
`;

fs.writeFileSync(path.join(TARGET_DIR, "registry.ts"), registryCode, "utf8");
console.log("Registry generated!");
console.log("Migration complete!");
