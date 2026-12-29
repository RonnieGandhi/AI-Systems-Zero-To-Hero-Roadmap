import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";
import { CoreConceptExplorer } from "@/components/core-concept-explorer";
import { StructuredData } from "@/components/structured-data";
import { getAllCoreConcepts } from "@/lib/content";

export const metadata: Metadata = {
  title: "Design Primitives – System Design Foundations",
  description:
    "The mechanisms behind our system design decisions: state, traffic, coordination, storage, retrieval, and correctness, explained through concrete engineering examples.",
  alternates: {
    canonical: "https://thedesignround.com/system-design/core-concepts",
  },
};

export default function SystemDesignCoreConceptsPage() {
  const concepts = getAllCoreConcepts();

  const collectionSchema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "name": "Design Primitives – System Design Foundations",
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
        <p className="eyebrow">Design Primitives</p>
        <h1>Understand the mechanism before choosing the box</h1>
        <p className="lead">These are the core concepts behind our playbooks and applied designs. Start with the decision you need to make, then follow the mechanism into a real problem.</p>
      </header>
      <CoreConceptExplorer
        concepts={concepts}
        subtitle="Design Primitives"
        hrefBase="/system-design/core-concepts"
      />
    </SiteShell>
  );
}
