/**
 * Generates senior/staff depth modules for all HLD problems.
 * Run: bun run generate:senior-depth
 */
import fs from "fs";
import path from "path";
import {
  buildProbeAnswer,
  buildProbeQuestion,
  probeAnswerBodies,
  sheetGuidanceFor,
} from "./senior-depth-probe-lib";
import {
  buildClarifyingQuestions,
  buildAssumptions,
  buildInScope,
  buildOutOfScope,
  splitTripsPeopleUp,
} from "./senior-depth-preamble-lib";
import { fixMojibake } from "./encoding-fix-lib";

const ROOT = process.cwd();
const PROBLEMS_DIR = path.join(ROOT, "content/system-design/problems");
const OUTPUT_DIR = path.join(ROOT, "content/system-design/senior-depth/generated");
const METADATA_PATH = path.join(ROOT, "content/system-design/problems-metadata.ts");
const CONTENT_LIB_PATH = path.join(ROOT, "lib/content.ts");

const ARCH25 = extractIds("ARCH25_IDS");
const ARCH50_ADD = extractIds("ARCH50_ADDITIONAL_IDS");
const ARCH75_ADD = extractIds("ARCH75_ADDITIONAL_IDS");
const ARCH50 = [...ARCH25, ...ARCH50_ADD];
const ARCH75 = [...ARCH50, ...ARCH75_ADD];

function extractIds(constName: string): number[] {
  const src = fs.readFileSync(CONTENT_LIB_PATH, "utf8");
  const block = src.match(new RegExp(`const ${constName}[\\s\\S]*?\\] as const`))?.[0] ?? "";
  return [...block.matchAll(/"(\d+)"/g)].map((m) => parseInt(m[1], 10));
}

function loadTripsPeopleUp(): Record<string, string> {
  const src = fs.readFileSync(METADATA_PATH, "utf8");
  const out: Record<string, string> = {};
  for (const m of src.matchAll(/"(\d{2}-[^"]+)":\s*\{\s*"tripsPeopleUp":\s*"([^"]+)"/g)) {
    out[m[1]] = fixMojibake(m[2]);
  }
  return out;
}

function parseTitle(content: string): string {
  return content.match(/title:\s*"([^"]+)"/)?.[1] ?? "System Design Problem";
}

function parseSlug(content: string): string {
  return content.match(/slug:\s*"([^"]+)"/)?.[1] ?? "";
}

function parseOrder(content: string): number {
  return parseInt(content.match(/order:\s*(\d+)/)?.[1] ?? "0", 10);
}

function topicFromSlug(slug: string): string {
  return slug.replace(/^\d+-/, "").replace(/-/g, " ");
}

function splitTripsIntoProbes(trips: string): string[] {
  return splitTripsPeopleUp(trips)
    .map((s) => s.replace(/\*\*/g, "").trim())
    .filter((s) => s.length > 8)
    .slice(0, 5);
}

function sheetGuidance(order: number, title: string) {
  return sheetGuidanceFor(order, title, ARCH25, ARCH50, ARCH75);
}

