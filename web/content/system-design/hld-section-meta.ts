import type { SectionType } from "@/content/content-types";

export type HldSectionMeta = {
  title: string;
  icon: string;
  order: number;
  defaultOpen: boolean;
  wrapperClass: string;
};

export const HLD_SECTION_META: Record<SectionType, HldSectionMeta> = {
  preamble: {
    title: "Overview",
    icon: "◎",
    order: 0,
    defaultOpen: true,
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
    title: "High-Level Design (HLD)",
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
  "trade-offs": {
    title: "Trade-offs & Deep Dives",
    icon: "⇌",
    order: 90,
    defaultOpen: false,
    wrapperClass: "problem-section-trade-offs",
  },
  "additional-considerations": {
    title: "Additional Considerations",
    icon: "◎",
    order: 100,
    defaultOpen: false,
    wrapperClass: "problem-section-default",
  },
  "senior-probes": {
    title: "Senior / Staff Probes",
    icon: "◆",
    order: 110,
    defaultOpen: false,
    wrapperClass: "problem-section-senior-probes",
  },
  "design-evolution": {
    title: "Design Evolution",
    icon: "↗",
    order: 120,
    defaultOpen: false,
    wrapperClass: "problem-section-design-evolution",
  },
  "operational-reality": {
    title: "Operational Reality",
    icon: "⚙",
    order: 130,
    defaultOpen: false,
    wrapperClass: "problem-section-operational",
  },
  "related-concepts": {
    title: "Related Core Concepts",
    icon: "🔗",
    order: 140,
    defaultOpen: false,
    wrapperClass: "problem-section-default",
  },
  "requirements-scope": {
    title: "Requirements & Scope",
    icon: "✦",
    order: 10,
    defaultOpen: true,
    wrapperClass: "problem-section-default",
  },
  "class-diagram": {
    title: "Class Diagram",
    icon: "⬡",
    order: 20,
    defaultOpen: false,
    wrapperClass: "problem-section-default",
  },
  "design-patterns": {
    title: "Design Patterns",
    icon: "◇",
    order: 30,
    defaultOpen: false,
    wrapperClass: "problem-section-default",
  },
  "execution-workflows": {
    title: "Execution Workflows",
    icon: "→",
    order: 40,
    defaultOpen: false,
    wrapperClass: "problem-section-default",
  },
  "concurrency-strategy": {
    title: "Concurrency Strategy",
    icon: "⟳",
    order: 50,
    defaultOpen: false,
    wrapperClass: "problem-section-default",
  },
  "code-blueprint": {
    title: "Code Blueprint",
    icon: "{ }",
    order: 60,
    defaultOpen: false,
    wrapperClass: "problem-section-default",
  },
  "interactive-simulator": {
    title: "Interactive Simulator",
    icon: "▶",
    order: 70,
    defaultOpen: false,
    wrapperClass: "problem-section-default",
  },
};

export function getHldSectionOrder(type: SectionType): number {
  return HLD_SECTION_META[type]?.order ?? 999;
}

export function getHldSectionDefaultOpen(type: SectionType): boolean {
  return HLD_SECTION_META[type]?.defaultOpen ?? false;
}

export function getHldSectionWrapperClass(type: SectionType): string {
  return HLD_SECTION_META[type]?.wrapperClass ?? "problem-section-default";
}
