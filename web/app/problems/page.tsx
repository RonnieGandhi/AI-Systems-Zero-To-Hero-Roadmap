import type { Metadata } from "next";
import { ProblemExplorer } from "@/components/problem-explorer";
import { SiteShell } from "@/components/site-shell";
import { getAllProblems } from "@/lib/content";

export const metadata: Metadata = {
  title: "All Problems – System Design",
  description:
    "Browse all system design interview problems on The Design Round. Filter by category, difficulty, and status to build your interview prep roadmap.",
};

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
