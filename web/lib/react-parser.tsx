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
    if (!node.includes("**") && !node.includes("`")) {
      return node;
    }

    const boldParts = node.split("**");
    const elements: ReactNode[] = [];

    for (let i = 0; i < boldParts.length; i++) {
      const boldPart = boldParts[i];
      const isBold = i % 2 === 1;

      // Inside this part, parse inline code (`)
      if (boldPart.includes("`")) {
        const codeParts = boldPart.split("`");
        const codeElements: ReactNode[] = [];
        for (let j = 0; j < codeParts.length; j++) {
          const codePart = codeParts[j];
          const isCode = j % 2 === 1;
          if (isCode) {
            codeElements.push(<code key={`${i}-${j}`}>{codePart}</code>);
          } else {
            if (codePart) {
              codeElements.push(codePart);
            }
          }
        }
        
        if (isBold) {
          elements.push(
            <strong key={i} className="font-bold">
              {codeElements}
            </strong>
          );
        } else {
          elements.push(...codeElements);
        }
      } else {
        if (isBold) {
          if (boldPart) {
            elements.push(
              <strong key={i} className="font-bold">
                {boldPart}
              </strong>
            );
          }
        } else {
          if (boldPart) {
            elements.push(boldPart);
          }
        }
      }
    }

    return elements.length === 1 ? elements[0] : elements;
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
    const result: ReactNode[] = [];
    for (const child of node) {
      const processed = parseMarkdownBold(child);
      if (Array.isArray(processed)) {
        result.push(...processed);
      } else {
        result.push(processed);
      }
    }
    return result;
  }

  return node;
}



