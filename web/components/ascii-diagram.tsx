"use client";

import React, { useState, useRef, useEffect } from "react";
import { Check, Copy, Maximize2, Minimize2 } from "lucide-react";
import Editor from "@monaco-editor/react";

type Props = {
  diagram: string;
};

export function AsciiDiagram({ diagram }: Props) {
  const [copied, setCopied] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const lineCount = diagram.split("\n").length;
  const normalHeight = `${Math.min(lineCount * 19 + 30, 800)}px`;

  const handleCopy = () => {
    navigator.clipboard.writeText(diagram);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen();
    } else {
      document.exitFullscreen();
    }
  };

  // Track fullscreen state via the browser's fullscreen event
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  return (
    <div className="code-viewer" ref={containerRef}>
      <div className="code-viewer-controls">
        <button
          className="code-viewer-btn"
          onClick={handleCopy}
          title="Copy to clipboard"
        >
          {copied
            ? <Check size={20} style={{ color: "#4ade80" }} />
            : <Copy size={20} />}
        </button>
        <button
          className="code-viewer-btn"
          onClick={toggleFullscreen}
          title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
        >
          {isFullscreen ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
        </button>
      </div>
      <div className="code-viewer-editor-wrap">
        <Editor
          height={isFullscreen ? "calc(100vh - 56px)" : normalHeight}
          defaultLanguage="plaintext"
          defaultValue={diagram}
          theme="vs-dark"
          options={{
            readOnly: true,
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            automaticLayout: true,
            fontSize: 13,
            lineHeight: 19,
            fontFamily: "'Cascadia Code', 'Fira Code', 'Consolas', monospace",
            fontLigatures: false,
            renderLineHighlight: "none",
            overviewRulerLanes: 0,
            hideCursorInOverviewRuler: true,
            overviewRulerBorder: false,
            scrollbar: {
              vertical: "auto",
              horizontal: "auto",
              horizontalScrollbarSize: 8,
              verticalScrollbarSize: 8,
            },
            lineNumbers: "on",
            glyphMargin: false,
            folding: false,
            lineDecorationsWidth: 0,
            lineNumbersMinChars: 3,
            domReadOnly: true,
            contextmenu: false,
            selectionHighlight: false,
            occurrencesHighlight: "off",
            renderValidationDecorations: "off",
            padding: { top: 16, bottom: 16 },
          }}
        />
      </div>
    </div>
  );
}
