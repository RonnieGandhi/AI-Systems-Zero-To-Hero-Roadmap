/**
 * Compiles and runs every Java, TypeScript and Python code tab on the design pattern pages
 * (content/machine-coding/design-patterns/*.tsx) so a published tab can never be broken.
 * A tab passes when it compiles, exits 0 and prints something.
 *
 * Run: bun run validate:pattern-tabs [--only=<slug-substring>]
 */
import fs from "node:fs";
import path from "node:path";
import { collectTabs, runTab } from "./lib/tabs";

const DIR = path.join(process.cwd(), "content/machine-coding/design-patterns");
const only = process.argv.find((a) => a.startsWith("--only="))?.split("=")[1];
const CONCURRENCY = 3;

async function main() {
  const slugs = fs.readdirSync(DIR).filter((f) => f.endsWith(".tsx")).map((f) => f.replace(/\.tsx$/, "")).filter((s) => !only || s.includes(only));
  const jobs: { slug: string; index: number; label: string; run: () => ReturnType<typeof runTab> }[] = [];
  for (const slug of slugs) {
    const mod = await import(path.join(DIR, `${slug}.tsx`));
    const tabs = collectTabs(mod.content);
    tabs.forEach((tab, index) => jobs.push({ slug, index, label: `${tab.label} (${tab.language})`, run: () => runTab(tab) }));
  }
  const failures: string[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < jobs.length) {
        const job = jobs[next++];
        const r = await job.run();
        if (!r.ok) failures.push(`${job.slug} tab ${job.index + 1} ${job.label}: ${r.message}`);
      }
    }),
  );
  console.log(`Checked ${jobs.length} code tabs across ${slugs.length} pattern pages.`);
  if (failures.length) {
    failures.sort().forEach((f) => console.error(`  - ${f}`));
    process.exit(1);
  }
  console.log("Pattern tab validation passed.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
