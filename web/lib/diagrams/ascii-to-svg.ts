/**
 * Draws a box-drawing text diagram as a whiteboard-style SVG. Line and arrow
 * characters become shapes; every other character is kept as positioned text.
 */

const CW = 8;
const CH = 18;
const PAD = 16;

const N = 1;
const E = 2;
const S = 4;
const W = 8;

const LINES: Record<string, number> = {
  "─": E | W, "━": E | W, "═": E | W, "┄": E | W, "┈": E | W, "╌": E | W,
  "│": N | S, "┃": N | S, "║": N | S, "┊": N | S, "┆": N | S, "╎": N | S,
  "┌": E | S, "╭": E | S, "╔": E | S,
  "┐": W | S, "╮": W | S, "╗": W | S,
  "└": N | E, "╰": N | E, "╚": N | E,
  "┘": N | W, "╯": N | W, "╝": N | W,
  "├": N | E | S, "╠": N | E | S,
  "┤": N | W | S, "╣": N | W | S,
  "┬": E | S | W, "╦": E | S | W,
  "┴": N | E | W, "╩": N | E | W,
  "┼": N | E | S | W, "╬": N | E | S | W,
};
const DASHED = new Set(["┄", "┈", "╌", "┊", "┆", "╎"]);
const ROUNDED = new Set(["┌", "╭", "╔", "┐", "╮", "╗", "└", "╰", "╚", "┘", "╯", "╝"]);

/** Arrowhead glyphs: polygon points relative to the cell centre, plus the side the shaft enters from. */
const HEADS: Record<string, { points: string; hollow?: boolean; from?: number }> = {
  "▼": { points: "-5,-3 5,-3 0,7", from: N },
  "▲": { points: "-5,3 5,3 0,-7", from: S },
  "▶": { points: "-4,-5 -4,5 6,0", from: W },
  "◀": { points: "4,-5 4,5 -6,0", from: E },
  "▽": { points: "-6,-4 6,-4 0,7", hollow: true, from: N },
  "△": { points: "-6,4 6,4 0,-7", hollow: true, from: S },
  "▷": { points: "-5,-6 -5,6 6,0", hollow: true, from: W },
  "◁": { points: "5,-6 5,6 -6,0", hollow: true, from: E },
  "◆": { points: "0,-7 5,0 0,7 -5,0" },
  "◇": { points: "0,-7 5,0 0,7 -5,0", hollow: true },
};

const HORIZONTAL_EDGE = new Set(["─", "━", "═", "┄", "┈", "╌", "┬", "┴", "┼", "╦", "╩", "╬", "▼", "▲", "▽", "△", "◆", "◇"]);
const VERTICAL_EDGE = new Set(["│", "┃", "║", "┊", "┆", "╎", "├", "┤", "┼", "╠", "╣", "╬", "▶", "◀", "▷", "◁", "◆", "◇"]);
const TOP_LEFT = new Set(["┌", "╭", "╔"]);
const TOP_RIGHT = new Set(["┐", "╮", "╗"]);
const BOTTOM_LEFT = new Set(["└", "╰", "╚"]);
const BOTTOM_RIGHT = new Set(["┘", "╯", "╝"]);

type Box = { r1: number; c1: number; r2: number; c2: number };

const cx = (col: number) => PAD + col * CW + CW / 2;
const cy = (row: number) => PAD + row * CH + CH / 2;

export function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function findBoxes(grid: string[][]): Box[] {
  const boxes: Box[] = [];
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid[r].length; c++) {
      if (!TOP_LEFT.has(grid[r][c])) continue;
      // Titles may be written into the top border, so scan past text until the closing corner.
      let c2 = c + 1;
      while (c2 < grid[r].length && !TOP_RIGHT.has(grid[r][c2]) && !TOP_LEFT.has(grid[r][c2])) c2++;
      if (!TOP_RIGHT.has(grid[r][c2])) continue;
      let r2 = r + 1;
      while (r2 < grid.length && VERTICAL_EDGE.has(grid[r2][c])) r2++;
      if (!BOTTOM_LEFT.has(grid[r2]?.[c]) || !BOTTOM_RIGHT.has(grid[r2]?.[c2])) continue;
      const bottomClosed = grid[r2].slice(c + 1, c2).every((ch) => HORIZONTAL_EDGE.has(ch) || ch !== " ");
      if (bottomClosed) boxes.push({ r1: r, c1: c, r2, c2 });
    }
  }
  return boxes;
}

