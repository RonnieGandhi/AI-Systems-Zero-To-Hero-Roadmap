import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { SiteShell } from "@/components/site-shell";
import {
  getAllMachineCodingProblems,
  getMachineCodingProblemBySlug,
  getMachineCodingProblemMarkdown,
} from "@/lib/machine-coding-content";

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
  return {
    title: `${item.title} – Machine Coding Problem`,
    description: `${item.title} machine coding problem — OOP design, class structure, and interview implementation guide.`,
  };
}

export default async function MachineCodingProblemDetailPage({ params }: Props) {
  const { slug } = await params;
  const item = getMachineCodingProblemBySlug(slug);

  if (!item) {
    notFound();
  }

  const markdown = getMachineCodingProblemMarkdown(item);

  return (
    <SiteShell>
      <section className="stack-lg" style={{ marginTop: "1.3rem" }}>
        <div className="stack-sm">
          <p className="eyebrow">Machine Coding Problem</p>
          <h1>{item.title}</h1>
          <p className="muted">Practice-focused standalone content.</p>
        </div>

        <article className="markdown">
          <Markdown remarkPlugins={[remarkGfm]}>{markdown}</Markdown>
        </article>
      </section>
    </SiteShell>
  );
}
