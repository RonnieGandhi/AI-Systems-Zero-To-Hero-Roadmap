"use client";

import React, { useState, useRef, useEffect, useMemo } from "react";
import { Check, Copy, Maximize2, Minimize2 } from "lucide-react";
import Editor, { loader } from "@monaco-editor/react";

// Define custom themes for the ASCII diagrams
const defineThemes = (monaco: any) => {
  monaco.editor.defineTheme("hld-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [{ token: "", foreground: "70d2c5" }], // Teal accent
    colors: {
      "editor.background": "#22303d",
      "editorLineNumber.foreground": "#4b5563",
    },
  });

  monaco.editor.defineTheme("hld-light", {
    base: "vs",
    inherit: true,
    rules: [{ token: "", foreground: "0f766e" }], // Deep crisp teal
    colors: {
      "editor.background": "#f8fafc",
      "editorLineNumber.foreground": "#94a3b8",
      "editorGutter.background": "#f8fafc",
    },
  });
};

if (typeof window !== "undefined") {
  loader.init().then(defineThemes);
}

type Props = {
  diagram: string;
};

// Roughly 7.8px per char at fontSize 13, Consolas/Monospace
const CHAR_W = 7.85;
const GUTTER_W = 48; // Monaco line number gutter
const HEADER_PADDING = 40; // Horizontal padding in the container

export function AsciiDiagram({ diagram }: Props) {
  const [copied, setCopied] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [theme, setTheme] = useState<"hld-dark" | "hld-light">("hld-dark");
  const containerRef = useRef<HTMLDivElement>(null);
  const [paddingSpaces, setPaddingSpaces] = useState(0);

  const lines = useMemo(() => diagram.split("\n"), [diagram]);
  const maxLineLen = useMemo(() => Math.max(...lines.map((l) => l.length)), [lines]);

  // Construct the padded diagram
  const paddedDiagram = useMemo(() => {
    if (paddingSpaces <= 0) return diagram;
    const padding = " ".repeat(paddingSpaces);
    return lines.map((line) => padding + line).join("\n");
  }, [diagram, lines, paddingSpaces]);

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

  const calculatePadding = () => {
    if (!containerRef.current) {
      setPaddingSpaces(0);
      return;
    }

    const currentFs = !!document.fullscreenElement;
    // In fullscreen, we use the entire window width
    const containerWidth = currentFs ? window.innerWidth : containerRef.current.clientWidth - HEADER_PADDING;
    const contentWidthPx = maxLineLen * CHAR_W + GUTTER_W;

    if (containerWidth > contentWidthPx) {
      const extraSpacePx = containerWidth - contentWidthPx;
      // In fullscreen, center exactly (50%). In normal view, use 48% offset for a centered look.
      const offsetFactor = currentFs ? 0.5 : 0.48;
      const spacesToPrepend = Math.floor((extraSpacePx * offsetFactor) / CHAR_W);
      setPaddingSpaces(Math.max(0, spacesToPrepend));
    } else {
      setPaddingSpaces(0);
    }
  };

  useEffect(() => {
    // Detect theme
    const detectTheme = () => {
      const isDark = document.documentElement.getAttribute("data-theme") === "dark";
      setTheme(isDark ? "hld-dark" : "hld-light");
    };

    detectTheme();
    calculatePadding();

    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.attributeName === "data-theme") {
          detectTheme();
        }
      });
    });

    observer.observe(document.documentElement, { attributes: true });
    window.addEventListener("resize", calculatePadding);

    const onFsChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
      // Give browser time to update dimensions before recalculating
      setTimeout(calculatePadding, 100);
    };
    document.addEventListener("fullscreenchange", onFsChange);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", calculatePadding);
      document.removeEventListener("fullscreenchange", onFsChange);
    };
  }, [maxLineLen, isFullscreen]);

  const isDark = theme === "hld-dark";

  return (
    <div
      className="code-viewer"
      ref={containerRef}
      style={{
        background: isDark ? "#22303d" : "#f8fafc",
        borderColor: isDark ? "#314252" : "#e2e8f0",
      }}
    >
      <div
        className="code-viewer-controls"
        style={{
          background: isDark ? "#1a232c" : "#f1f5f9",
          borderBottom: `1px solid ${isDark ? "#314252" : "#e2e8f0"}`,
        }}
      >
        <button
          className="code-viewer-btn"
          onClick={handleCopy}
          title="Copy to clipboard"
          style={{
            color: isDark ? "#a9b5bf" : "#64748b",
          }}
        >
          {copied ? (
            <Check size={20} style={{ color: "#4ade80" }} />
          ) : (
            <Copy size={20} />
          )}
        </button>
        <button
          className="code-viewer-btn"
          onClick={toggleFullscreen}
          title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
          style={{
            color: isDark ? "#a9b5bf" : "#64748b",
          }}
        >
          {isFullscreen ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
        </button>
      </div>
      <div
        className="code-viewer-editor-wrap"
        style={{
          background: isDark ? "#22303d" : "#f8fafc",
        }}
      >
        <Editor
          height={isFullscreen ? "calc(100vh - 56px)" : `${Math.min(lines.length * 19 + 32, 800)}px`}
          defaultLanguage="plaintext"
          value={paddedDiagram}
          theme={theme}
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
            guides: {
              indentation: false,
              highlightActiveIndentation: false
            },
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
