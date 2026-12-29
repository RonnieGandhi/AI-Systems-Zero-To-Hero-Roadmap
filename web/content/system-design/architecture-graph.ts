import type { GraphDefinition, GraphEdge, GraphNode } from "@/content/content-types";

const NODE_WIDTH = 226;
const NODE_HEIGHT = 96;
const COLUMN_GAP = 58;
const ROW_GAP = 70;
const MARGIN = 42;
const TITLE_HEIGHT = 76;

export const ARCHITECTURE_GRAPH_LIMITS = { columns: 6, rows: 12 };

type Point = { x: number; y: number };
type Curve = { d: string; label: Point; samples: Point[] };

function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (char) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[char]!);
}

function wrap(value: string, limit: number, maxLines: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of value.trim().split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && next.length > limit) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  return [...lines.slice(0, maxLines - 1), `${lines[maxLines - 1].slice(0, Math.max(1, limit - 1))}…`];
}

function point(node: GraphNode): Point {
  return {
    x: MARGIN + node.column * (NODE_WIDTH + COLUMN_GAP),
    y: TITLE_HEIGHT + MARGIN + node.row * (NODE_HEIGHT + ROW_GAP),
  };
}

export function graphDimensions(graph: GraphDefinition) {
  const columns = Math.max(1, ...graph.nodes.map((node) => node.column + 1));
  const rows = Math.max(1, ...graph.nodes.map((node) => node.row + 1));
  return {
    width: MARGIN * 2 + columns * NODE_WIDTH + (columns - 1) * COLUMN_GAP,
    height: TITLE_HEIGHT + MARGIN + rows * NODE_HEIGHT + (rows - 1) * ROW_GAP + MARGIN,
  };
}

function center(node: GraphNode): Point {
  const p = point(node);
  return { x: p.x + NODE_WIDTH / 2, y: p.y + NODE_HEIGHT / 2 };
}

function boundaryToward(node: GraphNode, other: GraphNode): Point {
  const a = center(node);
  const b = center(other);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const ratio = Math.max(Math.abs(dx) / (NODE_WIDTH / 2), Math.abs(dy) / (NODE_HEIGHT / 2)) || 1;
  return { x: a.x + dx / ratio, y: a.y + dy / ratio };
}

function bezier(start: Point, c1: Point, c2: Point, end: Point, t: number): Point {
  const u = 1 - t;
  return {
    x: u ** 3 * start.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t ** 3 * end.x,
    y: u ** 3 * start.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t ** 3 * end.y,
  };
}

function curveFor(edge: GraphEdge, nodes: Map<string, GraphNode>): Curve {
  const source = nodes.get(edge.source)!;
  const target = nodes.get(edge.target)!;
  const start = boundaryToward(source, target);
  const end = boundaryToward(target, source);
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const distance = Math.hypot(dx, dy) || 1;
  const bend = source.row === target.row ? -0.3 : 0.18;
  const c1 = { x: start.x + dx * 0.32 - (dy / distance) * distance * bend, y: start.y + dy * 0.32 + (dx / distance) * distance * bend };
  const c2 = { x: start.x + dx * 0.68 - (dy / distance) * distance * bend, y: start.y + dy * 0.68 + (dx / distance) * distance * bend };
  const label = bezier(start, c1, c2, end, 0.5);
  const samples = Array.from({ length: 31 }, (_, index) => bezier(start, c1, c2, end, index / 30));
  return { d: `M ${start.x} ${start.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y}`, label, samples };
}

function crossesNode(curve: Curve, source: string, target: string, nodes: GraphNode[]): string | undefined {
  for (const node of nodes) {
    if (node.id === source || node.id === target) continue;
    const p = point(node);
    const hit = curve.samples.some((sample) => sample.x > p.x + 4 && sample.x < p.x + NODE_WIDTH - 4 && sample.y > p.y + 4 && sample.y < p.y + NODE_HEIGHT - 4);
    if (hit) return node.id;
  }
  return undefined;
}

