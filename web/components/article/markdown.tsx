import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import Link from "@/components/link";
import { BoardFigure } from "./board-figure";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { renderBoard, type BoardPanel } from "@/lib/diagrams/board";
import { BoardFrame } from "./board-frame";
import { renderMermaid } from "@/lib/diagrams/mermaid";
import { highlight } from "@/lib/articles/highlight";
import { ApiList, ColumnList, parseApi, parseColumns } from "@/lib/articles/blocks";

const BOX_DRAWING = /[┌┐└┘│─├┤┬┴┼]/;

const headingId = (children: React.ReactNode) =>
  `toc-${String(children).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

const buildComponents = (panels: BoardPanel[]): Components => ({
  h2: ({ children }) => <h2 id={headingId(children)}>{children}</h2>,
  h3: ({ children }) => <h3 id={headingId(children)}>{children}</h3>,
  a: ({ href = "", children }) =>
    href.startsWith("/") ? (
      <Link prefetch={false} href={href} className="content-internal-link">
        {children}
      </Link>
    ) : (
      <a href={href} rel="noopener noreferrer" target="_blank">
        {children}
      </a>
    ),
  img: ({ src, alt, title }) => <BoardFigure src={String(src)} fullSrc={title || undefined} alt={alt ?? ""} />,
  // ```board and ```mermaid become whiteboards, box-drawing text becomes SVG, and everything else is coloured code.
  pre: ({ children, node }) => {
    const code = node?.children[0];
    const text = code?.type === "element" ? code.children[0] : undefined;
    if (code?.type !== "element" || text?.type !== "text") return <pre>{children}</pre>;
    const language = /language-(\w+)/.exec(String(code.properties.className ?? ""))?.[1] ?? "";
    if (language === "board") {
      const board = renderBoard(text.value, panels);
      return (
        <BoardFrame focus={board.focus} full={board.full} label="Design whiteboard">
          <span dangerouslySetInnerHTML={{ __html: board.svg }} />
        </BoardFrame>
      );
    }
    if (language === "mermaid") {
      const diagram = renderMermaid(text.value);
      return (
        <BoardFrame focus={diagram.viewBox} full={diagram.viewBox} label="Diagram" hint="Open full screen">
          <span dangerouslySetInnerHTML={{ __html: diagram.svg }} />
        </BoardFrame>
      );
    }
    if (language === "diagram" && BOX_DRAWING.test(text.value)) return <AsciiDiagram diagram={text.value} />;
    const body = text.value.replace(/\n$/, "");
    if (["", "text", "api", "http", "diagram"].includes(language)) {
      const calls = parseApi(body);
      if (calls) return <ApiList rows={calls} />;
      const columns = parseColumns(body);
      if (columns) return <ColumnList rows={columns} />;
    }
    return (
      <pre className="code-sheet">
        <code>{highlight(body, language)}</code>
      </pre>
    );
  },
  table: ({ children, className }) => (
    <div className="table-wrap">
      <table className={className}>{children}</table>
    </div>
  ),
});

type Hast = { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: Hast[] };

const textOf = (node: Hast): string => node.value ?? (node.children ?? []).map(textOf).join("");
const find = (node: Hast, tag: string): Hast[] =>
  node.tagName === tag ? [node] : (node.children ?? []).flatMap((child) => find(child, tag));

/** Tags each cell with its column heading, so small tables can stack into labelled cards on phones. */
function stackableTables() {
  return (tree: Hast) => {
    for (const table of find(tree, "table")) {
      const headings = find(table, "th").map(textOf);
      if (headings.length < 2 || headings.length > 4) continue;
      table.properties = { ...table.properties, className: ["stack"] };
      for (const row of find(table, "tr")) {
        (row.children ?? [])
          .filter((cell) => cell.tagName === "td")
          .forEach((cell, i) => {
            cell.properties = { ...cell.properties, "data-label": headings[i] };
          });
      }
    }
  };
}

/** Server component, so the Markdown parser never reaches the browser. */
export function ArticleMarkdown({ children, panels = [] }: { children: string; panels?: BoardPanel[] }) {
  return (
    <div className="article-md">
      <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[stackableTables]} components={buildComponents(panels)}>
        {children}
      </Markdown>
    </div>
  );
}
