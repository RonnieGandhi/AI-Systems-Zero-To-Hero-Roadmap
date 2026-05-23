"use client";

import { useState } from "react";
import { CodeBlock } from "./code-block";

type Tab = {
  key: string;
  label: string;
  code: string;
  language: string;
};

type Props = {
  java?: string;
  typescript?: string;
  python?: string;
  tabs?: Array<{ label: string; code: string; language: string }>;
};

export function CodeTabs({ java, typescript, python, tabs: customTabs }: Props) {
  const tabs: Tab[] = customTabs
    ? customTabs.map((t, idx) => ({
        key: `tab-${idx}`,
        label: t.label,
        code: t.code,
        language: t.language,
      }))
    : ([
        { key: "java", label: "Java", code: java, language: "java" },
        { key: "typescript", label: "TypeScript", code: typescript, language: "typescript" },
        { key: "python", label: "Python", code: python, language: "python" },
      ].filter((t) => t.code !== undefined) as Tab[]);

  const [activeIndex, setActiveIndex] = useState(0);
  const [copied, setCopied] = useState(false);

  if (tabs.length === 0) return null;

  const activeTab = tabs[activeIndex];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeTab.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error("Failed to copy code", err);
    }
  };

  return (
    <div className="code-block-wrap my-6 overflow-hidden rounded-lg border border-[rgba(255,255,255,0.08)] bg-[#0c1017]">
      {/* Tabs Header */}
      <div className="flex items-center justify-between border-b border-[rgba(255,255,255,0.08)] bg-[#121824] px-4 py-1">
        {/* Left: Tab Selectors */}
        <div className="flex gap-2">
          {tabs.map((tab, idx) => {
            const isActive = idx === activeIndex;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setActiveIndex(idx);
                  setCopied(false);
                }}
                className={`px-3 py-2 text-xs font-semibold tracking-wider transition-all duration-200 border-b-2 ${
                  isActive
                    ? "border-[#4f46e5] text-white bg-[rgba(255,255,255,0.03)]"
                    : "border-transparent text-[#9ca3af] hover:text-white hover:bg-[rgba(255,255,255,0.01)]"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Right: Copy Button */}
        <button
          type="button"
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

      {/* Code panel */}
      <div className="code-block-content">
        <CodeBlock
          language={activeTab.language}
          code={activeTab.code}
          hideHeader={true}
        />
      </div>
    </div>
  );
}
