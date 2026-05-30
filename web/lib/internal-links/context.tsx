"use client";

import { createContext, useContext, type ReactNode } from "react";

type InternalLinkContextValue = {
  excludeSlug?: string;
};

const InternalLinkContext = createContext<InternalLinkContextValue>({});

export function InternalLinkProvider({
  excludeSlug,
  children,
}: {
  excludeSlug?: string;
  children: ReactNode;
}) {
  return (
    <InternalLinkContext.Provider value={{ excludeSlug }}>
      {children}
    </InternalLinkContext.Provider>
  );
}

export function useInternalLinkContext(): InternalLinkContextValue {
  return useContext(InternalLinkContext);
}
