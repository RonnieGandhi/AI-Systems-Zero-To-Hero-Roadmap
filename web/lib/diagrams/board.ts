/**
 * Draws a whiteboard SVG from a few lines of text. Authors place boxes on a grid and name the
 * arrows; sizes, orthogonal arrow routing and label placement are computed here.
 *
 *   group green Serving path: client router leader
 *   client [0,1] white: Client SDK | caches partition map
 *   leader [2,1] green: Leader | log + fsync
 *   client -> router: put          (-> request, ..> asynchronous, !> cleanup or failure)
 */

import { classify, drawIcon, drawShape, outlineInset, SHAPES, type Icon, type Shape } from "./shapes";

export type BoardPanel = { title: string; lines: string[]; mono?: boolean };

export type Board = {
  svg: string;
  /** viewBox of the design drawing alone, used inline. */
  focus: string;
  /** viewBox of the whole board with its side panels. */
  full: string;
  width: number;
  problems: string[];
};

export type Tone = "white" | "blue" | "green" | "yellow" | "purple" | "red";
type Node = {
  id: string; col: number; row: number; tone: Tone; title: string[]; lines: string[];
  x: number; y: number; w: number; h: number; shape: Shape; icon?: Icon;
};
/** What the router needs to know about a box. */
export type Box = Pick<Node, "x" | "y" | "w" | "h" | "shape">;
type Edge = { from: Node; to: Node; kind: "->" | "..>" | "!>"; label: string };
type Group = { tone: string; label: string; members: Node[] };
export type Point = [number, number];
export type Rect = { x: number; y: number; w: number; h: number };

// Gaps between boxes: 100 across, 110 down. Boxes grow taller, not wider, as their text wraps.
const CELL_W = 340;
const BOX_W = 240;
const BOX_H = 100;
const GAP_Y = 110;
const TOP = 110;
// Type is large because the drawing is scaled to the article column: about 12px on a laptop.
const TITLE = { size: 24, chars: 16, leading: 28 };
const LINE = { size: 22, chars: 20, leading: 26 };
const SIDE = 25;
const STEP = 10;
const PANEL_W = 440;

export const FILL: Record<Tone, string> = {
  white: "#ffffff",
  blue: "#d0ebff",
  green: "#d3f9d8",
  yellow: "#fff3bf",
  purple: "#e5dbff",
  red: "#ffe3e3",
};
export const GROUP: Record<string, { fill: string; stroke: string; text: string }> = {
  green: { fill: "#ebfbee", stroke: "#2f9e44", text: "#2b8a3e" },
  blue: { fill: "#e7f5ff", stroke: "#1971c2", text: "#1864ab" },
  purple: { fill: "#f3f0ff", stroke: "#7048e8", text: "#5f3dc4" },
  grey: { fill: "#f8f9fa", stroke: "#868e96", text: "#495057" },
};

