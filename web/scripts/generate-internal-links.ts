/**
 * Generates static internal link data for client-safe auto-linking.
 * Run: npx tsx scripts/generate-internal-links.ts
 */
import fs from "fs";
import path from "path";

const ROOT = process.cwd();
const OUT = path.join(ROOT, "lib/internal-links/data.generated.ts");

import { extractBaseVariants, expandAliases } from "../lib/seo";

async function main() {
  const { getAllSlugs, getContent } = await import("../content/registry");
  const { getAllConcepts } = await import("../content/system-design/core-concepts/registry");
  // Short page titles that are also everyday words would turn every mention into a link.
  const GENERIC_TITLES = new Set([
    "API Design", "Backpressure", "Caching", "CDN", "Estimation", "Idempotency", "Indexing", "Networking",
    "Observability", "Proxies", "RAID", "Replication", "Sharding",
  ]);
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
    "22-ecommerce-platform": ["E-Commerce Platform", "Ecommerce Platform"],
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
    "37-oncall-escalation-system": [
      "On-Call Escalation System",
      "On Call Escalation System",
      "On-Call Escalation",
      "On Call Escalation",
      "PagerDuty",
      "OpsGenie",
    ],
    "57-eta-calculation-service": ["ETA Calculation", "ETA service"],
    "73-surge-pricing-system": ["Surge Pricing", "surge pricing"],
    "84-distributed-consensus-raft-paxos": ["Raft", "Paxos", "distributed consensus"],
    "85-circuit-breaker": ["Circuit Breaker", "circuit breaker"],
    "102-cdc-pipeline": ["CDC pipeline", "Change Data Capture"],
    "103-workflow-orchestration-temporal": ["Temporal", "workflow orchestration"],
    "112-subscription-billing-system": [
      "Stripe-style Recurring Billing",
      "Stripe style Recurring Billing",
      "Subscription Billing",
    ],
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
    { text: "Machine Coding", href: "/machine-coding/sheets/maco30", wordBoundary: true, priority: 7 },
  ];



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
      if (GENERIC_TITLES.has(text)) continue;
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

  // An alias that points at several different pages (for example the bare "LLD" taken from
  // "Pastebin (LLD)") links readers to an arbitrary one, so keep it only for the page whose own
  // title is exactly that text and drop it everywhere else.
  const dropAmbiguous = (list: Entry[]): Entry[] => {
    const owners = new Map<string, Set<string>>();
    for (const e of list) {
      if (e.text.startsWith("#")) continue;
      const key = e.text.toLowerCase();
      if (!owners.has(key)) owners.set(key, new Set());
      owners.get(key)!.add(e.href);
    }
    return list.filter((e) => {
      if (e.text.startsWith("#")) return true;
      const hrefs = owners.get(e.text.toLowerCase())!;
      if (hrefs.size === 1) return true;
      return e.slug !== undefined && slugToTitle(e.slug).toLowerCase() === e.text.toLowerCase();
    });
  };

  const sortEntries = (list: Entry[]) =>
    list.sort((a, b) => b.text.length - a.text.length || b.priority - a.priority);
  const finalEntries = sortEntries(dropAmbiguous(entries));
  const finalMcEntries = sortEntries(dropAmbiguous(mcEntries));

  const body = `/** AUTO-GENERATED — run: npx tsx scripts/generate-internal-links.ts */
// @ts-nocheck
export type InternalLinkEntry = {
  text: string;
  href: string;
  slug?: string;
  wordBoundary: boolean;
  priority: number;
};

export const INTERNAL_LINK_ENTRIES: InternalLinkEntry[] = ${JSON.stringify(finalEntries, null, 2)};

export const MACHINE_CODING_LINK_ENTRIES: InternalLinkEntry[] = ${JSON.stringify(finalMcEntries, null, 2)};
`;

  fs.writeFileSync(OUT, body, "utf8");
  console.log(
    `Generated ${finalEntries.length} system-design + ${finalMcEntries.length} machine-coding internal link entries → lib/internal-links/data.generated.ts`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
