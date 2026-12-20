"use client";

import React, { type ReactNode } from "react";
import { decodeHtmlEntities, splitSemicolonClauses } from "@/lib/html-entities";
import { linkifyPlainText } from "@/lib/internal-links/linkify";
import type { LinkSection } from "@/lib/internal-links/registry";

const INLINE_CODE_TOKEN = /\bactive ACL policy version|\bdocument version|\bembedding model version|\breranking latency|\bretrieval latency|\bRecall@K|\bNDCG@K|\b(?:[A-Za-z_$][\w$]*\.)+[A-Za-z_$][\w$]*(?:\([^()\n]*\))?|\b[a-z_$][\w$]*\([^()\n]*\)|\b[A-Za-z_$][\w$]*\b/g;

const INLINE_CODE_EXCLUSIONS = new Set([
  "A", "An", "And", "Are", "As", "At", "Be", "But", "By", "For", "From", "How", "If", "In", "Is", "It", "No", "Not", "On", "Or", "The", "This", "To", "We", "What", "When", "Why", "With", "You",
  "API", "APIs", "EV", "HLD", "ID", "IDs", "LLD", "REST", "SDK", "SQL", "UI", "URL", "URLs",
]);

function formatInlineCode(text: string, options: ParseContentOptions): ReactNode {
  const enableLinks = options.linkify !== false;
  if (options.inlineCode === false) {
    return enableLinks ? linkifyPlainText(text, options.excludeSlug, options.section) : text;
  }
  const parts: ReactNode[] = [];
  let cursor = 0;

  for (const match of text.matchAll(INLINE_CODE_TOKEN)) {
    const token = match[0];
    const start = match.index ?? 0;
    if (INLINE_CODE_EXCLUSIONS.has(token)) continue;
    const isMethodCall = token.endsWith(")");
    const isQualifiedName = token.includes(".");
    const isCamelCase = /[a-z][A-Z]|[A-Z][a-z].*[A-Z]/.test(token);
    const isConstant = /^[A-Z][A-Z0-9_]{2,}$/.test(token);
    const isSnakeCase = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/.test(token);
    const isTechnicalPhrase = /^(?:Recall@K|NDCG@K)$/.test(token);
    if (!isMethodCall && !isQualifiedName && !isCamelCase && !isConstant && !isSnakeCase && !isTechnicalPhrase) continue;

    if (start > cursor) {
      const before = text.slice(cursor, start);
      const rendered = enableLinks ? linkifyPlainText(before, options.excludeSlug, options.section) : before;
      parts.push(
        React.isValidElement(rendered) && rendered.key == null
          ? <React.Fragment key={`text-${cursor}`}>{rendered}</React.Fragment>
          : rendered,
      );
    }
    parts.push(<code key={`code-${start}`}>{token}</code>);
    cursor = start + token.length;
  }

  if (cursor === 0) {
    return enableLinks ? linkifyPlainText(text, options.excludeSlug, options.section) : text;
  }

  if (cursor < text.length) {
    const after = text.slice(cursor);
    const rendered = enableLinks ? linkifyPlainText(after, options.excludeSlug, options.section) : after;
    parts.push(
      React.isValidElement(rendered) && rendered.key == null
        ? <React.Fragment key={`tail-${cursor}`}>{rendered}</React.Fragment>
        : rendered,
    );
  }
  return parts.length === 1 ? parts[0] : <React.Fragment>{parts}</React.Fragment>;
}

export type ParseContentOptions = {
  /** Skip linking to the page the reader is already on */
  excludeSlug?: string;
  /** Auto-link problems, sheets, and core concepts (default: true) */
  linkify?: boolean;
  /** Content area being rendered — controls how `#N` refs resolve */
  section?: LinkSection;
  /** Split "clause; clause" strings into bullet lists (table cells, list items) */
  semicolonBullets?: boolean;
  /** Keep headings and table headers quiet; identifiers remain plain text. */
  inlineCode?: boolean;
};

/**
 * Recursively walks React children and converts:
 * - HTML entities in string literals (`&apos;` → ')
 * - `**text**` → bold
 * - `` `code` `` → inline code
 * - `a; b; c` → bullet list (when enabled)
 * - known internal references → Next.js links
 */
