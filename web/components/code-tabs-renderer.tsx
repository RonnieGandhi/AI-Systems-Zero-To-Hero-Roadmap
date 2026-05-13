"use client";

import { useMemo, type ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { CodeTabsBlock } from "./code-tabs";

interface Tab {
  java: string;
  python: string;
  cpp: string;
}

interface Chunk {
  type: "markdown";
  text: string;
}

interface TabChunk {
  type: "tabs";
  tabs: Tab;
}

type ParsedChunk = Chunk | TabChunk;

const TAB_START = "<!-- @tabs --" + ">";
const TAB_END = "<!-- @endtabs --" + ">";

function parseChunks(raw: string): ParsedChunk[] {
  const chunks: ParsedChunk[] = [];
  let i = 0;

  while (i < raw.length) {
    const open = raw.indexOf(TAB_START, i);
    if (open === -1) {
      const tail = raw.slice(i).trim();
      if (tail) chunks.push({ type: "markdown", text: tail });
      break;
    }

    const before = raw.slice(i, open).trim();
    if (before) chunks.push({ type: "markdown", text: before });

    const close = raw.indexOf(TAB_END, open);
    if (close === -1) {
      chunks.push({ type: "markdown", text: raw.slice(open) });
      break;
    }

    const block = raw.slice(open + TAB_START.length, close);
    const parsed = parseTabBlock(block);
    if (parsed) chunks.push({ type: "tabs", tabs: parsed });

    i = close + TAB_END.length;
  }

  return chunks;
}

function parseTabBlock(block: string): Tab | null {
  const result: Record<string, string> = {};
  const lines = block.split("\n");
  let currentLang = "";
  let buf: string[] = [];

  for (const line of lines) {
    const m = line.match(/^\/\/\s*@(\w+)/);
    if (m) {
      if (currentLang && buf.length) {
        result[currentLang] = buf.join("\n").trim();
      }
      currentLang = m[1];
      buf = [];
      continue;
    }
    if (currentLang) {
      buf.push(line);
    }
  }
  if (currentLang && buf.length) {
    result[currentLang] = buf.join("\n").trim();
  }

  if (result["java"] && result["python"] && result["c++"]) {
    return {
      java: result["java"],
      python: result["python"],
      cpp: result["c++"],
    };
  }
  return null;
}

export function CodeTabsRenderer({ markdown }: { markdown: string }) {
  const chunks = useMemo(() => parseChunks(markdown), [markdown]);

  return (
    <>
      {chunks.map((chunk, idx) => {
        if (chunk.type === "tabs") {
          return (
            <CodeTabsBlock
              key={idx}
              java={chunk.tabs.java}
              python={chunk.tabs.python}
              cpp={chunk.tabs.cpp}
            />
          );
        }
        return (
          <Markdown key={idx} remarkPlugins={[remarkGfm]}>
            {chunk.text}
          </Markdown>
        );
      })}
    </>
  );
}