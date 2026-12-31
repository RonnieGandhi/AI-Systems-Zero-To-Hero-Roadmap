import type { Metadata } from "next";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import { TSXProblemContent } from "@/components/tsx-problem-content";
import { ArticleMarkdown } from "@/components/article/markdown";
import { getArticle } from "@/lib/articles/load";
import { boardPanels } from "@/lib/articles/panels";
import { describeArticle } from "@/lib/articles/parse";
import { ProblemSidebar } from "@/components/problem-sidebar";
import { ContentMetaHeader } from "@/components/content-meta-header";
import { ArticleNotesButton } from "@/components/article-notes-button";
import { StructuredData } from "@/components/structured-data";
import { getAllProblems, getCoreConceptBySlug, getProblemBySlug } from "@/lib/content";
import { getContent, getGraph } from "@/content/registry";
import { generateSEOKeywords } from "@/lib/seo";
// Unknown slugs are a static 404, so no request ever renders this page on the server.
export const dynamicParams = false;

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
  const article = getArticle(slug);
  const pageDesc = article
    ? describeArticle(article)
    : `${problem.title}: a complete 45-minute system design answer with requirements, capacity, architecture, API contracts, data model, failures, and justified trade-offs.`;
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

  const tsxContent = getContent(slug);

  if (!problem || !tsxContent) {
    notFound();
  }

  const tsxGraph = getGraph(slug);

  const markdown = getArticle(slug);
  const article = markdown && {
    body: <ArticleMarkdown panels={boardPanels(markdown.core)}>{markdown.core}</ArticleMarkdown>,
    depth: markdown.depth.map((block, i) => ({
      id: `depth-article-${i}`,
      level: block.level,
      title: block.title,
      takeaway: block.takeaway,
      content: <ArticleMarkdown>{block.markdown}</ArticleMarkdown>,
    })),
  };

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
          <div className="article-meta flex flex-wrap items-center gap-4 mt-3">
            <ContentMetaHeader
              author={problem.author}
              creationDate={problem.creationDate}
              readTime={markdown ? Math.ceil(markdown.core.split(/\s+/).length / 200) : problem.readTime}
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
          <TSXProblemContent
            // The replaced TSX article must not travel to the browser.
            content={article ? { slug: tsxContent.slug, sections: [], variantOf: tsxContent.variantOf } as unknown as typeof tsxContent : tsxContent}
            article={article}
            graph={tsxGraph}
            relatedConcepts={(tsxContent.relatedConcepts ?? [])
              .map((conceptSlug) => {
                const concept = getCoreConceptBySlug(conceptSlug);
                return concept ? { slug: conceptSlug, title: concept.title } : null;
              })
              .filter((item): item is { slug: string; title: string } => item !== null)}
          />
        </article>
      </section>
    </SiteShell>
  );
}