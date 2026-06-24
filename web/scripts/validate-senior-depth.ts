import { getAllProblems } from "../lib/content";
import { getAllSeniorDepthSlugs, getSeniorDepth } from "../content/system-design/senior-depth/registry";

function fail(message: string): never {
  throw new Error(message);
}

function main() {
  const problems = getAllProblems();
  const slugs = new Set(problems.map((p) => p.slug));
  const seniorSlugs = getAllSeniorDepthSlugs();

  if (seniorSlugs.length !== problems.length) {
    fail(`Expected ${problems.length} senior depth entries, got ${seniorSlugs.length}`);
  }

  for (const slug of slugs) {
    if (!seniorSlugs.includes(slug)) {
      fail(`Missing senior depth for: ${slug}`);
    }
    const depth = getSeniorDepth(slug);
    if (!depth) fail(`getSeniorDepth returned undefined for: ${slug}`);
    if (depth.probes.length < 4) fail(`${slug}: need at least 4 probes, got ${depth.probes.length}`);
    if (depth.evolution.length < 3) fail(`${slug}: need 3 evolution phases, got ${depth.evolution.length}`);
    if (depth.operational.slos.length < 3) fail(`${slug}: need at least 3 SLOs`);
    if (depth.operational.incidents.length < 2) fail(`${slug}: need at least 2 incident scenarios`);
  }

  console.log(`Senior depth validation passed for ${problems.length} problems.`);
}

main();
