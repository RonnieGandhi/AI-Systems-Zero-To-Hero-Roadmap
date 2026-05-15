"use client";

import React, { useState } from "react";
import { Check, Copy } from "lucide-react";

type Props = {
  diagram: string;
  title?: string;
};

// Box drawing characters and arrows to colorize
const BORDER_CHARS = /[┌┬┐├┼┤└┴┘─│┌┐└┘├┤┬┴┼═║╒╓╔╕╖╗╘╙╚╛╜╝╞╟╠╡╢╣╤╥╦╧╨╩╪╫╬▼▲◄►]/g;

function colorizeAscii(text: string) {
  // We split by lines, then by characters, but a regex replacement is cleaner
  // to avoid thousands of React nodes, we can use dangerouslySetInnerHTML
  // but doing it safely with React nodes:
  const lines = text.split("\n");
  
  return (
    <>
      {lines.map((line, i) => {
        // Split line by borders vs non-borders
        const parts = line.split(BORDER_CHARS);
        const matches = line.match(BORDER_CHARS) || [];
        
        return (
          <div key={i} className="ascii-line">
            {parts.map((part, j) => (
              <React.Fragment key={j}>
                <span className="ascii-text">{part}</span>
                {matches[j] && <span className="ascii-border">{matches[j]}</span>}
              </React.Fragment>
            ))}
          </div>
        );
      })}
    </>
  );
}

export function AsciiDiagram({ diagram, title = "System Architecture" }: Props) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(diagram);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="ascii-diagram-container">
      <div className="ascii-diagram-header">
        <div className="ascii-diagram-title">
          <svg className="ascii-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
          </svg>
          {title}
        </div>
        <button className="ascii-copy-btn" onClick={handleCopy} aria-label="Copy diagram">
          {copied ? <Check size={14} /> : <Copy size={14} />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <div className="ascii-diagram-body">
        <pre className="ascii-pre">
          <code>
            {colorizeAscii(diagram)}
          </code>
        </pre>
      </div>
    </div>
  );
}
