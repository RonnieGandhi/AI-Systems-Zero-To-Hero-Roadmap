import type { ReactNode } from "react";
import { Lightbulb, Info, TriangleAlert } from "lucide-react";

type TipProps = {
  children: ReactNode;
  title?: string;
  variant?: "tip" | "note" | "warning";
  className?: string;
};

const icons = {
  tip: Lightbulb,
  note: Info,
  warning: TriangleAlert,
};

/** A lightweight callout for important guidance without a boxed section. */
export function Tip({ children, title, variant = "tip", className = "" }: TipProps) {
  const Icon = icons[variant];
  return (
    <aside className={`content-tip content-tip-${variant}${className ? ` ${className}` : ""}`}>
      <Icon className="content-tip-icon" size={18} strokeWidth={1.8} aria-hidden="true" />
      <div className="content-tip-body">
        {title && <p className="content-tip-title">{title}</p>}
        {children}
      </div>
    </aside>
  );
}
