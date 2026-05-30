"use client";

import { type ReactNode, useContext } from "react";
import { parseContentRichText } from "@/lib/react-parser";
import { InternalLinkContext } from "@/lib/internal-links";

type Props = {
  children: ReactNode;
};

export function RichText({ children }: Props) {
  const ctx = useContext(InternalLinkContext);
  return parseContentRichText(children, {
    excludeSlug: ctx?.excludeSlug,
    linkify: ctx?.linkify !== false,
  });
}
