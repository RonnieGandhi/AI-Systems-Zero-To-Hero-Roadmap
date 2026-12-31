import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import { ProblemSidebar } from "@/components/problem-sidebar";
import { CoreConceptRenderer } from "@/components/core-concept-renderer";
import { TSXConceptContent } from "@/components/tsx-concept-content";
import { getGuideArticle } from "@/lib/articles/guides";
import { ContentMetaHeader } from "@/components/content-meta-header";
import { ArticleNotesButton } from "@/components/article-notes-button";
import { getAllCoreConcepts, getCoreConceptBySlug, getCoreConceptMarkdown, getCoreConceptTSX } from "@/lib/content";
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
  const pageTitle = `${concept.title} – System Design Core Concept`;
  const pageDesc = (getGuideArticle("concepts", slug)?.description ?? concept.summary) || `${concept.title} system design core concepts and fundamental architecture details.`;
  const pageUrl = `https://thedesignround.com/system-design/core-concepts/${slug}`;
  const keywords = generateSEOKeywords(concept.title, "concept", [slug]);

  return {
    title: pageTitle,
    description: pageDesc,
    keywords,
    alternates: {
      canonical: pageUrl,
    },
    openGraph: {
      title: pageTitle,
      description: pageDesc,
      url: pageUrl,
      siteName: "The Design Round",
      locale: "en_US",
      type: "article",
    },
    twitter: {
      card: "summary_large_image",
      title: pageTitle,
      description: pageDesc,
    },
  };
}

export default async function SystemDesignCoreConceptDetailPage({ params }: Props) {
  const { slug } = await params;
  const concept = getCoreConceptBySlug(slug);

  if (!concept) {
    notFound();
  }

  const tsxContent = getCoreConceptTSX(slug);
  const markdown = getCoreConceptMarkdown(concept);

  const allConcepts = getAllCoreConcepts();
  const currentIndex = allConcepts.findIndex((c) => c.slug === slug);
  const prevConcept = currentIndex > 0 ? allConcepts[currentIndex - 1] : null;
  const nextConcept = currentIndex < allConcepts.length - 1 ? allConcepts[currentIndex + 1] : null;

  const article = getGuideArticle("concepts", slug);
  return (
    <SiteShell showSectionSwitcher={false} sidebar={<ProblemSidebar round="system-design" activeSlug={slug} />}>
      <section className="stack-lg" >
        <div className="stack-sm">
          <p className="eyebrow">Core Concept</p>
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
          {tsxContent ? (
            <TSXConceptContent content={article ? { ...tsxContent, sections: [] } : tsxContent} article={article} />
          ) : (
            <CoreConceptRenderer markdown={markdown} />
          )}
        </article>
      </section>
    </SiteShell>
  );
}
