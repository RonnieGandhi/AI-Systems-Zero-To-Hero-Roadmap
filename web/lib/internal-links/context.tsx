"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { LinkSection } from "./registry";

type InternalLinkContextValue = {
  excludeSlug?: string;
  /** Which content area is being rendered — controls how `#N` refs resolve. */
  section?: LinkSection;
};

const InternalLinkContext = createContext<InternalLinkContextValue>({});

export function InternalLinkProvider({
  excludeSlug,
  section,
  children,
}: {
  excludeSlug?: string;
  section?: LinkSection;
  children: ReactNode;
}) {
  return (
    <InternalLinkContext.Provider value={{ excludeSlug, section }}>
      {children}
    </InternalLinkContext.Provider>
  );
}

export function useInternalLinkContext(): InternalLinkContextValue {
  return useContext(InternalLinkContext);
}
