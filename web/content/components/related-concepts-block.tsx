"use client";

import { CollapsibleCard } from "@/components/collapsible-card";
import Link from "@/components/link";

type Props = {
  slugs: readonly string[];
  title?: string;
  icon?: string;
};

export function RelatedConceptsBlock({
  slugs,
  title = "Related Core Concepts",
  icon = "🔗",
}: Props) {
  // Resolve related concepts only when this block renders. Importing the registry
  // at module scope creates a cycle: components -> registry -> articles -> components.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getConcept } = require("@/content/system-design/core-concepts/registry") as typeof import("@/content/system-design/core-concepts/registry");
  const concepts = slugs
    .map((slug) => {
      const concept = getConcept(slug);
      if (!concept) return null;
      return { slug, title: concept.title };
    })
    .filter((item): item is { slug: string; title: string } => item !== null);

  if (concepts.length === 0) return null;

  return (
    <CollapsibleCard
      as="section"
      className="related-concepts-card"
      headingId="section-related-core-concepts"
      ariaLabel={title}
      icon={icon}
      badge={title}
      hint={`${concepts.length} foundational ${concepts.length === 1 ? "concept" : "concepts"} to review`}
    >
      <div className="stack-md">
        <p className="text-sm text-muted">
          These foundational concepts underpin the patterns used in this problem. Review them before deep-diving into component-level trade-offs.
        </p>
        <ul className="list-none space-y-2">
          {concepts.map(({ slug, title: conceptTitle }) => (
            <li key={slug}>
              <Link
                prefetch={false}
                href={`/system-design/core-concepts/${slug}`}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-line bg-panel text-sm hover:border-accent transition-colors text-[var(--fg)] hover:text-[var(--accent)] font-medium"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 16 16"
                  width="14"
                  height="14"
                  className="text-accent"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M3 8h10M9 4l4 4-4 4" />
                </svg>
                {conceptTitle}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </CollapsibleCard>
  );
}