export const esc = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function parse(source: string, problems: string[]) {
  // A board with its own title is a flow or state chart, where colour does not imply storage.
  const isFlow = /^\s*title:/m.test(source);
  const nodes = new Map<string, Node>();
  const groupLines: { tone: string; label: string; ids: string[] }[] = [];
  const edgeLines: { from: string; to: string; kind: Edge["kind"]; label: string }[] = [];
  let title = "High-Level Design";

  for (const raw of source.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^title:\s*(.+)$/))) {
      title = m[1];
    } else if ((m = line.match(/^group\s+(green|blue|purple|grey)\s+([^:]+):\s*(.+)$/))) {
      groupLines.push({ tone: m[1], label: m[2].trim(), ids: m[3].trim().split(/[\s,]+/) });
    } else if ((m = line.match(/^(\w+)\s*\[\s*([\d.]+)\s*,\s*(\d+)\s*\]\s*(white|blue|green|yellow|purple|red)(?:\s+as\s+(\w+))?\s*:\s*(.+)$/))) {
      const [id, col, row, tone] = [m[1], Number(m[2]), Number(m[3]), m[4] as Tone];
      const [name, ...lines] = m[6].split("|").map((part) => part.trim());
      // Shape follows the component's name; `yellow as queue` overrides it.
      const look = classify(name, isFlow ? "white" : tone);
      if (m[5] && !SHAPES.includes(m[5] as Shape)) problems.push(`unknown shape '${m[5]}'`);
      else if (m[5]) look.shape = m[5] as Shape;
      if (nodes.has(id)) problems.push(`duplicate box id '${id}'`);
      if (col > 3 || row > 5) problems.push(`box '${id}' is off the grid: columns 0-3, rows 0-5`);
      if (col % 0.5 !== 0) problems.push(`box '${id}' column must be a whole or half number`);
      if (name.length > 23) problems.push(`box '${id}' title is ${name.length} characters, max 23`);
      if (lines.length > 3) problems.push(`box '${id}' has more than 3 detail lines`);
      for (const text of lines) if (text.length > 31) problems.push(`box '${id}' line "${text}" is over 31 characters`);
      nodes.set(id, {
        id, col, row, tone,
        title: wrapText(name, TITLE.chars),
        lines: lines.flatMap((text) => wrapText(text, LINE.chars)),
        x: SIDE * 2 + col * CELL_W, y: 0, w: BOX_W, h: BOX_H, ...look,
      });
    } else if ((m = line.match(/^(\w+)\s*(->|\.\.>|!>)\s*(\w+)\s*(?::\s*(.+))?$/))) {
      edgeLines.push({ from: m[1], to: m[3], kind: m[2] as Edge["kind"], label: m[4]?.trim() ?? "" });
    } else {
      problems.push(`unrecognised line: ${line}`);
    }
  }

  const all = [...nodes.values()];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      if (all[i].row === all[j].row && Math.abs(all[i].col - all[j].col) < 1) {
        problems.push(`boxes '${all[i].id}' and '${all[j].id}' overlap`);
      }
    }
  }
  // Every box in a row takes the tallest one's height, so arrows across a row stay straight.
  let top = TOP;
  const lastRow = Math.max(0, ...all.map((n) => n.row));
  for (let row = 0; row <= lastRow; row++) {
    const inRow = all.filter((n) => n.row === row);
    // Cylinders and buckets lose room to their rim.
    const rim = (shape: Shape) => (shape === "database" || shape === "cache" || shape === "bucket" ? 22 : 0);
    const needed = inRow.map((n) => 34 + rim(n.shape) + n.title.length * TITLE.leading + n.lines.length * LINE.leading);
    const h = Math.ceil(Math.max(BOX_H, ...needed) / 20) * 20;
    for (const n of inRow) Object.assign(n, { y: top, h });
    top += h + GAP_Y;
  }
  if (all.length < 4 || all.length > 14) problems.push(`${all.length} boxes, expected 4-14`);

  const find = (id: string) => {
    const node = nodes.get(id);
    if (!node) problems.push(`unknown box '${id}'`);
    return node;
  };
  const edges: Edge[] = [];
  for (const e of edgeLines) {
    const from = find(e.from);
    const to = find(e.to);
    if (e.label.length > 22) problems.push(`arrow label "${e.label}" is over 22 characters`);
    if (from && to && from !== to) edges.push({ from, to, kind: e.kind, label: e.label });
  }
  for (const node of all) {
    if (!edges.some((e) => e.from === node || e.to === node)) problems.push(`box '${node.id}' has no arrow`);
  }
  const groups: Group[] = groupLines.map((g) => ({
    tone: g.tone,
    label: g.label,
    members: g.ids.map(find).filter((n): n is Node => Boolean(n)),
  }));
  return { title, nodes: all, edges, groups };
}

