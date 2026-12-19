import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii, flinkStreamingAscii } from "./ascii";

const capacityRows = [
  { metric: "DAU", calculation: "Given", value: "500M" },
  { metric: "Searches / day", calculation: "500M DAU x 10", value: "5B" },
  { metric: "Autocomplete requests / search", calculation: "Given", value: "6 (avg 6 keystrokes before selecting)" },
  { metric: "Autocomplete requests / day", calculation: "5B searches x 6", value: "30B" },
  { metric: "Autocomplete requests / sec (avg)", calculation: "30B ÷ 86400", value: "~350K" },
  { metric: "Autocomplete requests / sec (peak)", calculation: "350K x 5x peak factor", value: "~1.7M" },
  { metric: "Unique query terms", calculation: "Given", value: "100M" },
  { metric: "Avg query length", calculation: "Given", value: "20 characters" },
  { metric: "Trie storage (top-10 pruned)", calculation: "6 shard tiers x ~50 GB each", value: "~300 GB logical (~900 GB aggregate across 3 replicas)" },
];

const ftRows = [
  { concern: "Trie server crash", solution: "Nodes are stateless so load balancers route traffic to healthy instances, while any newly provisioned instance downloads the latest trie snapshot from S3." },
  { concern: "Trie build failure", solution: "Serving instances continue serving the active trie snapshot while alerting on-call engineers, falling back to the last known healthy trie artifact." },
  { concern: "Stale suggestions", solution: "Acceptable during transient delays because users continue receiving relevant suggestions from the hourly core trie snapshot while recent spikes are covered by the 5-minute trending overlay." },
  { concern: "S3 unavailable", solution: "The trie snapshot is cached locally in memory and on local disk across all serving instances, allowing lookups to survive S3 outages." },
  { concern: "Data pipeline lag", solution: "Consumer lag exceeding 30 minutes triggers an early operational warning alert, while lag exceeding 2 hours triggers severe incident escalation, and during pipeline delays, the system safely falls back to suggestions from the active core trie snapshot." },
];

const kafkaEventDesign = `topic: search-events
partitions: 64
partition_key: normalized_query # preserves per-query ordering for frequency aggregation
retention: 7 days # streaming replay and recovery, with long-term data archived to object storage
replication_factor: 3
min_insync_replicas: 2

producer:
  collector: search-log-collector
  sampling_rate: 1-in-10 sampled at API gateway
  schema:
    event_id: string
    query: string
    user_id_hash: string
    timestamp: int64
    country: string
    language: string
    result_count: int32

consumer_groups:
  flink_aggregator:
    window: 1-hour sliding window with 5-minute slide
    sink: Aggregated Query DB (frequency deltas)
  trending_detector:
    metric: velocity compared against 24-hour baseline
    sink: Redis prefix buckets backing in-memory Trending Trie overlay
  trie_builder:
    schedule: hourly batch job (Apache Spark / offline builder)
    action: reads aggregates, rebuilds immutable trie binary blob, and uploads to S3

serving_path:
  loader: Autocomplete Service loads immutable trie snapshot from S3
  merge_strategy: prefix query on main trie union prefix query on trending trie (top-10 combined)

dead_letter_queue:
  topic: search-events-dlq
  max_retries: 3
  alert_condition: Flink consumer lag exceeds 30 minutes (warning alert, while lag >2 hours triggers severe incident escalation)`;

