"use client";

import React, { createContext, useContext, useState, useEffect } from "react";

export type DepthLevel = "entry" | "senior" | "staff";

interface DepthContextType {
  depth: DepthLevel;
  setDepth: (level: DepthLevel) => void;
}

const DepthContext = createContext<DepthContextType | undefined>(undefined);

export function DepthProvider({ children }: { children: React.ReactNode }) {
  const [depth, setDepth] = useState<DepthLevel>("entry");

  // Optional: Persist depth in localStorage so preference is saved across pages
  useEffect(() => {
    const saved = localStorage.getItem("preferred-depth");
    if (saved === "senior" || saved === "staff" || saved === "entry") {
      setDepth(saved as DepthLevel);
    }
  }, []);

  const handleSetDepth = (level: DepthLevel) => {
    setDepth(level);
    localStorage.setItem("preferred-depth", level);
  };

  return (
    <DepthContext.Provider value={{ depth, setDepth: handleSetDepth }}>
      {children}
    </DepthContext.Provider>
  );
}

export function useDepth() {
  const context = useContext(DepthContext);
  if (context === undefined) {
    throw new Error("useDepth must be used within a DepthProvider");
  }
  return context;
}
