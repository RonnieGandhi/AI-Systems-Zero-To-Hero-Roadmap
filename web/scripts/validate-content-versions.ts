import fs from "node:fs";
import path from "node:path";
import { getAllSlugs, getContent } from "../content/registry";
import { getConcept } from "../content/system-design/core-concepts/registry";
import { getCurriculumGuide } from "../lib/curriculum-content";

const required = ["functional-requirements", "non-functional-requirements", "capacity-estimations", "high-level-design", "api-design", "data-model", "component-deep-dive", "fault-tolerance", "trade-offs"];
const errors: string[] = [];
let converted = 0;
for (const slug of getAllSlugs()) {
  const content = getContent(slug);
  if (!content) { errors.push(`${slug}: no content`); continue; }
  if (!content.versions) continue;
  converted++;
  const { interview, "deep-dive": deepDive } = content.versions;
  if (!interview || !deepDive) { errors.push(`${slug}: both Interview and Engineering Deep Dive are required`); continue; }
  const types = interview.sections.map((section) => section.type);
  for (const type of required) if (!types.includes(type as never)) errors.push(`${slug}: Interview is missing ${type}`);
  if (interview.sections === deepDive.sections) errors.push(`${slug}: Interview must not share the full section array`);
  if (!interview.quickCard || interview.quickCard === deepDive.quickCard) errors.push(`${slug}: Interview needs its own recall card`);
  if (deepDive.sections.length !== content.sections.length || deepDive.sections.some((section, i) => section !== content.sections[i])) errors.push(`${slug}: Engineering Deep Dive must preserve the original section objects`);
  const interviewSource = fs.readFileSync(path.join(process.cwd(), "content/system-design/problems", slug, "interview.tsx"), "utf8");
  if (interviewSource.includes('from "./content"') || interviewSource.includes('from "./deep-dive"')) errors.push(`${slug}: Interview must not import the full article`);
  if (/Entry Level|Senior Level|Staff Level|see (?:the )?(?:Staff|Engineering Deep Dive) for the basic/i.test(interviewSource)) errors.push(`${slug}: legacy or cross-view framing`);
  if (!fs.existsSync(path.join(process.cwd(), "content/system-design/problems", slug, "interview-graph.ts"))) errors.push(`${slug}: missing original architecture graph`);
  for (const kind of ["concepts", "technologies", "playbooks"] as const) {
    const links = content.curriculum?.[kind];
    if (!links?.length) { errors.push(`${slug}: missing ${kind} curriculum links`); continue; }
    if (new Set(links.map((link) => link.slug)).size !== links.length) errors.push(`${slug}: duplicate ${kind} links`);
    for (const link of links) {
      const target = kind === "concepts" ? getConcept(link.slug) : getCurriculumGuide(kind, link.slug);
      if (!target) errors.push(`${slug}: unresolved ${kind} guide ${link.slug}`);
      else if (target.title !== link.title) errors.push(`${slug}: title mismatch for ${link.slug}`);
      if (!link.reason.trim()) errors.push(`${slug}: reason missing for ${link.slug}`);
    }
  }
}
if (!converted) errors.push("No converted Interview problems found");
if (process.argv.includes("--all") && converted !== 119) errors.push(`Expected 119 converted problems, found ${converted}`);
if (errors.length) {
  errors.forEach((error) => console.error(error));
  process.exit(1);
}
console.log(`Validated ${converted} two-view HLD problem(s).`);
