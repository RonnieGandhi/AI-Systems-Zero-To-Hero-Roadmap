import type { BoardPanel } from "../diagrams/board";

const plain = (text: string) =>
  text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\*\*|`/g, "").replace(/\s+/g, " ").trim();

function section(core: string, heading: string): string[] {
  const lines = core.split("\n");
  const start = lines.indexOf(`## ${heading}`);
  if (start < 0) return [];
  let fenced = false;
  const out: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith("```")) fenced = !fenced;
    if (!fenced && line.startsWith("## ")) break;
    out.push(line);
  }
  return out;
}

/** Data rows of the first Markdown table, without header and separator. */
function rows(lines: string[]): string[][] {
  const table = lines.filter((line) => line.startsWith("|"));
  return table.slice(2).map((line) => line.split(/(?<!\\)\|/).slice(1, -1).map((cell) => plain(cell.replace(/\\\|/g, "|"))));
}

/** The side panels of the full board, taken from the article's standard sections. */
export function boardPanels(core: string): BoardPanel[] {
  const api: string[] = [];
  let fenced = false;
  for (const line of section(core, "API design")) {
    if (line.startsWith("```")) {
      if (fenced) break;
      fenced = true;
      continue;
    }
    if (fenced) api.push(line.replace(/\s{3,}/g, "  "));
  }
  const panels: BoardPanel[] = [
    {
      title: "Functional",
      lines: section(core, "Functional requirements").filter((line) => /^\d+\.\s/.test(line)).map(plain),
    },
    {
      title: "Non-functional",
      lines: rows(section(core, "Non-functional requirements")).map(([name, target]) => `${name}: ${target}`),
    },
    {
      title: "Numbers",
      lines: rows(section(core, "Capacity estimates")).map(([name, working]) => `${name}: ${working}`),
    },
    { title: "Core entities", lines: rows(section(core, "Core entities")).map(([name, holds]) => `${name}: ${holds}`) },
    { title: "API", lines: api, mono: true },
  ];
  return panels.filter((panel) => panel.lines.length > 0);
}
