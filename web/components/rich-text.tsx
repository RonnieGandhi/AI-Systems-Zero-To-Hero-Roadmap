"use client";

import type { ReactNode } from "react";
import { useInternalLinkContext } from "@/lib/internal-links";
import { parseContentRichText } from "@/lib/react-parser";

/** Renders problem/concept body text with bold, code, and internal links */
export function RichText({ children }: { children: ReactNode }) {
  const { excludeSlug, section } = useInternalLinkContext();
  return parseContentRichText(children, { excludeSlug, section });
}
