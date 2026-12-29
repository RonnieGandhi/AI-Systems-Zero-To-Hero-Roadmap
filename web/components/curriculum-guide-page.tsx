import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import { ProblemSidebar } from "@/components/problem-sidebar";
import { TSXConceptContent } from "@/components/tsx-concept-content";
import { CurriculumApplications } from "@/components/curriculum-applications";
import type { CurriculumGuideKind } from "@/lib/curriculum-content";
import { getAllCurriculumGuides, getCurriculumApplications, getCurriculumGuide } from "@/lib/curriculum-content";

export function guideStaticParams(kind: CurriculumGuideKind) {
  return getAllCurriculumGuides(kind).map((guide) => ({ slug: guide.slug }));
}

export function guideMetadata(kind: CurriculumGuideKind, slug: string): Metadata {
  const guide = getCurriculumGuide(kind, slug);
  if (!guide) return {};
  const url = `https://thedesignround.com/system-design/${kind}/${slug}`;
  return {
    title: `${guide.title} – ${kind === "technologies" ? "Technology Field Guide" : "Design Playbook"}`,
    description: guide.summary,
    alternates: { canonical: url },
    openGraph: { title: guide.title, description: guide.summary, url, type: "article" },
  };
}

export function CurriculumGuidePage({ kind, slug }: { kind: CurriculumGuideKind; slug: string }) {
  const guide = getCurriculumGuide(kind, slug);
  if (!guide) notFound();
  return (
    <SiteShell showSectionSwitcher={false} sidebar={<ProblemSidebar round="system-design" activeSlug={slug} />}>
      <section className="stack-lg">
        <header className="stack-sm">
          <p className="eyebrow">{kind === "technologies" ? "Technology Field Guide" : "Design Playbook"}</p>
          <h1>{guide.title}</h1>
          <p className="lead">{guide.summary}</p>
        </header>
        <article>
          <TSXConceptContent content={guide} applications={<CurriculumApplications links={getCurriculumApplications(kind, slug)} />} />
        </article>
      </section>
    </SiteShell>
  );
}
