import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import { ProblemRenderer } from "@/components/problem-renderer";
import { TSXProblemContent } from "@/components/tsx-problem-content";
import { FloatingContentNavigator } from "@/components/floating-content-navigator";
import { ContentMetaHeader } from "@/components/content-meta-header";
import { getAllProblems, getProblemBySlug, getProblemMarkdown } from "@/lib/content";
import { getContent, getGraph } from "@/content/registry";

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
  const pageDesc = `${problem.title} system design deep dive — architecture, database schema, api contract, component details, fault tolerance, and trade-offs.`;
  const pageUrl = `https://thedesignround.com/problems/${slug}`;
  return {
    title: pageTitle,
    description: pageDesc,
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

  return (
    <SiteShell showSectionSwitcher={false}>
      <section className="stack-lg" style={{ marginTop: "1.3rem" }}>
        <div className="problem-hero">
          <div className="problem-hero-meta">
            <Link href={`/categories/${problem.category}`} className="problem-hero-category">
              {problem.category.replace(/-/g, " ")}
            </Link>
          </div>
          <h1 className="problem-hero-title">{problem.title}</h1>
          <ContentMetaHeader
            author={problem.author}
            creationDate={problem.creationDate}
            readTime={problem.readTime}
          />
          <div className="chip-row" style={{ marginTop: "0.85rem" }}>
            {problem.sheets.map((sheet) => (
              <Link key={sheet} href={`/sheets/${sheet}`} className="chip">
                {sheet}
              </Link>
            ))}
            {problem.tags.map((tag) => (
              <Link key={tag} href={`/tags/${tag}`} className="chip">
                {tag}
              </Link>
            ))}
          </div>
        </div>

        <article>
          {tsxContent ? (
            <TSXProblemContent content={tsxContent} graph={tsxGraph} />
          ) : (
            <ProblemRenderer markdown={getProblemMarkdown(problem)} />
          )}
        </article>

        <FloatingContentNavigator
          prevHref={prevProblem ? `/problems/${prevProblem.slug}` : null}
          prevTitle={prevProblem ? prevProblem.title : null}
          nextHref={nextProblem ? `/problems/${nextProblem.slug}` : null}
          nextTitle={nextProblem ? nextProblem.title : null}
        />
      </section>
    </SiteShell>
  );
}