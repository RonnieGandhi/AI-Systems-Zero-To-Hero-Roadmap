import type { ReactNode } from "react";

type Props = {
  children: ReactNode;
  className?: string;
};

export function ContentStack({ children, className }: Props) {
  return <div className={className ? `stack-md ${className}` : "stack-md"}>{children}</div>;
}
