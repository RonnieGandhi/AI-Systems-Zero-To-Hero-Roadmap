import "server-only";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { ArticleMarkdown } from "@/components/article/markdown";
import { describeArticle, parseArticle } from "./parse";

const DIR = path.join(process.cwd(), "content/system-design/guides");

/** A concept, pattern or technology page written in Markdown, ready to render on the server. */
export function getGuideArticle(kind: "concepts" | "playbooks" | "technologies", slug: string) {
  const dir = path.join(DIR, kind);
  if (!existsSync(dir) || !readdirSync(dir).includes(`${slug}.md`)) return undefined;
  const parsed = parseArticle(readFileSync(path.join(dir, `${slug}.md`), "utf8"));
  const { core, depth } = parsed;
  return {
    description: describeArticle(parsed),
    readTime: Math.ceil(core.split(/\s+/).length / 200),
    body: <ArticleMarkdown>{core}</ArticleMarkdown>,
    depth: depth.map((block, i) => ({
      id: `depth-guide-${i}`,
      level: block.level,
      title: block.title,
      takeaway: block.takeaway,
      content: <ArticleMarkdown>{block.markdown}</ArticleMarkdown>,
    })),
  };
}
