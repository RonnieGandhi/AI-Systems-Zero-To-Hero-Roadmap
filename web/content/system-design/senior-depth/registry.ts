import type { ReactNode } from "react";

export type SeniorDepthContent = {
  slug: string;
  seniorProbes?: ReactNode;
  designEvolution?: ReactNode;
  operationalReality?: ReactNode;
};

/** Returns optional senior/staff depth content when generated or overridden. */
export function getSeniorDepth(_slug: string): SeniorDepthContent | undefined {
  return undefined;
}
