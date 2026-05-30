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
    { text: "Arch All", href: "/sheets/archAll", wordBoundary: true, priority: 10 },
    { text: "archAll", href: "/sheets/archAll", wordBoundary: false, priority: 10 },
    { text: "Arch 75", href: "/sheets/arch75", wordBoundary: true, priority: 10 },
    { text: "arch75", href: "/sheets/arch75", wordBoundary: false, priority: 10 },
    { text: "Arch 100", href: "/sheets/arch75", wordBoundary: true, priority: 9 },
    { text: "arch100", href: "/sheets/arch75", wordBoundary: false, priority: 9 },
    { text: "Arch 50", href: "/sheets/arch50", wordBoundary: true, priority: 10 },
    { text: "arch50", href: "/sheets/arch50", wordBoundary: false, priority: 10 },
    { text: "Arch 70", href: "/sheets/arch50", wordBoundary: true, priority: 9 },
    { text: "arch70", href: "/sheets/arch50", wordBoundary: false, priority: 9 },
    { text: "Arch 25", href: "/sheets/arch25", wordBoundary: true, priority: 10 },
    { text: "arch25", href: "/sheets/arch25", wordBoundary: false, priority: 10 },
    { text: "Arch 30", href: "/sheets/arch25", wordBoundary: true, priority: 9 },
    { text: "arch30", href: "/sheets/arch25", wordBoundary: false, priority: 9 },
    { text: "Maco All", href: "/machine-coding/sheets/macoAll", wordBoundary: true, priority: 10 },
    { text: "macoAll", href: "/machine-coding/sheets/macoAll", wordBoundary: false, priority: 10 },
    { text: "Maco 60", href: "/machine-coding/sheets/maco60", wordBoundary: true, priority: 10 },
    { text: "maco60", href: "/machine-coding/sheets/maco60", wordBoundary: false, priority: 10 },
    { text: "Maco 30", href: "/machine-coding/sheets/maco30", wordBoundary: true, priority: 10 },
    { text: "maco30", href: "/machine-coding/sheets/maco30", wordBoundary: false, priority: 10 },
  ];

  const PAGE_LINKS: Entry[] = [
    { text: "Core Concepts", href: "/core-concepts", wordBoundary: true, priority: 8 },
    { text: "HLD Problems", href: "/problems", wordBoundary: true, priority: 7 },
    { text: "Machine Coding", href: "/machine-coding", wordBoundary: true, priority: 7 },
  ];

  function titleVariants(title: string): string[] {
    const variants = new Set<string>();
    variants.add(title.trim());
    const noDesign = title.replace(/^(Design|Build)\s+(an?|the)\s+/i, "").trim();
    variants.add(noDesign);
    const beforeParen = noDesign.replace(/\s*\([^)]*\)\s*$/, "").trim();
    if (beforeParen.length >= 3) variants.add(beforeParen);
    return [...variants].filter((v) => v.length >= 3);
  }

  function slugToTitle(slug: string): string {
    return slug
      .replace(/^\d+-/, "")
      .split("-")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
  }

  const entries: Entry[] = [...SHEET_LINKS, ...PAGE_LINKS];

  for (const slug of getAllSlugs()) {
    const content = getContent(slug);
    if (!content) continue;
    const href = `/problems/${slug}`;
    const aliases = new Set<string>([
      ...titleVariants(content.title),
      slugToTitle(slug),
      ...(EXTRA_ALIASES[slug] ?? []),
    ]);
    for (const text of aliases) {
      entries.push({ text, href, slug, wordBoundary: true, priority: 5 + Math.min(text.length, 40) });
    }
    entries.push({ text: `#${content.order}`, href, slug, wordBoundary: false, priority: 20 });
  }

  for (const concept of getAllConcepts()) {
    const href = `/core-concepts/${concept.slug}`;
    const aliases = new Set<string>([concept.title, ...titleVariants(concept.title), slugToTitle(concept.slug)]);
    for (const text of aliases) {
      entries.push({ text, href, slug: concept.slug, wordBoundary: true, priority: 4 + Math.min(text.length, 40) });
    }
  }

  entries.sort((a, b) => b.text.length - a.text.length || b.priority - a.priority);

  const body = `/** AUTO-GENERATED — run: npx tsx scripts/generate-internal-links.ts */
export type InternalLinkEntry = {
  text: string;
  href: string;
  slug?: string;
  wordBoundary: boolean;
  priority: number;
};

export const INTERNAL_LINK_ENTRIES: InternalLinkEntry[] = ${JSON.stringify(entries, null, 2)};
`;

  fs.writeFileSync(OUT, body, "utf8");
  console.log(`Generated ${entries.length} internal link entries → lib/internal-links/data.generated.ts`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
