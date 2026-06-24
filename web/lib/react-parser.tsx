"use client";

import React, { type ReactNode } from "react";
import { linkifyPlainText } from "@/lib/internal-links/linkify";
import type { LinkSection } from "@/lib/internal-links/registry";

export type ParseContentOptions = {
  /** Skip linking to the page the reader is already on */
  excludeSlug?: string;
  /** Auto-link problems, sheets, and core concepts (default: true) */
  linkify?: boolean;
  /** Content area being rendered — controls how `#N` refs resolve */
  section?: LinkSection;
};

/**
 * Recursively walks React children and converts:
 * - `**text**` → bold
 * - `` `code` `` → inline code
 * - known internal references → Next.js links
 */
export function parseContentRichText(
  node: ReactNode,
  options: ParseContentOptions = {},
): ReactNode {
  const { excludeSlug } = options;

  if (node === null || node === undefined) {
    return node;
  }

  if (typeof node === "string") {
    return parseRichString(node, options);
  }

  if (React.isValidElement(node)) {
    const element = node as React.ReactElement<{ children?: ReactNode }>;
    if (
      typeof element.type !== "string" ||
      element.type === "code" ||
      element.type === "pre" ||
      element.type === "a"
    ) {
      return element;
    }

    const children = element.props.children;
    if (children && typeof children !== "function") {
      const processedChildren = React.Children.map(children, (child) =>
        parseContentRichText(child, options),
      );
      return React.cloneElement(element, undefined, processedChildren);
    }
    return element;
  }

  if (Array.isArray(node)) {
    return React.Children.map(node, (child) => parseContentRichText(child, options));
  }

  return node;
}

/** @deprecated Use parseContentRichText */
export const parseMarkdownBold = parseContentRichText;

function parseRichString(text: string, options: ParseContentOptions): ReactNode {
  const enableLinks = options.linkify !== false;
  if (!text.includes("**") && !text.includes("`")) {
    return enableLinks ? linkifyPlainText(text, options.excludeSlug, options.section) : text;
  }

  const boldParts = text.split("**");
  const elements: ReactNode[] = [];

  for (let i = 0; i < boldParts.length; i++) {
    const boldPart = boldParts[i];
    const isBold = i % 2 === 1;
    const parsed = parseCodeSegments(boldPart, options);

    if (isBold) {
      if (parsed) {
        elements.push(
          <strong key={i} className="font-bold">
            {parsed}
          </strong>,
        );
      }
    } else if (parsed) {
      elements.push(<React.Fragment key={i}>{parsed}</React.Fragment>);
    }
  }

  return elements.length === 1 ? elements[0] : <React.Fragment>{elements}</React.Fragment>;
}

function parseCodeSegments(text: string, options: ParseContentOptions): ReactNode {
  const enableLinks = options.linkify !== false;
  if (!text.includes("`")) {
    return enableLinks ? linkifyPlainText(text, options.excludeSlug, options.section) : text;
  }

  const codeParts = text.split("`");
  const elements: ReactNode[] = [];

  for (let j = 0; j < codeParts.length; j++) {
    const codePart = codeParts[j];
    const isCode = j % 2 === 1;

    if (isCode) {
      if (codePart) elements.push(<code key={j}>{codePart}</code>);
    } else if (codePart) {
      elements.push(
        <React.Fragment key={j}>
          {enableLinks ? linkifyPlainText(codePart, options.excludeSlug, options.section) : codePart}
        </React.Fragment>,
      );
    }
  }

  return elements.length === 1 ? elements[0] : <React.Fragment>{elements}</React.Fragment>;
}
