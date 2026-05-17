"use client";

import { useState } from "react";

type TabGroup = {
  label: string;
  code: string;
};

export function CodeTabsBlock({
  java,
  python,
  cpp,
}: {
  java: string;
  python: string;
  cpp: string;
}) {
  const tabs: TabGroup[] = [
    { label: "java", code: java },
    { label: "python", code: python },
    { label: "cpp", code: cpp },
  ];
  const [idx, setIdx] = useState(0);
  const active = tabs[idx];
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(active.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error("Failed to copy code", err);
    }
  };

  return (
    <div className="code-block-wrap code-tabs-root">
      <div className="code-tabs-bar">
        <div className="code-tabs-buttons">
          {tabs.map((t, i) => (
            <button
              key={t.label}
              type="button"
              className={`code-tab-btn ${i === idx ? "active" : ""}`}
              onClick={() => {
                setIdx(i);
                setCopied(false);
              }}
            >
              {t.label === "java" ? "Java" : t.label === "python" ? "Python" : "C++"}
            </button>
          ))}
        </div>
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
      <pre className="code-block code-block-panel">
        <code>{active.code}</code>
      </pre>
    </div>
  );
}