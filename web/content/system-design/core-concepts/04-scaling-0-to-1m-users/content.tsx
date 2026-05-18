import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2 } from "./ascii";

export const title = "Scaling from 0 to 1M Users";
export const summary = "This question tests whether you sequence complexity, not whether you memorize architecture. The strongest answer shows you would deliberately start simple an...";

const tableData_0 = [
  {
    "change": "App + DB on separate machines",
    "why": "Competing for CPU/RAM on one box now matters"
  },
  {
    "change": "Add read replicas",
    "why": "Read-heavy workloads offload primary"
  },
  {
    "change": "Stateless app tier with LB",
    "why": "Horizontal scale for application compute"
  },
  {
    "change": "Application-level caching (Redis/Memcached)",
    "why": "Hot queries (sessions, config, popular content) bypass DB"
  },
  {
    "change": "CDN for static assets",
    "why": "Offload image/CSS/JS serving; reduce origin bandwidth"
  },
  {
    "change": "Async workers (basic queue)",
    "why": "Move email, thumbnail generation, notifications off the hot path"
  }
];

const tableData_1 = [
  {
    "change": "DB sharding/partitioning",
    "why": "Single primary write throughput saturated; reads can no longer be cached"
  },
  {
    "change": "Service decomposition",
    "why": "Teams grow; monolith deployment becomes bottleneck; independent scaling needed"
  },
  {
    "change": "Event-driven pipelines",
    "why": "Async boundaries for non-critical workflows (analytics, recommendation updates, search indexing)"
  },
  {
    "change": "Robust observability",
    "why": "Debugging distributed failures requires traces, structured logs, centralized metrics"
  },
  {
    "change": "Rate limiting + circuit breakers",
    "why": "Protect downstream services from cascading failure"
  },
  {
    "change": "Feature flags + canary deploys",
    "why": "Safe rollout in a distributed system"
  }
];

const tableData_2 = [
  {
    "change": "Multi-region deployment",
    "why": "Latency, regulatory compliance, disaster recovery"
  },
  {
    "change": "Geo-routed DNS or Anycast",
    "why": "Route users to nearest healthy region"
  },
  {
    "change": "Cross-region replication",
    "why": "Async replication with conflict resolution strategy"
  },
  {
    "change": "Per-region data sovereignty",
    "why": "GDPR, data localization laws"
  },
  {
    "change": "Cost governance",
    "why": "Capacity planning, spot instance usage, reserved capacity commitment"
  }
];

const tableData_3 = [
  {
    "users": "1K–10K",
    "most_common_bottleneck": "Single server CPU/RAM",
    "fix": "Separate app + DB"
  },
  {
    "users": "10K–100K",
    "most_common_bottleneck": "DB reads",
    "fix": "Read replicas + cache"
  },
  {
    "users": "100K–1M",
    "most_common_bottleneck": "DB writes",
    "fix": "Sharding"
  },
  {
    "users": "1M–10M",
    "most_common_bottleneck": "Cross-service latency",
    "fix": "Async boundaries, CQRS, regional routing"
  },
  {
    "users": "10M+",
    "most_common_bottleneck": "Hot partitions, regional consistency",
    "fix": "Hot key isolation, geo-partitioning, eventual consistency"
  }
];

const tableData_4 = [
  {
    "trap": "Microservices at day one",
    "why_it_kills_you": "Shows you've never operated a small system",
    "how_to_avoid": "Start with monolith; decompose only when team/scale demands it"
  },
  {
    "trap": "Scaling before measuring",
    "why_it_kills_you": "Architecture not driven by data",
    "how_to_avoid": "Mention specific metric thresholds for each transition"
  },
  {
    "trap": "Ignoring the migration",
    "why_it_kills_you": "\"Just shard it\" without discussing how",
    "how_to_avoid": "Discuss dual-write, shadow read, gradual cutover"
  },
  {
    "trap": "No rollback strategy",
    "why_it_kills_you": "Migrations fail; what then?",
    "how_to_avoid": "Mention canary, feature flag, traffic mirroring before full cutover"
  },
  {
    "trap": "Forgetting cost",
    "why_it_kills_you": "Architecture costs real money",
    "how_to_avoid": "Mention that simplicity is cheaper at low scale"
  }
];

