import type { ReactNode } from "react";

/** Standard subsection inside Component Deep Dives */
export function DeepDiveSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="content-deep-dive-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}
