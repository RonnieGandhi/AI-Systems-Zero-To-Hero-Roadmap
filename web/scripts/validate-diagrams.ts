/** Fails if any character of a text diagram is missing from its SVG. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { asciiToSvg } from "../lib/diagrams/ascii-to-svg";

const root = path.resolve(process.cwd(), "content");
const files: string[] = [];
(function walk(dir: string) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (/\.tsx?$/.test(name)) files.push(full);
  }
})(root);

const DRAWN = /[\s─━═┄┈╌│┃║┊┆╎┌╭╔┐╮╗└╰╚┘╯╝├╠┤╣┬╦┴╩┼╬▼▲▶◀▽△▷◁◆◇=-]/g;
const fingerprint = (text: string) => [...text.replace(DRAWN, "")].sort().join("");
const decode = (text: string) =>
  text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

let checked = 0;
const failures: string[] = [];
for (const file of files) {
  const source = readFileSync(file, "utf8");
  const isDiagramFile = file.endsWith("ascii.ts");
  if (!isDiagramFile && !source.includes("AsciiDiagram")) continue;
  const pattern = isDiagramFile ? /=\s*`((?:[^`\\]|\\.)*)`/g : /<AsciiDiagram[^>]*?diagram=\{`((?:[^`\\]|\\.)*)`\}/g;
  for (const match of source.matchAll(pattern)) {
    const diagram = match[1].replace(/\\([`$\\])/g, "$1");
    const { svg } = asciiToSvg(diagram);
    const rendered = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => decode(m[1])).join("");
    checked++;
    if (fingerprint(rendered) !== fingerprint(diagram)) failures.push(path.relative(root, file));
  }
}

if (failures.length) {
  console.error(`Diagram text lost in ${failures.length} diagram(s):\n${[...new Set(failures)].join("\n")}`);
  process.exit(1);
}
console.log(`Checked ${checked} diagrams: all text preserved.`);