export const content: ConceptContent = {
  slug: "04-scaling-0-to-1m-users",
  title,
  summary,
  order: 4,
  sections: [
    {
      type: "section-1",
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>This question tests whether you sequence complexity, not whether you memorize architecture. The strongest answer shows you would deliberately start simple and only add infrastructure when the previous stage's bottleneck is actually measured — not predicted. A candidate who jumps to "microservices + Kafka + Redis Cluster + 20 Cassandra nodes" for 1,000 users loses credibility instantly. A candidate who says "single server with Postgres and a backup script; we migrate to read replicas at 10K users when we measure DB read saturation &gt; 70%" wins.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p><strong>Architecture</strong>: Single server running app + DB on same machine.</p>
          <p><strong>What you have</strong>:</p>
          <ul>
  <li>Monolithic application</li>
  <li>SQL database (Postgres/MySQL)</li>
  <li>Cron jobs for background work</li>
  <li>Basic monitoring (CPU, memory, disk, DB connections)</li>
</ul>
          <p><strong>What you deliberately do NOT have</strong>:</p>
          <ul>
  <li>No load balancer (single server)</li>
  <li>No caching layer (DB buffer pool is enough)</li>
  <li>No message queue (sync processing for everything)</li>
  <li>No read replicas (single writer, single reader)</li>
</ul>
          <p><strong>When to leave this stage</strong>: When the DB hits 60–70% sustained CPU or connection pool exhaustion. Measure — don't guess.</p>
          <h3>Stage 2: 10K to 100K Users (Separation of Concerns)</h3>
          <p><strong>What changes</strong>:</p>
          <ContentTable headers={["Change","Why"]} rows={tableData_0} />
          <p><strong>What you deliberately do NOT do</strong>:</p>
          <ul>
  <li>No sharding (single DB primary can handle this scale with good indexing)</li>
  <li>No microservices (monolith with background workers is operationally simpler)</li>
  <li>No multi-region (latency not yet critical; operational cost too high)</li>
</ul>
          <p><strong>The architecture at this stage</strong>:</p>
          <AsciiDiagram diagram={diagram1} />
          <h3>Stage 3: 100K to 1M Users (Specialization)</h3>
          <p><strong>What changes</strong>:</p>
          <ContentTable headers={["Change","Why"]} rows={tableData_1} />
          <p><strong>The architecture at this stage</strong>:</p>
          <AsciiDiagram diagram={diagram2} />
          <h3>Stage 4: Beyond 1M (Multi-Region)</h3>
          <p><strong>What changes</strong>:</p>
          <ContentTable headers={["Change","Why"]} rows={tableData_2} />
          <h3>How to Present This in production environments</h3>
          <p>Don't list all four stages. Instead:</p>
          <ol>
  <li>Ask: "What scale are we designing for today?"</li>
  <li>Present the architecture for the target scale.</li>
  <li>Then say: "If we started smaller, I'd begin with [Stage 1]. The trigger to move to the current architecture would be [specific metric threshold]. Here's the migration path..."</li>
</ol>
          <p>This shows you can architect both the destination AND the journey.</p>
          <h3>Key Cross-Cutting Patterns</h3>
          <h3>What Breaks First at Each Scale?</h3>
          <ContentTable headers={["Users","Most common bottleneck","Fix"]} rows={tableData_3} />
          <h3>The "Don't Jump" Rule</h3>
          <p>Never implement a Stage 4 solution for a Stage 1 problem. Every piece of infrastructure you add:</p>
          <ul>
  <li>Costs money</li>
  <li>Adds operational complexity</li>
  <li>Adds failure modes</li>
  <li>Requires monitoring and on-call knowledge</li>
</ul>
          <p>The correct answer is always: "We'd start simple, measure the bottleneck, then add only what solves the measured problem."</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_4} />
        </div>
      ),
    },
    {
      type: "section-4",
      title: "3. Practical Real-World Implementations",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Every product-system problem includes a scaling discussion. The ones where scaling path is THE core discussion:</p>
          <ul>
  <li><strong>URL Shortener</strong> (Problem 1): Cache scaling, DB partitioning as traffic grows</li>
  <li><strong>News Feed</strong> (Problem 6): Read-heavy at all scales; different bottlenecks at 1K vs 1M vs 100M DAU</li>
  <li><strong>Chat</strong> (Problem 7): Connection count scaling is the primary constraint</li>
  <li><strong>Ecommerce</strong> (Problem 23): Flash-sale spikes vs steady-state traffic</li>
  <li><strong>Scaling 0 to 1M Users</strong>: Not a separate problem — this is the mental framework applied to every problem</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Takeaways & Core Concepts Summary",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <ul>
  <li>Stage 1 (0–10K): single box, measure, don't overbuild</li>
  <li>Stage 2 (10K–100K): separate app+DB, read replicas, cache, CDN, async workers</li>
  <li>Stage 3 (100K–1M): sharding, service decomposition, events, observability</li>
  <li>Stage 4 (1M+): multi-region, geo-routing, data sovereignty, cost governance</li>
  <li>Always give a metric trigger for each transition ("when DB CPU &gt; 70% sustained...")</li>
  <li>Always mention the migration path with safety (dual-write, shadow, canary rollback)</li>
  <li>The "don't jump" rule: complexity matches measured need, not predicted need</li>
</ul>
        </div>
      ),
    },
  ],
};
