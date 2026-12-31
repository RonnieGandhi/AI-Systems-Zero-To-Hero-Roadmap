/**
 * SEO and navigation audit of a production build: bun scripts/audit-site.ts
 * Checks titles, descriptions, canonicals, headings, every internal link and the sitemap.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import config from "../next.config";

const appDir = path.resolve(process.cwd(), ".next/server/app");
const DOMAIN = "https://thedesignround.com";

const pages = new Map<string, string>();
(function walk(dir: string) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (name.endsWith(".html")) {
      const route = "/" + path.relative(appDir, full).replace(/\.html$/, "").replace(/(^|\/)index$/, "");
      if (!route.startsWith("/_")) pages.set(route === "/" ? "/" : route.replace(/\/$/, ""), full);
    }
  }
})(appDir);

async function main() {
  const redirects = (await config.redirects!()).map((r) => new RegExp(`^${r.source.replace(/:[a-z]+\*/g, ".*").replace(/:[a-z]+/g, "[^/]+")}$`));
  const problems: Record<string, string[]> = {};
  const add = (kind: string, detail: string) => (problems[kind] ??= []).push(detail);
  const titles = new Map<string, string>();
  const links = new Map<string, string>();

  for (const [route, file] of pages) {
    const html = readFileSync(file, "utf8");
    const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? "";
    const description = /<meta name="description" content="([^"]*)"/.exec(html)?.[1] ?? "";
    const canonical = /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1];
    const headings = (html.match(/<h1[\s>]/g) ?? []).length;
    if (!title) add("missing title", route);
    else if (titles.has(title)) add("duplicate title", `${route} = ${titles.get(title)}`);
    else titles.set(title, route);
    if (!description) add("missing description", route);
    if (!canonical) add("missing canonical", route);
    else if (canonical.replace(DOMAIN, "").replace(/\/$/, "") !== route.replace(/\/$/, "")) add("canonical points elsewhere", `${route} -> ${canonical}`);
    if (headings !== 1) add(`${headings} h1 headings`, route);
    for (const [, href] of html.matchAll(/<a [^>]*href="(\/[^"#?]*)/g)) if (!links.has(href)) links.set(href, route);
  }

  for (const [href, from] of links) {
    const target = href.length > 1 ? href.replace(/\/$/, "") : href;
    if (pages.has(target)) continue;
    if (target.startsWith("/api/") || existsSync(path.join(process.cwd(), "public", target))) continue;
    if (target.startsWith("/profile/")) continue;
    if (redirects.some((r) => r.test(target))) add("link goes through a redirect", `${target} (on ${from})`);
    else add("broken link", `${target} (on ${from})`);
  }

  const xml = readFileSync(path.join(appDir, "sitemap.xml.body"), "utf8");
  const listed = new Set([...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1].replace(DOMAIN, "") || "/"));
  for (const url of listed) if (!pages.has(url)) add("sitemap URL has no page", url);
  for (const route of pages.keys()) if (!listed.has(route) && !/^\/(profile|_|404)/.test(route) && route !== "/contact") add("page missing from sitemap", route);

  console.log(`${pages.size} pages, ${links.size} distinct internal links, ${listed.size} sitemap URLs`);
  for (const [kind, list] of Object.entries(problems)) console.log(`\n${kind}: ${list.length}\n  ${list.slice(0, 6).join("\n  ")}`);
  if (!Object.keys(problems).length) console.log("No problems found.");
}

main();