function boxTone(grid: string[][], box: Box, boxes: Box[]): string {
  const contains = boxes.some((b) => b !== box && b.r1 > box.r1 && b.r2 < box.r2 && b.c1 > box.c1 && b.c2 < box.c2);
  if (contains) return "group";
  const rows: string[] = [];
  for (let r = box.r1; r < box.r2; r++) rows.push(grid[r].slice(box.c1 + 1, box.c2).join(""));
  const text = rows.join(" ");
  const head = rows.slice(0, 3).join(" ");
  if (/«interface»|\binterface\b/i.test(head)) return "purple";
  if (/«abstract»|\babstract\b/i.test(head)) return "green";
  if (/«(singleton|factory|enum)»|\benum\b/i.test(head)) return "yellow";
  if (/\b(DB|database|store|postgres|mysql|redis|cache|S3|bucket|index|ledger)\b/i.test(head)) return "yellow";
  if (/\b(kafka|queue|topic|stream|bus|broker)\b/i.test(head)) return "purple";
  if (/\b(gateway|balancer|LB|CDN|edge|proxy)\b/i.test(head)) return "green";
  if (/\b(client|user|browser|mobile|device)\b/i.test(text) && rows.length <= 3) return "plain";
  return "blue";
}

function merge(intervals: [number, number][]): [number, number][] {
  intervals.sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const [a, b] of intervals) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 0.01) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

class Strokes {
  private horizontal = new Map<number, [number, number][]>();
  private vertical = new Map<number, [number, number][]>();
  private curves: string[] = [];

  h(y: number, x1: number, x2: number) {
    const list = this.horizontal.get(y) ?? [];
    list.push([x1, x2]);
    this.horizontal.set(y, list);
  }

  v(x: number, y1: number, y2: number) {
    const list = this.vertical.get(x) ?? [];
    list.push([y1, y2]);
    this.vertical.set(x, list);
  }

  curve(d: string) {
    this.curves.push(d);
  }

  path(): string {
    const parts = [...this.curves];
    for (const [y, list] of this.horizontal) for (const [a, b] of merge(list)) parts.push(`M${a} ${y}H${b}`);
    for (const [x, list] of this.vertical) for (const [a, b] of merge(list)) parts.push(`M${x} ${a}V${b}`);
    return parts.join("");
  }
}

export type DiagramSvg = { svg: string; width: number; height: number; title: string };

