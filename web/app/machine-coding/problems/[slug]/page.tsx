import type { Metadata } from "next";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import { ProblemSidebar } from "@/components/problem-sidebar";
import { ProblemRenderer } from "@/components/problem-renderer";
import { TSXProblemContent } from "@/components/tsx-problem-content";
import { ContentMetaHeader } from "@/components/content-meta-header";
import { ArticleNotesButton } from "@/components/article-notes-button";
import { StructuredData } from "@/components/structured-data";
import { InternalLinkProvider } from "@/lib/internal-links";
import {
  getAllMachineCodingProblems,
  getMachineCodingProblemBySlug,
} from "@/lib/machine-coding-content";
import { getProblem } from "@/content/machine-coding/problems/registry";
import { generateSEOKeywords } from "@/lib/seo";

type Props = {
  params: Promise<{ slug: string }>;
};

export function generateStaticParams() {
  return getAllMachineCodingProblems().map((item) => ({ slug: item.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const item = getMachineCodingProblemBySlug(slug);
  if (!item) return {};
  const pageTitle = `${item.title} – LLD / Machine Coding Walkthrough`;
  const pageDesc = item.summary || `${item.title} machine coding deep dive — Object-Oriented OOP design, class diagram, design pattern application, API interface, and clean runnable code implementation.`;
  const pageUrl = `https://thedesignround.com/machine-coding/problems/${slug}`;
  const keywords = generateSEOKeywords(item.title, "lld", [slug, ...(item.tags || [])]);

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

export default async function MachineCodingProblemDetailPage({ params }: Props) {
  const { slug } = await params;
  const item = getMachineCodingProblemBySlug(slug);

  if (!item) {
    notFound();
  }

  const rawProblem = getProblem(slug);
  const isTsx = rawProblem && typeof rawProblem.content !== "string";

  const allProblems = getAllMachineCodingProblems();
  const currentIndex = allProblems.findIndex((p) => p.slug === slug);
  const prevProblem = currentIndex > 0 ? allProblems[currentIndex - 1] : null;
  const nextProblem = currentIndex < allProblems.length - 1 ? allProblems[currentIndex + 1] : null;

  const webpageSchema = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "name": `${item.title} – LLD / Machine Coding Walkthrough`,
    "url": `https://thedesignround.com/machine-coding/problems/${slug}`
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
        "name": "Machine Coding",
        "item": "https://thedesignround.com/machine-coding"
      },
      {
        "@type": "ListItem",
        "position": 3,
        "name": item.title,
        "item": `https://thedesignround.com/machine-coding/problems/${slug}`
      }
    ]
  };

  return (
    <SiteShell showSectionSwitcher={false} sidebar={<ProblemSidebar round="machine-coding" activeSlug={slug} />}>
      <StructuredData data={webpageSchema} />
      <StructuredData data={breadcrumbSchema} />
      <section className="stack-lg" >
        <div className="stack-sm">
          <p className="eyebrow">Machine Coding Problem</p>
          <h1 className="!mb-0">{item.title}</h1>
          <div className="flex flex-wrap items-center gap-4 mt-3">
            <ContentMetaHeader
              author={item.author}
              creationDate={item.creationDate}
              readTime={item.readTime}
              slug={slug}
              domain="machine-coding"
            />
            <ArticleNotesButton id={item.id} round="machine-coding" />
          </div>
          {item.sheets && item.tags && (
            <div className="chip-row" style={{ marginTop: "0.85rem" }}>
              {item.sheets.map((sheet) => (
                <Link prefetch={false} key={sheet} href={`/machine-coding/sheets/${sheet}`} className="chip">
                  {sheet}
                </Link>
              ))}
              {item.tags.map((tag) => (
                <span key={tag} className="chip select-none cursor-default">
                  {tag}
                </span>
              ))}
            </div>
          )}
          {item.companies && item.companies.length > 0 ? (
            <div className="companies-list" style={{ marginTop: "0.85rem" }}>
              <span className="companies-label">Commonly Asked By:</span>
              {item.companies.map((company) => (
                <span key={company} className="badge-company" style={{ cursor: "default" }}>
                  {company}
                </span>
              ))}
            </div>
          ) : null}
        </div>
        <hr />

        <article>
          {isTsx ? (
            <TSXProblemContent content={rawProblem.content} allowRelatedConcepts={false} section="machine-coding" />
          ) : (
            <InternalLinkProvider section="machine-coding" excludeSlug={slug}>
              <ProblemRenderer markdown={rawProblem ? rawProblem.content : ""} />
            </InternalLinkProvider>
          )}
        </article>
      </section>
    </SiteShell>
  );
}
