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
import { KeepReading } from "@/components/keep-reading";
import { articleMetadata, ArticleSchema } from "@/lib/article-seo";
import { neighbours, relatedByTags } from "@/lib/related";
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
  const article = getArticle(slug);
  return articleMetadata({
    name: problem.title,
    suffixes: [" – System Design Interview", " – System Design"],
    description: article ? describeArticle(article) : problemDescription(problem.title),
    path: `/system-design/problems/${slug}`,
    keywords: generateSEOKeywords(problem.title, "hld", [slug, ...(problem.tags || [])]),
  });
}

const problemDescription = (title: string) => `${title}: requirements, capacity, architecture, APIs, data model, failures and trade-offs for the interview.`;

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
  const link = (p: (typeof allProblems)[number]) => ({ href: `/system-design/problems/${p.slug}`, title: p.title });

  return (
    <SiteShell showSectionSwitcher={false} sidebar={<ProblemSidebar round="system-design" activeSlug={slug} />}>
      <ArticleSchema
        headline={problem.title}
        description={markdown ? describeArticle(markdown) : problemDescription(problem.title)}
        path={`/system-design/problems/${slug}`}
        trail={[["System Design", "/system-design/sheets/archAll"]]}
      />
      <section className="stack-lg" >
        <div className="stack-sm">
          <p className="eyebrow"><Link prefetch={false} href="/system-design/sheets/archAll">System Design Problem</Link></p>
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
              <Link prefetch={false} key={sheet} href={`/system-design/sheets/${sheet}`} className="chip">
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
            footer={
              <KeepReading
                heading="Similar problems"
                related={relatedByTags(allProblems, currentIndex, link)}
                {...neighbours(allProblems, currentIndex, link)}
              />
            }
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