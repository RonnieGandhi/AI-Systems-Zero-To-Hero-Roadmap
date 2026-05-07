import { MachineCodingExplorer } from "@/components/machine-coding-explorer";
import { SiteShell } from "@/components/site-shell";
import { getAllMachineCodingDesignPatterns } from "@/lib/machine-coding-content";

export default function MachineCodingDesignPatternsPage() {
  return (
    <SiteShell>
      <MachineCodingExplorer
        items={getAllMachineCodingDesignPatterns()}
        title="Design Patterns"
        subtitle=""
        hrefBase="/machine-coding/design-patterns"
        storageKeyPrefix="machine-coding-patterns"
      />
    </SiteShell>
  );
}