function groupRect(group: Group): Rect {
  const x1 = Math.min(...group.members.map((n) => n.x)) - 24;
  const y1 = Math.min(...group.members.map((n) => n.y)) - 40;
  const x2 = Math.max(...group.members.map((n) => n.x + BOX_W)) + 24;
  const y2 = Math.max(...group.members.map((n) => n.y + n.h)) + 20;
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/* ── Orthogonal routing ─────────────────────────────────────────── */

const DIRS: Point[] = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // right, down, left, up

type Port = { point: Point; outer: Point; dir: number; cost: number; key: string };

function ports(node: Box): Port[] {
  const cx = node.x + node.w / 2;
  const cy = node.y + node.h / 2;
  const list: [number, number, number, number][] = [];
  // Small boxes, such as start and end dots, only have room for the middle port.
  for (const offset of [0, -60, 60].filter((o) => !o || Math.abs(o) < node.w / 2 - 20)) {
    list.push([cx + offset, node.y + node.h, 1, offset]);
    list.push([cx + offset, node.y, 3, offset]);
  }
  for (const offset of [0, -30, 30].filter((o) => !o || Math.abs(o) < node.h / 2 - 10)) {
    list.push([node.x + node.w, cy + offset, 0, offset]);
    list.push([node.x, cy + offset, 2, offset]);
  }
  return list.map(([x, y, dir, offset]) => {
    const inset = outlineInset(node.shape, dir, offset, node.w, node.h);
    return {
    point: [x - DIRS[dir][0] * inset, y - DIRS[dir][1] * inset] as Point,
    outer: [x + DIRS[dir][0] * 20, y + DIRS[dir][1] * 20] as Point,
    dir,
    cost: offset === 0 ? 0 : 6,
    key: `${x},${y}`,
    };
  });
}

class Heap {
  private items: [number, number][] = [];
  push(priority: number, value: number) {
    const items = this.items;
    items.push([priority, value]);
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (items[parent][0] <= items[i][0]) break;
      [items[parent], items[i]] = [items[i], items[parent]];
      i = parent;
    }
  }
  pop(): [number, number] | undefined {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (items.length && last) {
      items[0] = last;
      let i = 0;
      for (;;) {
        let next = i;
        for (const child of [2 * i + 1, 2 * i + 2]) {
          if (child < items.length && items[child][0] < items[next][0]) next = child;
        }
        if (next === i) break;
        [items[next], items[i]] = [items[i], items[next]];
        i = next;
      }
    }
    return top;
  }
}

