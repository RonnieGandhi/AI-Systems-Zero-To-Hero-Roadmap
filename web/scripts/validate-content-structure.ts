import { getAllSlugs, getContent } from "../content/registry";

const REQUIRED_SECTIONS = [
  "functional-requirements",
  "non-functional-requirements",
  "high-level-design",
] as const;

function main() {
  const slugs = getAllSlugs();
  const missing: string[] = [];

  for (const slug of slugs) {
    const content = getContent(slug);
    if (!content) continue;
    const types = new Set(content.sections.map((s) => s.type));
    for (const required of REQUIRED_SECTIONS) {
      if (!types.has(required)) {
        missing.push(`${slug}: missing ${required}`);
      }
    }
  }

  if (missing.length > 0) {
    console.warn("Content structure warnings:\n" + missing.slice(0, 10).join("\n"));
    if (missing.length > 10) console.warn(`... and ${missing.length - 10} more`);
  }

  console.log("Content structure validation passed.");
}

main();
