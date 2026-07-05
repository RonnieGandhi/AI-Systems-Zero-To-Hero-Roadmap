import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, flinkStreamingAscii } from "./ascii";

const capacityRows = [
  { metric: "DAU", calculation: "Given", value: "500M" },
  { metric: "Searches / day", calculation: "500M DAU × 10", value: "5B" },
  { metric: "Autocomplete requests / search", calculation: "Given", value: "6 (avg 6 keystrokes before selecting)" },
  { metric: "Autocomplete requests / day", calculation: "5B searches × 6", value: "30B" },
  { metric: "Autocomplete requests / sec (avg)", calculation: "30B ÷ 86400", value: "~350K" },
  { metric: "Autocomplete requests / sec (peak)", calculation: "350K × 5× peak factor", value: "~1.7M" },
  { metric: "Unique query terms", calculation: "Given", value: "100M" },
  { metric: "Avg query length", calculation: "Given", value: "20 characters" },
  { metric: "Trie storage (top-K pruned)", calculation: "Given — sharded across prefix shards", value: "~50 GB per shard tier (aggregate ~300 GB)" },
];

const ftRows = [
  { concern: "Trie server crash", solution: "Stateless; LB routes to healthy instances. New instance loads trie from S3" },
  { concern: "Trie build failure", solution: "Servers keep serving old trie; alert ops. Fallback: serve last known good trie" },
  { concern: "Stale suggestions", solution: "Acceptable: users get suggestions from 15-60 min ago" },
  { concern: "S3 unavailable", solution: "Trie blob cached locally on each server; survives S3 outage" },
  { concern: "Data pipeline lag", solution: "Trending topics appear with slight delay; fallback to existing trie data" },
];

const kafkaEventDesign = `Topic: search-events
  Partitions: 64
  Partition key: normalized_query (keeps per-query ordering for frequency aggregation)
  Retention: 7 days (raw logs for batch trie rebuild)
  Replication factor: 3, min.insync.replicas: 2

Producer: search-log collector (sampled 1-in-10 at API gateway)
  Event: { event_id, query, user_id_hash, timestamp, country, language, result_count }

Consumer groups:
  1. flink-aggregator  — sliding window (1h, slide 5min) → Aggregated Query DB
  2. trending-detector — velocity vs 24h baseline → Redis trending:queries ZSET
  3. trie-builder      — hourly batch job reads aggregates → rebuilds trie blob → S3

Serving path: Autocomplete Service loads trie from S3; merges trie top-10 ∪ trending overlay
DLQ: search-events-dlq after 3 retries; alert when Flink consumer lag > 30 min`;

