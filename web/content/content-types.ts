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

/**
 * Collapsible quick recall card rendered above the sections (collapsed by default). Limits are enforced by
 * scripts/validate-quick-cards.ts, so keep entries terse and grounded in the article below.
 */
export interface HldQuickCard {
  kind: "hld";
  /** What shape of problem this is and the one idea that unlocks it. */
  archetype: string;
  /** 4 to 6 design choices, each with its reason. */
  decisions: { choice: string; why: string }[];
  /** 3 to 4 figures worth saying out loud. Each value must appear in the article. */
  numbers: { label: string; value: string }[];
  /** The 3 failure modes most worth naming, each with its fix. */
  failures: { what: string; fix: string }[];
  /** 3 follow-ups an interviewer is likely to ask next. */
  followUps: string[];
}

export interface LldQuickCard {
  kind: "lld";
  /** 2 to 8 classes or interfaces the blueprint actually declares. */
  entities: string[];
  /** 2 to 4 patterns and where each one applies. */
  patterns: { pattern: string; where: string }[];
  /** The single insight that makes the design work, in one or two sentences. */
  keyIdea: string;
  /** The correctness or concurrency hazard and the guard against it. */
  hazard: string;
  /** 3 extension requests an interviewer is likely to add. */
  extensions: string[];
}

export type QuickCard = HldQuickCard | LldQuickCard;

/**
 * Marks a problem as a variant of, or a harder extension level of, another problem in the same area,
 * so the page can open with what stays the same and what changes. Validated by scripts/validate-quick-cards.ts.
 */
export interface VariantOf {
  /** Slug of the base problem in the same area (system design or machine coding). */
  slug: string;
  /** Exact title of the base problem, shown as the link text. */
  baseTitle: string;
  /** "variant" is a sibling design with a different focus. "extension" is the harder follow-up level. */
  relation: "variant" | "extension";
  /** One sentence on what carries over from the base design unchanged. */
  same: string;
  /** 2 to 4 things that differ from the base design. */
  changes: string[];
}

/** Staff-level follow-up questions for an LLD problem, the machine coding counterpart of an HLD `seniorDepth`. */
export interface LldDepth {
  /** 6 to 8 probes that name real classes from the blueprint and say what changes. */
  probes: SeniorProbe[];
}

export type ContentView = "interview" | "deep-dive";

export interface ProblemVersionContent {
  sections: Section[];
  quickCard?: QuickCard;
}

export type CurriculumKind = "concepts" | "technologies" | "playbooks";

export interface CurriculumLink {
  slug: string;
  title: string;
  /** The specific design decision this guide helps the reader make. */
  reason: string;
}

export interface CurriculumMapping {
  concepts: CurriculumLink[];
  technologies: CurriculumLink[];
  playbooks: CurriculumLink[];
  furtherReading?: CurriculumLink[];
}

export interface ProblemContent {
  slug: string;
  /** Independently authored Interview answer and the untouched full article. */
  versions?: Record<ContentView, ProblemVersionContent>;
  curriculum?: CurriculumMapping;
  quickCard?: QuickCard;
  lldDepth?: LldDepth;
  variantOf?: VariantOf;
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
  /** What this box actually does in the preferred design. */
  responsibility: string;
  sublabel?: string;
  /** Column and row in the authored logical layout. */
  column: number;
  row: number;
  group?: string;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  style?: "solid" | "dashed" | "dotted";
}

export interface GraphDefinition {
  nodes: GraphNode[];
  edges: GraphEdge[];
  title: string;
  description: string;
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