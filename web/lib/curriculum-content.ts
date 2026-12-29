import "@/content/system-design/playbooks/registry";
import "@/content/system-design/technologies/registry";
import { getAllSlugs, getContent } from "@/content/registry";
import { getAllConcepts } from "@/content/system-design/core-concepts/registry";
export { getAllCurriculumGuides, getCurriculumGuide } from "@/content/system-design/guide-registry";
import type { CurriculumGuideKind } from "@/content/system-design/guide-registry";
export type { CurriculumGuide, CurriculumGuideKind } from "@/content/system-design/guide-registry";

export type CurriculumGuideLink = {
  slug: string;
  title: string;
  reason: string;
  kind: "concepts" | CurriculumGuideKind;
};

export function getCurriculumApplications(kind: CurriculumGuideLink["kind"], slug: string) {
  return getAllSlugs().flatMap((problemSlug) => {
    const problem = getContent(problemSlug);
    const mapping = problem?.curriculum?.[kind];
    if (!mapping?.some((link) => link.slug === slug)) return [];
    return [{ slug: problemSlug, title: problem!.title, reason: mapping.find((link) => link.slug === slug)!.reason }];
  });
}

export function getConceptApplications(slug: string) {
  return getCurriculumApplications("concepts", slug);
}

export function getAllPrimitiveMetadata() {
  return getAllConcepts().map(({ slug, title, summary }) => ({ slug, title, summary }));
}
