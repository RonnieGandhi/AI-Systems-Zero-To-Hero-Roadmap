import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";
import { CoreConceptExplorer } from "@/components/core-concept-explorer";
import { getAllCoreConcepts } from "@/lib/content";

export const metadata: Metadata = {
  title: "Core Concepts – System Design Foundations",
  description:
    "30 foundational distributed-systems concepts for system design interviews. Covers replication, caching, consensus, Kafka, sharding, and more.",
};

export default function SystemDesignCoreConceptsPage() {
  const concepts = getAllCoreConcepts();

  return (
    <SiteShell>
      <CoreConceptExplorer
        concepts={concepts}
        hrefBase="/system-design/core-concepts"
      />
    </SiteShell>
  );
}
