import type { SectionType } from "@/content/content-types";

/**
 * Canonical presentation for HLD problem sections — single source of truth.
 *
 * defaultOpen follows interview-prep reading order: open only the sections that
 * orient the reader (scope + architecture diagram). Everything else stays
 * collapsed to reduce scroll fatigue and invite deliberate exploration.
 */
export type HldSectionMeta = {
  title: string;
  icon: string;
  order: number;
  defaultOpen: boolean;
  wrapperClass: string;
};

export const HLD_SECTION_META: Partial<Record<SectionType, HldSectionMeta>> = {
  preamble: {
    title: "Interview Setup",
    icon: "◉",
    order: 0,
    defaultOpen: false,
    wrapperClass: "problem-section-preamble",
  },
  "functional-requirements": {
    title: "Functional Requirements",
    icon: "✦",
    order: 10,
    defaultOpen: true,
    wrapperClass: "problem-section-functional",
  },
  "non-functional-requirements": {
    title: "Non-Functional Requirements",
    icon: "◈",
    order: 20,
    defaultOpen: false,
    wrapperClass: "problem-section-non-functional",
  },
  "capacity-estimations": {
    title: "Capacity Estimations",
    icon: "⊞",
    order: 30,
    defaultOpen: false,
    wrapperClass: "problem-section-capacity",
  },
  "high-level-design": {
    title: "Architecture Diagram",
    icon: "⬡",
    order: 40,
    defaultOpen: true,
    wrapperClass: "problem-section-default",
  },
  "component-deep-dive": {
    title: "Component Deep Dives",
    icon: "⇌",
    order: 50,
    defaultOpen: false,
    wrapperClass: "problem-section-default",
  },
  "api-design": {
    title: "API Design",
    icon: "{ }",
    order: 60,
    defaultOpen: false,
    wrapperClass: "problem-section-api",
  },
  "data-model": {
    title: "Data Model",
    icon: "◫",
    order: 70,
    defaultOpen: false,
    wrapperClass: "problem-section-data-model",
  },
  "fault-tolerance": {
    title: "Fault Tolerance",
    icon: "⛨",
    order: 80,
    defaultOpen: false,
    wrapperClass: "problem-section-fault-tolerance",
  },
  "additional-considerations": {
    title: "Additional Considerations",
    icon: "◎",
    order: 90,
    defaultOpen: false,
    wrapperClass: "problem-section-additional",
  },
  "trade-offs": {
    title: "Engineering Trade-offs",
    icon: "⇆",
    order: 100,
    defaultOpen: false,
    wrapperClass: "problem-section-trade-offs",
  },
  algorithm: {
    title: "Algorithm & Core Logic",
    icon: "∑",
    order: 55,
    defaultOpen: false,
    wrapperClass: "problem-section-default",
  },
  "related-concepts": {
    title: "Related Core Concepts",
    icon: "🔗",
    order: 5,
    defaultOpen: false,
    wrapperClass: "problem-section-related-concepts",
  },
  "senior-probes": {
    title: "Interview Deep-Dive Probes",
    icon: "◈",
    order: 110,
    defaultOpen: false,
    wrapperClass: "problem-section-senior-probes",
  },
  "design-evolution": {
    title: "Design Evolution (MVP → Production)",
    icon: "↗",
    order: 120,
    defaultOpen: false,
    wrapperClass: "problem-section-design-evolution",
  },
  "operational-reality": {
    title: "Operational Reality",
    icon: "⛭",
    order: 130,
    defaultOpen: false,
    wrapperClass: "problem-section-operational",
  },
};

export const HLD_CAPACITY_HEADERS = ["Metric", "Calculation", "Value"] as const;

export function getHldSectionOrder(type: SectionType): number {
  return HLD_SECTION_META[type]?.order ?? 999;
}

export function getHldSectionWrapperClass(type: SectionType): string {
  return HLD_SECTION_META[type]?.wrapperClass ?? "problem-section-default";
}

export function getHldSectionDefaultOpen(type: SectionType): boolean {
  if (type === "code-blueprint" || type === "requirements-scope") {
    return true;
  }
  return HLD_SECTION_META[type]?.defaultOpen ?? false;
}
