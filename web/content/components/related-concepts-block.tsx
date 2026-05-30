import Link from "next/link";
import { getConcept } from "@/content/system-design/core-concepts/registry";

type Props = {
  slugs: string[];
};

export function RelatedConceptsBlock({ slugs }: Props) {
  return (
    <ul>
      {slugs.map((slug) => {
        const concept = getConcept(slug);
        const title =
          concept && typeof concept === "object" && "title" in concept
            ? String(concept.title)
            : slug;
        return (
          <li key={slug}>
            <Link href={`/system-design/core-concepts/${slug}`} className="content-internal-link">
              {title}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
