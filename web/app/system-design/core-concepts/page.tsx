import { SiteShell } from "@/components/site-shell";
import { CoreConceptExplorer } from "@/components/core-concept-explorer";
import { getAllCoreConcepts } from "@/lib/content";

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
