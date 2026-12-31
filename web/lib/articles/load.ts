import "server-only";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseArticle, type ParsedArticle } from "./parse";

const DIR = path.join(process.cwd(), "content/system-design/articles");

/** Read at build time only; every article route is prerendered. */
export function getArticle(slug: string): ParsedArticle | undefined {
  if (!existsSync(DIR) || !readdirSync(DIR).includes(`${slug}.md`)) return undefined;
  return parseArticle(readFileSync(path.join(DIR, `${slug}.md`), "utf8"));
}
