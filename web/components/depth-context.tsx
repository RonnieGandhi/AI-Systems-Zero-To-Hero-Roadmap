"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import type { ContentView } from "@/content/content-types";

interface ViewContextValue {
  view: ContentView;
  setView: (view: ContentView) => void;
}

const ViewContext = createContext<ViewContextValue | undefined>(undefined);

/** Old seniority preferences describe reading intent, not a new content level. */
export function normalizeContentView(value: string | null): ContentView {
  return value === "staff" || value === "deep-dive" ? "deep-dive" : "interview";
}

export function DepthProvider({ children }: { children: React.ReactNode }) {
  const [view, setView] = useState<ContentView>("interview");

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setView(normalizeContentView(localStorage.getItem("preferred-depth")));
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const selectView = (next: ContentView) => {
    setView(next);
    localStorage.setItem("preferred-depth", next);
  };

  return <ViewContext.Provider value={{ view, setView: selectView }}>{children}</ViewContext.Provider>;
}

export function useDepth() {
  const context = useContext(ViewContext);
  if (!context) throw new Error("useDepth must be used within a DepthProvider");
  return context;
}
