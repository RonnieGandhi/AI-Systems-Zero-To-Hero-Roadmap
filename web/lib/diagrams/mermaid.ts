/**
 * Draws the Mermaid used in the study notes (flowchart, stateDiagram-v2, sequenceDiagram) as the same
 * whiteboard SVG as the ```board blocks, on the server, so readers download no diagram library.
 * Only the syntax the notes use is understood. Anything else is reported in `problems`.
 */
import dagre from "@dagrejs/dagre";
import { esc, FILL, GROUP, placeLabel, router, wrapText, type Point, type Rect, type Tone } from "./board";
import { classify, drawIcon, drawShape, type Icon, type Shape } from "./shapes";

export type Diagram = { svg: string; viewBox: string; width: number; problems: string[] };

const INK = "#1e1e1e";
const BAD = "#c92a2a";

const clean = (value: string) => value.trim().replace(/^"(.*)"$/, "$1").replace(/&quot;|#quot;/g, '"');

/** Explicit <br/> breaks are kept, and long segments wrap. */
const labelLines = (value: string, max: number) => clean(value).split(/<br\s*\/?>/i).flatMap((part) => wrapText(part, max));

const widest = (lines: string[]) => Math.max(0, ...lines.map((line) => line.length));
const even = (value: number) => Math.ceil(value / 20) * 20;

const text = (value: string, x: number, y: number, size: number, extra = "") =>
  `<text x="${x}" y="${y}" font-size="${size}" text-anchor="middle"${extra}>${esc(value)}</text>`;

/** Centred lines; the weight keeps them in the primary ink rather than the muted detail colour. */
const stack = (lines: string[], cx: number, cy: number, size: number, leading: number) =>
  lines.map((line, i) => text(line, cx, cy - ((lines.length - 1) * leading) / 2 + i * leading + size * 0.35, size, ' font-weight="500"')).join("");

const head = (at: Point, from: Point, colour: string) =>
  `<polygon points="0,0 -13,-6.5 -13,6.5" fill="${colour}" transform="translate(${at[0]} ${at[1]}) rotate(${(Math.atan2(at[1] - from[1], at[0] - from[0]) * 180) / Math.PI})"/>`;

const line = (points: Point[], colour: string, dashed: boolean, extra = "") =>
  `<path d="${points.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("")}" fill="none" stroke="${colour}" stroke-width="1.8"${dashed ? ' stroke-dasharray="8 6"' : ""}${extra}/>`;

const labelBox = (lines: string[], rect: Rect) =>
  `<rect x="${rect.x}" y="${rect.y}" width="${rect.w}" height="${rect.h}" rx="5" fill="#ffffff" fill-opacity="0.94"/>` +
  lines.map((value, i) => text(value, rect.x + rect.w / 2, rect.y + 20 + i * 22, 18)).join("");

function canvas(width: number, height: number, body: string): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Diagram" font-family="Helvetica, Arial, sans-serif" fill="${INK}">` +
    `<rect x="0" y="0" width="${width}" height="${height}" fill="#eaeff6"/>` +
    `<rect x="8" y="8" width="${width - 16}" height="${height - 16}" rx="14" fill="#f1f4f9" stroke="#495057" stroke-width="1.4"/>` +
    body +
    `</svg>`
  );
}

/** Short labels name a component and get its shape. Sentences stay plain boxes. */
function component(label: string): { shape: Shape; icon?: Icon } {
  const short = label.split(/\s+/).length <= 3 && !/[?:,.]/.test(label);
  if (!short) return { shape: "box" };
  const look = classify(label, "white");
  // The board rules read "device memory" or "register file" as a user's device or a document.
  if (look.shape === "browser" && !/\b(client|browser|user)s?\b/i.test(label)) return { shape: "box" };
  return look.icon === "file" ? { shape: look.shape } : look;
}

/* ── Flowcharts and state diagrams ──────────────────────────────── */

