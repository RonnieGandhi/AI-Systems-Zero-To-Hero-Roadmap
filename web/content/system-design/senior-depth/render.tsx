import type { Section } from "@/content/content-types";
import { HLD_SECTION_META } from "@/content/system-design/hld-section-meta";
import type { SeniorDepth } from "@/content/content-types";
import {
  EvolutionContent,
  OperationalContent,
  PreambleContent,
  SeniorProbesContent,
  SheetGuidanceBlock,
} from "./helpers";

function sectionFromMeta(type: Section["type"], content: React.ReactNode): Section {
  const meta = HLD_SECTION_META[type]!;
  return { type, title: meta.title, icon: meta.icon, content };
}

/** Convert senior-depth data into collapsible problem sections */
export function seniorDepthToSections(depth: SeniorDepth): Section[] {
  return [
    sectionFromMeta(
      "preamble",
      <>
        {depth.sheetGuidance ? <SheetGuidanceBlock guidance={depth.sheetGuidance} /> : null}
        <PreambleContent {...depth.preamble} />
      </>,
    ),
    sectionFromMeta("senior-probes", <SeniorProbesContent probes={depth.probes} />),
    sectionFromMeta("design-evolution", <EvolutionContent phases={depth.evolution} />),
    sectionFromMeta(
      "operational-reality",
      <OperationalContent
        slos={depth.operational.slos}
        incidents={depth.operational.incidents}
        costDrivers={depth.operational.costDrivers}
        multiRegion={depth.operational.multiRegion}
      />,
    ),
  ];
}

/** Merge senior sections: preamble first, rest after trade-offs */
export function mergeWithSeniorDepth(baseSections: Section[], seniorSections: Section[]): Section[] {
  if (seniorSections.length === 0) return baseSections;

  const preamble = seniorSections.filter((s) => s.type === "preamble");
  const tail = seniorSections.filter((s) => s.type !== "preamble");

  const tradeOffIdx = baseSections.findIndex((s) => s.type === "trade-offs");
  const insertAt = tradeOffIdx >= 0 ? tradeOffIdx + 1 : baseSections.length;

  return [...preamble, ...baseSections.slice(0, insertAt), ...tail, ...baseSections.slice(insertAt)];
}
