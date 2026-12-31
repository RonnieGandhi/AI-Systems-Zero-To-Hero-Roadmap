import { SHARE_IMAGE } from "@/lib/article-seo";
import type { Metadata } from "next";
import { Suspense } from "react";
import { SiteShell } from "@/components/site-shell";
import { StructuredData } from "@/components/structured-data";
import { PrepPlanHub } from "@/components/prep-plan-hub";
import { getAllCoreConcepts, getAllProblems, getAllSheets } from "@/lib/content";
import { getAllMachineCodingProblems, getAllMachineCodingSheets, getAllMachineCodingDesignPatterns } from "@/lib/machine-coding-content";
import { getTrackTopics } from "@/lib/track-content";
import { TRACKS } from "@/lib/tracks";

export const metadata: Metadata = {
  title: "Prep Plan – Interview Learning Paths",
  description:
    "Curated prep plans for system design and machine coding interviews. Track progress across Arch and MaCo sheets with timeline-based learning paths.",
  keywords: [
    "interview prep plan",
    "system design learning path",
    "machine coding prep",
    "arch 25 study plan",
    "software engineer interview roadmap",
  ],
  alternates: {
    canonical: "https://thedesignround.com/prep-plan",
  },
  openGraph: {
    title: "Prep Plan – Interview Learning Paths",
    description: "Structured paths for HLD and LLD interview rounds with progress tracking.",
    url: "https://thedesignround.com/prep-plan",
    siteName: "The Design Round",
    locale: "en_US",
    type: "website",
    images: [SHARE_IMAGE],
  },
};

const FOUNDATION_CONCEPT_SLUGS = [
  "01-back-of-the-envelope-estimation",
  "04-scaling-0-to-1m-users",
  "05-consistent-hashing",
  "12-caching-patterns-and-invalidation",
  "31-system-design-interview-patterns",
  "32-api-contract-and-integration-design",
] as const;

export default function PrepPlanPage() {
  const concepts = getAllCoreConcepts();
  const problems = getAllProblems();
  const sheets = getAllSheets();
  const foundationConcepts = FOUNDATION_CONCEPT_SLUGS.map((slug) => {
    const c = concepts.find((item) => item.slug === slug);
    return c ? { slug: c.slug, order: c.order, title: c.title } : null;
  }).filter(Boolean) as Array<{ slug: string; order: number; title: string }>;

  const macoProblems = getAllMachineCodingProblems();
  const macoPatterns = getAllMachineCodingDesignPatterns();
  const macoSheets = getAllMachineCodingSheets();
  const trackPlans = TRACKS.map((track) => {
    const topics = getTrackTopics(track.key);
    return {
      key: track.key,
      chapters: [...new Set(topics.map((topic) => topic.chapter))].map((number) => {
        const inChapter = topics.filter((topic) => topic.chapter === number);
        return { number, title: inChapter[0].chapterTitle, slugs: inChapter.map((topic) => topic.slug) };
      }),
    };
  });

  const collectionSchema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "Interview Prep Plan",
    url: "https://thedesignround.com/prep-plan",
    description: metadata.description,
  };

  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: "https://thedesignround.com" },
      { "@type": "ListItem", position: 2, name: "Prep Plan", item: "https://thedesignround.com/prep-plan" },
    ],
  };

  return (
    <SiteShell showSectionSwitcher={false}>
      <StructuredData data={collectionSchema} />
      <StructuredData data={breadcrumbSchema} />
      <Suspense
        fallback={
          <header className="sheet-hero stack-sm" style={{ marginTop: "1.5rem" }}>
            <p className="eyebrow">Interview Prep</p>
            <h1 className="sheet-title">Your prep plan</h1>
            <p className="lead sheet-subtitle">
              A study order for system design, machine coding and AI systems interviews, matched to your timeline.
            </p>
          </header>
        }
      >
        <PrepPlanHub
          conceptCount={concepts.length}
          problemCount={problems.length}
          foundationConcepts={foundationConcepts}
          sheets={sheets.map((s) => ({ key: s.key, name: s.name, description: s.description }))}
          macoProblemCount={macoProblems.length}
          macoPatternCount={macoPatterns.length}
          macoSheets={macoSheets.map((s) => ({
            key: s.key,
            name: s.name,
            description: s.description,
            itemIds: s.itemIds,
          }))}
          trackPlans={trackPlans}
        />
      </Suspense>
    </SiteShell>
  );
}