const commonApiErrors = buildApiErrors(["search"], []);
export const content: ProblemContent = {
  slug: "11-typeahead-autocomplete",
      stars: 3,
  category: "search",
  difficulty: "easy",
  companies: ["Google","Microsoft","Amazon","Meta"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["10-indexing-and-query-optimization","26-bloom-filter","12-caching-patterns-and-invalidation","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "11-typeahead-autocomplete",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Latency is everything — p99 <50ms. Nail trie + top-K per prefix, how prefix sharding works, and why you can't just query Elasticsearch. Show capacity math for query QPS vs index update rate.",
    "arch50": "Add personalization (recent searches boost), fuzzy matching for typos, and multi-tenant isolation.",
    "arch75": "Staff: sampling-based frequency estimation at scale, index rebuild without downtime, and adversarial query patterns."
  },
  "preamble": {
    "prompt": "Design a typeahead/autocomplete system like Google Search suggestions or Amazon product search. As the user types, return the top 5-10 suggestions ranked by popularity within 50ms.",
    "clarifyingQuestions": [
      {
        "question": "What's the query volume and corpus size?",
        "why": "350K avg QPS with 100M terms is sharded trie-in-memory; 1B terms needs prefix sharding + blue-green rebuild."
      },
      {
        "question": "Static corpus or dynamic (updates from user queries)?",
        "why": "Dynamic requires streaming frequency updates — trie with mutable top-K is harder than rebuild-from-batch."
      },
      {
        "question": "Exact prefix match only, or fuzzy/typo tolerance?",
        "why": "Fuzzy adds edit-distance computation — usually a separate spell-check path, not the hot trie lookup."
      },
      {
        "question": "Personalized suggestions or global top-K?",
        "why": "Personalization adds user context to ranking — second lookup layer after prefix match."
      }
    ],
    "inScope": [
      "Prefix-based autocomplete with top-K results",
      "Trie or equivalent prefix index structure",
      "Frequency-based ranking with approximate updates",
      "Low-latency serving architecture (<50ms p99)",
      "Prefix sharding for horizontal scale"
    ],
    "outOfScope": [
      "Full web search results (only suggestions)",
      "Natural language understanding / intent detection",
      "Multi-language morphology (stemming per language)",
      "Frontend UI implementation"
    ],
    "assumptions": [
      "~350K autocomplete QPS avg, ~1.7M peak (30B requests/day at 6 keystrokes/search)",
      "Corpus: 100M unique terms/phrases, avg 20 chars",
      "Top-K = 10 suggestions per prefix",
      "Index updates: 1M new query events/day for frequency refresh"
    ]
  },
  "probes": [
    {
      "question": "Trie + top-K per node — how does it work and what's stored?",
      "answer": "Each trie node represents a character prefix. At each node, store top-10 (term, frequency) pairs — the highest-frequency completions from this prefix downward. Lookup 'appl' → traverse a→p→p→l → return node's top-10 list in O(prefix_length) = O(4). No DFS needed at query time. Storage cost: ~100M terms × avg depth 10 × 10 entries × 30 bytes ≈ 300 GB — too big for one machine. Mitigation: only store top-K at nodes where branch factor justifies it (prune nodes with <100 descendant terms). Precompute offline via batch job: sort all terms by frequency, insert into trie bottom-up, bubble top-K up at each node. Rebuild nightly; serve from immutable snapshot.",
      "level": "senior"
    },
    {
      "question": "How do you maintain top-K per prefix under streaming query updates?",
      "answer": "Exact per-query trie update is too slow at 1M updates/day on 100M terms. Use approximate streaming: (1) query log → Kafka → Flink aggregates term frequencies in 5-min windows; (2) delta file of (term, new_count) pairs; (3) merge into trie via periodic batch (hourly micro-rebuild of affected subtrees). For near-real-time: Count-Min Sketch per prefix bucket estimates frequency without touching trie — used for trending detection. Space-Saving algorithm maintains approximate top-K stream per prefix in Redis (compact, ~1KB per active prefix). Trade-off: suggestions lag reality by 1 hour — acceptable for autocomplete (not trending topics). Exact counts only needed for top-1000 global terms.",
      "level": "staff"
    },
    {
      "question": "Prefix sharding — how do you split the trie across machines?",
      "answer": "Shard by first 2-3 characters of prefix (256-4096 shards). 'ap' shard owns all prefixes starting with 'ap'. Each shard is a self-contained trie served by 2-3 replicas. Router: consistent hash on prefix → shard. 'apple' and 'application' live on same shard. Load imbalance: 's' and 't' shards are hot (more English words) — use 3-char sharding for high-frequency first chars or replicate hot shards 5×. Query path: client → API gateway → prefix router → shard lookup → return top-K. 350K QPS / 4096 shards ≈ 85 QPS/shard — still trivial per shard. Cross-shard only needed for fuzzy fallback (Levenshtein across shards) — avoid in hot path.",
      "level": "senior"
    },
    {
      "question": "Sampling at scale — how do you estimate term frequency without counting every query?",
      "answer": "Reservoir sampling on query stream: sample 1 in 100 queries into Kafka compacted topic. Flink aggregates sampled counts, multiply by 100 for estimate. Error bound: ±5% at 1M samples — sufficient for ranking top-10 where #1 term has 1000× frequency of #10. For tail terms (freq <10/day): don't index — autocomplete shouldn't suggest rare terms. Bloom filter on indexed terms rejects unknown prefixes before trie lookup (saves shard hop). HLL (HyperLogLog) for unique query count per prefix — cheap cardinality for deciding whether to materialize a prefix node. Production: Google uses aggregated search logs with differential privacy noise; same principle at smaller scale.",
      "level": "staff"
    },
    {
      "question": "User types 'amzn' — how do you handle abbreviations and aliases?",
      "answer": "Separate alias map (not trie-native): {'amzn': 'amazon', 'fb': 'facebook'} stored in Redis hash, checked before trie lookup. Populated manually + mined from query reformulation logs (user typed X, then selected Y → X is alias for Y). Alias lookup adds ~1ms. For product search: SKU and brand aliases indexed as separate trie entries pointing to same entity. Don't merge into trie structure — keep as pre-lookup normalization step. Synonym expansion ('laptop' → also search 'notebook') is a ranking boost, not prefix match change.",
      "level": "senior"
    },
    {
      "question": "Index rebuild without downtime — how?",
      "answer": "Blue-green index deployment: build new trie snapshot on offline cluster (Spark job: 2-3 hours for 100M terms). Validate top-100 prefixes match expected results. Atomic swap: update router config to point to new shard endpoints. Old shards drain for 5 min (in-flight queries complete), then decommission. During rebuild, serve from old index — staleness up to 24h for frequency updates is fine. Incremental: for hourly updates, only rebuild affected subtrees (prefix 'cov' changed → rebuild 'cov' shard's subtree, not full trie). Version tag on each shard; router sends query with version hint; mismatched versions still serve (degrade, don't fail).",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — MVP (single trie in memory)",
      "description": "Single server loads pre-built trie from batch job (nightly). Top-10 per node. Redis cache for hot prefixes ('a', 's', 't'). Serves 1K QPS.",
      "components": [
        "In-memory trie",
        "Nightly batch builder",
        "Redis hot-prefix cache"
      ],
      "trigger": "Memory exceeds 64 GB; or QPS exceeds 10K on single host"
    },
    {
      "phase": "Phase 2 — Sharded prefix index",
      "description": "4096 shards by 2-char prefix, 3 replicas each. Prefix router with consistent hashing. Kafka + Flink for streaming frequency updates. Hourly micro-rebuild of dirty subtrees.",
      "components": [
        "Sharded trie fleet",
        "Prefix router",
        "Kafka + Flink",
        "Blue-green deploy"
      ],
      "trigger": "Personalization required; or corpus grows to 1B terms"
    },
    {
      "phase": "Phase 3 — Personalized + fuzzy",
      "description": "Two-stage: global trie top-20 → personalized rerank using user's recent searches (Redis sorted set). Fuzzy fallback via separate edit-distance index (SymSpell, 1-edit neighbors precomputed). A/B test framework for ranking tweaks.",
      "components": [
        "Personalization layer",
        "SymSpell fuzzy index",
        "A/B testing",
        "User history store"
      ],
      "trigger": "Multi-tenant SaaS (each customer own corpus); or sub-10ms p99 SLA"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Autocomplete p99 latency",
        "target": "< 50ms",
        "rationale": "User types fast — lag feels broken"
      },
      {
        "metric": "Autocomplete p50 latency",
        "target": "< 10ms",
        "rationale": "Most queries hit hot-prefix cache"
      },
      {
        "metric": "Index freshness",
        "target": "< 1 hour",
        "rationale": "Frequency updates don't need real-time"
      },
      {
        "metric": "Availability",
        "target": "99.99%",
        "rationale": "Autocomplete is on every search page — outage is visible"
      }
    ],
    "incidents": [
      {
        "scenario": "Hot prefix shard ('co' for COVID-related surge) overloaded",
        "detection": "Shard 'co' p99 latency >200ms; CPU 95%; other shards normal",
        "mitigation": "Emergency replicate 'co' shard to 10× replicas; enable CDN edge cache for top-100 'co*' prefixes; rate-limit autocomplete to 50 req/sec per IP as circuit breaker"
      },
      {
        "scenario": "Bad batch index deploys offensive suggestions",
        "detection": "User reports + automated blocklist scan flags terms in top-K",
        "mitigation": "Instant rollback to previous index version (blue-green swap <30s); add terms to blocklist filter (post-trie lookup safety net); root cause: poisoned query log data in frequency aggregation"
      },
      {
        "scenario": "Flink aggregation lag causes stale trending suggestions",
        "detection": "Known trending term missing from autocomplete; Flink consumer lag >2 hours",
        "mitigation": "Bypass Flink — inject trending terms via manual override API (Redis sorted set with TTL); scale Flink workers; accept 2h stale global index while override covers gap"
      }
    ],
    "costDrivers": [
      "Trie shard fleet: 4096 shards × 3 replicas × 8 GB RAM ≈ 100 TB aggregate RAM (pruned trie)",
      "Kafka query log ingestion: 350K QPS × 50 bytes = 17.5 MB/sec — modest",
      "Batch rebuild compute: nightly Spark job, 500 executor-hours for 100M terms",
      "Personalization Redis: 300M users × 20 recent searches × 30 bytes ≈ 180 GB"
    ],
    "multiRegion": "Trie index is read-only and replicated globally — same snapshot deployed to all regions. Query logs aggregated to single region for frequency updates (avoids double-counting). User personalization data stays regional. Prefix router directs to nearest shard replica via geo-DNS. Index deploy is global coordinated — all regions swap within 5-min window."
  }
} as any,
  title: "Design Google Typeahead / Autocomplete",
  order: 11,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Ask your interviewer about prefix matching, ranking, and latency targets. Confirm whether personalization and fuzzy matching are in scope.</p>
          <ul>
          <li>As the user types, suggest top 5-10 matching search queries in real-time</li>
          <li>Suggestions ranked by popularity (search frequency)</li>
          <li>Support prefix matching (typing "sys" {'\u2192'} "system design", "system architecture")</li>
          <li>Update suggestions based on new/trending search data</li>
          <li>Handle multi-language queries</li>
          <li>Personalized suggestions (based on user's search history: optional)</li>
        </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Sub-50ms suggestions at scale are the bar. Your interviewer cares about index size, hot-prefix sharding, and whether personalization is in scope for this round.</p>
          <ul>
          <li><strong>Ultra-Low Latency</strong>: Suggestions must appear within 50-100 ms</li>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Scalability</strong>: Handle 100K+ autocomplete requests/sec</li>
          <li><strong>Freshness</strong>: New trending terms appear within minutes to hours</li>
          <li><strong>Consistency</strong>: Eventual consistency acceptable (slightly stale suggestions OK)</li>
          <li><strong>Fault Tolerant</strong>: System degrades gracefully (show slightly stale suggestions)</li>
        </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>Query volume and dictionary size tell you whether a trie fits in memory and how many shards you need.</p>
          <CapacityTable rows={capacityRows} />
          <section>
            <h3>Latency budget (p99 &lt; 50 ms)</h3>
            <ContentTable
              headers={["Stage", "Budget", "Notes"]}
              rows={[
                { stage: "API gateway + prefix router", budget: "5 ms", notes: "Auth, rate limit, consistent-hash to shard" },
                { stage: "Trie lookup + top-K return", budget: "15 ms", notes: "O(prefix length); precomputed top-10 at each node" },
                { stage: "Personalization overlay (optional)", budget: "10 ms", notes: "Redis recent-search boost; skip on timeout" },
                { stage: "Network + serialization", budget: "10 ms", notes: "Same-region only; cross-region adds 50+ ms" },
                { stage: "Headroom", budget: "10 ms", notes: "GC pauses, shard hot-spot retry" },
              ]}
            />
          </section>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: state the latency budget before picking Elasticsearch — sub-50ms forces an in-memory trie with precomputed top-K per node.</p>
          </div>
          <p>
            Walk two paths: the online read path (keystroke → prefix router → in-memory trie shard → top-10 by
            popularity) and the offline update path (search logs → Kafka → Flink aggregation → trie rebuild → S3 blob
            deploy). They are deliberately decoupled — slightly stale suggestions are acceptable; slow lookups are not.
          </p>
          <p>
            Each trie node caches its top-K completions so lookup is O(prefix length), not a subtree scan. Shards partition
            by prefix range to spread hot keys like <code>co</code> or <code>th</code>. A trending overlay in Redis covers
            the gap between hourly trie rebuilds and breaking-news velocity.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Index structure and ranking are the two decisions that matter most here. Start with the trie and top-K
            precomputation, then walk the offline pipeline that keeps popularity scores fresh without blocking reads.
          </p>
          <section>
            <h3>Trie Data Structure: The Core Algorithm</h3>
            <p><strong>Standard Trie</strong>:</p>
            <p>A trie node stores a character, a count of how many times the full path forms a top query, and child pointers. For the prefix "sy", the path traverses root {'\u2192'} s {'\u2192'} y and exposes completions like:</p>
            <ul>
              <li>"system": count 50,000</li>
              <li>"system design": count 20,000</li>
              <li>"system architecture": count 5,000</li>
            </ul>
            <p>Each node caches its top-3 completions so a prefix lookup is O(prefix length), not a subtree traversal. On write, the counts propagate upward and the cached top-3 lists are refreshed asynchronously.</p>
            <CodeBlock language="text" code={"Root\n\u2514\u2500\u2500 s\n    \u2514\u2500\u2500 y\n        \u2514\u2500\u2500 s\n            \u2514\u2500\u2500 t\n                \u2514\u2500\u2500 e\n                    \u2514\u2500\u2500 m (\u2605 \"system\" count=50000)\n                        \u2514\u2500\u2500 d \u2192 e \u2192 s \u2192 i \u2192 g \u2192 n (\u2605 \"system design\" count=20000)\n                        \u2514\u2500\u2500 a \u2192 r \u2192 c \u2192 h (\u2605 \"system architecture\" count=5000)"} />
            <p><strong>Optimization 1: Store Top-K results at each node</strong>: At each trie node, pre-compute and cache the top 10 most popular completions. When user types "sys" {'\u2192'} go to node 's' {'\u2192'} 'y' {'\u2192'} 's' {'\u2192'} return pre-cached top 10. Avoids traversing the entire subtree at query time {'\u2192'} O(prefix_length) lookup.</p>
            <CodeBlock language="text" code={"Node 'sys':\n  top_10: [\n    (\"system design\", 20000),\n    (\"system architecture\", 5000),\n    (\"system requirements\", 3000),\n    ...\n  ]"} />
            <p><strong>Optimization 2: Compressed Trie (Radix Tree / Patricia Trie)</strong>: Merge nodes with single children: s {'\u2192'} y {'\u2192'} s {'\u2192'} t {'\u2192'} e {'\u2192'} m becomes "system" as one node. Reduces memory by 50-70%.</p>
            <p><strong>Optimization 3: Trie Serialization</strong>: Serialize trie as a flat byte array for compact storage and fast loading. Use memory-mapped files for instant startup.</p>
          </section>
          <section>
            <p>We&apos;ll walk through Offline Data Pipeline next on the diagram.</p>
            <h3>Offline Data Pipeline</h3>
            <ul>
              <li><strong>Search Logs</strong>: Every search query logged with timestamp, user_id (anonymized), location</li>
              <li><strong>Kafka</strong>: Buffers search events</li>
              <li><strong>Flink/Spark Aggregation</strong>: Count query frequency in sliding windows (hourly, daily, weekly). Apply decay function: score = {'\u03a3'} (count_i {'\u00d7'} decay^(age_in_hours)). Recent queries weigh more than old ones. Filter: Remove queries with {'<'} 5 occurrences (noise), profanity, PII. Output: <code>query_string {'\u2192'} popularity_score</code> to Aggregated Query DB</li>
              <li><strong>Trie Builder</strong>: Read aggregated query-score pairs. Build trie in memory. At each node, compute top-K descendants. Serialize to binary blob {'\u2192'} upload to S3. Frequency: Rebuild every 15 minutes (trending) or hourly (stable)</li>
            </ul>
          </section>
          <section>
            <p>We&apos;ll walk through Autocomplete Service next on the diagram.</p>
            <h3>Autocomplete Service</h3>
            <ul>
              <li>Stateless: Each server loads the trie blob into memory on startup</li>
              <li>Trie refresh: New trie blob published to S3 {'\u2192'} servers poll every N minutes {'\u2192'} atomically swap old trie with new trie (double-buffering)</li>
              <li>Lookup: trie.search(prefix) {'\u2192'} returns pre-cached top 10 suggestions in O(prefix_length)</li>
              <li>Scaling: Horizontally scale by adding servers (each holds a full copy of the trie). For very large tries: shard by first character(s) of the query</li>
            </ul>
          </section>
          <section>
            <p>Edge caching is what makes global delivery feasible.</p>
            <h3>CDN Caching</h3>
            <ul>
              <li>Popular prefixes ("how to", "what is", "why") are cached at CDN edge</li>
              <li>TTL: 1 hour (popularity is relatively stable for common prefixes)</li>
              <li>Cache key: <code>autocomplete:{'\u007b'}prefix{'\u007d'}</code></li>
              <li>Impact: 30-50% of autocomplete requests served from CDN</li>
            </ul>
          </section>
          <section>
            <p>We&apos;ll walk through Client-Side Optimizations next on the diagram.</p>
            <h3>Client-Side Optimizations</h3>
            <ul>
              <li><strong>Debouncing</strong>: Only send request after 100-200 ms of no typing (reduces 70% of requests)</li>
              <li><strong>Local cache</strong>: Cache previous responses. "syst" {'\u2192'} "syste" {'\u2192'} reuse results from "syst" client-side</li>
              <li><strong>Prefetch</strong>: After showing suggestions for "sys", prefetch "syst", "sysa", etc. in background</li>
            </ul>
          </section>

          <section>
            <p>Pre-computed rankings live here so reads never sort at query time.</p>
            <h3>Trending Overlay (Flink + Redis)</h3>
            <ul>
              <li>Hourly trie rebuild is too slow for breaking news — maintain a small trending overlay updated every 5 minutes</li>
              <li>Flink consumes <code>search-events</code>, compares 1-hour window count vs 24h baseline</li>
              <li>High-velocity queries written to <code>trending:queries</code> Redis ZSET (TTL 1 hour)</li>
              <li>At query time: merge <code>main_trie.search(prefix)</code> ∪ trending results, boost trending scores</li>
            </ul>
          </section>

          <section>
            <p>The event bus decouples producers from consumers and buffers traffic spikes.</p>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <p>A single GET with query prefix and limit is enough for the core API. Show the response shape.</p>
          <section>
            <h3>Autocomplete</h3>
            <CodeBlock language="http" code={"GET /api/v1/autocomplete?q=system+des&limit=10&lang=en\nResponse: 200 OK\n{\n  \"suggestions\": [\n    {\"query\": \"system design\", \"score\": 20000},\n    {\"query\": \"system design interview\", \"score\": 15000},\n    {\"query\": \"system design primer\", \"score\": 8000},\n    {\"query\": \"system design patterns\", \"score\": 5000},\n    {\"query\": \"system design basics\", \"score\": 3000}\n  ]\n}"} />
          </section>
          <section>
            <h3>Log Search (Internal)</h3>
            <CodeBlock language="http" code={"POST /api/v1/search-log (internal)\n{\n  \"query\": \"system design\",\n  \"user_id\": \"anon-hash\",\n  \"timestamp\": \"2026-03-13T10:00:00Z\",\n  \"location\": \"US\"\n}"} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>

        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>Trie nodes or inverted index entries keyed by prefix — match storage to your update frequency.</p>
          <section>
            <h3>In-Memory Trie Node</h3>
            <CodeBlock language="java" code={"class TrieNode {\n    Map<Character, TrieNode> children;   // or array[26] for ASCII lowercase\n    boolean isEnd;                        // marks a complete query\n    List<Pair<String, Long>> topK;       // pre-cached top-K suggestions with scores\n}"} />
          </section>
          <section>
            <h3>Aggregated Query DB (Cassandra / DynamoDB)</h3>
            <CodeBlock language="sql" code={"-- Stores aggregated query frequencies\nKey:    query_string (partition key)\nValue:  {\n          hourly_count: 500,\n          daily_count: 5000,\n          weekly_count: 25000,\n          score: 15234.5,         -- weighted score with decay\n          last_updated: timestamp\n        }"} />
          </section>
          <section>
            <h3>Kafka Topic: search-events</h3>
            <CodeBlock language="json" code={"{\n  \"query\": \"system design\",\n  \"user_id\": \"anon-hash-uuid\",\n  \"timestamp\": \"2026-03-13T10:00:00Z\",\n  \"country\": \"US\",\n  \"language\": \"en\",\n  \"result_count\": 1250000\n}"} />
          </section>
          <section>
            <h3>Trie Blob (Serialized Binary Format)</h3>
            <CodeBlock language="text" code={"Header: { version, node_count, total_queries, built_at }\nNodes:  [ { char, is_end, child_count, child_offsets[], topK[] } ]\nStrings: [ offset \u2192 query_string ]"} />
            <ul>
              <li>Stored in S3, ~5-50 GB depending on query corpus</li>
              <li>Memory-mapped for fast loading</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>Index rebuild lag, cache stampede on trending queries, and stale popularity scores.</p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftRows}
          />
          <section>
            <h3>Specific: Trie Hot-Swap Without Downtime</h3>
            <ol>
              <li>New trie blob built and uploaded to S3</li>
              <li>Each server has two trie slots (A and B): double buffering</li>
              <li>Server loads new trie into inactive slot (B) while serving from active slot (A)</li>
              <li>Atomic pointer swap: active = B. Old trie (A) is garbage collected</li>
              <li>Zero downtime, zero latency spike during refresh</li>
            </ol>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>Personalization, typo tolerance, and trending query injection are stretch topics.</p>
          <section>
            <h3>Handling Trending / Breaking News</h3>
            <ul>
              <li>Standard trie rebuild (hourly) is too slow for breaking news</li>
              <li><strong>Solution</strong>: Maintain a small "trending overlay" trie updated every 5 minutes</li>
              <li>At query time: merge results from main trie + trending trie</li>
              <li>Trending trie is built from Flink real-time stream (last 1-hour window)</li>
            </ul>
          </section>
          <section>
            <h3>Personalized Suggestions</h3>
            <ul>
              <li>Augment global suggestions with user's own search history</li>
              <li>Client stores recent 100 queries locally {'\u2192'} searched client-side first</li>
              <li>Merge: Show 2-3 personalized + 7-8 global suggestions</li>
              <li><strong>Privacy</strong>: Personalized suggestions computed client-side (no server-side history needed)</li>
            </ul>
          </section>
          <section>
            <h3>Multi-Language Support</h3>
            <ul>
              <li>Separate trie per language (detected from user's locale or keyboard input)</li>
              <li>CJK (Chinese, Japanese, Korean): Tokenization differs: use n-gram based approach instead of character trie</li>
            </ul>
          </section>
          <section>
            <h3>Handling Offensive / Sensitive Queries</h3>
            <ul>
              <li>Blocklist of offensive terms: filtered out of suggestions</li>
              <li>PII detection: Don't suggest queries containing email addresses, phone numbers, SSNs</li>
              <li>Legal/DMCA: Remove specific queries upon legal request</li>
            </ul>
          </section>
          <section>
            <h3>Sampling for Scale</h3>
            <ul>
              <li>Don't log/count every single search query</li>
              <li>Sample 1 in 10 (or 1 in 100) queries for frequency estimation</li>
              <li>Multiply counts accordingly: statistically valid for large-scale trends</li>
              <li>Reduces data pipeline cost by 10-100x</li>
            </ul>
          </section>
          <section>
            <h3>Spell Correction Integration</h3>
            <ul>
              <li>If no suggestions found for a prefix, try spelling correction</li>
              <li>Use edit distance (Levenshtein) to find closest matching prefix in trie</li>
              <li>"systm desi" {'\u2192'} "system desi" {'\u2192'} suggestions for "system design"</li>
            </ul>
          </section>

          <section>
            <h3>Related problems</h3>
            <p>
              Autocomplete suggestions feed the query box in <strong>#12 Search Engine</strong> — this article covers
              only prefix top-K, not full result ranking. Frequency estimation overlaps <strong>#14 Top-K Rankings</strong>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Latency budget + trie vs DB (3 min)</li>
                <li>Trie structure with top-K per node (6 min)</li>
                <li>Prefix sharding + hot-key replicas (6 min)</li>
                <li>Offline pipeline: logs → Flink → rebuild (5 min)</li>
                <li>CDN edge cache for common prefixes (5 min)</li>
              </ul>
            </li>
              <li>State latency target first (&lt;100ms p99) — this forces an in-memory trie over database prefix queries.</li>
              <li>Describe the trie structure: each node stores top-K suggestions for its prefix, ranked by popularity or click-through rate.</li>
              <li>Shard tries by first character or prefix range across servers; replicate hot shards for read scaling.</li>
              <li>Update suggestions asynchronously via a stream of search logs — batch rebuilds nightly, incremental updates for trending queries.</li>
              <li>Add a CDN or edge cache layer for the most common prefixes ("a", "th", "the") to absorb global traffic spikes.</li>
              <li>Integrate personalization as a second signal blended with global popularity — keep the trie as fallback for cold users.</li>
              <li>Common pitfall: querying the database with <code>LIKE 'prefix%'</code> on every keystroke — full table scans cannot meet sub-100ms at scale.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <p>Trie vs Elasticsearch vs prefix compression — pick based on dictionary size and update rate.</p>
          <section>
            <h3>Flink Streaming Aggregation for Trending Detection</h3>
            <p><strong>Problem:</strong> Hourly trie rebuild is too slow for breaking news. "earthquake in Tokyo" happens at 2:15 PM {'\u2192'} must appear in suggestions by 2:20 PM.</p>
            <p><strong>Exactly-once guarantees:</strong> Flink checkpointing (every 30s) + Kafka transactional producer. On failure: Flink restores from checkpoint, replays Kafka from offset: no duplicate counts, no lost events.</p>
            <AsciiDiagram diagram={flinkStreamingAscii} />
          </section>
          <section>
            <h3>Decay Function Scoring: Worked Example</h3>
            <p>Recent searches should weigh more than old searches. Exponential decay: score = {'\u03a3'} count_i {'\u00d7'} decay^(age_in_hours) with decay = 0.97 (lose 3% weight per hour). Smoother than linear decay which has an abrupt cutoff at T hours.</p>
            <p>Tuning the decay rate: 0.99 = very slow, 0.97 = moderate (default), 0.90 = fast. Different rates for different verticals: news queries decay=0.90, product queries decay=0.99.</p>
          </section>
          <section>
            <h3>Trie Sharding for Very Large Query Corpuses</h3>
            <p><strong>Approach 1: Shard by first character(s)</strong>: simple routing but uneven shards and can't serve cross-shard suggestions.</p>
            <p><strong>Approach 2: Full trie replicated on every server</strong>: each server can answer any query. 50 GB {'\u00d7'} 20 servers = 1 TB RAM total. This is the preferred approach: 50 GB RAM is cheap and the operational simplicity is worth it.</p>
            <p><strong>Approach 3: Two-level trie</strong>: Level 1 (all servers): top 100K queries (fits in 1 GB) covers 80%+ of requests. Level 2 (sharded): long-tail queries. Fast for common queries but higher latency for rare queries.</p>
          </section>
        </div>
      ),
    },
  ],
};
