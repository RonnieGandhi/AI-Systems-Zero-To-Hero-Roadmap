import type { Metadata } from "next";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import { ProblemRenderer } from "@/components/problem-renderer";
import { TSXProblemContent } from "@/components/tsx-problem-content";
import { ProblemSidebar } from "@/components/problem-sidebar";
import { ContentMetaHeader } from "@/components/content-meta-header";
import { ArticleNotesButton } from "@/components/article-notes-button";
import { StructuredData } from "@/components/structured-data";
import { getAllProblems, getCoreConceptBySlug, getProblemBySlug, getProblemMarkdown } from "@/lib/content";
import { getContent, getGraph } from "@/content/registry";
import { generateSEOKeywords } from "@/lib/seo";
type Props = {
  params: Promise<{ slug: string }>;
};

export function generateStaticParams() {
  return getAllProblems().map((problem) => ({ slug: problem.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const problem = getProblemBySlug(slug);
  if (!problem) return {};
  const pageTitle = `${problem.title} – System Design Walkthrough`;
  const pageDesc = `${problem.title}: a complete 45-minute system design answer with requirements, capacity, architecture, API contracts, data model, failures, and justified trade-offs.`;
  const pageUrl = `https://thedesignround.com/system-design/problems/${slug}`;
  const keywords = generateSEOKeywords(problem.title, "hld", [slug, ...(problem.tags || [])]);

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

export default async function ProblemDetailPage({ params }: Props) {
  const { slug } = await params;
  const problem = getProblemBySlug(slug);

  if (!problem) {
    notFound();
  }

  const tsxContent = getContent(slug);
  const tsxGraph = getGraph(slug);

  const allProblems = getAllProblems();
  const currentIndex = allProblems.findIndex((p) => p.slug === slug);
  const prevProblem = currentIndex > 0 ? allProblems[currentIndex - 1] : null;
  const nextProblem = currentIndex < allProblems.length - 1 ? allProblems[currentIndex + 1] : null;

  const webpageSchema = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "name": `${problem.title} – System Design Walkthrough`,
    "url": `https://thedesignround.com/system-design/problems/${slug}`
  };

  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      {
        "@type": "ListItem",
        "position": 1,
        "name": "Home",
        "item": "https://thedesignround.com"
      },
      {
        "@type": "ListItem",
        "position": 2,
        "name": "System Design",
        "item": "https://thedesignround.com/system-design/sheets/arch25"
      },
      {
        "@type": "ListItem",
        "position": 3,
        "name": problem.title,
        "item": `https://thedesignround.com/system-design/problems/${slug}`
      }
    ]
  };

  return (
    <SiteShell showSectionSwitcher={false} sidebar={<ProblemSidebar round="system-design" activeSlug={slug} />}>
      <StructuredData data={webpageSchema} />
      <StructuredData data={breadcrumbSchema} />
      <section className="stack-lg" >
        <div className="stack-sm">
          <p className="eyebrow">System Design Problem</p>
          <h1 className="!mb-0">{problem.title}</h1>
          <div className="flex flex-wrap items-center gap-4 mt-3">
            <ContentMetaHeader
              author={problem.author}
              creationDate={problem.creationDate}
              readTime={problem.readTime}
              slug={slug}
              domain="system-design"
            />
            <ArticleNotesButton id={problem.id} round="system-design" />
          </div>
          <div className="chip-row" style={{ marginTop: "0.85rem" }}>
            {problem.sheets.map((sheet) => (
              <Link prefetch={false} key={sheet} href={`/sheets/${sheet}`} className="chip">
                {sheet}
              </Link>
            ))}
            {problem.tags.map((tag) => (
              <Link prefetch={false} key={tag} href={`/tags/${tag}`} className="chip">
                {tag}
              </Link>
            ))}
          </div>
          {problem.companies && problem.companies.length > 0 ? (
            <div className="companies-list" style={{ marginTop: "0.85rem" }}>
              <span className="companies-label">Commonly Asked By:</span>
              {problem.companies.map((company) => (
                <span key={company} className="badge-company" style={{ cursor: "default" }}>
                  {company}
                </span>
              ))}
            </div>
          ) : null}
        </div>
        <hr />

        <article>
          {tsxContent ? (
            <TSXProblemContent
              content={tsxContent}
              graph={tsxGraph}
              relatedConcepts={(tsxContent.relatedConcepts ?? [])
                .map((conceptSlug) => {
                  const concept = getCoreConceptBySlug(conceptSlug);
                  return concept ? { slug: conceptSlug, title: concept.title } : null;
                })
                .filter((item): item is { slug: string; title: string } => item !== null)}
            />
          ) : (
            <ProblemRenderer markdown={getProblemMarkdown(problem)} />
          )}
        </article>
      </section>
    </SiteShell>
  );
}