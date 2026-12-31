/**
 * Copies a whiteboard SVG into public/ without its editor payload.
 * Usage: bun scripts/import-diagram.ts <source.svg> <slug> <name> ["x y width height" to crop]
 * The content hash in the filename is what makes the year-long image cache safe.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { toDark } from "../lib/diagrams/dark";

const [source, slug, name, crop] = process.argv.slice(2);
if (!source || !slug || !name) {
  console.error('Usage: bun scripts/import-diagram.ts <source.svg> <slug> <name> ["x y width height"]');
  process.exit(1);
}

let svg = readFileSync(source, "utf8")
  .replace(/<metadata>[\s\S]*?<\/metadata>/g, "")
  // Working labels from the source notes are not for readers.
  .replace(/Card \d+:\s*/g, "")
  .replace(/\s*\(card \d+\)/g, "")
  .replace(/\s*\((?:assumed?|assumption)\)/gi, "");
if (/<script|<foreignObject|\son\w+=|href="(?!#)/i.test(svg)) {
  console.error(`Refusing ${source}: it contains script, event handlers or external references.`);
  process.exit(1);
}
if (crop) {
  const [, , width, height] = crop.split(" ");
  svg = svg.replace(/<svg([^>]*)>/, (_, attrs: string) => {
    const rest = attrs.replace(/\s(width|height|viewBox)="[^"]*"/g, "");
    return `<svg${rest} width="${width}" height="${height}" viewBox="${crop}">`;
  });
}

const dir = path.resolve(process.cwd(), "public/diagrams/hld", slug);
mkdirSync(dir, { recursive: true });
for (const file of readdirSync(dir)) {
  if (file.startsWith(`${name}.`) && file.endsWith(".svg")) rmSync(path.join(dir, file));
}
const file = `${name}.${createHash("sha256").update(svg).digest("hex").slice(0, 8)}.svg`;
writeFileSync(path.join(dir, file), svg);
writeFileSync(path.join(dir, file.replace(/\.svg$/, ".dark.svg")), toDark(svg));
console.log(`/diagrams/hld/${slug}/${file}`);
