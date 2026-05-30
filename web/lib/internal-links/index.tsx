"use client";

import { createContext, type ReactNode } from "react";

export type InternalLinkContextValue = {
  excludeSlug?: string;
  linkify?: boolean;
};

export const InternalLinkContext = createContext<InternalLinkContextValue | null>(null);

type ProviderProps = {
  children: ReactNode;
  excludeSlug?: string;
};

export function InternalLinkProvider({ children, excludeSlug }: ProviderProps) {
  return (
    <InternalLinkContext.Provider value={{ excludeSlug, linkify: true }}>
      {children}
    </InternalLinkContext.Provider>
  );
}
