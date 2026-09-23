import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";
import { CoreConceptExplorer } from "@/components/core-concept-explorer";
import { StructuredData } from "@/components/structured-data";
import { getAllCoreConcepts } from "@/lib/content";

export const metadata: Metadata = {
  title: "Core Concepts – System Design Foundations",
  description:
    "36 foundational distributed-systems concepts for system design interviews. Covers replication, caching, consensus, Kafka, sharding, API contracts, idempotency, vector embeddings, interview patterns, and more.",
  alternates: {
    canonical: "https://thedesignround.com/system-design/core-concepts",
  },
};

export default function SystemDesignCoreConceptsPage() {
  const concepts = getAllCoreConcepts();

  const collectionSchema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "name": "Core Concepts – System Design Foundations",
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
      <CoreConceptExplorer
        concepts={concepts}
        hrefBase="/system-design/core-concepts"
      />
    </SiteShell>
  );
}