export function validateArchitectureGraph(graph: GraphDefinition, slug = "graph"): string[] {
  const errors: string[] = [];
  if (!graph.title.trim() || !graph.description.trim()) errors.push(`${slug}: title and description are required`);
  if (graph.nodes.length < 2) errors.push(`${slug}: at least two nodes are required`);
  if (graph.edges.length < 1) errors.push(`${slug}: at least one edge is required`);
  const ids = new Set<string>();
  const positions = new Set<string>();
  for (const node of graph.nodes) {
    if (!/^[a-z0-9-]+$/.test(node.id)) errors.push(`${slug}: invalid node id ${node.id}`);
    if (ids.has(node.id)) errors.push(`${slug}: duplicate node ${node.id}`);
    ids.add(node.id);
    if (!node.label.trim() || !node.responsibility.trim()) errors.push(`${slug}/${node.id}: label and design role are required`);
    if (node.responsibility.length > 48) errors.push(`${slug}/${node.id}: keep the design role to a short phrase`);
    if (!Number.isInteger(node.column) || !Number.isInteger(node.row) || node.column < 0 || node.row < 0 || node.column >= ARCHITECTURE_GRAPH_LIMITS.columns || node.row >= ARCHITECTURE_GRAPH_LIMITS.rows) {
      errors.push(`${slug}/${node.id}: invalid authored position ${node.column},${node.row}`);
    }
    const position = `${node.column},${node.row}`;
    if (positions.has(position)) errors.push(`${slug}: multiple nodes occupy ${position}`);
    positions.add(position);
  }
  const edgeIds = new Set<string>();
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  for (const edge of graph.edges) {
    if (edgeIds.has(edge.id)) errors.push(`${slug}: duplicate edge ${edge.id}`);
    edgeIds.add(edge.id);
    if (!ids.has(edge.source) || !ids.has(edge.target)) errors.push(`${slug}/${edge.id}: unknown endpoint`);
    if (edge.source === edge.target) errors.push(`${slug}/${edge.id}: self edge`);
    if (!edge.label.trim() || edge.label.length > 42) errors.push(`${slug}/${edge.id}: short flow label required`);
    if (nodes.has(edge.source) && nodes.has(edge.target)) {
      const collision = crossesNode(curveFor(edge, nodes), edge.source, edge.target, graph.nodes);
      if (collision) errors.push(`${slug}/${edge.id}: curved route crosses ${collision}`);
    }
  }
  return errors;
}

function nodeFill(node: GraphNode): string {
  if (node.type === "client") return "client";
  if (node.type === "cache") return "cache";
  if (node.type === "queue") return "queue";
  if (node.type === "storage" || node.type === "cdb") return "storage";
  return "service";
}

function nodeIcon(node: GraphNode): string {
  if (node.type === "client") return "●";
  if (node.type === "storage" || node.type === "cdb") return "▤";
  if (node.type === "queue") return "≡";
  if (node.type === "cache") return "↯";
  if (node.type === "gateway" || node.type === "lb") return "⇄";
  return "◇";
}