type Kind = "box" | "decision" | "store" | "start" | "end";
type GraphNode = { id: string; kind: Kind; label: string; group?: string };
type GraphEdge = { from: string; to: string; op: string; label: string };
type Graph = { direction: "TB" | "LR"; nodes: Map<string, GraphNode>; edges: GraphEdge[]; groups: Map<string, { label: string; parent?: string }> };

const NODE = /^(\w+)(\[\(".*?"\)\]|\[".*?"\]|\{".*?"\})?/;
const LINK = /^\s*(<-->|-\.->|-->|---|--x)\s*(?:\|([^|]*)\|)?\s*/;

function parseFlowchart(rows: string[], problems: string[]): Graph {
  const graph: Graph = { direction: /\bLR\b/.test(rows[0]) ? "LR" : "TB", nodes: new Map(), edges: [], groups: new Map() };
  const open: string[] = [];

  const declare = (id: string, shape?: string) => {
    const node = graph.nodes.get(id) ?? { id, kind: "box" as Kind, label: id, group: open.at(-1) };
    if (shape) {
      node.kind = shape.startsWith("{") ? "decision" : shape.startsWith("[(") ? "store" : "box";
      node.label = shape.replace(/^\[\(|\)\]$|^[[{]|[\]}]$/g, "");
      node.group = open.at(-1) ?? node.group;
    }
    graph.nodes.set(id, node);
    return id;
  };

  for (const row of rows.slice(1)) {
    const group = row.match(/^subgraph\s+(\w+)(?:\s*\[(.*)\])?$/);
    if (group) {
      graph.groups.set(group[1], { label: clean(group[2] ?? group[1]), parent: open.at(-1) });
      open.push(group[1]);
      continue;
    }
    if (row === "end") {
      open.pop();
      continue;
    }
    let rest = row;
    let match = rest.match(NODE);
    if (!match) {
      problems.push(`unrecognised line: ${row}`);
      continue;
    }
    let from = declare(match[1], match[2]);
    rest = rest.slice(match[0].length);
    while (rest.trim()) {
      const link = rest.match(LINK);
      const next = link && rest.slice(link[0].length).match(NODE);
      if (!link || !next) {
        problems.push(`unrecognised line: ${row}`);
        break;
      }
      const to = declare(next[1], next[2]);
      graph.edges.push({ from, to, op: link[1], label: clean(link[2] ?? "") });
      rest = rest.slice(link[0].length + next[0].length);
      from = to;
    }
  }
  return graph;
}

function parseStates(rows: string[], problems: string[]): Graph {
  const graph: Graph = { direction: "TB", nodes: new Map(), edges: [], groups: new Map() };
  const declare = (id: string, side: "from" | "to") => {
    const kind: Kind = id === "[*]" ? (side === "from" ? "start" : "end") : "box";
    const key = id === "[*]" ? `[*]${kind}` : id;
    if (!graph.nodes.has(key)) graph.nodes.set(key, { id: key, kind, label: kind === "box" ? id : "" });
    return key;
  };
  for (const row of rows.slice(1)) {
    const named = row.match(/^state\s+"(.*)"\s+as\s+(\w+)$/);
    const move = row.match(/^(\[\*\]|\w+)\s*-->\s*(\[\*\]|\w+)\s*(?::\s*(.*))?$/);
    if (/^direction\s+LR$/.test(row)) graph.direction = "LR";
    else if (named) {
      graph.nodes.set(named[2], { id: named[2], kind: "box", label: named[1] });
    } else if (move) {
      graph.edges.push({ from: declare(move[1], "from"), to: declare(move[2], "to"), op: "-->", label: clean(move[3] ?? "") });
    } else problems.push(`unrecognised line: ${row}`);
  }
  return graph;
}

type Placed = { node: GraphNode; x: number; y: number; w: number; h: number; shape: Shape; icon?: Icon; tone: Tone; lines: string[] };

