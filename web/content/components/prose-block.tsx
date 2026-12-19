import type { ReactNode } from "react";
import { RichText } from "@/components/rich-text";

type ProseBlockProps = {
  children: ReactNode;
  className?: string;
};

/** Normal article prose, kept separate from source-code and diagram blocks. */
export function ProseBlock({ children, className = "" }: ProseBlockProps) {
  return <div className={`content-prose-block${className ? ` ${className}` : ""}`}><RichText>{children}</RichText></div>;
}
