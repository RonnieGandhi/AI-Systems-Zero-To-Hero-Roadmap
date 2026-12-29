import fs from "node:fs";
import path from "node:path";
import { getAllSlugs, getContent } from "../content/registry";

const briefs = new Map<number, string>();
const directory = path.join(process.cwd(), "content/system-design/curriculum/briefs");
for (const file of fs.readdirSync(directory).filter((name) => name.endsWith(".md"))) {
  const text = fs.readFileSync(path.join(directory, file), "utf8");
  const headings = [...text.matchAll(/^## (\d+)\D.*$/gm)];
  for (let i = 0; i < headings.length; i++) {
    const match = headings[i];
    const order = Number(match[1]);
    const start = match.index ?? 0;
    const end = i + 1 < headings.length ? headings[i + 1].index : text.length;
    briefs.set(order, text.slice(start, end));
  }
}

const errors: string[] = [];
const required = ["FR", "NFR", "Entities", "Correctness", "Preferred", "Tradeoffs"];
for (const slug of getAllSlugs()) {
  const order = getContent(slug)?.order;
  const brief = order ? briefs.get(order) : undefined;
  if (!order || !brief) { errors.push(`${slug}: no reviewed brief`); continue; }
  if (!brief.includes(slug)) errors.push(`${slug}: brief slug mismatch`);
  for (const field of required) if (!brief.toLowerCase().includes(field.toLowerCase())) errors.push(`${slug}: missing ${field} analysis`);
  if (!/(?:topology|Compact graph)/i.test(brief)) errors.push(`${slug}: missing topology analysis`);
  if (!/(?:\*\*(?:Resolve|Review flags|Resolve before authoring)|Caveats to resolve|Contradictions)/i.test(brief)) errors.push(`${slug}: missing resolution/review analysis`);
}
if (briefs.size !== 119) errors.push(`Expected 119 briefs, found ${briefs.size}`);
if (errors.length) { errors.forEach((error) => console.error(error)); process.exit(1); }
console.log("All 119 briefs have slug, requirements, entities, invariants, architecture, tradeoffs, topology, and review analysis.");
