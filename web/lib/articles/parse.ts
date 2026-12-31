/**
 * Splits an article into its always-visible body and optional depth blocks:
 *
 *   :::depth Senior | Title | One-line takeaway
 *   markdown
 *   :::
 */
export type DepthBlock = { level: "Senior" | "Staff"; title: string; takeaway: string; markdown: string };
export type ParsedArticle = { core: string; depth: DepthBlock[] };

const OPEN = /^:::depth\s+(Senior|Staff)\s*\|([^|]+)\|(.+)$/;

export function parseArticle(source: string): ParsedArticle {
  const core: string[] = [];
  const depth: DepthBlock[] = [];
  let block: DepthBlock | null = null;
  let body: string[] = [];
  let fenced = false;

  for (const line of source.split(/\r?\n/)) {
    if (line.startsWith("```")) fenced = !fenced;
    if (!fenced && !block) {
      const open = line.match(OPEN);
      if (open) {
        block = { level: open[1] as DepthBlock["level"], title: open[2].trim(), takeaway: open[3].trim(), markdown: "" };
        continue;
      }
      if (line.startsWith(":::")) throw new Error(`Unrecognised article block: ${line}`);
    }
    if (!fenced && block && line.trim() === ":::") {
      depth.push({ ...block, markdown: body.join("\n").trim() });
      block = null;
      body = [];
      continue;
    }
    (block ? body : core).push(line);
  }
  if (block) throw new Error(`Unclosed depth block: ${block.title}`);
  return { core: core.join("\n").trim(), depth };
}

/** Meta description from the article's opening paragraph. */
export function describeArticle({ core }: ParsedArticle): string {
  const first = core.split(/\n{2,}/).find((block) => !/^(#|>|\||!|```|- )/.test(block)) ?? "";
  const text = first
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length <= 160 ? text : `${text.slice(0, 157).replace(/\s+\S*$/, "")}...`;
}
