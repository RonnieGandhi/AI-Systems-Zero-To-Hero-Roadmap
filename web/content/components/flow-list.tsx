import type { ReactNode } from "react";

type FlowListProps = {
  items: Array<{
    title: string;
    children: ReactNode;
  }>;
  ordered?: boolean;
  className?: string;
};

/** A short process described as ordinary article content instead of a diagram. */
export function FlowList({ items, ordered = true, className = "" }: FlowListProps) {
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag className={`content-flow-list${className ? ` ${className}` : ""}`}>
      {items.map((item) => (
        <li key={item.title}>
          <strong>{item.title}</strong>
          <span>{item.children}</span>
        </li>
      ))}
    </Tag>
  );
}
