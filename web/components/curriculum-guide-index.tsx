import Link from "@/components/link";
import { SiteShell } from "@/components/site-shell";
import { ProblemSidebar } from "@/components/problem-sidebar";
import type { CurriculumGuideKind } from "@/lib/curriculum-content";
import { getAllCurriculumGuides } from "@/lib/curriculum-content";

const copy = {
  technologies: {
    eyebrow: "Technology Field Guides",
    title: "Choose a tool for the responsibility, not the logo",
    description: "See how a technology behaves inside a real workload: the access model it supports, the guarantees you must configure, its failure boundaries, and when a simpler choice wins.",
  },
  playbooks: {
    eyebrow: "Design Playbooks",
    title: "Reusable answers to recurring engineering decisions",
    description: "These guides connect requirements to mechanisms. Each one explains when a decision is justified, where its correctness boundary sits, and how our problems apply it differently.",
  },
} as const;

export function CurriculumGuideIndex({ kind }: { kind: CurriculumGuideKind }) {
  const text = copy[kind];
  const guides = getAllCurriculumGuides(kind);
  return (
    <SiteShell showSectionSwitcher={false} sidebar={<ProblemSidebar round="system-design" />}>
      <section className="stack-lg">
        <header className="stack-sm">
          <p className="eyebrow">{text.eyebrow}</p>
          <h1>{text.title}</h1>
          <p className="lead">{text.description}</p>
        </header>
        <div className="curriculum-guide-grid">
          {guides.map((guide) => (
            <Link key={guide.slug} prefetch={false} href={`/system-design/${kind}/${guide.slug}`} className="curriculum-guide-card">
              <span className="curriculum-guide-number">{String(guide.order).padStart(2, "0")}</span>
              <h2>{guide.title}</h2>
              <p>{guide.summary}</p>
              <strong>Open field notes →</strong>
            </Link>
          ))}
        </div>
      </section>
    </SiteShell>
  );
}