function measure(graph: Graph): Placed[] {
  return [...graph.nodes.values()].map((node) => {
    const placed = { node, x: 0, y: 0 };
    if (node.kind === "start" || node.kind === "end") {
      return { ...placed, w: 40, h: 40, shape: "box" as Shape, tone: "white" as Tone, lines: [] };
    }
    const lines = labelLines(node.label, 18);
    const plain = clean(node.label).replace(/<br\s*\/?>/gi, " ");
    const look: { shape: Shape; icon?: Icon } =
      node.kind === "decision" ? { shape: "gateway" } : node.kind === "store" ? { shape: "database" } : component(plain);
    const rim = look.shape === "database" || look.shape === "cache" || look.shape === "bucket" ? 30 : 0;
    const outgoing = graph.edges.some((e) => e.from === node.id && e.to !== node.id);
    const incoming = graph.edges.some((e) => e.to === node.id && e.from !== node.id);
    // Colour follows the role in the flow: where it starts, the steps, the choices, the outcomes.
    const tone: Tone =
      node.kind === "decision" ? "purple" : node.kind === "store" ? "yellow" : !incoming ? "white" : !outgoing ? "green" : "blue";
    return {
      ...placed,
      w: even(Math.max(180, widest(lines) * 11.5 + (node.kind === "decision" ? 64 : 40))),
      h: even(Math.max(80, lines.length * 26 + 34 + rim)),
      ...look,
      tone,
      lines,
    };
  });
}

