import fs from "node:fs";
import path from "node:path";

const PATTERNS_DIR = path.resolve(process.cwd(), "..", "machine-coding", "design-patterns");
const TARGET_DIR = path.resolve(process.cwd(), "content", "machine-coding", "design-patterns");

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

const files = fs.readdirSync(PATTERNS_DIR).filter(f => f.endsWith(".md") && f.toLowerCase() !== "readme.md");

const imports: string[] = [];
const registrations: string[] = [];

files.forEach(file => {
  const sourcePath = path.join(PATTERNS_DIR, file);
  const markdown = fs.readFileSync(sourcePath, "utf8");
  
  const title = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? file.replace(/\.md$/i, "");
  const lines = markdown.split("\n").map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith("#"));
  const summary = lines[0] ?? "Design pattern notes and interview-focused fundamentals.";
  
  // Escape backticks and dollar signs for template literals
  const escapedContent = markdown.replace(/`/g, "\\`").replace(/\$/g, "\\$");
  
  const slug = toSlug(file);
  const targetPath = path.join(TARGET_DIR, `${slug}.ts`);
  
  const code = `export const title = ${JSON.stringify(title)};
export const summary = ${JSON.stringify(summary)};
export const content = \`${escapedContent}\`;
`;

  fs.writeFileSync(targetPath, code, "utf8");
  console.log(`Converted ${file} -> ${slug}.ts`);
  
  const varName = `pattern_${slug.replace(/-/g, "_")}`;
  imports.push(`import * as ${varName} from "./${slug}";`);
  registrations.push(`registry.set("${slug}", ${varName});`);
});

const registryCode = `${imports.join("\n")}

const registry = new Map<string, { title: string, summary: string, content: string }>();

${registrations.join("\n")}

export function getPattern(slug: string) {
  return registry.get(slug);
}

export function getAllPatterns() {
  return Array.from(registry.entries()).map(([slug, data]) => ({ slug, ...data }));
}
`;

fs.writeFileSync(path.join(TARGET_DIR, "registry.ts"), registryCode, "utf8");
console.log("Registry generated!");
console.log("Migration complete!");
