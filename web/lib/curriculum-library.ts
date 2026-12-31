import "server-only";
import { getAllCoreConcepts, getAllProblems } from "@/lib/content";
import { getAllCurriculumGuides, type CurriculumGuideKind } from "@/lib/curriculum-content";
import { getContent } from "@/content/registry";
import { topicPlacement, CORE_CATEGORY_CONFIG, type CoreCategoryKey } from "@/lib/core-concept-categories";

export type LibraryKind = "concept" | CurriculumGuideKind;

export type LibraryItem = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  kind: LibraryKind;
  topic: CoreCategoryKey;
  href: string;
};

export type PracticeLink = { title: string; href: string };

/** Concepts, patterns and technologies as one list, in topic and reading order. */
export function getCurriculumLibrary(): LibraryItem[] {
  const concepts = getAllCoreConcepts().map((concept) => ({
    id: concept.id,
    slug: concept.slug,
    title: concept.title,
    summary: concept.summary,
    kind: "concept" as const,
    ...topicPlacement(concept.order),
    href: `/system-design/core-concepts/${concept.slug}`,
  }));

  const guides = (["playbooks", "technologies"] as const).flatMap((kind) =>
    getAllCurriculumGuides(kind).map((guide) => ({
      id: `${kind}:${guide.slug}`,
      slug: guide.slug,
      title: guide.title,
      summary: guide.summary,
      kind,
      ...topicPlacement(guide.slug),
      href: `/system-design/${kind}/${guide.slug}`,
    })),
  );

  return [...concepts, ...guides].sort((a, b) => a.rank - b.rank).map(({ rank: _rank, ...item }) => item);
}

/** A few real problems per topic, chosen by how many of the topic's concepts each one uses. */
export function getPracticeByTopic(library: LibraryItem[], perTopic = 4): Partial<Record<CoreCategoryKey, PracticeLink[]>> {
  const topicOfConcept = new Map(library.filter((item) => item.kind === "concept").map((item) => [item.slug, item.topic]));
  const problems = getAllProblems().map((problem) => {
    const content = getContent(problem.slug);
    const concepts = new Set([
      ...(content?.relatedConcepts ?? []),
      ...(content?.curriculum?.concepts.map((link) => link.slug) ?? []),
    ]);
    const hits = new Map<CoreCategoryKey, number>();
    for (const slug of concepts) {
      const topic = topicOfConcept.get(slug);
      if (topic) hits.set(topic, (hits.get(topic) ?? 0) + 1);
    }
    return { slug: problem.slug, title: problem.title, hits };
  });

  const used = new Set<string>();
  const result: Partial<Record<CoreCategoryKey, PracticeLink[]>> = {};
  for (const { key } of CORE_CATEGORY_CONFIG) {
    const picked = problems
      .filter((problem) => problem.hits.has(key) && !used.has(problem.slug))
      .sort((a, b) => b.hits.get(key)! - a.hits.get(key)!)
      .slice(0, perTopic);
    picked.forEach((problem) => used.add(problem.slug));
    result[key] = picked.map((problem) => ({
      title: problem.title.replace(/^Design\s+(a\s+|an\s+|the\s+)?/i, ""),
      href: `/system-design/problems/${problem.slug}`,
    }));
  }
  return result;
}
