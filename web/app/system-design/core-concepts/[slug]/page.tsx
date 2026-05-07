import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { SiteShell } from "@/components/site-shell";
import { getAllCoreConcepts, getCoreConceptBySlug, getCoreConceptMarkdown } from "@/lib/content";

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
  return {
    title: `${concept.title} – Core Concept`,
    description: concept.summary,
  };
}

export default async function SystemDesignCoreConceptDetailPage({ params }: Props) {
  const { slug } = await params;
  const concept = getCoreConceptBySlug(slug);

  if (!concept) {
    notFound();
  }

  const markdown = getCoreConceptMarkdown(concept);

  return (
    <SiteShell>
      <section className="stack-lg" style={{ marginTop: "1.3rem" }}>
        <div className="stack-sm">
          <p className="eyebrow">Core Concept</p>
          <h1>{concept.title}</h1>
          <p className="muted">{concept.summary}</p>
        </div>

        <article className="markdown">
          <Markdown remarkPlugins={[remarkGfm]}>{markdown}</Markdown>
        </article>
      </section>
    </SiteShell>
  );
}
