import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import Link from "@/components/link";
import { KeepReading } from "@/components/keep-reading";
import { articleMetadata, ArticleSchema } from "@/lib/article-seo";
import { neighbours, problemsLinkingTo } from "@/lib/related";
import { ProblemSidebar } from "@/components/problem-sidebar";
import { TSXConceptContent } from "@/components/tsx-concept-content";
import { getGuideArticle } from "@/lib/articles/guides";
import { ContentMetaHeader } from "@/components/content-meta-header";
import { ArticleNotesButton } from "@/components/article-notes-button";
import { getAllCoreConcepts, getAllProblems, getCoreConceptBySlug, getCoreConceptTSX } from "@/lib/content";
import { generateSEOKeywords } from "@/lib/seo";

type Props = {
  params: Promise<{ slug: string }>;
};

export function generateStaticParams() {
  return getAllCoreConcepts().map((concept) => ({ slug: concept.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const concept = getCoreConceptBySlug(slug);
  if (!concept) return {};
  return articleMetadata({
    name: concept.title,
    suffixes: [" – System Design Concept", " – System Design"],
    description: conceptDescription(concept),
    path: `/system-design/core-concepts/${slug}`,
    keywords: generateSEOKeywords(concept.title, "concept", [slug]),
  });
}

const conceptDescription = (concept: { slug: string; title: string; summary: string }) =>
  (getGuideArticle("concepts", concept.slug)?.description ?? concept.summary) || `${concept.title}: how it works, trade-offs and where it appears in system design interviews.`;

export default async function SystemDesignCoreConceptDetailPage({ params }: Props) {
  const { slug } = await params;
  const concept = getCoreConceptBySlug(slug);

  const tsxContent = getCoreConceptTSX(slug);
  if (!concept || !tsxContent) {
    notFound();
  }


  const allConcepts = getAllCoreConcepts();
  const currentIndex = allConcepts.findIndex((c) => c.slug === slug);
  const article = getGuideArticle("concepts", slug);
  const link = (c: (typeof allConcepts)[number]) => ({ href: `/system-design/core-concepts/${c.slug}`, title: c.title });
  return (
    <SiteShell showSectionSwitcher={false} sidebar={<ProblemSidebar round="system-design" activeSlug={slug} />}>
      <ArticleSchema
        headline={concept.title}
        description={conceptDescription(concept)}
        path={`/system-design/core-concepts/${slug}`}
        trail={[["Core Concepts", "/system-design/core-concepts"]]}
      />
      <section className="stack-lg" >
        <div className="stack-sm">
          <p className="eyebrow"><Link prefetch={false} href="/system-design/core-concepts">Core Concept</Link></p>
          <h1 className="!mb-0">{concept.title}</h1>
          {article ? null : <p className="muted">{concept.summary}</p>}
          <div className="flex flex-wrap items-center gap-4 mt-3">
            <ContentMetaHeader
              author={concept.author}
              creationDate={concept.creationDate}
              readTime={article?.readTime ?? concept.readTime}
              slug={slug}
              domain="core-concepts"
            />
            <ArticleNotesButton id={concept.id} round="system-design" contentType="core-concept" />
          </div>
        </div>
        <hr />

        <article>
          <TSXConceptContent content={article ? { ...tsxContent, sections: [] } : tsxContent} article={article}
            footer={
              <KeepReading
                heading="Practise it in these problems"
                related={problemsLinkingTo(`/system-design/core-concepts/${slug}`, getAllProblems())}
                {...neighbours(allConcepts, currentIndex, link)}
              />
            } />
        </article>
      </section>
    </SiteShell>
  );
}
