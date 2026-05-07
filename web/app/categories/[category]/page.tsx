import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProblemExplorer } from "@/components/problem-explorer";
import { SiteShell } from "@/components/site-shell";
import { getAllProblems, getCategories, getCategoryLabel } from "@/lib/content";
import type { CategoryKey } from "@/lib/types";

type Props = {
  params: Promise<{ category: string }>;
};

export function generateStaticParams() {
  return getCategories().map((category) => ({ category: category.key }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { category } = await params;
  const label = getCategoryLabel(category as CategoryKey);
  return {
    title: `${label} – System Design Problems`,
    description: `System design interview problems in the ${label} category. Practice architecture, trade-offs, and design decisions for senior engineering interviews.`,
  };
}

export default async function CategoryPage({ params }: Props) {
  const { category } = await params;
  const key = category as CategoryKey;
  const known = getCategories().some((item) => item.key === key);

  if (!known) {
    notFound();
  }

  const problems = getAllProblems().filter((problem) => problem.category === key);

  return (
    <SiteShell>
      <ProblemExplorer
        problems={problems}
        title={getCategoryLabel(key)}
        subtitle="Problems grouped by category coverage."
      />
    </SiteShell>
  );
}
