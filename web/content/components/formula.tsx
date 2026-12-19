import katex from "katex";

type FormulaProps = {
  children: string;
  inline?: boolean;
  className?: string;
};

type FormulaListProps = {
  items: Array<{
    label?: string;
    formula: string;
    note?: string;
  }>;
  className?: string;
};

/** Render a mathematical expression without mixing raw TeX into article prose. */
export function Formula({ children, inline = false, className = "" }: FormulaProps) {
  const html = katex.renderToString(children, {
    displayMode: !inline,
    throwOnError: false,
    strict: "warn",
  });
  const Tag = inline ? "span" : "div";
  return (
    <Tag
      className={`content-formula${inline ? " content-formula-inline" : " content-formula-display"}${className ? ` ${className}` : ""}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/** A compact sequence of related calculations with optional plain-language context. */
export function FormulaList({ items, className = "" }: FormulaListProps) {
  return (
    <div className={`content-formula-list${className ? ` ${className}` : ""}`}>
      {items.map((item, index) => (
        <div className="content-formula-row" key={`${item.label ?? "formula"}-${index}`}>
          {item.label && <div className="content-formula-label">{item.label}</div>}
          <div className="content-formula-expression"><Formula>{item.formula}</Formula></div>
          {item.note && <div className="content-formula-note">{item.note}</div>}
        </div>
      ))}
    </div>
  );
}
