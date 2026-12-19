"use client";

import { useState, useEffect } from "react";
import Prism from "prismjs";

// Import all core languages we support in correct dependency order
import "prismjs/components/prism-markup";
import "prismjs/components/prism-clike";
import "prismjs/components/prism-c";
import "prismjs/components/prism-cpp";
import "prismjs/components/prism-python";
import "prismjs/components/prism-sql";
import "prismjs/components/prism-go";
import "prismjs/components/prism-rust";
import "prismjs/components/prism-bash";
import "prismjs/components/prism-java";
import "prismjs/components/prism-json";
import "prismjs/components/prism-yaml";
import "prismjs/components/prism-http";
import "prismjs/components/prism-javascript";
import "prismjs/components/prism-typescript";
import "prismjs/components/prism-jsx";
import "prismjs/components/prism-tsx";
import "prismjs/components/prism-protobuf";

type Props = {
  language?: string;
  code: string;
  hideHeader?: boolean;
};

export function CodeBlock({ language, code, hideHeader }: Props) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    Prism.highlightAll();
  }, [code, language]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error("Failed to copy code", err);
    }
  };

  // Text blocks are reserved for aligned layouts, byte formats, mappings, and
  // raw examples. Prose should use ordinary article elements or ProseBlock.
  if (!language || language === "text" || language === "txt") {
    return (
      <pre className="code-block-text-normal" suppressHydrationWarning>
        {code}
      </pre>
    );
  }

  const normalizedLang = language.toLowerCase() === "c++" ? "cpp" : language.toLowerCase();

  return (
    <div className="code-block-wrap">
      {!hideHeader && (
        <div className="code-block-header">
          <span className="code-block-lang">{language.toUpperCase()}</span>
          <button
            className="code-block-copy-btn"
            onClick={handleCopy}
            aria-label="Copy code"
          >
            {copied ? (
              <>
                <svg
                  className="code-block-copy-icon text-green-400"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="20 6 9 17 4 12"></polyline>
                </svg>
                <span>Copied!</span>
              </>
            ) : (
              <>
                <svg
                  className="code-block-copy-icon"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                </svg>
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      )}
      <pre className={`language-${normalizedLang}`} suppressHydrationWarning>
        <code className={`language-${normalizedLang}`} suppressHydrationWarning>{code}</code>
      </pre>
    </div>
  );
}
