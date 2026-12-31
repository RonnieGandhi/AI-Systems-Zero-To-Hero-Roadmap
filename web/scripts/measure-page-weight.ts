/** Reports gzip weight of prerendered pages. Run after `next build`: bun scripts/measure-page-weight.ts [route...] */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

const nextDir = path.resolve(process.cwd(), ".next");
const appDir = path.join(nextDir, "server", "app");

const DEFAULT_ROUTES = [
  "index",
  "system-design/sheets/arch25",
  "system-design/problems/01-url-shortener",
  "system-design/problems/03-key-value-store",
  "system-design/core-concepts/*",
  "machine-coding/problems/*",
];

const cache = new Map<string, number>();
function gzipSize(file: string): number {
  let size = cache.get(file);
  if (size === undefined) {
    size = existsSync(file) ? gzipSync(readFileSync(file)).length : 0;
    cache.set(file, size);
  }
  return size;
}

function resolveRoute(route: string): string {
  if (!route.endsWith("/*")) return route;
  const dir = route.slice(0, -2);
  const first = readdirSync(path.join(appDir, dir)).filter((f) => f.endsWith(".html")).sort()[0];
  return `${dir}/${first.replace(/\.html$/, "")}`;
}

const kb = (bytes: number) => Math.round(bytes / 1024);

const routes = process.argv.slice(2).length ? process.argv.slice(2) : DEFAULT_ROUTES;
console.log("route | html KB | rsc KB | js KB | js files");
for (const requested of routes) {
  const route = resolveRoute(requested);
  const htmlFile = path.join(appDir, `${route}.html`);
  if (!existsSync(htmlFile)) {
    console.log(`${route} | missing`);
    continue;
  }
  const html = readFileSync(htmlFile, "utf8");
  const scripts = new Set(
    [...html.matchAll(/<script[^>]+src="\/_next\/(static\/[^"?]+\.js)/g)].map((m) => m[1]),
  );
  const js = [...scripts].reduce((total, src) => total + gzipSize(path.join(nextDir, src)), 0);
  console.log(
    `${route} | ${kb(gzipSize(htmlFile))} | ${kb(gzipSize(path.join(appDir, `${route}.rsc`)))} | ${kb(js)} | ${scripts.size}`,
  );
}
