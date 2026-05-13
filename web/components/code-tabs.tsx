"use client";

import { Children, isValidElement, useState, type ReactNode } from "react";

type LanguageLabel = "java" | "python" | "cpp";

interface TabGroup {
  label: string;
  code: string;
}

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

  return (
    <div className="code-tabs-root">
      <div className="code-tabs-bar">
        {tabs.map((t, i) => (
          <button
            key={t.label}
            type="button"
            className={`code-tab-btn ${i === idx ? "active" : ""}`}
            onClick={() => setIdx(i)}
          >
            {t.label === "java" ? "Java" : t.label === "python" ? "Python" : "C++"}
          </button>
        ))}
      </div>
      <pre className="code-block-panel">
        <code>{active.code}</code>
      </pre>
    </div>
  );
}