export function router(width: number, height: number, nodes: Box[], frames: Rect[]) {
  const cols = Math.ceil(width / STEP) + 1;
  const rows = Math.ceil(height / STEP) + 1;
  const blocked = new Uint8Array(cols * rows);
  for (const n of nodes) {
    for (let y = Math.ceil((n.y - 14) / STEP); y <= Math.floor((n.y + n.h + 14) / STEP); y++) {
      for (let x = Math.ceil((n.x - 14) / STEP); x <= Math.floor((n.x + n.w + 14) / STEP); x++) {
        if (x >= 0 && y >= 0 && x < cols && y < rows) blocked[y * cols + x] = 1;
      }
    }
  }
  const usedH = new Uint8Array(cols * rows);
  const usedV = new Uint8Array(cols * rows);
  const nearH = new Uint8Array(cols * rows);
  const nearV = new Uint8Array(cols * rows);
  // An arrow running along a group border reads as part of the border, so make that lane expensive.
  const claim = (lane: Uint8Array, x: number, y: number) => {
    if (x >= 0 && y >= 0 && x < cols && y < rows) lane[y * cols + x] = 1;
  };
  for (const f of frames) {
    for (const spread of [-1, 0, 1]) {
      for (let x = Math.floor(f.x / STEP); x <= Math.ceil((f.x + f.w) / STEP); x++) {
        claim(nearH, x, Math.round(f.y / STEP) + spread);
        claim(nearH, x, Math.round((f.y + f.h) / STEP) + spread);
      }
      for (let y = Math.floor(f.y / STEP); y <= Math.ceil((f.y + f.h) / STEP); y++) {
        claim(nearV, Math.round(f.x / STEP) + spread, y);
        claim(nearV, Math.round((f.x + f.w) / STEP) + spread, y);
      }
    }
  }
  const usedPorts = new Set<string>();
  const cellOf = ([x, y]: Point) => Math.round(y / STEP) * cols + Math.round(x / STEP);

  return (from: Box, to: Box): Point[] | null => {
    const best = new Float64Array(cols * rows * 4).fill(Infinity);
    const prev = new Int32Array(cols * rows * 4).fill(-1);
    const origin = new Map<number, Port>();
    const heap = new Heap();
    for (const port of ports(from)) {
      const cell = cellOf(port.outer);
      if (cell < 0 || cell >= cols * rows || blocked[cell]) continue;
      const state = cell * 4 + port.dir;
      const cost = port.cost + (usedPorts.has(port.key) ? 40 : 0);
      if (cost < best[state]) {
        best[state] = cost;
        origin.set(state, port);
        heap.push(cost, state);
      }
    }
    const goals = new Map<number, Port[]>();
    for (const port of ports(to)) {
      const cell = cellOf(port.outer);
      goals.set(cell, [...(goals.get(cell) ?? []), port]);
    }

    let found: { state: number; port: Port; cost: number } | null = null;
    for (let item = heap.pop(); item; item = heap.pop()) {
      const [cost, state] = item;
      if (found && cost >= found.cost) break;
      if (cost > best[state]) continue;
      const cell = Math.floor(state / 4);
      const dir = state % 4;
      for (const port of goals.get(cell) ?? []) {
        const inward = (port.dir + 2) % 4;
        if (dir === port.dir) continue;
        const total = cost + port.cost + (dir === inward ? 0 : 12) + (usedPorts.has(port.key) ? 40 : 0);
        if (!found || total < found.cost) found = { state, port, cost: total };
      }
      const x = cell % cols;
      const y = Math.floor(cell / cols);
      for (let next = 0; next < 4; next++) {
        if (next === (dir + 2) % 4) continue;
        const nx = x + DIRS[next][0];
        const ny = y + DIRS[next][1];
        if (nx < 1 || ny < 5 || nx >= cols - 1 || ny >= rows - 1) continue;
        const target = ny * cols + nx;
        if (blocked[target]) continue;
        const horizontal = next % 2 === 0;
        let step = 1 + (next === dir ? 0 : 12);
        if (horizontal ? usedH[target] : usedV[target]) step += 30;
        else if (horizontal ? nearH[target] : nearV[target]) step += 8;
        if (horizontal ? usedV[target] : usedH[target]) step += 6;
        const total = cost + step;
        const nextState = target * 4 + next;
        if (total < best[nextState]) {
          best[nextState] = total;
          prev[nextState] = state;
          heap.push(total, nextState);
        }
      }
    }
    if (!found) return null;

    const cells: number[] = [];
    let state = found.state;
    while (prev[state] !== -1) {
      cells.push(state);
      state = prev[state];
    }
    cells.push(state);
    const start = origin.get(state)!;
    cells.reverse();
    const points: Point[] = [start.point];
    for (const s of cells) {
      const cell = Math.floor(s / 4);
      points.push([(cell % cols) * STEP, Math.floor(cell / cols) * STEP]);
      const flat = s % 2 === 0;
      (flat ? usedH : usedV)[cell] = 1;
      // Keep the next arrow at least 20px to either side.
      for (const spread of [-2, -1, 1, 2]) {
        claim(flat ? nearH : nearV, (cell % cols) + (flat ? 0 : spread), Math.floor(cell / cols) + (flat ? spread : 0));
      }
    }
    points.push(found.port.point);
    usedPorts.add(start.key);
    usedPorts.add(found.port.key);
    // Keep only the corners.
    return points.filter((p, i) => {
      const a = points[i - 1];
      const b = points[i + 1];
      if (!a || !b) return true;
      return !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1]));
    });
  };
}

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function placeLabel(path: Point[], label: string | string[], obstacles: Rect[], width: number): { rect: Rect; clear: boolean } {
  const lines = [label].flat();
  const w = Math.max(...lines.map((line) => line.length)) * 9.4 + 14;
  const h = 6 + lines.length * 22;
  const segments = path.slice(1).map((end, i) => ({ start: path[i], end }));
  const length = (s: { start: Point; end: Point }) => Math.abs(s.end[0] - s.start[0]) + Math.abs(s.end[1] - s.start[1]);
  segments.sort((a, b) => length(b) - length(a));
  let fallback: Rect | null = null;
  for (const { start, end } of segments) {
    const vertical = start[0] === end[0];
    for (const t of [0.5, 0.35, 0.65, 0.2, 0.8]) {
      const x = start[0] + (end[0] - start[0]) * t;
      const y = start[1] + (end[1] - start[1]) * t;
      // On the line, then beside it.
      const spots: Point[] = vertical
        ? [[x - w / 2, y - h / 2], [x + 6, y - h / 2], [x - w - 6, y - h / 2]]
        : [[x - w / 2, y - h / 2], [x - w / 2, y - h - 4], [x - w / 2, y + 4]];
      for (const [sx, sy] of spots) {
        const rect = { x: sx, y: sy, w, h };
        fallback ??= rect;
        if (rect.x >= 12 && rect.x + rect.w <= width - 12 && !obstacles.some((o) => overlaps(o, rect))) return { rect, clear: true };
      }
    }
  }
  return { rect: fallback!, clear: false };
}

