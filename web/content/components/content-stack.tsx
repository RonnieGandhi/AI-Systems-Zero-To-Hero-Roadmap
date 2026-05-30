import type { ReactNode } from "react";

/** Standard vertical spacing wrapper for multi-block section content */
export function ContentStack({ children }: { children: ReactNode }) {
  return <div className="stack-md content-stack">{children}</div>;
}
