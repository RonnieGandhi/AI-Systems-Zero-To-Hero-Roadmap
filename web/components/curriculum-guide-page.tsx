import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import Link from "@/components/link";
import { KeepReading } from "@/components/keep-reading";
import { articleMetadata, ArticleSchema } from "@/lib/article-seo";
import { neighbours } from "@/lib/related";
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
  return articleMetadata({
    name: guide.title,
    suffixes: kind === "technologies" ? [" in System Design Interviews", " – System Design"] : [" – System Design Pattern", " – System Design"],
    description: getGuideArticle(kind, slug)?.description ?? guide.summary,
    path: `/system-design/${kind}/${slug}`,
  });
}

export function CurriculumGuidePage({ kind, slug }: { kind: CurriculumGuideKind; slug: string }) {
  const guide = getCurriculumGuide(kind, slug);
  if (!guide) notFound();
  const article = getGuideArticle(kind, slug);
  const all = getAllCurriculumGuides(kind);
  const link = (g: (typeof all)[number]) => ({ href: `/system-design/${kind}/${g.slug}`, title: g.title });
  return (
    <SiteShell showSectionSwitcher={false} sidebar={<ProblemSidebar round="system-design" activeSlug={slug} />}>
      <ArticleSchema
        headline={guide.title}
        description={article?.description ?? guide.summary}
        path={`/system-design/${kind}/${slug}`}
        trail={[["Core Concepts", "/system-design/core-concepts"]]}
      />
      <section className="stack-lg">
        <header className="stack-sm">
          <p className="eyebrow">
            <Link prefetch={false} href="/system-design/core-concepts">{kind === "technologies" ? "Technology" : "Pattern"}</Link>
          </p>
          <h1>{guide.title}</h1>
          {article ? null : <p className="lead">{guide.summary}</p>}
        </header>
        <article>
          <TSXConceptContent
            // Replaced TSX sections must not travel to the browser.
            content={article ? { ...guide, sections: [] } : guide}
            article={article}
            applications={<CurriculumApplications links={getCurriculumApplications(kind, slug)} />}
            footer={<KeepReading {...neighbours(all, all.findIndex((g) => g.slug === slug), link)} />} />
        </article>
      </section>
    </SiteShell>
  );
}