export function parseContentRichText(
  node: ReactNode,
  options: ParseContentOptions = {},
): ReactNode {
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
      const childOptions: ParseContentOptions =
        /^h[1-6]$/.test(element.type) || element.type === "th"
          ? { ...options, inlineCode: false }
          : element.type === "li"
            ? { ...options, semicolonBullets: options.semicolonBullets ?? true }
            : options;

      if (
        element.type === "li" &&
        childOptions.semicolonBullets &&
        !elementHasNestedList(children) &&
        !flattenTextContent(children).includes("25-minute cut")
      ) {
        const semicolonList = trySemicolonBulletList(children, childOptions);
        if (semicolonList) {
          return React.cloneElement(element, undefined, semicolonList);
        }
      }

      const processedChildren = React.Children.map(children, (child) =>
        parseContentRichText(child, childOptions),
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

function elementHasNestedList(children: ReactNode): boolean {
  let found = false;
  React.Children.forEach(children, (child) => {
    if (React.isValidElement(child) && (child.type === "ul" || child.type === "ol")) {
      found = true;
    }
  });
  return found;
}

function flattenTextContent(node: ReactNode): string {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(flattenTextContent).join("");
  if (React.isValidElement(node)) {
    const el = node as React.ReactElement<{ children?: ReactNode }>;
    if (el.props.children) return flattenTextContent(el.props.children);
  }
  return "";
}

function trySemicolonBulletList(
  children: ReactNode,
  options: ParseContentOptions,
): ReactNode | null {
  const flat = decodeHtmlEntities(flattenTextContent(children));
  const parts = splitSemicolonClauses(flat);
  if (!parts) return null;

  return (
    <ul className="semicolon-clause-list">
      {parts.map((part, i) => (
        <li key={i}>{parseRichString(part, { ...options, semicolonBullets: false })}</li>
      ))}
    </ul>
  );
}

function parseRichString(text: string, options: ParseContentOptions): ReactNode {
  const decoded = decodeHtmlEntities(text);

  if (decoded.includes("\n\n")) {
    const blocks = decoded.split(/\n\n+/);
    return (
      <div className="space-y-2">
        {blocks.map((block, i) => (
          <React.Fragment key={i}>
            {parseRichString(block.trim(), options)}
          </React.Fragment>
        ))}
      </div>
    );
  }

  if (decoded.includes("\n")) {
    const lines = decoded.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const isOrdered = lines.length > 1 && lines.every((l) => /^\d+[\.)]\s+/.test(l));
    const isUnordered = lines.length > 1 && lines.every((l) => /^[-*•]\s+/.test(l));

    if (isOrdered) {
      return (
        <ol className="list-decimal pl-5 my-2 space-y-1.5">
          {lines.map((l, i) => (
            <li key={i}>
              {parseRichString(l.replace(/^\d+[\.)]\s+/, ""), options)}
            </li>
          ))}
        </ol>
      );
    }

    if (isUnordered) {
      return (
        <ul className="list-disc pl-5 my-2 space-y-1.5">
          {lines.map((l, i) => (
            <li key={i}>
              {parseRichString(l.replace(/^[-*•]\s+/, ""), options)}
            </li>
          ))}
        </ul>
      );
    }
  }

  if (options.semicolonBullets) {
    const parts = splitSemicolonClauses(decoded);
    if (parts) {
      return (
        <ul className="semicolon-clause-list">
          {parts.map((part, i) => (
            <li key={i}>{parseRichString(part, { ...options, semicolonBullets: false })}</li>
          ))}
        </ul>
      );
    }
  }

  if (!decoded.includes("**") && !decoded.includes("`")) {
    return formatInlineCode(decoded, options);
  }

  const boldParts = decoded.split("**");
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
  const decoded = decodeHtmlEntities(text);
  const enableLinks = options.linkify !== false;
  if (!decoded.includes("`")) {
    return formatInlineCode(decoded, options);
  }

  const codeParts = decoded.split("`");
  const elements: ReactNode[] = [];

  for (let j = 0; j < codeParts.length; j++) {
    const codePart = codeParts[j];
    const isCode = j % 2 === 1;

    if (isCode) {
      if (codePart) {
        if (options.inlineCode === false) {
          elements.push(<React.Fragment key={j}>{codePart}</React.Fragment>);
        } else {
          elements.push(<code key={j}>{codePart}</code>);
        }
      }
    } else if (codePart) {
      elements.push(
        <React.Fragment key={j}>
          {enableLinks
            ? linkifyPlainText(codePart, options.excludeSlug, options.section)
            : codePart}
        </React.Fragment>,
      );
    }
  }

  return elements.length === 1 ? elements[0] : <React.Fragment>{elements}</React.Fragment>;
}
