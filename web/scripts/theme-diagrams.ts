/** Writes a `.dark.svg` beside every imported whiteboard. Usage: bun scripts/theme-diagrams.ts */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { toDark } from "../lib/diagrams/dark";

const root = path.resolve(process.cwd(), "public/diagrams/hld");
let count = 0;
for (const folder of readdirSync(root, { withFileTypes: true })) {
  if (!folder.isDirectory()) continue;
  for (const file of readdirSync(path.join(root, folder.name))) {
    if (!file.endsWith(".svg") || file.endsWith(".dark.svg")) continue;
    const source = path.join(root, folder.name, file);
    writeFileSync(source.replace(/\.svg$/, ".dark.svg"), toDark(readFileSync(source, "utf8")));
    count++;
  }
}
console.log(`Themed ${count} whiteboard image(s).`);
