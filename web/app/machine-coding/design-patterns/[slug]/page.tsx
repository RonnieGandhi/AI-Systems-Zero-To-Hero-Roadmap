import type { Metadata } from "next";
import { notFound } from "next/navigation";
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
  const pageTitle = `${item.title} Design Pattern – Clean Implementation`;
  const pageDesc = item.summary || `${item.title} design pattern walkthrough — detailed creational, structural, or behavioral application, clean Java code structure, UML description, and software engineering trade-offs.`;
  const pageUrl = `https://thedesignround.com/machine-coding/design-patterns/${slug}`;
  const keywords = generateSEOKeywords(item.title, "lld", [slug, "design pattern", "java"]);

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
  const prevPattern = currentIndex > 0 ? allPatterns[currentIndex - 1] : null;
  const nextPattern = currentIndex < allPatterns.length - 1 ? allPatterns[currentIndex + 1] : null;

  return (
    <SiteShell showSectionSwitcher={false} sidebar={<ProblemSidebar round="machine-coding" activeSlug={slug} />}>
      <section className="stack-lg" >
        <div className="stack-sm">
          <p className="eyebrow">Design Pattern</p>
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
            <TSXProblemContent content={rawPattern.content} allowRelatedConcepts={false} section="machine-coding" />
          ) : (
            <div className="markdown">
              <CodeTabsRenderer markdown={markdown} />
            </div>
          )}
        </article>
      </section>
    </SiteShell>
  );
}