export function renderArchitectureGraph(graph: GraphDefinition): string {
  const errors = validateArchitectureGraph(graph);
  if (errors.length) throw new Error(errors.join("\n"));
  const { width, height } = graphDimensions(graph);
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-labelledby="graph-title graph-description" class="architecture-graph-svg">`,
    `<title id="graph-title">${escapeXml(graph.title)}</title>`,
    `<desc id="graph-description">${escapeXml(graph.description)}</desc>`,
    `<style>
      .architecture-canvas{fill:#faf9f6}.architecture-title{fill:#233a43;font:650 23px system-ui,sans-serif}
      .architecture-edge{fill:none;stroke:#526d77;stroke-width:2;stroke-linecap:round}.architecture-edge-dashed{stroke-dasharray:8 6}.architecture-edge-dotted{stroke-dasharray:2 6}
      .architecture-edge-label{fill:#4e636b;font:13px system-ui,sans-serif;paint-order:stroke;stroke:#faf9f6;stroke-width:6px;stroke-linejoin:round}
      .architecture-node-box{fill:#fff;stroke:#69858e;stroke-width:1.65}.architecture-node-label{fill:#233a43;font:650 16px system-ui,sans-serif}.architecture-node-responsibility{fill:#586e75;font:13px system-ui,sans-serif}.architecture-node-icon{fill:#607e88;font:20px system-ui,sans-serif}
      .architecture-fill-storage{fill:#edf4f2}.architecture-fill-cache{fill:#f4f0e8}.architecture-fill-queue{fill:#f0eef6}.architecture-fill-client{fill:#eef3f8}.architecture-fill-service{fill:#fff}
      @media(prefers-color-scheme:dark){.architecture-canvas{fill:#101819}.architecture-title,.architecture-node-label{fill:#e5eeec}.architecture-edge{stroke:#a0babc}.architecture-edge-label{fill:#b6c8c7;stroke:#101819}.architecture-node-box{fill:#1b292b;stroke:#75969a}.architecture-node-responsibility,.architecture-node-icon{fill:#b6c8c7}.architecture-fill-storage{fill:#1d302e}.architecture-fill-cache{fill:#302b20}.architecture-fill-queue{fill:#292638}.architecture-fill-client{fill:#1e2c38}.architecture-fill-service{fill:#1b292b}}
    </style>`,
    `<defs><marker id="architecture-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke"/></marker></defs>`,
    `<rect width="${width}" height="${height}" rx="22" class="architecture-canvas"/>`,
    `<text x="${MARGIN}" y="49" class="architecture-title">${escapeXml(graph.title)}</text>`,
    `<g class="architecture-edges">`,
  ];
  for (const edge of graph.edges) {
    const curve = curveFor(edge, nodes);
    const kind = edge.style ?? "solid";
    lines.push(`<path d="${curve.d}" class="architecture-edge architecture-edge-${kind}" marker-end="url(#architecture-arrow)"/>`);
    lines.push(`<text x="${curve.label.x}" y="${curve.label.y - 8}" class="architecture-edge-label" text-anchor="middle">${escapeXml(edge.label)}</text>`);
  }
  lines.push(`</g>`, `<g class="architecture-nodes">`);
  for (const node of graph.nodes) {
    const p = point(node);
    const label = wrap(node.label, 28, 1)[0];
    const responsibility = wrap(node.responsibility, 36, 1)[0];
    const wobble = (node.column + node.row) % 2 === 0 ? -0.35 : 0.35;
    lines.push(`<g class="architecture-node architecture-node-${node.type}" data-node="${node.id}" transform="rotate(${wobble} ${p.x + NODE_WIDTH / 2} ${p.y + NODE_HEIGHT / 2})">`);
    lines.push(`<path d="M ${p.x + 10} ${p.y + 1} Q ${p.x + 3} ${p.y + 2} ${p.x + 2} ${p.y + 11} L ${p.x + 1} ${p.y + NODE_HEIGHT - 10} Q ${p.x + 3} ${p.y + NODE_HEIGHT - 1} ${p.x + 12} ${p.y + NODE_HEIGHT - 1} L ${p.x + NODE_WIDTH - 12} ${p.y + NODE_HEIGHT} Q ${p.x + NODE_WIDTH - 1} ${p.y + NODE_HEIGHT - 2} ${p.x + NODE_WIDTH - 1} ${p.y + NODE_HEIGHT - 11} L ${p.x + NODE_WIDTH} ${p.y + 11} Q ${p.x + NODE_WIDTH - 2} ${p.y + 1} ${p.x + NODE_WIDTH - 12} ${p.y + 1} Z" class="architecture-node-box architecture-fill-${nodeFill(node)}"/>`);
    lines.push(`<text x="${p.x + 15}" y="${p.y + 28}" class="architecture-node-icon" aria-hidden="true">${nodeIcon(node)}</text>`);
    lines.push(`<text x="${p.x + 41}" y="${p.y + 28}" class="architecture-node-label">${escapeXml(label)}</text>`);
    lines.push(`<text x="${p.x + 16}" y="${p.y + 61}" class="architecture-node-responsibility">${escapeXml(responsibility)}</text>`);
    lines.push(`</g>`);
  }
  lines.push(`</g></svg>`);
  return lines.join("");
}
