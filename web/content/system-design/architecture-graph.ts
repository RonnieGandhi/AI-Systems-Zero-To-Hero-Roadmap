import type { GraphDefinition, GraphEdge, GraphNode } from "@/content/content-types";

const NODE_WIDTH = 244;
const NODE_HEIGHT = 116;
const COLUMN_GAP = 68;
const ROW_GAP = 94;
const MARGIN = 42;
const TITLE_HEIGHT = 68;

export const ARCHITECTURE_GRAPH_LIMITS = { columns: 6, rows: 12 };

function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (char) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[char]!);
}

function words(value: string): string[] {
  return value.trim().split(/\s+/).filter(Boolean);
}

function wrap(value: string, limit: number, maxLines: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of words(value)) {
    const next = line ? `${line} ${word}` : word;
    if (line && next.length > limit) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const clipped = lines.slice(0, maxLines);
    clipped[maxLines - 1] = `${clipped[maxLines - 1].slice(0, Math.max(1, limit - 1))}…`;
    return clipped;
  }
  return lines;
}

export function graphDimensions(graph: GraphDefinition) {
  const columns = Math.max(1, ...graph.nodes.map((node) => node.column + 1));
  const rows = Math.max(1, ...graph.nodes.map((node) => node.row + 1));
  return {
    width: MARGIN * 2 + columns * NODE_WIDTH + (columns - 1) * COLUMN_GAP,
    height: TITLE_HEIGHT + MARGIN + rows * NODE_HEIGHT + (rows - 1) * ROW_GAP + MARGIN,
  };
}

function point(node: GraphNode) {
  return {
    x: MARGIN + node.column * (NODE_WIDTH + COLUMN_GAP),
    y: TITLE_HEIGHT + MARGIN + node.row * (NODE_HEIGHT + ROW_GAP),
  };
}

function center(node: GraphNode) {
  const { x, y } = point(node);
  return { x: x + NODE_WIDTH / 2, y: y + NODE_HEIGHT / 2 };
}

function boundary(source: GraphNode, target: GraphNode, outgoing: boolean) {
  const a = center(source);
  const b = center(target);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const ratio = Math.max(Math.abs(dx) / (NODE_WIDTH / 2), Math.abs(dy) / (NODE_HEIGHT / 2)) || 1;
  const offset = outgoing ? 1 : -1;
  return { x: a.x + (dx / ratio) * offset, y: a.y + (dy / ratio) * offset };
}

function edgePath(edge: GraphEdge, nodes: Map<string, GraphNode>): { path: string; labelX: number; labelY: number } {
  const source = nodes.get(edge.source)!;
  const target = nodes.get(edge.target)!;
  const start = boundary(source, target, true);
  const end = boundary(source, target, false);
  if (source.row === target.row) {
    return { path: `M ${start.x} ${start.y} L ${end.x} ${end.y}`, labelX: (start.x + end.x) / 2, labelY: start.y - 10 };
  }
  if (source.column === target.column) {
    return { path: `M ${start.x} ${start.y} L ${end.x} ${end.y}`, labelX: start.x + 10, labelY: (start.y + end.y) / 2 };
  }
  const middleY = (start.y + end.y) / 2;
  return {
    path: `M ${start.x} ${start.y} L ${start.x} ${middleY} L ${end.x} ${middleY} L ${end.x} ${end.y}`,
    labelX: (start.x + end.x) / 2,
    labelY: middleY - 9,
  };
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
    if (!node.label.trim() || !node.responsibility.trim()) errors.push(`${slug}/${node.id}: label and responsibility are required`);
    if (!Number.isInteger(node.column) || !Number.isInteger(node.row) || node.column < 0 || node.row < 0 || node.column >= ARCHITECTURE_GRAPH_LIMITS.columns || node.row >= ARCHITECTURE_GRAPH_LIMITS.rows) {
      errors.push(`${slug}/${node.id}: invalid logical position ${node.column},${node.row}`);
    }
    const position = `${node.column},${node.row}`;
    if (positions.has(position)) errors.push(`${slug}: multiple nodes occupy ${position}`);
    positions.add(position);
  }
  const edgeIds = new Set<string>();
  for (const edge of graph.edges) {
    if (edgeIds.has(edge.id)) errors.push(`${slug}: duplicate edge ${edge.id}`);
    edgeIds.add(edge.id);
    if (!ids.has(edge.source) || !ids.has(edge.target)) errors.push(`${slug}/${edge.id}: unknown endpoint`);
    if (edge.source === edge.target) errors.push(`${slug}/${edge.id}: self edge is not a useful architecture flow`);
    if (!edge.label.trim()) errors.push(`${slug}/${edge.id}: flow label is required`);
  }
  return errors;
}