/* ── Rendering ─────────────────────────────────────────────────── */

export function wrapText(text: string, max: number): string[] {
  return wrap(text, max).map((line) => line.trim());
}

function wrap(text: string, max: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (next.length <= max || !line) line = next;
    else {
      out.push(line);
      line = `   ${word}`;
    }
  }
  if (line) out.push(line);
  return out;
}

function renderPanels(panels: BoardPanel[]) {
  const parts: string[] = [];
  let y = 8;
  for (const panel of panels) {
    const size = panel.mono ? 13.5 : 15.5;
    const gap = panel.mono ? 22 : 25;
    const lines = panel.lines.flatMap((line) => wrap(line, panel.mono ? 46 : 50));
    const height = 58 + lines.length * gap + 8;
    parts.push(
      `<rect x="8" y="${y}" width="${PANEL_W - 16}" height="${height}" rx="14" fill="#f8f9fa" stroke="#495057" stroke-width="1.4"/>`,
      `<text x="26" y="${y + 32}" font-size="20" font-weight="700" font-family="Menlo, Consolas, monospace">${esc(panel.title)}</text>`,
      ...lines.map(
        (line, i) =>
          `<text x="26" y="${y + 62 + i * gap}" font-size="${size}" xml:space="preserve"${panel.mono ? ' font-family="Menlo, Consolas, monospace"' : ""}>${esc(line)}</text>`,
      ),
    );
    y += height + 12;
  }
  return { markup: parts.join(""), height: y };
}

