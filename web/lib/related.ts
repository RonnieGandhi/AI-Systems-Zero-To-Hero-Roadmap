import "server-only";
import { getArticle } from "@/lib/articles/load";
import type { PageLink } from "@/components/keep-reading";

type Tagged = { slug: string; title: string; tags?: string[] };

export function neighbours<T>(items: readonly T[], index: number, link: (item: T) => PageLink) {
  return {
    previous: index > 0 ? link(items[index - 1]) : null,
    next: index >= 0 && index < items.length - 1 ? link(items[index + 1]) : null,
  };
}

/** Pages sharing the most tags, leaving out the ones already offered as previous and next. */
export function relatedByTags<T extends Tagged>(items: readonly T[], index: number, link: (item: T) => PageLink): PageLink[] {
  const tags = new Set(items[index]?.tags);
  return items
    .map((item, i) => ({ item, shared: Math.abs(i - index) > 1 ? (item.tags ?? []).filter((tag) => tags.has(tag)).length : 0 }))
    .filter((candidate) => candidate.shared > 0)
    .sort((a, b) => b.shared - a.shared)
    .slice(0, 4)
    .map((candidate) => link(candidate.item));
}

/** Problems whose article links to a page, so every concept leads back into real designs. */
export function problemsLinkingTo(path: string, problems: readonly Tagged[]): PageLink[] {
  return problems
    .map((problem) => {
      const article = getArticle(problem.slug);
      const text = article ? article.core + article.depth.map((block) => block.markdown).join("") : "";
      return { problem, mentions: text.split(`](${path})`).length - 1 };
    })
    .filter((candidate) => candidate.mentions > 0)
    .sort((a, b) => b.mentions - a.mentions)
    .slice(0, 6)
    .map(({ problem }) => ({ href: `/system-design/problems/${problem.slug}`, title: problem.title }));
}