/** Trusted SVG generated solely from our authored graph, never from user HTML. */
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
      .architecture-canvas{fill:#f8fafc}.architecture-title{fill:#18313a;font:700 20px system-ui,sans-serif}
      .architecture-edge{fill:none;stroke:#426d7b;stroke-width:1.8}.architecture-edge-dashed{stroke-dasharray:7 5}.architecture-edge-dotted{stroke-dasharray:2 5}
      .architecture-edge-label{fill:#48606b;font:12px system-ui,sans-serif;paint-order:stroke;stroke:#f8fafc;stroke-width:5px;stroke-linejoin:round}
      .architecture-node-box{fill:#fff;stroke:#7d9aa5;stroke-width:1.4}.architecture-node-label{fill:#18313a;font:700 15px system-ui,sans-serif}.architecture-node-responsibility{fill:#48606b;font:12.5px system-ui,sans-serif}
      .architecture-node-storage .architecture-node-box,.architecture-node-cdb .architecture-node-box{stroke-width:2.2}.architecture-node-cache .architecture-node-box{stroke-dasharray:5 3}
      @media(prefers-color-scheme:dark){.architecture-canvas{fill:#0b1414}.architecture-title,.architecture-node-label{fill:#e1f0ef}.architecture-edge{stroke:#83bdc0}.architecture-edge-label{fill:#aec6c7;stroke:#0b1414}.architecture-node-box{fill:#162828;stroke:#4e7d82}.architecture-node-responsibility{fill:#aec6c7}}
    </style>`,
    `<defs><marker id="architecture-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke"/></marker></defs>`,
    `<rect width="${width}" height="${height}" rx="16" class="architecture-canvas"/>`,
    `<text x="${MARGIN}" y="48" class="architecture-title">${escapeXml(graph.title)}</text>`,
    `<g class="architecture-edges">`,
  ];
  for (const edge of graph.edges) {
    const route = edgePath(edge, nodes);
    const kind = edge.style ?? "solid";
    lines.push(`<path d="${route.path}" class="architecture-edge architecture-edge-${kind}" marker-end="url(#architecture-arrow)"/>`);
    const label = wrap(edge.label, 34, 2);
    lines.push(`<text x="${route.labelX}" y="${route.labelY}" class="architecture-edge-label" text-anchor="middle">${label.map((line, i) => `<tspan x="${route.labelX}" dy="${i ? 14 : 0}">${escapeXml(line)}</tspan>`).join("")}</text>`);
  }
  lines.push(`</g>`, `<g class="architecture-nodes">`);
  for (const node of graph.nodes) {
    const { x, y } = point(node);
    const label = wrap(node.label, 29, 2);
    const responsibility = wrap(node.responsibility, 39, 3);
    lines.push(`<g class="architecture-node architecture-node-${node.type}" data-node="${node.id}">`);
    lines.push(`<rect x="${x}" y="${y}" width="${NODE_WIDTH}" height="${NODE_HEIGHT}" rx="11" class="architecture-node-box"/>`);
    lines.push(`<text x="${x + 15}" y="${y + 25}" class="architecture-node-label">${label.map((line, i) => `<tspan x="${x + 15}" dy="${i ? 18 : 0}">${escapeXml(line)}</tspan>`).join("")}</text>`);
    lines.push(`<text x="${x + 15}" y="${y + (label.length > 1 ? 66 : 51)}" class="architecture-node-responsibility">${responsibility.map((line, i) => `<tspan x="${x + 15}" dy="${i ? 16 : 0}">${escapeXml(line)}</tspan>`).join("")}</text>`);
    lines.push(`</g>`);
  }
  lines.push(`</g></svg>`);
  return lines.join("");
}
