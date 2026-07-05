"use client";

import type { ReactNode } from "react";
import { useInternalLinkContext } from "@/lib/internal-links";
import { parseContentRichText } from "@/lib/react-parser";

/** Renders problem/concept body text with bold, code, and internal links */
export function RichText({
  children,
  semicolonBullets = false,
}: {
  children: ReactNode;
  /** Split "a; b; c" string literals into bullet lists (table cells) */
  semicolonBullets?: boolean;
}) {
  const { excludeSlug, section } = useInternalLinkContext();
  return parseContentRichText(children, { excludeSlug, section, semicolonBullets });
}