export function renderBoard(source: string, panels: BoardPanel[] = []): Board {
  const problems: string[] = [];
  const { title, nodes, edges, groups } = parse(source, problems);
  const drawn = groups.filter((g) => g.members.length > 0);
  const cols = Math.max(1, ...nodes.map((n) => n.col + 1));
  const width = (cols - 1) * CELL_W + BOX_W + SIDE * 4;
  const height = Math.max(TOP, ...nodes.map((n) => n.y + n.h)) + 60;

  const obstacles: Rect[] = nodes.map((n) => ({ x: n.x - 4, y: n.y - 4, w: BOX_W + 8, h: n.h + 8 }));
  const groupMarkup = drawn.map((group) => {
    const rect = groupRect(group);
    const tone = GROUP[group.tone];
    for (const node of nodes) {
      const box = { x: node.x, y: node.y, w: BOX_W, h: node.h };
      if (!group.members.includes(node) && overlaps(rect, box)) {
        problems.push(`group "${group.label}" covers box '${node.id}' which is not a member`);
      }
    }
    const labelRect = { x: rect.x + 14, y: rect.y + 6, w: group.label.length * 11 + 8, h: 28 };
    obstacles.push(labelRect);
    return (
      `<rect x="${rect.x}" y="${rect.y}" width="${rect.w}" height="${rect.h}" rx="14" fill="${tone.fill}" stroke="${tone.stroke}" stroke-width="1.5" stroke-dasharray="9 6"/>` +
      `<text x="${rect.x + 16}" y="${rect.y + 26}" font-size="19" font-weight="700" fill="${tone.text}">${esc(group.label)}</text>`
    );
  });

  const route = router(width, height, nodes, drawn.map(groupRect));
  // Short arrows claim the direct lanes first.
  const span = (e: Edge) => Math.abs(e.from.col - e.to.col) + Math.abs(e.from.row - e.to.row);
  const lineMarkup: string[] = [];
  const labelJobs: { path: Point[]; label: string }[] = [];
  for (const edge of [...edges].sort((a, b) => span(a) - span(b))) {
    const path = route(edge.from, edge.to);
    if (!path) {
      problems.push(`no clear route from '${edge.from.id}' to '${edge.to.id}'`);
      continue;
    }
    const color = edge.kind === "!>" ? "#c92a2a" : "#1e1e1e";
    const dash = edge.kind === "..>" ? ' stroke-dasharray="8 6"' : "";
    const d = path.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("");
    const [ex, ey] = path[path.length - 1];
    const [px, py] = path[path.length - 2];
    const angle = (Math.atan2(ey - py, ex - px) * 180) / Math.PI;
    lineMarkup.push(
      `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.8"${dash}/>` +
        `<polygon points="0,0 -13,-6.5 -13,6.5" fill="${color}" transform="translate(${ex} ${ey}) rotate(${angle})"/>`,
    );
    if (edge.label) labelJobs.push({ path, label: edge.label });
  }
  const labelMarkup = labelJobs.map(({ path, label }) => {
    const { rect, clear } = placeLabel(path, label, obstacles, width);
    if (!clear) problems.push(`no room for the arrow label "${label}": shorten it or spread the boxes`);
    obstacles.push(rect);
    return (
      `<rect x="${rect.x}" y="${rect.y}" width="${rect.w}" height="${rect.h}" rx="5" fill="#ffffff" fill-opacity="0.94"/>` +
      `<text x="${rect.x + rect.w / 2}" y="${rect.y + 20}" font-size="18" text-anchor="middle">${esc(label)}</text>`
    );
  });

  const nodeMarkup = nodes.map((n) => {
    const shape = drawShape(n.shape, n.x, n.y, BOX_W, n.h, FILL[n.tone]);
    const block = n.title.length * TITLE.leading + n.lines.length * LINE.leading;
    const first = n.y + (n.h - block) / 2 + 18 + shape.textShift;
    const text = (value: string, y: number, size: number, bold: boolean) =>
      `<text x="${n.x + BOX_W / 2}" y="${y}" font-size="${size}"${bold ? ' font-weight="700"' : ""} text-anchor="middle">${esc(value)}</text>`;
    return (
      shape.markup +
      (n.icon ? drawIcon(n.icon, n.x, n.y) : "") +
      n.title.map((value, i) => text(value, first + i * TITLE.leading, TITLE.size, true)).join("") +
      n.lines.map((value, i) => text(value, first + n.title.length * TITLE.leading + i * LINE.leading, LINE.size, false)).join("")
    );
  });

  const side = panels.length ? renderPanels(panels) : { markup: "", height: 0 };
  const offset = panels.length ? PANEL_W : 0;
  const totalW = offset + width;
  const totalH = Math.max(height, side.height);

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${offset} 0 ${width} ${height}" role="img" aria-label="${esc(title)}" font-family="Helvetica, Arial, sans-serif" fill="#1e1e1e">` +
    `<rect x="0" y="0" width="${totalW}" height="${totalH}" fill="#eaeff6"/>` +
    side.markup +
    `<g transform="translate(${offset} 0)">` +
    `<rect x="8" y="8" width="${width - 16}" height="${height - 16}" rx="14" fill="#f1f4f9" stroke="#495057" stroke-width="1.4"/>` +
    `<text x="28" y="40" font-size="22" font-weight="700" data-board-title="">${esc(title)}</text>` +
    groupMarkup.join("") +
    lineMarkup.join("") +
    nodeMarkup.join("") +
    labelMarkup.join("") +
    `</g></svg>`;

  return { svg, focus: `${offset} 0 ${width} ${height}`, full: `0 0 ${totalW} ${totalH}`, width, problems };
}
