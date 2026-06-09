/**
 * Generates static internal link data for client-safe auto-linking.
 * Run: npx tsx scripts/generate-internal-links.ts
 */
import fs from "fs";
import path from "path";

const ROOT = process.cwd();
const OUT = path.join(ROOT, "lib/internal-links/data.generated.ts");

// Import after path setup — loads full content registry once at generation time
async function main() {
  const { getAllSlugs, getContent } = await import("../content/registry");
  const { getAllConcepts } = await import("../content/system-design/core-concepts/registry");
  const { getAllProblems: getAllMachineCodingProblems } = await import(
    "../content/machine-coding/problems/registry"
  );
  const { getAllPatterns: getAllDesignPatterns } = await import(
    "../content/machine-coding/design-patterns/registry"
  );
  const { problemsMetadata } = await import("../content/machine-coding/problems/metadata");

  type Entry = {
    text: string;
    href: string;
    slug?: string;
    wordBoundary: boolean;
    priority: number;
  };

  const EXTRA_ALIASES: Record<string, string[]> = {
    "01-url-shortener": ["URL Shortener", "TinyURL", "Bit.ly"],
    "02-api-rate-limiter": ["API Rate Limiter", "rate limiter"],
    "06-news-feed-system": ["News Feed", "News Feed System", "News Feed design", "news feed"],
    "07-real-time-chat": ["Real-Time Chat", "WhatsApp", "Slack chat"],
    "08-twitter-timeline": ["Twitter timeline", "Twitter Timeline", "Tweet Service", "Twitter"],
    "11-typeahead-autocomplete": ["Typeahead", "Autocomplete", "typeahead"],
    "12-search-engine": ["Search Engine", "Google Search"],
    "13-web-crawler": ["Web Crawler", "Googlebot", "web crawler"],
    "16-distributed-stream-processing": ["Stream Processing", "Apache Flink", "Flink"],
    "17-cdn": ["CDN", "Content Delivery Network"],
    "19-ride-hailing-uber": ["Ride-Hailing", "Uber", "ride-hailing"],
    "24-payment-gateway": ["Payment Gateway", "payment gateway"],
    "27-distributed-cache": ["Distributed Cache", "Redis cache"],
    "30-load-balancer": ["Load Balancer", "load balancer"],
    "31-distributed-worker-queue": [
      "Distributed Worker Queue",
      "Worker Queue",
      "worker queue",
      "RabbitMQ / SQS",
      "Worker Queue (31_1)",
      "31_1",
    ],
    "32-distributed-message-broker": [
      "Distributed Message Broker",
      "Message Broker",
      "message broker",
      "Event Log (Kafka)",
      "Kafka-style",
    ],
    "33-distributed-tracing": ["Distributed Tracing", "Jaeger", "Zipkin"],
    "57-eta-calculation-service": ["ETA Calculation", "ETA service"],
    "73-surge-pricing-system": ["Surge Pricing", "surge pricing"],
    "84-distributed-consensus-raft-paxos": ["Raft", "Paxos", "distributed consensus"],
    "85-circuit-breaker": ["Circuit Breaker", "circuit breaker"],
    "102-cdc-pipeline": ["CDC pipeline", "Change Data Capture"],
    "103-workflow-orchestration-temporal": ["Temporal", "workflow orchestration"],
  };

  const SHEET_LINKS: Entry[] = [
    { text: "Arch All", href: "/system-design/sheets/archAll", wordBoundary: true, priority: 10 },
    { text: "archAll", href: "/system-design/sheets/archAll", wordBoundary: false, priority: 10 },
    { text: "Arch 75", href: "/system-design/sheets/arch75", wordBoundary: true, priority: 10 },
    { text: "arch75", href: "/system-design/sheets/arch75", wordBoundary: false, priority: 10 },
    { text: "Arch 100", href: "/system-design/sheets/arch75", wordBoundary: true, priority: 9 },
    { text: "arch100", href: "/system-design/sheets/arch75", wordBoundary: false, priority: 9 },
    { text: "Arch 50", href: "/system-design/sheets/arch50", wordBoundary: true, priority: 10 },
    { text: "arch50", href: "/system-design/sheets/arch50", wordBoundary: false, priority: 10 },
    { text: "Arch 70", href: "/system-design/sheets/arch50", wordBoundary: true, priority: 9 },
    { text: "arch70", href: "/system-design/sheets/arch50", wordBoundary: false, priority: 9 },
    { text: "Arch 25", href: "/system-design/sheets/arch25", wordBoundary: true, priority: 10 },
    { text: "arch25", href: "/system-design/sheets/arch25", wordBoundary: false, priority: 10 },
    { text: "Arch 30", href: "/system-design/sheets/arch25", wordBoundary: true, priority: 9 },
    { text: "arch30", href: "/system-design/sheets/arch25", wordBoundary: false, priority: 9 },
    { text: "Maco All", href: "/machine-coding/sheets/macoAll", wordBoundary: true, priority: 10 },
    { text: "macoAll", href: "/machine-coding/sheets/macoAll", wordBoundary: false, priority: 10 },
    { text: "Maco 60", href: "/machine-coding/sheets/maco60", wordBoundary: true, priority: 10 },
    { text: "maco60", href: "/machine-coding/sheets/maco60", wordBoundary: false, priority: 10 },
    { text: "Maco 30", href: "/machine-coding/sheets/maco30", wordBoundary: true, priority: 10 },
    { text: "maco30", href: "/machine-coding/sheets/maco30", wordBoundary: false, priority: 10 },
  ];

  const PAGE_LINKS: Entry[] = [
    { text: "Core Concepts", href: "/system-design/core-concepts", wordBoundary: true, priority: 8 },
    { text: "HLD Problems", href: "/system-design/sheets/archAll", wordBoundary: true, priority: 7 },
    { text: "Machine Coding", href: "/machine-coding", wordBoundary: true, priority: 7 },
  ];

  function extractBaseVariants(title: string): Set<string> {
    const variants = new Set<string>();
    variants.add(title.trim());
    
    // Remove prefixes
    const noDesign = title.replace(/^(Design|Build)\s+(an?|the)?\s*/i, "").trim();
    variants.add(noDesign);
    
    // Extract base name before parentheses
    const baseMatch = noDesign.match(/^(.*?)\s*(?:\(|$)/);
    if (baseMatch) {
      variants.add(baseMatch[1].trim());
    }

    // Extract items inside parentheses
    const parenMatch = title.match(/\(([^)]+)\)/);
    if (parenMatch) {
      const innerText = parenMatch[1].replace(/^like\s+/i, "").trim(); 
      const items = innerText.split(/\s*[\/,]\s*/); 
      for (const item of items) {
        variants.add(item.trim());
      }
    }

    return variants;
  }

  function expandAliases(baseAliases: Iterable<string>, type: "hld" | "lld" | "concept"): Set<string> {
    const expanded = new Set<string>();
    for (let alias of baseAliases) {
      alias = alias.trim();
      if (alias.length < 3) continue;
      
      expanded.add(alias);
      
      const lower = alias.toLowerCase();
      if (type === "hld") {
        if (!lower.includes("system design") && !lower.includes("architecture")) {
          expanded.add(`${alias} System Design`);
          expanded.add(`${alias} Architecture`);
          if (!lower.startsWith("design ")) expanded.add(`Design ${alias}`);
        }
      } else if (type === "lld") {
        if (!lower.includes("machine coding") && !lower.includes("lld") && !lower.includes("low level design")) {
          expanded.add(`${alias} Machine Coding`);
          expanded.add(`${alias} LLD`);
          expanded.add(`${alias} Low Level Design`);
          if (!lower.startsWith("design ")) expanded.add(`Design ${alias}`);
        }
      }
    }
    return expanded;
  }

  function slugToTitle(slug: string): string {
    return slug
      .replace(/^\d+-/, "")
      .split("-")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
  }

  // Shared links (sheets, top-level pages, core concepts) are valid on every page.
  const conceptEntries: Entry[] = [];
  for (const concept of getAllConcepts()) {
    const href = `/system-design/core-concepts/${concept.slug}`;
    const baseAliases = new Set<string>([...extractBaseVariants(concept.title), slugToTitle(concept.slug)]);
    const aliases = expandAliases(baseAliases, "concept");
    for (const text of aliases) {
      conceptEntries.push({ text, href, slug: concept.slug, wordBoundary: true, priority: 4 + Math.min(text.length, 40) });
    }
  }

  const sharedEntries: Entry[] = [...SHEET_LINKS, ...PAGE_LINKS, ...conceptEntries];

  // ─── System-design entries (used on HLD problem / concept pages) ────────────
  const entries: Entry[] = [...sharedEntries];

  for (const slug of getAllSlugs()) {
    const content = getContent(slug);
    if (!content) continue;
    const href = `/system-design/problems/${slug}`;
    const baseAliases = new Set<string>([
      ...extractBaseVariants(content.title),
      slugToTitle(slug),
      ...(EXTRA_ALIASES[slug] ?? []),
    ]);
    const aliases = expandAliases(baseAliases, "hld");
    for (const text of aliases) {
      entries.push({ text, href, slug, wordBoundary: true, priority: 5 + Math.min(text.length, 40) });
    }
    entries.push({ text: `#${content.order}`, href, slug, wordBoundary: false, priority: 20 });
  }

  // ─── Machine-coding entries (used on machine-coding problem / pattern pages) ─
  // `#N` references in machine-coding & design-pattern content point to the
  // machine-coding problem whose slug is prefixed with N (e.g. `#7` →
  // `07-vending-machine`), NOT the system-design problem with order N.
  const mcEntries: Entry[] = [...sharedEntries];

  for (const problem of getAllMachineCodingProblems()) {
    const slug = problem.slug;
    const href = `/machine-coding/problems/${slug}`;
    const meta = problemsMetadata[slug];
    const title = meta?.title ?? (typeof problem.title === "string" ? problem.title : "");
    const baseAliases = new Set<string>([
      ...(title ? extractBaseVariants(title) : []),
      slugToTitle(slug),
    ]);
    const aliases = expandAliases(baseAliases, "lld");
    for (const text of aliases) {
      mcEntries.push({ text, href, slug, wordBoundary: true, priority: 5 + Math.min(text.length, 40) });
    }
    const prefix = /^(\d+)-/.exec(slug);
    if (prefix) {
      mcEntries.push({ text: `#${parseInt(prefix[1], 10)}`, href, slug, wordBoundary: false, priority: 20 });
    }
  }

  for (const pattern of getAllDesignPatterns()) {
    const href = `/machine-coding/design-patterns/${pattern.slug}`;
    // Only the full title (e.g. "State Pattern") — bare words like "State" or
    // "Command" are common English and would produce false-positive links.
    if (pattern.title && pattern.title.length >= 4) {
      mcEntries.push({
        text: pattern.title,
        href,
        slug: pattern.slug,
        wordBoundary: true,
        priority: 5 + Math.min(pattern.title.length, 40),
      });
    }
  }

  const sortEntries = (list: Entry[]) =>
    list.sort((a, b) => b.text.length - a.text.length || b.priority - a.priority);
  sortEntries(entries);
  sortEntries(mcEntries);

  const body = `/** AUTO-GENERATED — run: npx tsx scripts/generate-internal-links.ts */
// @ts-nocheck
export type InternalLinkEntry = {
  text: string;
  href: string;
  slug?: string;
  wordBoundary: boolean;
  priority: number;
};

export const INTERNAL_LINK_ENTRIES: InternalLinkEntry[] = ${JSON.stringify(entries, null, 2)};

export const MACHINE_CODING_LINK_ENTRIES: InternalLinkEntry[] = ${JSON.stringify(mcEntries, null, 2)};
`;

  fs.writeFileSync(OUT, body, "utf8");
  console.log(
    `Generated ${entries.length} system-design + ${mcEntries.length} machine-coding internal link entries → lib/internal-links/data.generated.ts`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
