import fs from "node:fs";
import path from "node:path";
import { getAllSlugs, getContent } from "../content/registry";
import { renderArchitectureGraph, validateArchitectureGraph } from "../content/system-design/architecture-graph";

async function main() {
const outDir = path.join(process.cwd(), "public/diagrams/system-design");
fs.mkdirSync(outDir, { recursive: true });
let graphs = 0;
const errors: string[] = [];
const checkOnly = process.argv.includes("--check");

for (const slug of getAllSlugs()) {
  const content = getContent(slug);
  if (!content) continue;
  try {
    const graph = (await import(path.join(process.cwd(), "content/system-design/problems", slug, "interview-graph.ts"))).interviewGraph;
    const graphErrors = validateArchitectureGraph(graph, slug);
    if (graphErrors.length) {
      errors.push(...graphErrors);
      continue;
    }
    const svg = renderArchitectureGraph(graph);
    if (!svg.includes("architecture-node-responsibility")) errors.push(`${slug}: SVG has no responsibilities`);
    if (!checkOnly) fs.writeFileSync(path.join(outDir, `${slug}.svg`), `${svg}\n`);
    graphs++;
  } catch (error) {
    if ((error as { code?: string }).code !== "ERR_MODULE_NOT_FOUND") errors.push(`${slug}: ${(error as Error).message}`);
  }
}
if (errors.length) {
  errors.forEach((error) => console.error(error));
  process.exit(1);
}
console.log(`${checkOnly ? "Validated" : "Exported"} ${graphs} Interview architecture graphs.`);

}

main().catch((error) => { console.error(error); process.exit(1); });
