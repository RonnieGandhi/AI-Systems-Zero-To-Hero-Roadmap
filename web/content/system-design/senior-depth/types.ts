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
  slug: string;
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
