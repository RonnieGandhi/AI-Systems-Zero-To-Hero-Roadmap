import { SiteShell } from "@/components/site-shell";
import { CoreConceptExplorer } from "@/components/core-concept-explorer";
import { getAllCoreConcepts } from "@/lib/content";

export default function CoreConceptsPage() {
  const concepts = getAllCoreConcepts();

  return (
    <SiteShell>
      <CoreConceptExplorer
        concepts={concepts}
        hrefBase="/core-concepts"
      />
    </SiteShell>
  );
}
