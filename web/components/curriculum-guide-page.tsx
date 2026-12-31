import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import { ProblemSidebar } from "@/components/problem-sidebar";
import { TSXConceptContent } from "@/components/tsx-concept-content";
import { getGuideArticle } from "@/lib/articles/guides";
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
  const description = getGuideArticle(kind, slug)?.description ?? guide.summary;
  return {
    title: `${guide.title} – ${kind === "technologies" ? "Technology" : "System Design Pattern"}`,
    description,
    alternates: { canonical: url },
    openGraph: { title: guide.title, description, url, type: "article" },
  };
}

export function CurriculumGuidePage({ kind, slug }: { kind: CurriculumGuideKind; slug: string }) {
  const guide = getCurriculumGuide(kind, slug);
  if (!guide) notFound();
  const article = getGuideArticle(kind, slug);
  return (
    <SiteShell showSectionSwitcher={false} sidebar={<ProblemSidebar round="system-design" activeSlug={slug} />}>
      <section className="stack-lg">
        <header className="stack-sm">
          <p className="eyebrow">{kind === "technologies" ? "Technology" : "Pattern"}</p>
          <h1>{guide.title}</h1>
          {article ? null : <p className="lead">{guide.summary}</p>}
        </header>
        <article>
          <TSXConceptContent
            // Replaced TSX sections must not travel to the browser.
            content={article ? { ...guide, sections: [] } : guide}
            article={article}
            applications={<CurriculumApplications links={getCurriculumApplications(kind, slug)} />} />
        </article>
      </section>
    </SiteShell>
  );
}