function buildSeniorDepth(
  slug: string,
  title: string,
  order: number,
  trips: string | undefined,
): string {
  const topic = topicFromSlug(slug);
  const guidance = sheetGuidance(order, title);
  const tripTopics = trips ? splitTripsIntoProbes(trips) : [];
  const inScope = buildInScope(trips, topic);
  const outOfScope = buildOutOfScope(slug, topic);
  const assumptions = buildAssumptions(slug, topic);
  const clarifyingQuestions = buildClarifyingQuestions(slug, topic, trips);
  const isHard = order >= 75 || ["consensus", "ledger", "matching-engine", "collaborative", "temporal", "cdc"].some((k) => slug.includes(k));
  const targetLevel = isHard ? "staff" : "senior";

  const probes = [
    ...tripTopics.map((t, i) => ({
      question: buildProbeQuestion(t),
      answer: buildProbeAnswer(t, slug),
      level: (i >= 3 ? "staff" : "senior") as "senior" | "staff",
    })),
    {
      question: "What is the first thing that breaks as traffic grows 10×?",
      answer: buildProbeAnswer("scale bottleneck", slug),
      level: "senior" as const,
    },
    {
      question: "How do you roll out a schema or API change without downtime?",
      answer: `Expand → dual-write/dual-read → backfill → contract. For ${topic}: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.`,
      level: "staff" as const,
    },
    {
      question: "What would you monitor, and what page would you at 2am?",
      answer: `Golden signals tied to user impact for ${topic}: p99 latency on core API, 5xx rate, queue consumer lag, cache hit ratio, error budget burn. Page when: p99 > 2× SLO for 5min OR error rate > 0.5% OR lag > 120s. First action: rollback/canary halt before deep debugging. Runbook links from alert annotation.`,
      level: "staff" as const,
    },
  ];

  // Ensure minimum 4 probes even when tripsPeopleUp is missing or sparse
  while (probes.length < 4) {
    probes.push({
      question: "What would you do differently if you had 10× the budget? 1/10th?",
      answer: "10×: managed services, multi-region, dedicated ML/features, higher replication factor. 1/10th: monolith, single region, async where possible, accept eventual consistency on non-critical paths.",
      level: "staff",
    });
  }

  const finalProbes = probes.slice(0, 6);

  const guidanceBlock = guidance
    ? `  sheetGuidance: ${JSON.stringify(guidance, null, 4).replace(/\n/g, "\n  ")},`
    : "";

  const probesTs = finalProbes
    .map(
      (p) =>
        `    {\n      question: ${JSON.stringify(p.question)},\n      answer: ${JSON.stringify(p.answer)},\n      level: "${p.level}",\n    }`,
    )
    .join(",\n");

  const clarifyingTs = clarifyingQuestions
    .map((q) => `      { question: ${JSON.stringify(q.question)}, why: ${JSON.stringify(q.why)} },`)
    .join("\n");

  const inScopeTs = inScope.map((s) => `      ${JSON.stringify(s)},`).join("\n");
  const outOfScopeTs = outOfScope.map((s) => `      ${JSON.stringify(s)},`).join("\n");
  const assumptionsTs = assumptions.map((s) => `      ${JSON.stringify(s)},`).join("\n");

  return `import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: ${JSON.stringify(slug)},
  targetLevel: ${JSON.stringify(targetLevel)},
${guidanceBlock}
  preamble: {
    prompt: ${JSON.stringify(`Design ${title.replace(/^Design (a|an) /i, "").replace(/ \\(.*?\\)/, "")}.`)},
    clarifyingQuestions: [
${clarifyingTs}
    ],
    inScope: [
${inScopeTs}
    ],
    outOfScope: [
${outOfScopeTs}
    ],
    assumptions: [
${assumptionsTs}
    ],
  },
  probes: [
${probesTs}
  ],
  evolution: [
    {
      phase: "Phase 1: MVP (0 to 100K users)",
      description: "Monolith or minimal services proving core ${topic} flows. Optimize for shipping speed and correctness over scale.",
      components: ["Single region", "Primary DB + Redis cache", "Synchronous core path", "Basic monitoring"],
      trigger: "p99 latency exceeds SLO or DB CPU sustained above 70%",
    },
    {
      phase: "Phase 2: Growth (100K to 10M users)",
      description: "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      components: ["Read replicas or CQRS", "Message queue for async work", "CDN / edge caching", "Service-level SLOs"],
      trigger: "Hot keys, fan-out bottlenecks, or ops toil from manual scaling",
    },
    {
      phase: "Phase 3: Scale (10M+ users)",
      description: "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      components: ["Database sharding / partitioning", "Multi-region replication", "Auto-scaling + chaos testing", "Dedicated platform/SRE ownership"],
      trigger: "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable",
    },
  ],
  operational: {
    slos: [
      { metric: "Core user-facing availability", target: "99.95%", rationale: "Budget for planned maintenance + unplanned failures without user-visible outage." },
      { metric: "p99 latency (critical path)", target: "Problem-specific — state target early and tie to capacity math", rationale: "Interview credibility comes from connecting SLO to architecture choices." },
      { metric: "Error rate (5xx)", target: "< 0.1%", rationale: "Distinguishes transient blips from systemic failure requiring rollback." },
      { metric: "Data durability", target: "99.999999999% (11 nines) for committed writes", rationale: "Define which operations require fsync/quorum vs async replication." },
    ],
    incidents: [
      {
        scenario: "Primary database unavailable",
        detection: "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        mitigation: "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists",
      },
      {
        scenario: "Traffic spike (10× normal)",
        detection: "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        mitigation: "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations",
      },
      {
        scenario: "Bad deploy causing elevated errors",
        detection: "Canary metric regression, error budget burn, deployment correlation",
        mitigation: "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility",
      },
    ],
    costDrivers: [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off",
    ],
    multiRegion: "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly.",
  },
};
`;
}