function layout(graph: Graph, placed: Placed[], direction: "TB" | "LR") {
  const g = new dagre.graphlib.Graph({ compound: true, multigraph: true });
  g.setGraph({ rankdir: direction, nodesep: 90, ranksep: direction === "LR" ? 130 : 100, marginx: 80, marginy: 70 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const [id, group] of graph.groups) {
    g.setNode(`group:${id}`, {});
    if (group.parent) g.setParent(`group:${id}`, `group:${group.parent}`);
  }
  for (const p of placed) {
    g.setNode(p.node.id, { width: p.w, height: p.h });
    if (p.node.group) g.setParent(p.node.id, `group:${p.node.group}`);
  }
  graph.edges.forEach((edge, i) => {
    if (edge.from === edge.to) return;
    const lines = edge.label ? labelLines(edge.label, 20) : [];
    g.setEdge(edge.from, edge.to, { width: widest(lines) * 9.4, height: lines.length * 22, labelpos: "c" }, String(i));
  });
  dagre.layout(g);
  for (const p of placed) {
    const at = g.node(p.node.id);
    p.x = Math.round((at.x - p.w / 2) / 10) * 10;
    p.y = Math.round((at.y - p.h / 2) / 10) * 10;
  }
  return { width: even(Math.max(...placed.map((p) => p.x + p.w)) + 90), height: even(Math.max(...placed.map((p) => p.y + p.h)) + 80) };
}

const TONES = ["blue", "green", "purple", "grey"] as const;

function frames(graph: Graph, placed: Placed[]) {
  const inside = (p: Placed, id: string) => {
    for (let g = p.node.group; g; g = graph.groups.get(g)?.parent) if (g === id) return true;
    return false;
  };
  const depthBelow = (id: string): number =>
    Math.max(0, ...[...graph.groups].filter(([, g]) => g.parent === id).map(([child]) => 1 + depthBelow(child)));
  return [...graph.groups].flatMap(([id, group], index) => {
    const members = placed.filter((p) => inside(p, id));
    if (!members.length) return [];
    const pad = 24 + depthBelow(id) * 24;
    const x = Math.min(...members.map((p) => p.x)) - pad;
    const y = Math.min(...members.map((p) => p.y)) - pad - 24;
    const rect = {
      x,
      y,
      w: Math.max(Math.max(...members.map((p) => p.x + p.w)) + pad - x, group.label.length * 11 + 40),
      h: Math.max(...members.map((p) => p.y + p.h)) + pad - y,
    };
    return [{ rect, label: group.label, tone: GROUP[TONES[index % TONES.length]] }];
  });
}

function drawGraph(graph: Graph, problems: string[]): { width: number; height: number; body: string } {
  const placed = measure(graph);
  let size = layout(graph, placed, graph.direction);
  // A wide drawing would shrink to unreadable text in the article column, so try it turned.
  if (size.width > 1200) {
    const turned = layout(graph, placed, graph.direction === "TB" ? "LR" : "TB");
    size = turned.width < size.width * 0.85 ? turned : layout(graph, placed, graph.direction);
  }
  const byId = new Map(placed.map((p) => [p.node.id, p]));
  const groups = frames(graph, placed);
  const width = Math.max(size.width, ...groups.map((g) => g.rect.x + g.rect.w + 30));
  const { height } = size;

  const obstacles: Rect[] = placed.map((p) => ({ x: p.x - 4, y: p.y - 4, w: p.w + 8, h: p.h + 8 }));
  const groupMarkup = groups.map(({ rect, label, tone }) => {
    obstacles.push({ x: rect.x + 14, y: rect.y + 6, w: label.length * 11 + 8, h: 28 });
    return (
      `<rect x="${rect.x}" y="${rect.y}" width="${rect.w}" height="${rect.h}" rx="14" fill="${tone.fill}" stroke="${tone.stroke}" stroke-width="1.5" stroke-dasharray="9 6"/>` +
      `<text x="${rect.x + 16}" y="${rect.y + 26}" font-size="19" font-weight="700" fill="${tone.text}">${esc(label)}</text>`
    );
  });

  const route = router(width, height, placed, groups.map((g) => g.rect));
  const span = (e: GraphEdge) => {
    const [a, b] = [byId.get(e.from)!, byId.get(e.to)!];
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  };
  const lines: string[] = [];
  const jobs: { path: Point[]; label: string[] }[] = [];
  for (const edge of [...graph.edges].sort((a, b) => span(a) - span(b))) {
    const from = byId.get(edge.from)!;
    const to = byId.get(edge.to)!;
    const colour = edge.op === "--x" ? BAD : INK;
    // A state that returns to itself gets a small loop off its right side.
    const path: Point[] | null =
      from === to
        ? [
            [from.x + from.w, from.y + 20],
            [from.x + from.w + 36, from.y + 20],
            [from.x + from.w + 36, from.y + from.h - 20],
            [from.x + from.w, from.y + from.h - 20],
          ]
        : route(from, to);
    if (!path) {
      problems.push(`no clear route from '${edge.from}' to '${edge.to}'`);
      continue;
    }
    lines.push(line(path, colour, edge.op === "-.->"));
    if (edge.op !== "---") lines.push(head(path[path.length - 1], path[path.length - 2], colour));
    if (edge.op === "<-->") lines.push(head(path[0], path[1], colour));
    if (edge.label) jobs.push({ path, label: labelLines(edge.label, 20) });
  }
  const labels = jobs.map(({ path, label }) => {
    const { rect } = placeLabel(path, label, obstacles, width);
    obstacles.push(rect);
    return labelBox(label, rect);
  });

  const nodes = placed.map((p) => {
    const cx = p.x + p.w / 2;
    const cy = p.y + p.h / 2;
    if (p.node.kind === "start") return `<circle cx="${cx}" cy="${cy}" r="13" fill="${INK}" stroke="${INK}"/>`;
    if (p.node.kind === "end") {
      return `<circle cx="${cx}" cy="${cy}" r="17" fill="none" stroke="${INK}" stroke-width="1.6"/><circle cx="${cx}" cy="${cy}" r="9" fill="${INK}" stroke="${INK}"/>`;
    }
    const shape = drawShape(p.shape, p.x, p.y, p.w, p.h, FILL[p.tone]);
    return shape.markup + (p.icon ? drawIcon(p.icon, p.x, p.y) : "") + stack(p.lines, cx, cy + shape.textShift, 21, 26);
  });

  return { width, height, body: groupMarkup.join("") + lines.join("") + nodes.join("") + labels.join("") };
}

/* ── Sequence diagrams ──────────────────────────────────────────── */

type Step =
  | { type: "message"; from: string; to: string; arrow: string; text: string }
  | { type: "note"; over: string[]; text: string }
  | { type: "open"; keyword: string; text: string }
  | { type: "else"; text: string }
  | { type: "end" };

function parseSequence(rows: string[], problems: string[]) {
  const actors = new Map<string, string>();
  const steps: Step[] = [];
  const actor = (id: string, label?: string) => {
    if (label || !actors.has(id)) actors.set(id, label ?? id);
  };
  for (const row of rows.slice(1)) {
    let m: RegExpMatchArray | null;
    if ((m = row.match(/^(?:participant|actor)\s+(\w+)(?:\s+as\s+(.+))?$/))) actor(m[1], m[2]);
    else if ((m = row.match(/^(\w+)\s*(->>|-->>|--\)|-\)|--x|-x)\s*[+-]?(\w+)\s*:\s*(.*)$/))) {
      actor(m[1]);
      actor(m[3]);
      steps.push({ type: "message", from: m[1], to: m[3], arrow: m[2], text: m[4] });
    } else if ((m = row.match(/^Note\s+(?:over|left of|right of)\s+([\w,\s]+?)\s*:\s*(.*)$/i))) {
      steps.push({ type: "note", over: m[1].split(",").map((id) => id.trim()), text: m[2] });
    } else if ((m = row.match(/^(loop|alt|opt|par)\b\s*(.*)$/))) steps.push({ type: "open", keyword: m[1], text: m[2] });
    else if ((m = row.match(/^(?:else|and)\b\s*(.*)$/))) steps.push({ type: "else", text: m[1] });
    else if (row === "end") steps.push({ type: "end" });
    else if (row !== "autonumber" && !/^(activate|deactivate)\s/.test(row)) problems.push(`unrecognised line: ${row}`);
  }
  return { actors, steps };
}

