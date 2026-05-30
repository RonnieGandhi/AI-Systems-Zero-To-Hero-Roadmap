import type { ReactNode } from "react";

type Props = {
  title: string;
  children: ReactNode;
};

export function DeepDiveSection({ title, children }: Props) {
  return (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  );
}