function main() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const tripsMap = loadTripsPeopleUp();
  const dirs = fs
    .readdirSync(PROBLEMS_DIR)
    .filter((d) => fs.statSync(path.join(PROBLEMS_DIR, d)).isDirectory())
    .sort((a, b) => parseInt(a) - parseInt(b));

  const slugs: string[] = [];

  for (const dir of dirs) {
    const contentPath = path.join(PROBLEMS_DIR, dir, "content.tsx");
    const content = fs.readFileSync(contentPath, "utf8");
    const slug = parseSlug(content) || dir;
    const title = parseTitle(content);
    const order = parseOrder(content);
    const trips = tripsMap[slug];

    const outPath = path.join(OUTPUT_DIR, `${slug}.ts`);
    fs.writeFileSync(outPath, buildSeniorDepth(slug, title, order, trips));
    slugs.push(slug);
  }

  const registryBody = slugs
    .map((slug) => `import { seniorDepth as d_${slug.replace(/-/g, "_")} } from "./generated/${slug}";`)
    .join("\n");

  const registryEntries = slugs
    .map((slug) => `  "${slug}": d_${slug.replace(/-/g, "_")},`)
    .join("\n");

  const OVERRIDES_DIR = path.join(ROOT, "content/system-design/senior-depth/overrides");
  const overrideFiles = fs.existsSync(OVERRIDES_DIR)
    ? fs.readdirSync(OVERRIDES_DIR).filter((f) => f.endsWith(".ts")).sort()
    : [];

  const overrideImports = overrideFiles
    .map((f) => {
      const slug = f.replace(/\.ts$/, "");
      const varName = `o_${slug.replace(/-/g, "_")}`;
      return `import { seniorDepth as ${varName} } from "./overrides/${slug}";`;
    })
    .join("\n");

  const overrideEntries = overrideFiles
    .map((f) => {
      const slug = f.replace(/\.ts$/, "");
      const varName = `o_${slug.replace(/-/g, "_")}`;
      return `  "${slug}": ${varName},`;
    })
    .join("\n");

  const overrideBlock =
    overrideFiles.length > 0
      ? `
/** Hand-crafted senior/staff depth overrides (take precedence over generated) */
const OVERRIDES: Record<string, SeniorDepth> = {
${overrideEntries}
};

const MERGED: Record<string, SeniorDepth> = { ...SENIOR_DEPTH, ...OVERRIDES };`
      : `
const MERGED: Record<string, SeniorDepth> = SENIOR_DEPTH;`;

  const getFunctions = `
export function getSeniorDepth(slug: string): SeniorDepth | undefined {
  return MERGED[slug];
}

export function getAllSeniorDepthSlugs(): string[] {
  return Object.keys(MERGED);
}`;

  fs.writeFileSync(
    path.join(ROOT, "content/system-design/senior-depth/registry.ts"),
    `import type { SeniorDepth } from "./types";
${overrideImports}
${registryBody}

const SENIOR_DEPTH: Record<string, SeniorDepth> = {
${registryEntries}
};
${overrideBlock}
${getFunctions}
`,
  );

  console.log(`Generated senior depth for ${slugs.length} problems → ${OUTPUT_DIR}`);
  console.log("Note: Hand-crafted overrides in senior-depth/overrides/ take precedence in registry.ts");

  auditGeneratedProbeUniqueness();
}

function auditGeneratedProbeUniqueness() {
  let weak = 0;
  for (const file of fs.readdirSync(OUTPUT_DIR).filter((f) => f.endsWith(".ts"))) {
    const src = fs.readFileSync(path.join(OUTPUT_DIR, file), "utf8");
    const block = src.match(/probes: \[([\s\S]*?)\],\s*evolution:/)?.[1] ?? "";
    const answers = [...block.matchAll(/answer: "((?:\\.|[^"\\])*)"/g)].map((m) =>
      JSON.parse(`"${m[1]}"`),
    );
    const tripProbeCount = Math.min(5, answers.length);
    const tripAnswers = answers.slice(0, tripProbeCount);
    if (tripAnswers.length >= 3 && probeAnswerBodies(tripAnswers) < Math.min(3, tripAnswers.length)) {
      weak++;
      console.warn(`  ⚠ ${file}: only ${probeAnswerBodies(tripAnswers)} unique trip probe bodies`);
    }
  }
  if (weak === 0) {
    console.log("Probe uniqueness check: all generated files pass trip-probe diversity.");
  } else {
    console.warn(`Probe uniqueness check: ${weak} file(s) still have duplicate trip probe bodies.`);
  }
}

main();
