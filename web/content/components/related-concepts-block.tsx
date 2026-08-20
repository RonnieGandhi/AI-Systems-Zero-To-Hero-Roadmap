"use client";

import Link from "@/components/link";
import { getConcept } from "@/content/system-design/core-concepts/registry";

type Props = {
  slugs: readonly string[];
};

export function RelatedConceptsBlock({ slugs }: Props) {
  const concepts = slugs
    .map((slug) => {
      const concept = getConcept(slug);
      if (!concept) return null;
      return { slug, title: concept.title };
    })
    .filter((item): item is { slug: string; title: string } => item !== null);

  if (concepts.length === 0) return null;

  return (
    <div className="stack-md">
      <p className="text-sm text-muted">
        These foundational concepts underpin the patterns used in this problem. Review them before deep-diving into component-level trade-offs.
      </p>
      <ul className="list-none space-y-2">
        {concepts.map(({ slug, title }) => (
          <li key={slug}>
            <Link
              prefetch={false}
              href={`/system-design/core-concepts/${slug}`}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-line bg-panel text-sm hover:border-accent transition-colors text-[var(--fg)] hover:text-[var(--accent)] font-medium"
            >
              <span className="text-accent">→</span>
              {title}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
