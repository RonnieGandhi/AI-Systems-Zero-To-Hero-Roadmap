import type { ConceptContent } from "@/content/content-types";

export type CurriculumGuideKind = "technologies" | "playbooks";
export type CurriculumGuide = ConceptContent & { kind: CurriculumGuideKind };

const registries: Record<CurriculumGuideKind, Map<string, CurriculumGuide>> = {
  technologies: new Map(),
  playbooks: new Map(),
};

export function registerCurriculumGuide(guide: CurriculumGuide) {
  const registry = registries[guide.kind];
  if (registry.has(guide.slug)) throw new Error(`Duplicate ${guide.kind} guide: ${guide.slug}`);
  registry.set(guide.slug, guide);
}

export function getCurriculumGuide(kind: CurriculumGuideKind, slug: string) {
  return registries[kind].get(slug);
}

export function getAllCurriculumGuides(kind: CurriculumGuideKind) {
  return [...registries[kind].values()].sort((a, b) => a.order - b.order);
}
