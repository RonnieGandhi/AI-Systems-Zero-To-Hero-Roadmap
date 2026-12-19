/**
 * Report candidates for editorial formatting review. This script does not rewrite content.
 * Run: npx tsx scripts/report-content-formatting.ts
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const roots = ["content/system-design/problems", "content/system-design/core-concepts"];
type Finding = { file: string; line: number; kind: string; excerpt: string };
const findings: Finding[] = [];

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(path.join(dir, entry.name)) : [path.join(dir, entry.name)],
  );
}

for (const root of roots) {
  for (const file of files(root).filter((name) => name.endsWith(".tsx"))) {
    const source = fs.readFileSync(file, "utf8");
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const report = (kind: string, position: number, excerpt: string) => {
      findings.push({ file, line: sf.getLineAndCharacterOfPosition(position).line + 1, kind, excerpt: excerpt.replace(/\s+/g, " ").slice(0, 150) });
    };

    const visit = (node: ts.Node) => {
      if (ts.isJsxText(node)) {
        const text = node.getText(sf);
        if (/\\(?:frac|ln|log|sqrt|sum|lambda|text|mathrm|operatorname)\b|\$\\[^$\n]+\$/.test(text)) {
          report("raw-tex-in-jsx", node.getStart(sf), text);
        }
      }
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        const text = node.text;
        if (/\$[^$\n]+\$/.test(text)) report("raw-tex-delimiters", node.getStart(sf), text);
        if (/\b(?:O\([^)]*\)|\w+\^\w|\b\w+_\w+\b)/.test(text) && text.length < 160) {
          report("formula-review", node.getStart(sf), text);
        }
        if (text.length > 550 && !text.includes("<CodeBlock") && !text.includes("const ")) {
          report("long-paragraph-review", node.getStart(sf), text);
        }
      }
      if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name) && node.name.text === "language" && node.initializer && ts.isStringLiteral(node.initializer) && ["text", "txt"].includes(node.initializer.text)) {
        report("text-block-review", node.getStart(sf), node.initializer.text);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
}

for (const finding of findings) {
  console.log(`${finding.file}:${finding.line} [${finding.kind}] ${finding.excerpt}`);
}
console.log(`\n${findings.length} editorial review candidate(s). No files changed.`);
