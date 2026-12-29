import type { GraphDefinition } from "@/content/content-types";
import { renderArchitectureGraph } from "@/content/system-design/architecture-graph";
import { ArchitectureDiagramViewer } from "./architecture-diagram-viewer";

export function ArchitectureDiagram({ graph }: { graph: GraphDefinition }) {
  return <ArchitectureDiagramViewer graph={graph} svg={renderArchitectureGraph(graph)} />;
}
