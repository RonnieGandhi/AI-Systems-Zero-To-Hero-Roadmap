import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { SiteShell } from "@/components/site-shell";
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

  return (
    <SiteShell>
      <section className="stack-lg" style={{ marginTop: "1.3rem" }}>
        <div className="stack-sm">
          <p className="eyebrow">Design Pattern</p>
          <h1>{item.title}</h1>
          <p className="muted">Machine coding implementation and trade-off notes.</p>
        </div>

        <article className="markdown">
          <Markdown remarkPlugins={[remarkGfm]}>{markdown}</Markdown>
        </article>
      </section>
    </SiteShell>
  );
}
