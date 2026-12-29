import fs from "node:fs";
import path from "node:path";
import { getAllCurriculumGuides } from "../lib/curriculum-content";
import { getAllConcepts } from "../content/system-design/core-concepts/registry";

const errors: string[] = [];
const briefDir = path.join(process.cwd(), "content/system-design/curriculum/briefs");
const briefs = fs.existsSync(briefDir) ? fs.readdirSync(briefDir).filter((file) => file.endsWith(".md")) : [];
const covered = new Set<number>();
for (const file of briefs) {
  const text = fs.readFileSync(path.join(briefDir, file), "utf8");
  for (const match of text.matchAll(/^## (\d+)(?:\.|\s)/gm)) covered.add(Number(match[1]));
}
for (let i = 1; i <= 119; i++) if (!covered.has(i)) errors.push(`Missing reviewed design brief for problem ${i}`);

for (const kind of ["technologies", "playbooks"] as const) {
  const guides = getAllCurriculumGuides(kind);
  const orders = new Set<number>();
  for (const guide of guides) {
    if (orders.has(guide.order)) errors.push(`${kind}: duplicate order ${guide.order}`);
    orders.add(guide.order);
    if (!guide.title || !guide.summary || guide.sections.length < 3) errors.push(`${kind}/${guide.slug}: incomplete guide`);
    for (const section of guide.sections) if (!section.title || !section.content) errors.push(`${kind}/${guide.slug}: empty section`);
  }
}

const concepts = getAllConcepts();
if (concepts.length !== 42) errors.push(`Expected 42 Design Primitives, found ${concepts.length}`);
for (const concept of concepts) {
  const file = path.join(process.cwd(), "content/system-design/core-concepts", concept.slug, "content.tsx");
  const source = fs.readFileSync(file, "utf8");
  for (const heading of ["What It Is", "Core Mental Model", "Why It Matters in HLD", "Common HLD Usage", "Decision Signals"]) {
    if (source.includes(`title: "${heading}`)) errors.push(`${concept.slug}: legacy generic heading ${heading}`);
  }
}
if (errors.length) {
  errors.forEach((error) => console.error(error));
  process.exit(1);
}
console.log(`Validated ${briefs.length} brief files covering ${covered.size} problems, ${concepts.length} primitives, and both guide registries.`);
