import React, { type ReactNode } from "react";

/**
 * Recursively walks React children and converts `**text**` into `<strong className="font-bold">text</strong>`.
 * This avoids touching the raw files directly and fixes the formatting issue across the entire application.
 */
export function parseMarkdownBold(node: ReactNode): ReactNode {
  if (node === null || node === undefined) {
    return node;
  }

  // Handle plain text strings
  if (typeof node === "string") {
    if (!node.includes("**")) {
      return node;
    }

    const parts = node.split("**");
    const elements: ReactNode[] = [];

    for (let i = 0; i < parts.length; i++) {
      if (i % 2 === 1) {
        // Odd indices are bolded
        if (parts[i]) {
          elements.push(
            <strong key={i} className="font-bold">
              {parts[i]}
            </strong>
          );
        }
      } else {
        // Even indices are plain text
        if (parts[i]) {
          elements.push(parts[i]);
        }
      }
    }

    if (elements.length === 0) return "";
    return elements.length === 1 ? elements[0] : <>{elements}</>;
  }

  // Handle React elements
  if (React.isValidElement(node)) {
    const element = node as React.ReactElement<any>;
    // Skip custom components (e.g. CodeBlock, ContentTable, AsciiDiagram)
    // and standard tags where we want to preserve raw text (e.g. code, pre)
    if (
      typeof element.type !== "string" ||
      element.type === "code" ||
      element.type === "pre"
    ) {
      return element;
    }

    const children = element.props.children;
    if (children && typeof children !== "function") {
      const processedChildren = React.Children.map(children, (child) =>
        parseMarkdownBold(child)
      );
      return React.cloneElement(element, undefined, processedChildren);
    }
    return element;
  }

  // Handle arrays of React nodes
  if (Array.isArray(node)) {
    return node.map((child, index) => {
      const processed = parseMarkdownBold(child);
      return React.isValidElement(processed)
        ? React.cloneElement(processed as React.ReactElement<any>, { key: index })
        : processed;
    });
  }

  return node;
}
