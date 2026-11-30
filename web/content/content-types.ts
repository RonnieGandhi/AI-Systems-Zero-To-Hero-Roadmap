// ─── Content Primitives ────────────────────────────────────────────────────────
// These types define the building blocks for TSX-based problem content.
// Each problem exports a `content` array of Section objects.

export type SectionType =
  | "preamble"
  | "functional-requirements"
  | "non-functional-requirements"
  | "capacity-estimations"
  | "high-level-design"
  | "component-deep-dive"
  | "api-design"
  | "data-model"
  | "trade-offs"
  | "fault-tolerance"
  | "additional-considerations"
  // Senior / Staff interview depth (merged at render time from senior-depth registry)
  | "senior-probes"
  | "design-evolution"
  | "operational-reality"
  | "related-concepts"
  // LLD / Machine Coding sections
  | "requirements-scope"
  | "class-diagram"
  | "design-patterns"
  | "algorithm"
  | "execution-workflows"
  | "concurrency-strategy"
  | "code-blueprint"
  | "illustration"
  | "interactive-simulator";

export interface Section {
  type: SectionType;
  title: string;
  icon: string;
  content: React.ReactNode;
}

export interface ProblemContent {
  slug: string;
  category?: string;
  difficulty?: "easy" | "medium" | "hard";
  stars?: number;
  companies?: string[];
  apiErrorDomains?: ApiErrorDomain[];
  customApiErrors?: string[];
  relatedConcepts?: string[];
  seniorDepth?: SeniorDepth;
  title: string;
  order: number;
  sections: Section[];
}

export type ApiErrorDomain = "auth" | "payment" | "realtime" | "queue" | "search";

export type InterviewLevel = "senior" | "staff";

export interface ClarifyingQuestion {
  question: string;
  why: string;
}

export interface SeniorProbe {
  question: string;
  answer: string;
  level: InterviewLevel;
}

export interface EvolutionPhase {
  phase: string;
  description: string;
  components: string[];
  /** What triggers moving to the next phase */
  trigger: string;
}

export interface SloEntry {
  metric: string;
  target: string;
  rationale: string;
}

export interface IncidentScenario {
  scenario: string;
  detection: string;
  mitigation: string;
}

export interface SheetGuidance {
  /** What to nail if this problem is in Arch 25 */
  arch25?: string;
  /** Extra depth expected at Arch 50 */
  arch50?: string;
  /** Staff-level angles for Arch 75 */
  arch75?: string;
}

export interface SeniorDepth {
  slug?: string;
  /** Primary interview level this depth targets */
  targetLevel: InterviewLevel;
  sheetGuidance?: SheetGuidance;
  preamble: {
    prompt: string;
    clarifyingQuestions: ClarifyingQuestion[];
    inScope: string[];
    outOfScope: string[];
    assumptions: string[];
  };
  probes: SeniorProbe[];
  evolution: EvolutionPhase[];
  operational: {
    slos: SloEntry[];
    incidents: IncidentScenario[];
    costDrivers?: string[];
    multiRegion?: string;
  };
}

// ─── Graph Types ───────────────────────────────────────────────────────────────

export interface GraphNode {
  id: string;
  label: string;
  type: "service" | "storage" | "client" | "cache" | "queue" | "lb" | "gateway" | "cdb" | "analytics" | "other";
  sublabel?: string;
  x?: number;
  y?: number;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  style?: "solid" | "dashed" | "dotted";
}

export interface GraphDefinition {
  nodes: GraphNode[];
  edges: GraphEdge[];
  title?: string;
}

export interface ProblemGraph {
  /** High-level architecture graph */
  architecture?: GraphDefinition;
  /** Write-path subgraph */
  writePath?: GraphDefinition;
  /** Read-path subgraph */
  readPath?: GraphDefinition;
  /** Any additional sub-graphs keyed by name */
  subGraphs?: Record<string, GraphDefinition>;
}

// ─── Concept Types ─────────────────────────────────────────────────────────────

export interface ConceptSection {
  type: string;
  title: string;
  icon: string;
  content: React.ReactNode;
}

export interface ConceptContent {
  slug: string;
  title: string;
  summary: string;
  order: number;
  sections: ConceptSection[];
}