const commonApiErrors = buildApiErrors(["search"], []);
export const content: ProblemContent = {
  slug: "11-typeahead-autocomplete",
  quickCard: {
    kind: "hld",
    archetype: "A read-heavy prefix lookup under 50ms where the unlock is an in-memory trie with precomputed top-10 per node, rebuilt offline as an immutable snapshot.",
    decisions: [
      { choice: "Trie with the top-10 cached at every node", why: "Lookup is O(prefix length) with no subtree scan, which a database `LIKE 'prefix%'` cannot match at 50ms." },
      { choice: "Immutable trie blobs on S3 with double-buffered hot swap", why: "Serving nodes never mutate the trie, so no lock contention. A new blob loads into the idle slot, then one atomic pointer swap." },
      { choice: "Hourly Spark rebuild plus a 5-minute trending overlay", why: "Hourly rebuilds miss breaking news, so Flink velocity against a 24-hour baseline feeds Redis prefix buckets and a local trending trie." },
      { choice: "6 shard tiers of about 50 GB, 3 replicas each, routed by prefix", why: "One machine cannot hold the trie. Hot prefixes like 's' and 't' get 3-character sharding or extra read replicas." },
    ],
    numbers: [
      { label: "average autocomplete requests per second", value: "~350K" },
      { label: "peak autocomplete requests per second", value: "~1.7M" },
      { label: "backend p99 latency target", value: "< 50ms" },
      { label: "logical trie size across 6 shard tiers", value: "~300 GB" },
    ],
    failures: [
      { what: "A hot prefix shard is overloaded by a news surge", fix: "Scale that shard to 10x replicas, cache the top-100 `co*` prefixes at the CDN edge, and rate-limit to 50 requests per second per IP." },
      { what: "A bad batch index serves offensive suggestions", fix: "Roll back by blue-green swap within 30 seconds, add the terms to the post-trie blocklist filter, and isolate poisoned query logs." },
      { what: "Flink consumer lag leaves trending suggestions stale", fix: "Alert at 30 minutes of lag and escalate at 2 hours. Inject terms through a Redis override API with TTL and scale Flink workers." },
    ],
    followUps: [
      "How do you add typo tolerance without breaking the 50ms budget?",
      "How would you personalize suggestions without storing search history on the server?",
      "What changes when the corpus grows from 100M to 1B terms?",
    ],
  },
  stars: 3,
  category: "search",
  difficulty: "easy",
  companies: ["Google", "Microsoft", "Amazon", "Meta"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["10-indexing-and-query-optimization", "26-bloom-filter", "12-caching-patterns-and-invalidation", "31-system-design-interview-patterns", "40-search-and-inverted-index-fundamentals"],
  seniorDepth: {
    "slug": "11-typeahead-autocomplete",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Latency is critical, requiring p99 under 50ms. Master trie indexing with precomputed top-10 candidates per prefix, explain how prefix sharding operates (canonical 6-shard baseline of ~50 GB each and fine-grained alternatives), and contrast with Elasticsearch. Show capacity math for query QPS against index update rates.",
      "arch50": "Add personalization using recent searches boost, fuzzy matching for typos, and multi-tenant isolation.",
      "arch75": "Staff level: sampling-based frequency estimation at scale, index rebuild without downtime, and adversarial query patterns."
    },
    "preamble": {
      "prompt": "Design a typeahead/autocomplete system like Google Search suggestions or Amazon product search. As the user types, return the top 5-10 suggestions ranked by popularity within 50ms.",
      "clarifyingQuestions": [
        {
          "question": "What's the query volume and corpus size?",
          "why": "A volume of ~350K average QPS (peaking at ~1.7M) with 100M terms fits within an in-memory sharded trie (6 shard tiers x ~50 GB each x 3 replicas = ~900 GB aggregate serving RAM), whereas 1B terms requires multi-character prefix sharding (such as 256 to 4,096 shards) and coordinated blue-green rebuilds."
        },
        {
          "question": "Static corpus or dynamic (updates from user queries)?",
          "why": "Dynamic corpora require streaming frequency updates, where maintaining a mutable trie in the serving path introduces lock contention and operational complexity, so we serve from an immutable snapshot with an hourly batch rebuild plus a 5-minute prefix-aware trending overlay."
        },
        {
          "question": "Exact prefix match only, or fuzzy/typo tolerance?",
          "why": "Fuzzy matching introduces edit-distance computation, which typically routes through a dedicated spell-check path rather than the latency-sensitive trie lookup."
        },
        {
          "question": "Personalized suggestions or global top-K?",
          "why": "Personalization adds user context to ranking as a secondary lookup stage evaluated after the initial prefix match."
        }
      ],
      "inScope": [
        "Prefix-based autocomplete with top-10 results (top-K generalized)",
        "Trie or equivalent prefix index structure",
        "Frequency-based ranking with approximate updates",
        "Low-latency serving architecture (<50ms p99)",
        "Prefix sharding for horizontal scale"
      ],
      "outOfScope": [
        "Full web search results (only suggestions)",
        "Natural language understanding / intent detection",
        "Sophisticated multi-language morphology and algorithmic stemming (language and country-specific trie partitions and filtering are supported, but deep language-specific grammatical morphology is out of scope)",
        "Frontend UI implementation"
      ],
      "assumptions": [
        "~350K autocomplete QPS avg, ~1.7M peak (30B requests/day at 6 keystrokes/search)",
        "Corpus: 100M unique terms/phrases, avg 20 chars",
        "Top-K = 10 suggestions per prefix (canonical top-10 production configuration)",
        "Index updates: ~350K query stream sampled at 1-in-10 generates updates for hourly batch rebuilds and 5-minute trending detection"
      ]
    },
    "probes": [
      {
        "question": "Trie with top-10 per node: how does it work and what is stored?",
        "answer": "Each trie node represents a character prefix. At each node, store the top 10 (term, frequency) pairs representing the highest-frequency completions from that prefix downward (the general algorithm supports top-K, and top-10 is the canonical production setting). Looking up 'appl' traverses nodes a, p, p, and l to return the node's cached top-10 list in O(prefix_length) = O(4) time without requiring a depth-first search traversal at query time. The unpruned logical storage requirement reaches approximately 100M terms x average depth 10 x 10 entries x 30 bytes ≈ 300 GB. Pruning nodes with fewer than 100 descendant terms and partitioning across 6 shard tiers of ~50 GB each keeps each tier well within single-machine RAM limits. During offline index construction, frequency scores are propagated upward and the top-10 lists are computed for each node. The resulting trie is published to S3 as an immutable snapshot. Serving nodes load this immutable snapshot with zero in-place mutation locks, while hourly offline batch jobs publish refreshed versions.",
        "level": "senior"
      },
      {
        "question": "How do you maintain top-10 per prefix under streaming query updates?",
        "answer": "Updating the serving trie in place on every query is impractical because concurrent writes degrade lookup latency. Instead, the architecture combines immutable snapshots with a prefix-aware trending overlay. First, query logs stream into Kafka where Flink aggregates term frequencies in 5-minute sliding windows. Flink outputs frequency deltas and evaluates query velocity against a 24-hour baseline. High-velocity terms are pushed to Redis prefix buckets that populate an in-memory mutable Trending Trie on serving nodes every 5 minutes. Meanwhile, offline batch jobs aggregate full log history hourly to rebuild and publish the main immutable trie snapshot. For near-real-time frequency estimation, a Count-Min Sketch per prefix bucket estimates frequency without modifying the main trie, and the Space-Saving algorithm tracks approximate top-K streams per prefix bucket in Redis (~1 KB per active prefix). General suggestions in the core trie reflect hourly updates, while emerging terms appear within 5 minutes via the trending trie.",
        "level": "staff"
      },
      {
        "question": "Prefix sharding: how do you split the trie across machines?",
        "answer": "The canonical baseline partitions the ~300 GB logical trie into 6 primary shard tiers of ~50 GB each, with 3 replicas per tier requiring ~900 GB aggregate serving RAM. A prefix router uses consistent hashing on the initial characters to route queries. To scale out further for larger vocabularies or extreme QPS, the system can adopt fine-grained prefix partitioning across 256 to 4,096 shards based on the first 2 to 3 characters. For example, an 'ap' shard owns all prefixes beginning with 'ap', keeping 'apple' and 'application' on the same shard. To resolve load imbalance where English letters like 's' and 't' generate heavy traffic, the system applies 3-character sharding on hot prefixes or scales hot shards with additional read replicas. Across 4,096 shards, 350K average QPS yields ~85 QPS per shard. Synchronous bounded spell correction with a 5 to 10 ms timeout handles zero-match fallbacks locally, avoiding expensive cross-shard joins in the hot path.",
        "level": "senior"
      },
      {
        "question": "Sampling at scale: how do you estimate term frequency without counting every query?",
        "answer": "Apply deterministic or probabilistic 1-in-10 request sampling at the API gateway into the search-events Kafka topic (the canonical 1-in-10 baseline, configurable from 1-in-10 to 1-in-100 depending on traffic volume and accuracy targets). This is fixed-rate stream event sampling rather than reservoir sampling, ensuring predictable stream ingress rates. Flink aggregates these sampled counts and scales them by 10x (or the inverse sampling rate) to estimate global frequency. Sampling introduces estimation error, so the sampling rate is tuned against ranking-quality metrics and can be increased for low-frequency or high-accuracy workloads. Rare tail terms with frequencies below 10 queries per day are excluded from the index since autocomplete should avoid suggesting rare queries. A Bloom filter populated with materialized prefixes can reject prefixes that have no indexed descendants before routing to a trie shard. HyperLogLog structures estimate unique query counts per prefix at low memory cost to decide whether to materialize a prefix node. Production systems such as Google Search apply differential privacy noise to aggregated search logs, following this same sampling principle at scale.",
        "level": "staff"
      },
      {
        "question": "When a user types 'amzn', how do you handle abbreviations and aliases?",
        "answer": "Maintain a dedicated alias map outside the trie structure, storing mappings such as 'amzn' to 'amazon' and 'fb' to 'facebook' inside a Redis hash that is evaluated before querying the trie. This mapping is populated through curated rules and mined from query reformulation logs where a user entered term X and subsequently selected term Y. The alias check introduces approximately 1ms of latency. In product search systems, SKU and brand aliases are indexed as distinct trie entries resolving to the same entity ID. Keep this resolution as a pre-lookup normalization stage rather than blending it directly into the trie. Similarly, synonym expansion such as linking 'laptop' to 'notebook' acts as a ranking boost rather than altering prefix matching.",
        "level": "senior"
      },
      {
        "question": "Index rebuild without downtime: how is this achieved?",
        "answer": "Employ blue-green index deployments by building a new immutable trie snapshot on an offline cluster using a batch processing job (such as Spark for full corpus aggregation). Once built, automated validation confirms top prefixes match expected quality thresholds. Perform an atomic swap by downloading the new trie blob into an inactive double-buffered memory slot on each serving node, then swapping the active pointer. Old snapshots drain active requests for 5 minutes before being garbage collected. This achieves zero downtime and zero latency degradation. For incremental hourly updates, the pipeline can micro-rebuild affected subtrees or swap individual shard tier blobs independently. Version tags on each shard ensure that queries continue serving seamlessly even during brief transitional windows.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: MVP with Single Trie in Memory",
        "description": "A single server loads a pre-built trie snapshot from a nightly batch job, caching the top 10 completions per node and using Redis for hot prefixes such as 'a', 's', and 't' to serve 1,000 QPS.",
        "components": [
          "In-memory trie",
          "Nightly batch builder",
          "Redis hot-prefix cache"
        ],
        "trigger": "Memory consumption exceeds 64 GB or QPS exceeds 10K on a single host."
      },
      {
        "phase": "Phase 2: Sharded Prefix Index",
        "description": "The trie is partitioned into 6 canonical shard tiers of ~50 GB each with 3 replicas (~900 GB aggregate RAM), routed through consistent hashing on prefix ranges (with support for scaling out to 4,096 fine-grained prefix shards). Kafka and Flink process streaming frequency updates, while hourly batch rebuilds publish immutable snapshots alongside a 5-minute trending trie overlay.",
        "components": [
          "Sharded trie fleet",
          "Prefix router",
          "Kafka + Flink",
          "Blue-green deploy"
        ],
        "trigger": "Personalization is required or the corpus expands to 1B terms."
      },
      {
        "phase": "Phase 3: Personalized and Fuzzy Suggestions",
        "description": "A two-stage pipeline retrieves top-10 candidates from the trie and trending overlay, then blends personalized suggestions from the user's recent searches stored in Redis sorted sets. Synchronous bounded fuzzy matching uses a SymSpell index with precomputed 1-edit neighbors under a strict 5 to 10 ms internal budget.",
        "components": [
          "Personalization layer",
          "SymSpell fuzzy index",
          "A/B testing",
          "User history store"
        ],
        "trigger": "Multi-tenant SaaS requirements where each customer owns a corpus, or an SLA requiring sub-10ms p99 latency."
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Autocomplete p99 latency",
          "target": "< 50ms",
          "rationale": "Fast typing requires immediate feedback so input does not feel sluggish"
        },
        {
          "metric": "Autocomplete p50 latency",
          "target": "< 10ms",
          "rationale": "Most queries hit hot-prefix cache"
        },
        {
          "metric": "Index freshness",
          "target": "< 1 hour (core trie), < 5 min (trending overlay)",
          "rationale": "Frequency updates don't need real-time"
        },
        {
          "metric": "Availability",
          "target": "99.99%",
          "rationale": "Autocomplete appears on every search page, making any downtime immediately visible"
        }
      ],
      "incidents": [
        {
          "scenario": "Hot prefix shard ('co' for COVID-related surge) overloaded",
          "detection": "Shard 'co' p99 latency >200ms, CPU reaches 95%, while other shards operate normally",
          "mitigation": "Perform emergency scaling of the 'co' shard to 10x replicas, enable CDN edge caching for the top-100 'co*' prefixes, and rate-limit autocomplete requests to 50 requests per second per IP as a circuit breaker."
        },
        {
          "scenario": "Bad batch index deploys offensive suggestions",
          "detection": "User reports and automated blocklist scans flag abusive terms in the top-10 suggestions",
          "mitigation": "Execute an immediate rollback to the previous index version via blue-green swap within 30 seconds, add flagged terms to the post-trie blocklist filter, and isolate poisoned query log data in the frequency aggregation pipeline."
        },
        {
          "scenario": "Flink aggregation lag causes stale trending suggestions",
          "detection": "Known trending terms are absent from autocomplete while Flink consumer lag exceeds 2 hours (severe incident escalation threshold, following earlier warning alert at >30 minutes)",
          "mitigation": "Bypass Flink by injecting critical trending terms through a manual override API backed by Redis prefix buckets with TTL, scale out Flink worker nodes, and allow the global index to lag temporarily while the Redis override covers the freshness gap."
        }
      ],
      "costDrivers": [
        "Trie shard fleet: Canonical baseline requires 6 shard tiers x ~50 GB each x 3 replicas ≈ ~900 GB aggregate serving RAM (before operational buffer), while alternative scaled-out enterprise fleets with 4,096 fine-grained shards x 3 replicas x 8 GB RAM reach ~100 TB aggregate RAM for billion-term multi-tenant deployments",
        "Kafka query log ingestion: 350K QPS x 50 bytes = 17.5 MB/sec, representing modest network bandwidth",
        "Batch rebuild compute: hourly and nightly batch jobs aggregating 100M terms",
        "Personalization Redis: 300M users x 20 recent searches x 30 bytes ≈ 180 GB"
      ],
      "multiRegion": "The core trie index is read-only and replicated globally, allowing identical immutable snapshots to deploy across all regions. Cross-region network RTT can consume a significant portion of the latency budget, so requests should normally be routed to the nearest healthy region via GeoDNS. Query logs aggregate into a primary region for frequency calculation to prevent double-counting, while user personalization data remains localized within each region. Deployments coordinate globally so that all regions switch snapshot versions within a 5-minute window."
    }
  },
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
            <li>As the user types, suggest the top 5 to 10 matching search queries in real time.</li>
            <li>Rank suggestions according to historical search frequency, decayed popularity, and trending velocity.</li>
            <li>Support prefix matching so that typing "sys" returns completions such as "system design" and "system architecture".</li>
            <li>Update suggestions dynamically based on emerging queries within 5 minutes via a trending overlay, and refresh broader popularity shifts through hourly batch snapshot rebuilds.</li>
            <li>Handle multi-language queries with dedicated language and country filtering (sophisticated grammatical morphology and stemming are out of scope).</li>
            <li>Provide optional personalized suggestions derived from the individual user&apos;s recent search history.</li>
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
            <li><strong>Ultra-Low Latency</strong>: Backend autocomplete p99 latency must remain strictly under 50ms, ensuring total client-perceived response time (including network transport and UI rendering) stays within 50 to 100 ms of keystroke entry.</li>
            <li><strong>High Availability</strong>: Maintain 99.99% uptime for all lookup endpoints.</li>
            <li><strong>Scalability</strong>: Support ~350K average autocomplete requests per second, peaking at ~1.7M requests per second.</li>
            <li><strong>Freshness</strong>: Surface breaking trending queries within 5 minutes via the trending overlay, while reflecting broader corpus popularity shifts through hourly core trie snapshot rebuilds.</li>
            <li><strong>Consistency</strong>: Eventual consistency is acceptable because slightly stale suggestions from an hourly snapshot do not compromise user experience.</li>
            <li><strong>Fault Tolerance</strong>: The system degrades gracefully by continuing to serve previous immutable trie snapshots if background update pipelines stall.</li>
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
                { stage: "API gateway + prefix router", budget: "5 ms", notes: "Authentication, rate limiting, and consistent-hash shard routing" },
                { stage: "Trie lookup + top-K return", budget: "15 ms", notes: "O(prefix length) lookup querying main immutable trie and trending overlay, returning top-10" },
                { stage: "Personalization overlay (optional)", budget: "10 ms", notes: "Redis recent-search boost, skipped upon reaching timeout threshold" },
                { stage: "Network + serialization", budget: "10 ms", notes: "Same-region transport, but cross-region network RTT can consume a significant portion of the latency budget, so requests should normally be routed to the nearest healthy region" },
                { stage: "Headroom", budget: "10 ms", notes: "Reserved for garbage collection pauses and hot-spot retry backoff" },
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
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: state the latency budget before picking Elasticsearch, because a sub-50ms backend p99 requirement necessitates an in-memory trie with precomputed top-10 completions at each node.</p>
          </div>
          <p>
            The architecture separates into two decoupled pathways: an online read path where keystrokes route through a prefix router to an in-memory trie shard and trending overlay returning the top 10 completions by popularity, and an offline update path where search logs flow through Kafka, Flink streaming aggregation, and offline batch rebuilds to publish immutable trie blobs deployed via S3. These paths are intentionally decoupled because slightly stale suggestions are acceptable whereas slow lookups violate the &lt;50ms p99 latency contract.
          </p>
          <p>
            Each trie node caches its precomputed top-10 completions so lookup operates in O(prefix length) time rather than performing a subtree scan. Shards partition by prefix range across 6 canonical shard tiers (~50 GB each, replicated 3x for ~900 GB aggregate serving RAM). A prefix-aware trending trie overlay bridges the gap between hourly trie rebuilds and breaking-news velocity.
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
            <p>
              A trie node stores a character, a count of how many times the full path forms a top query, and child pointers. For the prefix "sy", the path traverses root to s, then to y, exposing illustrative completions (truncated to 3 for illustration, while the concrete production configuration stores top-10):
            </p>
            <ul>
              <li>"system": count 50,000</li>
              <li>"system design": count 20,000</li>
              <li>"system architecture": count 5,000</li>
            </ul>
            <p>
              Each node caches its precomputed top-10 completions (the general algorithm supports top-K, and top-10 is the canonical production setting) so a prefix lookup runs in O(prefix length) time rather than executing a subtree traversal. During offline index construction, frequency scores are propagated upward and the top-10 lists are computed for each node. The resulting trie is published as an immutable snapshot, ensuring serving nodes query the trie with zero lock contention and no in-place mutation overhead.
            </p>
            <CodeBlock
              language="text"
              code={`Root
└── s
    └── y
        └── s
            └── t
                └── e
                    └── m (★ "system" count=50000)
                        └── d → e → s → i → g → n (★ "system design" count=20000)
                        └── a → r → c → h (★ "system architecture" count=5000)`}
            />
            <p>
              <strong>Optimization 1: Store Top-10 results at each node (top-K generalized)</strong>. Precompute and cache the top 10 most popular completions directly at each trie node. When a user types "sys", the service traverses from node 's' to 'y' to 's' and immediately returns the cached top-10 list. This avoids traversing the entire subtree at query time and guarantees an O(prefix_length) lookup.
            </p>
            <CodeBlock
              language="yaml"
              code={`node: "sys"
top_10:
  - query: "system design"
    count: 20000
  - query: "system architecture"
    count: 5000
  - query: "system requirements"
    count: 3000`}
            />
            <p>
              <strong>Optimization 2: Compressed Trie (Radix Tree / Patricia Trie)</strong>. Merge single-child node chains so the sequence from s through y, s, t, e, and m compresses into a single "system" node. This structural compression reduces memory consumption by 50% to 70%.
            </p>
            <p>
              <strong>Optimization 3: Trie Serialization</strong>. Serialize the trie into a flat byte array for compact storage and rapid deserialization, utilizing memory-mapped files to achieve instantaneous service startup.
            </p>
          </section>

          <section>
            <h3>Offline Data Pipeline</h3>
            <p>
              The offline data pipeline transforms raw search events into updated, ranked immutable trie snapshots without placing load on the latency-sensitive read path.
            </p>
            <ul>
              <li><strong>Search Logs</strong>: Search logs record every query along with its timestamp, anonymized user identifier, and geographic location.</li>
              <li><strong>Kafka and Data Lake Archive</strong>: Kafka buffers incoming search events with a 7-day retention window primarily for streaming replay and pipeline recovery. Concurrently, a sink connector archives sampled search events to durable object storage (data lake) for long-term historical batch processing.</li>
              <li><strong>Flink Streaming Aggregation and Spark Batch Processing</strong>: Stream and batch workloads are clearly separated. Apache Flink continuously consumes live Kafka search events across 1-hour sliding windows (sliding every 5 minutes) to evaluate query velocity against a 24-hour baseline, outputting trending terms into Redis prefix buckets. Apache Spark reads historical logs from durable object storage to compute decayed popularity scores across daily and weekly windows, score = {'\u03a3'} (count_i {'\u00d7'} decay^(age_in_hours)), filtering noise (&lt; 5 occurrences), profanity, and PII. Spark outputs aggregated query-score pairs to the Aggregated Query database.</li>
              <li><strong>Trie Builder</strong>: The builder reads aggregated query-score pairs from the Aggregated Query database, constructs the trie in memory, propagates scores upward, and computes the top-10 descendants at each node. It serializes the structure into an immutable binary blob and uploads it to S3. Rebuild Schedule: The core stable trie is rebuilt and published hourly via offline batch processing, while the trending overlay updates continuously on a 5-minute cadence from the streaming aggregation pipeline.</li>
            </ul>
          </section>

          <section>
            <h3>Autocomplete Service</h3>
            <p>
              The autocomplete serving fleet handles high-throughput prefix queries with strict sub-50ms latency guarantees.
            </p>
            <ul>
              <li><strong>Stateless Instances</strong>: Each autocomplete server operates statelessly, loading the immutable trie snapshot into local memory upon startup.</li>
              <li><strong>Trie Refresh</strong>: When a new hourly trie blob is published to S3, instances poll or receive an invalidation signal and atomically swap active pointers between double-buffered memory slots with zero downtime.</li>
              <li><strong>Prefix Lookup</strong>: Invoking <code>trie.search(prefix)</code> on the main immutable trie and <code>trending_trie.search(prefix)</code> on the local trending overlay returns candidate completions in O(prefix_length) time, which are merged, boosted, and deduplicated into the final top 10 suggestions.</li>
              <li><strong>Horizontal Scaling</strong>: The canonical baseline organizes 6 shard tiers of ~50 GB each with 3 replicas (~900 GB aggregate serving RAM). For extreme scale, the cluster can expand into 256 to 4,096 fine-grained prefix shards.</li>
            </ul>
          </section>

          <section>
            <h3>CDN Caching</h3>
            <p>Edge caching is what makes global delivery feasible.</p>
            <ul>
              <li><strong>Edge Caching for Hot Prefixes</strong>: High-frequency prefixes such as "how to", "what is", and "why" are cached at edge points of presence.</li>
              <li><strong>Cache Duration and Freshness Interaction</strong>: CDN caching is used primarily for stable, global autocomplete responses with a 1-hour time-to-live because popularity distributions for common short prefixes remain stable throughout the day. Responses that depend on the 5-minute trending overlay or personalization use a short TTL (≤5 minutes) or bypass the CDN entirely so that edge caching does not violate the 5-minute trending freshness guarantee.</li>
              <li><strong>Cache Key Structure</strong>: Responses are stored under keys formatted as <code>autocomplete:{'\u007b'}prefix{'\u007d'}</code>.</li>
              <li><strong>Offload Impact</strong>: Edge caching absorbs 30% to 50% of total autocomplete query traffic before reaching origin shards.</li>
            </ul>
          </section>

          <section>
            <h3>Client-Side Optimizations</h3>
            <p>
              Client applications implement caching and prefetching to eliminate redundant network traffic and provide instantaneous perceived response times.
            </p>
            <ul>
              <li><strong>Debouncing</strong>: Clients wait for 100 to 200 ms of inactivity before dispatching an HTTP request, cutting keystroke query volume by approximately 70%.</li>
              <li><strong>Local Browser Cache</strong>: The client caches previous responses so typing from "syst" to "syste" can immediately reuse results client-side without an extra network call.</li>
              <li><strong>Predictive Prefetching</strong>: Upon rendering results for "sys", the client asynchronously prefetches likely next prefixes such as "syst" and "sysa" during idle cycles.</li>
            </ul>
          </section>

          <section>
            <h3>Trending Overlay (Flink + Redis + In-Memory Trending Trie)</h3>
            <p>Pre-computed rankings live here so reads never sort at query time.</p>
            <ul>
              <li><strong>Near-Real-Time Overlay</strong>: Because hourly trie rebuilds cannot capture breaking news spikes, a lightweight trending overlay is refreshed every 5 minutes.</li>
              <li><strong>Velocity Detection</strong>: Apache Flink consumes <code>search-events</code> and evaluates 1-hour tumbling window frequencies against a 24-hour historical baseline.</li>
              <li><strong>Prefix-Aware Redis Storage</strong>: A standard flat Redis sorted set cannot efficiently answer prefix queries such as matching "sys". Redis stores trending queries partitioned into prefix buckets (such as <code>trending:prefix:{'{'}prefix_2char{'}'}</code>) alongside a global top-trending set with a 1-hour expiration.</li>
              <li><strong>Local Trending Trie</strong>: Each autocomplete serving node maintains a lightweight in-memory Trending Trie synchronized from Redis prefix buckets every 5 minutes, allowing sub-millisecond prefix searches on trending terms.</li>
              <li><strong>Result Blending and Deduplication</strong>: During query execution, the service queries both <code>main_trie.search(prefix)</code> and <code>trending_trie.search(prefix)</code>. It merges the two result sets, boosts trending scores according to freshness weights, deduplicates identical terms, and returns the top 10 results within the 15ms lookup budget.</li>
            </ul>
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>The event bus decouples producers from consumers and buffers traffic spikes.</p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
            <h3>Autocomplete Suggestions</h3>
            <CodeBlock
              language="typescript"
              code={`interface AutocompleteRequest {
  prefix: string;      // input characters typed by user
  limit?: number;      // default: 10 suggestions
  language?: string;   // default: "en"
  country?: string;    // ISO country code for regional filtering
}

interface SuggestionItem {
  query: string;       // suggested query completion
  score: number;       // popularity score derived from historical frequency
}

interface AutocompleteResponse {
  suggestions: SuggestionItem[];
}

// Retrieves the top-K query suggestions matching the requested prefix
function getAutocompleteSuggestions(params: AutocompleteRequest): Promise<AutocompleteResponse>;`}
            />
            <CodeBlock
              language="http"
              code={`GET /api/v1/autocomplete?q=system+des&limit=10&lang=en HTTP/1.1
Host: api.example.com

HTTP/1.1 200 OK
Content-Type: application/json

{
  "suggestions": [
    { "query": "system design", "score": 20000 },
    { "query": "system design interview", "score": 15000 },
    { "query": "system design primer", "score": 8000 },
    { "query": "system design patterns", "score": 5000 },
    { "query": "system design basics", "score": 3000 }
  ]
}`}
            />
          </section>
          <section>
            <h3>Log Search (Internal Ingestion)</h3>
            <CodeBlock
              language="typescript"
              code={`interface SearchLogPayload {
  query: string;       // executed search query string
  userId: string;      // anonymized user identifier hash
  timestamp: string;   // ISO 8601 creation timestamp
  location: string;    // ISO country code
  language?: string;   // language locale
  resultCount?: number;// count of matching search results
}

// Ingests an anonymized search query event for offline popularity aggregation
function ingestSearchLog(payload: SearchLogPayload): Promise<{ status: "queued" }>;`}
            />
            <CodeBlock
              language="http"
              code={`POST /api/v1/search-log HTTP/1.1
Host: internal-api.example.com
Content-Type: application/json

{
  "query": "system design",
  "user_id": "anon-hash",
  "timestamp": "2026-03-13T10:00:00Z",
  "location": "US"
}`}
            />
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
          <p>Trie nodes and aggregated database records separate real-time memory lookups from asynchronous updates based on write frequency.</p>
          <section>
            <h3>In-Memory Trie Node</h3>
            <CodeBlock
              language="typescript"
              code={`interface SuggestionEntry {
  query: string;       // completion query string
  score: number;       // precomputed popularity score
}

class TrieNode {
  children: Map<string, TrieNode>; // character mapped to child node, or fixed array[26] for lowercase ASCII
  isEnd: boolean;                  // indicates whether this node completes a valid query
  topK: SuggestionEntry[];         // pre-cached top-K suggestions sorted by popularity score
}`}
            />
          </section>
          <section>
            <h3>Aggregated Query DB (Cassandra / ScyllaDB)</h3>
            <CodeBlock
              language="sql"
              code={`-- Stores aggregated query frequencies with time decay
CREATE TABLE query_frequency_aggregates (
  query_string text PRIMARY KEY,
  hourly_count bigint,
  daily_count bigint,
  weekly_count bigint,
  score double,            -- weighted popularity score with exponential decay
  last_updated timestamp
);`}
            />
          </section>
          <section>
            <h3>Kafka Topic: search-events</h3>
            <CodeBlock
              language="json"
              code={`{
  "query": "system design",
  "user_id": "anon-hash-uuid",
  "timestamp": "2026-03-13T10:00:00Z",
  "country": "US",
  "language": "en",
  "result_count": 1250000
}`}
            />
          </section>
          <section>
            <h3>Trie Blob (Serialized Binary Format)</h3>
            <CodeBlock
              language="yaml"
              code={`header:
  version: uint32
  node_count: uint32
  total_queries: uint64
  built_at: int64

nodes:
  - char: uint8
    is_end: boolean
    child_count: uint16
    child_offsets: uint32[]
    top_k:
      - string_offset: uint32
        score: float32

string_table:
  encoding: utf-8
  format: contiguous null-terminated strings referenced by byte offset`}
            />
            <ul>
              <li>Stored in S3 with sizes of ~50 GB per shard tier (~300 GB logical aggregate across the 6-tier baseline).</li>
              <li>Memory-mapped directly from local disk for near-instantaneous startup times.</li>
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
              <li>A new trie binary blob is compiled offline and uploaded to S3.</li>
              <li>Each serving instance maintains two memory slots (Slot A and Slot B) using double buffering.</li>
              <li>The server loads the newly downloaded trie into the inactive slot (B) while continuing to serve active queries from Slot A.</li>
              <li>The server executes an atomic pointer swap redirecting active traffic to Slot B, allowing the old trie in Slot A to be garbage collected.</li>
              <li>The transition achieves zero downtime with no latency degradation during the refresh cycle.</li>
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
              <li>Hourly batch rebuilds cannot capture breaking news queries in real time.</li>
              <li><strong>Trending Overlay</strong>: Maintain a lightweight in-memory trending trie overlay on serving nodes, refreshed every 5 minutes from Flink streaming window outputs backed by Redis prefix buckets.</li>
              <li><strong>Query-Time Merge</strong>: Autocomplete nodes query both the primary immutable trie and the trending trie by prefix, merge candidate suggestions, apply a trending score boost, and deduplicate results.</li>
              <li><strong>Window Aggregation</strong>: The trending index evaluates query velocity over the preceding 1-hour window compared against a 24-hour baseline to isolate sudden spikes from normal background volume.</li>
            </ul>
          </section>
          <section>
            <h3>Personalized Suggestions</h3>
            <ul>
              <li>Global popularity suggestions are augmented with the user&apos;s individual search history.</li>
              <li>The client application stores the user&apos;s last 100 queries in local device storage and searches them locally before issuing remote requests.</li>
              <li>The user interface blends 2 to 3 personalized matches with 7 to 8 globally ranked suggestions.</li>
              <li><strong>Privacy Preservation</strong>: Performing personalized matching client-side avoids transmitting and storing sensitive user search histories on backend servers.</li>
            </ul>
          </section>
          <section>
            <h3>Multi-Language Support</h3>
            <ul>
              <li>Maintain dedicated trie indices per supported language and filter by client country/locale headers (sophisticated multi-language morphology and stemming are out of scope for this design).</li>
              <li>Languages without whitespace boundaries, including Chinese, Japanese, and Korean, use n-gram indexing structures rather than standard character tries to handle ideographic segmentation.</li>
            </ul>
          </section>
          <section>
            <h3>Handling Offensive / Sensitive Queries</h3>
            <ul>
              <li>A curated blocklist filters offensive, hateful, or explicit suggestions during index generation and serving.</li>
              <li>Automated classifiers prevent suggestions containing personally identifiable information such as email addresses, phone numbers, and Social Security numbers.</li>
              <li>Administrative APIs support real-time removal of specific query strings to satisfy legal mandates and DMCA compliance requests.</li>
            </ul>
          </section>
          <section>
            <h3>Sampling for Scale</h3>
            <ul>
              <li>High-volume search engines avoid recording every individual query event into the aggregation pipeline.</li>
              <li><strong>Canonical Baseline</strong>: Apply deterministic or probabilistic 1-in-10 request sampling at the API gateway (configurable from 1-in-10 to 1-in-100 based on traffic volume and accuracy targets). This operates as fixed-rate stream event sampling rather than reservoir sampling.</li>
              <li>Downstream aggregators scale recorded frequencies by 10x (the inverse sampling rate) to derive accurate global popularity estimates.</li>
              <li>Sampling introduces estimation error, so the sampling rate is tuned against ranking-quality metrics and can be increased for low-frequency or high-accuracy workloads.</li>
              <li>This sampling strategy cuts data pipeline storage and compute overhead by 10x (and up to 100x when configured for extreme traffic reduction).</li>
            </ul>
          </section>
          <section>
            <h3>Spell Correction Integration</h3>
            <ul>
              <li>When an exact-prefix lookup yields zero suggestions, the service invokes a synchronous but tightly bounded spell-correction fallback.</li>
              <li>The service queries a precomputed 1-edit-distance index (such as SymSpell with pre-indexed deletion neighborhoods) with a strict 5 to 10 ms internal timeout budget.</li>
              <li>If correction completes within budget, matching suggestions for the corrected prefix are returned. Otherwise, the request gracefully degrades and returns an empty list rather than violating the &lt;50ms p99 autocomplete latency SLO.</li>
              <li>For example, an input of "systm desi" corrects to "system desi" within 8ms to surface suggestions for "system design".</li>
            </ul>
          </section>

          <section>
            <h3>Related Problems</h3>
            <p>
              Autocomplete suggestions feed the primary query input described in{" "}
              <Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">
                Search Engine
              </Link>
              , whereas this article covers prefix top-K retrieval rather than full document search ranking. In addition, real-time frequency estimation and stream ranking overlap with patterns discussed in{" "}
              <Link prefetch={false} href="/system-design/problems/14-top-k-rankings" className="content-internal-link">
                Top-K Rankings
              </Link>
              .
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Latency budget (&lt;50ms backend p99) and trie vs database tradeoffs (3 min)</li>
                  <li>Trie structure with precomputed top-10 candidates per node (6 min)</li>
                  <li>Prefix sharding (canonical 6-shard baseline vs fine-grained 4,096 shards) (6 min)</li>
                  <li>Offline pipeline: search logs through Flink streaming and Spark batch to rebuilds (5 min)</li>
                  <li>CDN edge cache for common prefixes (5 min)</li>
                </ul>
              </li>
              <li>State the latency target first with a backend p99 threshold strictly under 50ms, which rules out database prefix scans and necessitates an in-memory trie.</li>
              <li>Explain the trie layout where each node caches precomputed top-10 completions for its prefix ranked by decayed popularity score.</li>
              <li>Partition the trie across servers using the canonical 6-shard baseline of ~50 GB each with 3 replicas (~900 GB aggregate serving RAM), and provision additional replicas for hot shards to distribute lookup volume.</li>
              <li>Maintain suggestions asynchronously through a decoupled log pipeline: hourly batch snapshot rebuilds for the core index alongside a 5-minute prefix-aware trending trie overlay.</li>
              <li>Introduce CDN edge caching for the most frequent prefix queries such as "a", "th", and "the" to absorb global traffic spikes.</li>
              <li>Incorporate personalization as a secondary signal blended with global popularity scores, retaining the standard trie as a fallback for cold users.</li>
              <li>Address common pitfalls such as querying SQL databases using <code>LIKE 'prefix%'</code> on each keystroke, because full table scans fail sub-50ms latency requirements under load.</li>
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
          <p>Evaluating an in-memory trie against Elasticsearch or compressed prefix trees depends primarily on dictionary scale, the required &lt;50ms p99 latency SLA, and frequency update cadence.</p>
          <section>
            <h3>Flink Streaming Aggregation for Trending Detection</h3>
            <p><strong>Problem:</strong> Hourly trie rebuilds are too slow for breaking news events. For instance, if an unexpected event occurs at 2:15 PM, related search suggestions must surface by 2:20 PM via the 5-minute trending overlay.</p>
            <p><strong>Delivery and Replay Semantics:</strong> Flink uses checkpointed state (every 30 seconds) and replayable Kafka offsets. The downstream aggregation sinks in the Aggregated Query DB and Redis prefix buckets utilize idempotent, versioned writes (such as upserts keyed by query and window timestamp with monotonic sequence numbers), so that replaying Kafka offsets after a recovery does not double-count event totals. Where Kafka transactional producers are used, they guarantee exactly-once message delivery between Kafka topics, while sink idempotency ensures consistent downstream state.</p>
            <AsciiDiagram diagram={flinkStreamingAscii} />
          </section>
          <section>
            <h3>Decay Function Scoring: Worked Example</h3>
            <p>Recent searches carry greater weight than historical queries to reflect real-time interest. The ranking pipeline applies exponential decay using the formula score = {'\u03a3'} (count_i {'\u00d7'} decay^(age_in_hours)), configured with a default decay factor of 0.97 so queries lose approximately 3% of their weight each hour. This approach provides smooth degradation compared to linear decay models that introduce abrupt cutoffs at fixed intervals.</p>
            <p>The decay rate is tuned per domain. Setting decay to 0.99 provides slow decay suitable for stable corpora, 0.97 acts as the standard moderate baseline, and 0.90 enables rapid decay for fast-moving verticals. For instance, breaking news queries use a fast decay factor of 0.90 to surface emerging stories quickly, whereas e-commerce product catalogs utilize a slow decay factor of 0.99 to preserve steady search demand.</p>
          </section>
          <section>
            <h3>Trie Sharding for Very Large Query Corpuses</h3>
            <p><strong>Approach 1: Sharding by Initial Characters</strong>. Partitioning the trie based on the first two or three characters simplifies routing logic, but vocabulary skew leads to uneven shard sizes and prevents efficient cross-shard suggestion aggregation unless hot shards are split or replicated.</p>
            <p><strong>Approach 2: Full Trie Replicated on Every Server (Alternative for Aggressively Pruned Corpora)</strong>. In this alternative configuration, each serving instance loads the entire trie into memory, enabling any node to answer any autocomplete prefix without a prefix router. For an aggressively pruned ~50 GB corpus, allocating 50 GB across 20 servers requires 1 TB of aggregate RAM, offering high operational simplicity. For our canonical ~300 GB baseline, however, replicating the full trie on every node is memory-prohibitive, which is why the 6-shard partitioned fleet (~50 GB per shard tier x 3 replicas = ~900 GB RAM) is the canonical production choice.</p>
            <p><strong>Approach 3: Two-Level Hierarchical Trie</strong>. A global Level 1 cache replicated across all servers hosts the top 100,000 queries within 1 GB of RAM to absorb more than 80% of total traffic. Meanwhile, a sharded Level 2 tier holds the long-tail dictionary. This hybrid model maximizes throughput for common keystrokes while accepting slightly higher latency for rare queries.</p>
          </section>
        </div>
      ),
    },
  ],
};
