import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CodeTabsRenderer } from "@/components/code-tabs-renderer";
import { SiteShell } from "@/components/site-shell";
import { FloatingContentNavigator } from "@/components/floating-content-navigator";
import {
  getAllMachineCodingDesignPatterns,
  getMachineCodingDesignPatternBySlug,
  getMachineCodingDesignPatternMarkdown,
} from "@/lib/machine-coding-content";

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
  return {
    title: `${item.title} – Design Pattern`,
    description: `${item.title} design pattern — implementation guide, trade-offs, and machine coding interview notes.`,
  };
}

export default async function MachineCodingDesignPatternDetailPage({ params }: Props) {
  const { slug } = await params;
  const item = getMachineCodingDesignPatternBySlug(slug);

  if (!item) {
    notFound();
  }

  const markdown = getMachineCodingDesignPatternMarkdown(item);

  const allPatterns = getAllMachineCodingDesignPatterns();
  const currentIndex = allPatterns.findIndex((p) => p.slug === slug);
  const prevPattern = currentIndex > 0 ? allPatterns[currentIndex - 1] : null;
  const nextPattern = currentIndex < allPatterns.length - 1 ? allPatterns[currentIndex + 1] : null;

  return (
    <SiteShell>
      <section className="stack-lg" style={{ marginTop: "1.3rem" }}>
        <div className="stack-sm">
          <p className="eyebrow">Design Pattern</p>
          <h1>{item.title}</h1>
          <p className="muted">Production-ready implementation with code in Java, Python, and C++.</p>
        </div>

        <article className="markdown">
          <CodeTabsRenderer markdown={markdown} />
        </article>

        <FloatingContentNavigator
          prevHref={prevPattern ? `/machine-coding/design-patterns/${prevPattern.slug}` : null}
          prevTitle={prevPattern ? prevPattern.title : null}
          nextHref={nextPattern ? `/machine-coding/design-patterns/${nextPattern.slug}` : null}
          nextTitle={nextPattern ? nextPattern.title : null}
        />
      </section>
    </SiteShell>
  );
}