export function asciiToSvg(source: string): DiagramSvg {
  const lines = source.replace(/\t/g, "    ").replace(/^\n+|\s+$/g, "").split("\n");
  const grid = lines.map((line) => Array.from(line));
  const cols = Math.max(1, ...grid.map((row) => row.length));
  const width = cols * CW + PAD * 2;
  const height = grid.length * CH + PAD * 2;
  const at = (r: number, c: number) => grid[r]?.[c] ?? " ";

  const boxes = findBoxes(grid);
  const fills = boxes
    .sort((a, b) => (b.r2 - b.r1) * (b.c2 - b.c1) - (a.r2 - a.r1) * (a.c2 - a.c1))
    .map((box) => {
      const x = cx(box.c1);
      const y = cy(box.r1);
      return `<rect class="wb-${boxTone(grid, box, boxes)}" x="${x}" y="${y}" width="${cx(box.c2) - x}" height="${cy(box.r2) - y}" rx="6"/>`;
    });

  const solid = new Strokes();
  const dashed = new Strokes();
  const heads: string[] = [];
  const texts: string[] = [];

  const titleRow = /^\s*={5,}/.test(lines[1] ?? "") ? 0 : -1;
  const boldRows = new Set<string>();
  for (const box of boxes) {
    let r = box.r1 + 1;
    if (/«|^\s*interface\s*$|^\s*abstract\s*$/.test(grid[r]?.slice(box.c1 + 1, box.c2).join("") ?? "")) r++;
    // Only class-style boxes, whose name sits above a divider, get a bold heading.
    if (at(r + 1, box.c1) === "├") boldRows.add(`${r}:${box.c1}`);
  }

  grid.forEach((row, r) => {
    const textCells: (string | null)[] = row.map((ch) => (ch === " " || LINES[ch] || HEADS[ch] ? null : ch));

    // Runs of "===" or "---" are drawn as rules.
    const joined = row.join("");
    for (const match of joined.matchAll(/={5,}|(?<![<>\w-])-{4,}(?![<>\w-])/g)) {
      const start = Array.from(joined.slice(0, match.index)).length;
      const strokes = solid;
      strokes.h(cy(r), PAD + start * CW, PAD + (start + match[0].length) * CW);
      for (let c = start; c < start + match[0].length; c++) textCells[c] = null;
    }

    row.forEach((ch, c) => {
      const mask = LINES[ch];
      const x = cx(c);
      const y = cy(r);
      if (mask) {
        const strokes = DASHED.has(ch) ? dashed : solid;
        if (ROUNDED.has(ch)) {
          const dx = mask & E ? CW / 2 : -CW / 2;
          const dy = mask & S ? CH / 2 : -CH / 2;
          strokes.curve(`M${x} ${y + dy}Q${x} ${y} ${x + dx} ${y}`);
          return;
        }
        if (mask & W) strokes.h(y, x - CW / 2, x);
        if (mask & E) strokes.h(y, x, x + CW / 2);
        if (mask & N) strokes.v(x, y - CH / 2, y);
        if (mask & S) strokes.v(x, y, y + CH / 2);
        return;
      }
      const head = HEADS[ch];
      if (!head) return;
      if (head.from === N && LINES[at(r - 1, c)]) solid.v(x, y - CH / 2, y - 3);
      if (head.from === S && LINES[at(r + 1, c)]) solid.v(x, y + 3, y + CH / 2);
      if (head.from === W && LINES[at(r, c - 1)]) solid.h(y, x - CW / 2, x - 3);
      if (head.from === E && LINES[at(r, c + 1)]) solid.h(y, x + 3, x + CW / 2);
      heads.push(`<polygon class="${head.hollow ? "wb-hollow" : "wb-head"}" transform="translate(${x} ${y})" points="${head.points}"/>`);
    });

    // Words separated by a single space stay together; wider gaps keep their columns.
    let start = -1;
    for (let c = 0; c <= textCells.length; c++) {
      const filled = textCells[c] != null;
      const gap = !filled && row[c] === " " && textCells[c + 1] != null && start >= 0;
      if (filled && start < 0) start = c;
      if (!filled && !gap && start >= 0) {
        const run = row.slice(start, c).join("");
        const inBox = boxes.find((b) => b.c1 < start && b.c2 >= c && boldRows.has(`${r}:${b.c1}`));
        const cls = r === titleRow ? "wb-title" : inBox ? "wb-bold" : /^«.*»$/.test(run) ? "wb-muted" : "";
        texts.push(
          `<text${cls ? ` class="${cls}"` : ""} x="${PAD + start * CW}" y="${cy(r) + 4.5}" textLength="${(c - start) * CW}" lengthAdjust="spacingAndGlyphs">${escapeXml(run)}</text>`,
        );
        start = -1;
      }
    }
  });

  const title = (lines.find((line) => line.trim() && !/^[\s=\-─]+$/.test(line)) ?? "Diagram").trim().replace(/\s+/g, " ");
  const label = /[┌│─]/.test(title) ? "Architecture diagram" : title;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeXml(label)}">` +
    fills.join("") +
    `<path class="wb-line" d="${solid.path()}"/>` +
    `<path class="wb-line wb-dashed" d="${dashed.path()}"/>` +
    heads.join("") +
    texts.join("") +
    `</svg>`;
  return { svg, width, height, title: label };
}
