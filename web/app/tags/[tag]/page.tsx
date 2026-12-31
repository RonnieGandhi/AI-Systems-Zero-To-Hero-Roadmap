import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProblemExplorer } from "@/components/problem-explorer";
import { SiteShell } from "@/components/site-shell";
import { getAllProblems, getTags } from "@/lib/content";

type Props = {
  params: Promise<{ tag: string }>;
};

export const dynamicParams = false;

export function generateStaticParams() {
  return getTags().map((tag) => ({ tag: tag.key }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tag } = await params;
  return {
    title: `${tag} – System Design Problems`,
    alternates: { canonical: `https://thedesignround.com/tags/${tag}` },
    description: `System design problems tagged with "${tag}" on The Design Round. Practice architecture and interview problems covering ${tag} concepts.`,
  };
}

export default async function TagPage({ params }: Props) {
  const { tag } = await params;
  const problems = getAllProblems().filter((problem) => problem.tags.includes(tag));

  if (problems.length === 0) {
    notFound();
  }

  return (
    <SiteShell>
      <ProblemExplorer
        problems={problems}
        title={`Tag: ${tag}`}
        subtitle={`Problems that cover ${tag} concepts.`}
      />
    </SiteShell>
  );
}
