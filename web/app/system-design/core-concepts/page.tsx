import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";
import { CoreConceptExplorer } from "@/components/core-concept-explorer";
import { StructuredData } from "@/components/structured-data";
import { getCurriculumLibrary, getPracticeByTopic } from "@/lib/curriculum-library";

export const metadata: Metadata = {
  title: "System Design Core Concepts, Patterns and Technologies",
  description:
    "Learn the mechanism, make the design decision, pick the technology, then practise on real system design problems.",
  alternates: {
    canonical: "https://thedesignround.com/system-design/core-concepts",
  },
};

export default function SystemDesignCoreConceptsPage() {
  const library = getCurriculumLibrary();
  const practice = getPracticeByTopic(library);

  const collectionSchema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "name": "System Design Core Concepts",
    "url": "https://thedesignround.com/system-design/core-concepts"
  };

  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      {
        "@type": "ListItem",
        "position": 1,
        "name": "Home",
        "item": "https://thedesignround.com"
      },
      {
        "@type": "ListItem",
        "position": 2,
        "name": "System Design",
        "item": "https://thedesignround.com/system-design/sheets/arch25"
      },
      {
        "@type": "ListItem",
        "position": 3,
        "name": "Core Concepts",
        "item": "https://thedesignround.com/system-design/core-concepts"
      }
    ]
  };

  return (
    <SiteShell>
      <StructuredData data={collectionSchema} />
      <StructuredData data={breadcrumbSchema} />
      <header className="stack-sm curriculum-primitives-intro">
        <h1>Core Concepts</h1>
        <p className="lead">In each topic: learn the concept, apply the pattern, know the technology, then practise.</p>
      </header>
      <CoreConceptExplorer items={library} practice={practice} />
    </SiteShell>
  );
}
