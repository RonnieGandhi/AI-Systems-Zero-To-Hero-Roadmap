import { ProblemExplorer } from "@/components/problem-explorer";
import { SiteShell } from "@/components/site-shell";
import { getAllProblems } from "@/lib/content";

export default function ProblemsPage() {
  return (
    <SiteShell>
      <ProblemExplorer
        problems={getAllProblems()}
        title="All Problems"
        subtitle="Browse all 103 design questions with category and tag filters."
      />
    </SiteShell>
  );
}
