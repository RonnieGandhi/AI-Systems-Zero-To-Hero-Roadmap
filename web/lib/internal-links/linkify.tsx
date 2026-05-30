import Link from "next/link";
import type { ReactNode } from "react";
import { INTERNAL_LINK_TARGETS } from "./manifest";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function linkifyPlainText(text: string, excludeSlug?: string): ReactNode {
  const targets = INTERNAL_LINK_TARGETS.filter((t) => t.slug !== excludeSlug);
  if (targets.length === 0) return text;

  const sorted = [...targets].sort((a, b) => b.label.length - a.label.length);
  const pattern = new RegExp(
    `(${sorted.map((t) => escapeRegex(t.label)).join("|")})`,
    "gi",
  );

  const parts = text.split(pattern);
  if (parts.length === 1) return text;

  return parts.map((part, i) => {
    const match = sorted.find((t) => t.label.toLowerCase() === part.toLowerCase());
    if (!match) return part;
    return (
      <Link key={`${match.href}-${i}`} href={match.href} className="content-internal-link">
        {part}
      </Link>
    );
  });
}