function drawSequence(rows: string[], problems: string[]): { width: number; height: number; body: string } {
  const { actors, steps } = parseSequence(rows, problems);
  const ids = [...actors.keys()];
  const gap = ids.length <= 2 ? 400 : ids.length === 3 ? 340 : ids.length === 4 ? 280 : 240;
  const boxW = Math.min(240, gap - 40);
  const x = (id: string) => 40 + boxW / 2 + ids.indexOf(id) * gap;
  const last = ids.at(-1);
  const selfOnLast = steps.some((s) => s.type === "message" && s.from === s.to && s.from === last);
  const width = even(80 + boxW + (ids.length - 1) * gap + (selfOnLast ? 200 : 0));

  const names = ids.map((id) => labelLines(actors.get(id)!, Math.floor((boxW - 30) / 11.5)));
  const boxH = even(Math.max(70, ...names.map((n) => n.length * 25 + 40)));
  const parts: string[] = [];
  const overlay: string[] = [];
  const open: { keyword: string; text: string; y: number }[] = [];
  let y = 30 + boxH + 20;

  const frameTag = (label: string, left: number, top: number) => {
    const lines = wrapText(label, 60);
    return labelBox(lines, { x: left + 8, y: top + 6, w: widest(lines) * 9.4 + 20, h: 6 + lines.length * 22 });
  };

  for (const step of steps) {
    if (step.type === "open") {
      open.push({ keyword: step.keyword, text: step.text, y });
      y += 20 + wrapText(`${step.keyword}: ${step.text}`, 60).length * 22 + 14;
    } else if (step.type === "else") {
      const inset = 16 + (open.length - 1) * 12;
      parts.push(line([[inset, y], [width - inset, y]], INK, true, ' opacity="0.6"'));
      overlay.push(frameTag(`else: ${step.text}`, inset, y));
      y += 54;
    } else if (step.type === "end") {
      const frame = open.pop();
      if (!frame) continue;
      const inset = 16 + open.length * 12;
      parts.push(`<rect x="${inset}" y="${frame.y}" width="${width - inset * 2}" height="${y - frame.y}" rx="10" fill="none" stroke="${INK}" stroke-width="1.3" stroke-dasharray="9 6" opacity="0.7"/>`);
      overlay.push(frameTag(`${frame.keyword}: ${frame.text}`, inset, frame.y));
      y += 26;
    } else if (step.type === "note") {
      const centres = step.over.map(x);
      const left = Math.min(...centres);
      const right = Math.max(...centres);
      const span = Math.min(width - 40, Math.max(right - left + boxW, 260));
      const lines = labelLines(step.text, Math.floor((span - 30) / 10));
      const h = lines.length * 24 + 24;
      const rect = { x: Math.max(20, Math.min(width - 20 - span, (left + right) / 2 - span / 2)), y };
      overlay.push(
        `<rect x="${rect.x}" y="${rect.y}" width="${span}" height="${h}" rx="8" fill="${FILL.yellow}" stroke="${INK}" stroke-width="1.2"/>` +
          stack(lines, rect.x + span / 2, rect.y + h / 2, 18, 24),
      );
      y += h + 24;
    } else {
      const from = x(step.from);
      const to = x(step.to);
      const self = step.from === step.to;
      const room = self ? 220 : Math.abs(to - from) - 30;
      const lines = labelLines(step.text, Math.max(14, Math.floor(room / 10)));
      const textW = widest(lines) * 9.4 + 14;
      const textH = 6 + lines.length * 22;
      const dashed = step.arrow.startsWith("--");
      const colour = step.arrow.endsWith("x") ? BAD : INK;
      if (self) {
        const path: Point[] = [[from, y], [from + 44, y], [from + 44, y + textH + 8], [from, y + textH + 8]];
        parts.push(line(path, colour, dashed), head(path[3], path[2], colour));
        overlay.push(labelBox(lines, { x: from + 52, y: y + 4, w: textW, h: textH }));
        y += textH + 36;
      } else {
        const at = y + textH + 6;
        parts.push(line([[from, at], [to, at]], colour, dashed), head([to, at], [from, at], colour));
        overlay.push(labelBox(lines, { x: (from + to) / 2 - textW / 2, y, w: textW, h: textH }));
        y = at + 26;
      }
    }
  }

  const height = even(y + 30);
  const lifelines = ids.map((id) => line([[x(id), 30 + boxH], [x(id), height - 24]], INK, true, ' opacity="0.45"'));
  const heads = ids.map((id, i) => {
    const left = x(id) - boxW / 2;
    const look = component(names[i].join(" "));
    const shape = drawShape(look.shape, left, 30, boxW, boxH, FILL.blue);
    return shape.markup + (look.icon ? drawIcon(look.icon, left, 30) : "") + stack(names[i], x(id), 30 + boxH / 2 + shape.textShift, 20, 25);
  });
  return { width, height, body: lifelines.join("") + parts.join("") + heads.join("") + overlay.join("") };
}

export function renderMermaid(source: string): Diagram {
  const problems: string[] = [];
  const rows = source.split("\n").map((row) => row.trim()).filter((row) => row && !row.startsWith("%%"));
  const kind = rows[0]?.split(/\s+/)[0];
  let drawn = { width: 200, height: 100, body: "" };
  if (kind === "sequenceDiagram") drawn = drawSequence(rows, problems);
  else if (kind === "flowchart" || kind === "graph") drawn = drawGraph(parseFlowchart(rows, problems), problems);
  else if (kind === "stateDiagram-v2") drawn = drawGraph(parseStates(rows, problems), problems);
  else problems.push(`unsupported diagram type '${kind}'`);
  const { width, height, body } = drawn;
  return { svg: canvas(width, height, body), viewBox: `0 0 ${width} ${height}`, width, problems };
}
