import type { Section } from "@/content/content-types";
import { HLD_SECTION_META } from "@/content/system-design/hld-section-meta";
import type { SeniorDepthContent } from "./registry";

export function seniorDepthToSections(depth: SeniorDepthContent): Section[] {
  const sections: Section[] = [];

  if (depth.seniorProbes) {
    const meta = HLD_SECTION_META["senior-probes"];
    sections.push({
      type: "senior-probes",
      title: meta.title,
      icon: meta.icon,
      content: depth.seniorProbes,
    });
  }

  if (depth.designEvolution) {
    const meta = HLD_SECTION_META["design-evolution"];
    sections.push({
      type: "design-evolution",
      title: meta.title,
      icon: meta.icon,
      content: depth.designEvolution,
    });
  }

  if (depth.operationalReality) {
    const meta = HLD_SECTION_META["operational-reality"];
    sections.push({
      type: "operational-reality",
      title: meta.title,
      icon: meta.icon,
      content: depth.operationalReality,
    });
  }

  return sections;
}

export function mergeWithSeniorDepth(base: Section[], senior: Section[]): Section[] {
  if (senior.length === 0) return base;

  const tradeIdx = base.findIndex((s) => s.type === "trade-offs");
  if (tradeIdx === -1) return [...base, ...senior];
  return [...base.slice(0, tradeIdx), ...senior, ...base.slice(tradeIdx)];
}
