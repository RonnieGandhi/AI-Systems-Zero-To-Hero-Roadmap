import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/components/link";
import { KeepReading } from "@/components/keep-reading";
import { articleMetadata, ArticleSchema } from "@/lib/article-seo";
import { neighbours } from "@/lib/related";
import { CodeTabsRenderer } from "@/components/code-tabs-renderer";
import { SiteShell } from "@/components/site-shell";
import { ProblemSidebar } from "@/components/problem-sidebar";
import { TSXProblemContent } from "@/components/tsx-problem-content";
import { ContentMetaHeader } from "@/components/content-meta-header";
import { ArticleNotesButton } from "@/components/article-notes-button";
import { getPattern } from "@/content/machine-coding/design-patterns/registry";
import {
  getAllMachineCodingDesignPatterns,
  getMachineCodingDesignPatternBySlug,
  getMachineCodingDesignPatternMarkdown,
} from "@/lib/machine-coding-content";
import { generateSEOKeywords } from "@/lib/seo";

type Props = {
  params: Promise<{ slug: string }>;
};

export function generateStaticParams() {
  return getAllMachineCodingDesignPatterns().map((item) => ({ slug: item.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const item = getMachineCodingDesignPatternBySlug(slug);
  if (!item) return {};
  return articleMetadata({
    name: item.title,
    suffixes: [" Design Pattern with Examples", " Design Pattern"],
    description: patternDescription(item),
    path: `/machine-coding/design-patterns/${slug}`,
    keywords: generateSEOKeywords(item.title, "lld", [slug, "design pattern", "java"]),
  });
}

const patternDescription = (item: { title: string; summary?: string }) =>
  item.summary || `${item.title} design pattern: when to use it, Java code, UML and trade-offs.`;

export default async function MachineCodingDesignPatternDetailPage({ params }: Props) {
  const { slug } = await params;
  const item = getMachineCodingDesignPatternBySlug(slug);

  if (!item) {
    notFound();
  }

  const rawPattern = getPattern(slug);
  const isTsx = rawPattern && typeof rawPattern.content !== "string";
  const markdown = !isTsx ? getMachineCodingDesignPatternMarkdown(item) : "";

  const allPatterns = getAllMachineCodingDesignPatterns();
  const currentIndex = allPatterns.findIndex((p) => p.slug === slug);
  const link = (p: (typeof allPatterns)[number]) => ({ href: `/machine-coding/design-patterns/${p.slug}`, title: p.title });
  const footer = <KeepReading {...neighbours(allPatterns, currentIndex, link)} />;

  return (
    <SiteShell showSectionSwitcher={false} sidebar={<ProblemSidebar round="machine-coding" activeSlug={slug} />}>
      <ArticleSchema
        headline={item.title}
        description={patternDescription(item)}
        path={`/machine-coding/design-patterns/${slug}`}
        trail={[["Design Patterns", "/machine-coding/design-patterns"]]}
      />
      <section className="stack-lg" >
        <div className="stack-sm">
          <p className="eyebrow"><Link prefetch={false} href="/machine-coding/design-patterns">Design Pattern</Link></p>
          <h1 className="!mb-0">{item.title}</h1>
          <p className="muted">Clean Java-only production-ready implementation.</p>
          <div className="flex flex-wrap items-center gap-4 mt-3">
            <ContentMetaHeader
              author={item.author}
              creationDate={item.creationDate}
              readTime={item.readTime}
              slug={slug}
              domain="design-patterns"
            />
            <ArticleNotesButton id={item.id} round="machine-coding" contentType="design-pattern" />
          </div>
        </div>
        <hr />

        <article>
          {isTsx ? (
            <TSXProblemContent content={rawPattern.content} allowRelatedConcepts={false} section="machine-coding" footer={footer} />
          ) : (
            <div className="markdown">
              <CodeTabsRenderer markdown={markdown} />
              {footer}
            </div>
          )}
        </article>
      </section>
    </SiteShell>
  );
}