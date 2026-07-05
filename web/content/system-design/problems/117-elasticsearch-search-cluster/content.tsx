import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, queryScatterGatherAscii, invertedIndexAscii } from "./ascii";

const capacityRows = [
  { metric: "Total indexed data", calculation: "Given", value: "50 TB" },
  { metric: "Peak search queries / sec", calculation: "Given", value: "20K" },
  { metric: "Peak document ingest / sec", calculation: "Given", value: "100K docs/sec" },
  { metric: "Avg document size", calculation: "Logs ~2 KB; product docs ~5 KB; use 3 KB avg", value: "~3 KB" },
  { metric: "Total documents (approx)", calculation: "50 TB ÷ 3 KB", value: "~17B docs" },
  { metric: "Target shard size", calculation: "Best practice 20–50 GB/shard", value: "~40 GB/shard" },
  { metric: "Primary shards needed", calculation: "50 TB ÷ 40 GB", value: "~1,250 primaries" },
  { metric: "Replica factor", calculation: "1 replica for HA + read scale", value: "2× total (2.5 PB raw)" },
  { metric: "Data nodes (hot tier)", calculation: "50 TB ÷ 8 TB usable/node", value: "~7 hot nodes (+ replicas → ~14)" },
  { metric: "Ingest throughput (raw)", calculation: "100K × 3 KB", value: "~300 MB/sec" },
  { metric: "Query fan-out per request", calculation: "1,250 shards × 20K QPS (worst case)", value: "25M shard queries/sec*" },
  { metric: "Coordinating nodes", calculation: "20K QPS ÷ 2K per node", value: "~10–15 coordinating nodes" },
  { metric: "JVM heap per data node", calculation: "50% RAM, max 32 GB (compressed pointers)", value: "31 GB heap on 64 GB nodes" },
];

const ftRows = [
  {
    concern: "Split-brain — two masters elect simultaneously",
    solution:
      "Dedicated master-eligible nodes (3 or 5, never even). discovery.zen.minimum_master_nodes = (N/2)+1 (#08). Prefer Elastic 7+ with voting-only master nodes. Never let data nodes be master-eligible at scale",
  },
  {
    concern: "Yellow cluster — unassigned replica shards",
    solution:
      "Add data nodes or reduce replica count temporarily. Check disk watermark (flood stage blocks allocation). Shard allocation awareness: spread replicas across AZs (#08). Cluster reroute API for manual rebalance",
  },
  {
    concern: "Red cluster — primary shard lost",
    solution:
      "Restore from snapshot (S3). If replica exists on another node, promote replica to primary automatically. Never delete index to 'fix' red — data loss. Run snapshot every 15 min for critical indices",
  },
  {
    concern: "Circuit breaker trips — query OOM",
    solution:
      "Parent circuit breaker limits total JVM heap for aggregations. Reduce aggregation cardinality (use terms size limit). Avoid fielddata — use keyword + doc_values. Cancel long-running tasks via _tasks API. Add data nodes or reduce shard count",
  },
  {
    concern: "Bulk indexing overwhelms cluster",
    solution:
      "Backpressure: 429 from coordinating node when thread pools saturated. Client exponential backoff. Tune bulk batch (5–15 MB or 1K–5K docs). Increase refresh_interval to 30s during bulk. Dedicated ingest nodes + index lifecycle rollover",
  },
  {
    concern: "Hot node disk full — indexing blocked",
    solution:
      "ILM rollover to new index when size > 50 GB or age > 1 day. Move old indices to warm/cold tiers. disk.watermark.low/high/flood_stage alerts. Force-merge warm indices (read-only) to reclaim segments",
  },
  {
    concern: "Cross-tenant query scans all shards",
    solution:
      "Use _routing key (tenant_id) at index time so tenant queries hit 1 shard. Index-per-tenant for enterprise. Alias filters on tenant_id for shared indices. Cache hot queries in coordinating layer (#12)",
  },
];

const bulkIndexingFlow = `POST /_bulk
Content-Type: application/x-ndjson

{"index":{"_index":"events-2026.06.30","_id":"evt_1","routing":"tenant_acme"}}
{"timestamp":"2026-06-30T10:00:00Z","tenant_id":"tenant_acme","message":"order placed"}
{"index":{"_index":"events-2026.06.30","_id":"evt_2","routing":"tenant_acme"}}
{"timestamp":"2026-06-30T10:00:01Z","tenant_id":"tenant_acme","message":"payment captured"}

Response: 200 OK
{"errors":false,"took":42,"items":[...]}

Client best practices (100K docs/sec target):
  1. Batch 3–5K docs or 5–15 MB per bulk request
  2. 8–16 parallel bulk workers per ingest pipeline (tune to thread pool)
  3. Set refresh_interval: 30s during backfill; restore 1s after
  4. Use _routing for co-located tenant docs
  5. On 429 / EsRejectedExecutionException: exponential backoff (1s, 2s, 4s…)
  6. Monitor thread pools: bulk, write, search queue depth

Ingest node pipeline (optional):
  PUT _ingest/pipeline/enrich-geo
  { "processors": [ { "geoip": { "field": "ip" } }, { "set": { "field": "env", "value": "prod" } } ] }
  → normalizes docs BEFORE reaching data node shard`;

const ilmPolicy = `ILM Policy: logs-hot-warm-cold-frozen

{
  "policy": {
    "phases": {
      "hot": {
        "actions": {
          "rollover": { "max_size": "50gb", "max_age": "1d" },
          "set_priority": { "priority": 100 }
        }
      },
      "warm": {
        "min_age": "7d",
        "actions": {
          "shrink": { "number_of_shards": 1 },
          "forcemerge": { "max_num_segments": 1 },
          "allocate": { "require": { "data": "warm" } },
          "set_priority": { "priority": 50 }
        }
      },
      "cold": {
        "min_age": "30d",
        "actions": {
          "allocate": { "require": { "data": "cold" } },
          "searchable_snapshot": { "snapshot_repository": "s3-repo" }
        }
      },
      "frozen": {
        "min_age": "90d",
        "actions": {
          "searchable_snapshot": { "snapshot_repository": "s3-repo" }
        }
      },
      "delete": {
        "min_age": "365d",
        "actions": { "delete": {} }
      }
    }
  }
}

Hot: NVMe, full read/write, frequent refresh, replicas for query scale
Warm: HDD OK, read-mostly, shrunk shards, force-merged segments
Cold: searchable snapshots on S3 — 10× cheaper storage, higher latency OK
Frozen: coldest tier, cache-on-read, compliance retention without hot-node cost`;

const clusterStateManagement = `Cluster State (master node responsibility):

  Contents: index definitions, mappings, aliases, shard routing table,
            ILM policies, ingest pipelines, persistent cluster settings

  Update flow:
    1. Master receives create-index / mapping change / shard started event
    2. Validates (shard limits, mapping conflicts)
    3. Publishes new cluster state version to all nodes
    4. Data nodes apply allocation — move/create shards

  Split-brain prevention (#08):
    - 3 dedicated master-eligible nodes (odd count)
    - minimum_master_nodes = 2 (for 3-node master tier)
    - Elastic 7+: cluster.initial_master_nodes bootstrap list
    - Voting-only masters: participate in elections, never hold data

  Dangerous operations:
    - Deleting index (irreversible without snapshot)
    - Closing all indices (cluster blocks writes)
    - Wildcard mapping changes on live 50 TB index (reindex required)`;

const commonApiErrors = buildApiErrors(["search"], []);

export const content: ProblemContent = {
  slug: "117-elasticsearch-search-cluster",
  stars: 4,
  category: "search",
  difficulty: "hard",
  companies: ["Elastic", "Amazon", "Netflix", "Uber", "GitHub"],
  apiErrorDomains: ["search"],
  relatedConcepts: [
    "10-indexing-and-query-optimization",
    "09-sharding-and-partitioning",
    "08-replication-failover-and-leader-election",
    "12-caching-patterns-and-invalidation",
  ],
  seniorDepth: {
    slug: "117-elasticsearch-search-cluster",
    targetLevel: "senior",
    sheetGuidance: {
      arch25:
        "ES cluster: data/master/ingest roles, inverted index, primary shards + replicas, _bulk ingest, scatter-gather _search.",
      arch50:
        "Add _routing for tenant locality, ILM hot/warm/cold tiers, refresh interval tuning, thread pool backpressure, circuit breakers.",
      arch75:
        "Staff: 50 TB / 20K QPS / 100K ingest, split-brain prevention (#08), oversharding pitfalls, fielddata vs doc_values, cross-link #41 sink vs #113 sparse leg.",
    },
    preamble: {
      prompt:
        "Design a managed Elasticsearch search cluster (Elastic Cloud / Amazon OpenSearch style) holding 50 TB of indexed documents, serving 20K peak search queries per second and ingesting 100K documents per second. Cover cluster node roles, sharding and replication, inverted-index internals, bulk indexing with backpressure, query scatter-gather, ILM tiering, cluster state management, and JVM/circuit-breaker failure modes.",
      clarifyingQuestions: [
        {
          question: "Is this Elasticsearch-as-product or building Google web search (#12)?",
          why: "#12 is a web-scale crawler + PageRank + index pipeline for the public internet. This problem is operating Elasticsearch as a managed search/log analytics engine — inverted Lucene indices, shard routing, ILM — not designing a new search algorithm from scratch.",
        },
        {
          question: "How does this differ from #41 Log Aggregation where ES is the sink?",
          why: "#41 designs the log pipeline (Kafka → Fluentd → ES). This problem owns the ES cluster itself: shard sizing, tiering, query performance, cluster health. #41 is the producer; #117 is the search infrastructure product.",
        },
        {
          question: "What document types and query patterns?",
          why: "Mixed: structured logs (timestamp + keyword filters + aggregations), full-text product search (BM25 scoring), and tenant-scoped queries. Drives mapping design (text vs keyword), routing strategy, and cache patterns (#12).",
        },
        {
          question: "Consistency vs near-real-time visibility?",
          why: "Elasticsearch is near-real-time (default 1s refresh), not strongly consistent. Bulk backfills tune refresh_interval up; interactive search keeps 1s. Staff probe: search_after vs scroll for deep pagination.",
        },
        {
          question: "Single cluster or multi-tenant SaaS?",
          why: "Multi-tenant SaaS with _routing by tenant_id is the default. Enterprise may get dedicated clusters. Cross-tenant isolation via routing + index aliases, not separate Lucene installs per customer at 10K tenants.",
        },
      ],
      inScope: [
        "Cluster node roles: master-eligible, data, ingest, coordinating",
        "Primary shards, replicas, and custom _routing keys",
        "Inverted index, doc values, refresh interval (NRT)",
        "Bulk indexing API with backpressure and thread pool limits",
        "Query scatter-gather on coordinating nodes",
        "ILM: hot/warm/cold/frozen storage tiers",
        "Cluster state management and split-brain prevention (#08)",
        "JVM heap limits, circuit breakers, fielddata vs doc_values",
      ],
      outOfScope: [
        "Building a web crawler or PageRank (#12 web search engine)",
        "Log shipper / Kafka pipeline design (#41 — ES is downstream sink there)",
        "Vector ANN search (#113 — ES may serve sparse BM25 leg of hybrid, not dense HNSW)",
        "Kibana UI implementation (consume cluster APIs only)",
      ],
      assumptions: [
        "50 TB total indexed data, ~17B documents at 3 KB average",
        "20K peak search QPS, 100K peak document ingest/sec",
        "99.9% cluster availability; RPO 15 min via snapshots",
        "Multi-AZ deployment; 1 replica minimum for HA",
        "Mixed workloads: 70% filter+agg (logs), 30% full-text BM25",
      ],
    },
    probes: [
      {
        question: "Explain the four node roles and when you dedicate each.",
        answer:
          "Master-eligible: holds cluster state, coordinates shard allocation, elects single active master (#08). At scale, 3 dedicated masters (no data) prevent GC pauses on data nodes from destabilizing elections. Data nodes: store shards, execute indexing and search locally. Ingest nodes: run ingest pipelines (grok, enrich) so CPU-heavy parsing does not steal data-node heap. Coordinating nodes: stateless — receive client requests, scatter to shards, merge results. Large clusters (20K QPS) add 10–15 coordinating-only nodes so data nodes never parse HTTP + merge heaps. Small clusters: combined data+ingest+coordinating is fine until thread pool queues grow.",
        level: "senior",
      },
      {
        question: "How do primary shards, replicas, and _routing interact?",
        answer:
          "Primary shard count is fixed at index creation (reindex to change). Document ID (or custom _routing value) → hash(routing) % num_primaries → shard_id. Replicas are copies of primaries for HA and read scaling — queries can hit primary OR replica (load-balanced). _routing key: index all docs for tenant_acme with routing=tenant_acme → they co-locate on one shard. Tenant-scoped query with routing=tenant_acme touches 1 shard instead of 1,250 — critical for 20K QPS. Trade-off: hot tenant on one shard cannot split further without reindex. Staff pitfall: too many primaries (oversharding) — each query fans out to every shard; 5,000 primaries × 20K QPS = catastrophic coordination overhead.",
        level: "senior",
      },
      {
        question: "Walk through inverted index, doc values, and the refresh interval.",
        answer:
          invertedIndexAscii,
        level: "senior",
      },
      {
        question: "How do you ingest 100K documents per second without crashing the cluster?",
        answer:
          bulkIndexingFlow,
        level: "senior",
      },
      {
        question: "Describe query scatter-gather and the fetch phase.",
        answer:
          queryScatterGatherAscii,
        level: "senior",
      },
      {
        question: "Design ILM for a 50 TB log index with 1-year retention.",
        answer:
          ilmPolicy,
        level: "staff",
      },
      {
        question: "How do you prevent split-brain and manage cluster state?",
        answer:
          clusterStateManagement,
        level: "staff",
      },
      {
        question: "What breaks first under JVM heap pressure and how do circuit breakers help?",
        answer:
          "Elasticsearch runs on JVM — heap stores query caches, aggregation buffers, and (if misconfigured) fielddata. Rule: max heap 50% of RAM, cap at ~31 GB (compressed OOPs). Fielddata on analyzed text fields loads entire inverted field into heap per query — forbidden at scale; use keyword sub-field with doc_values instead. Circuit breakers: parent (total heap budget for aggregations), fielddata, request (single query limit). When tripped: query rejected with 503, not OOM kill. Symptoms at 10× traffic: old-gen GC pauses → query latency spikes → coordinating timeouts. Fix: add data nodes, reduce aggregation cardinality, shrink shard count, move to doc_values, increase coordinating tier. Monitoring: jvm.memory.heap.used, circuit_breaker.tripped, thread_pool.rejected.",
        level: "staff",
      },
      {
        question: "How does #113 hybrid search use Elasticsearch?",
        answer:
          "#113 vector DB owns dense HNSW ANN. Hybrid search runs dense + sparse in parallel, merging with RRF. Elasticsearch serves the sparse BM25 leg — keyword matching, SKUs, acronyms that dense embeddings miss. Query coordinator (#113 or application layer) fans out to both ES _search and vector DB /query, then fuses ranks. ES is not the vector store here; it is the inverted-index text retrieval layer. Mapping: text field with standard analyzer + keyword sub-field for exact filters.",
        level: "senior",
      },
      {
        question: "What is the first thing that breaks at 10× ingest?",
        answer:
          "Write thread pool rejection on data nodes — bulk queue exceeds capacity, clients get 429. Second: disk I/O saturation on hot tier during concurrent segment merges. Third: master node overload if auto-create-index churns thousands of small indices. Fix: dedicated ingest nodes, increase refresh_interval, ILM rollover instead of tiny indices, scale hot data nodes horizontally, client-side backoff. Never disable replicas during ingest spikes — loses read HA and does not fix write path.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1 — Single-cluster full-text search",
        description:
          "3-node cluster (combined roles). Single index, fixed shard count. _bulk ingest, match queries, basic replicas. Suitable for < 1 TB, < 1K QPS. Prototype for product catalog search.",
        components: ["3 data nodes", "Single index", "_bulk API", "_search API", "Basic replicas"],
        trigger: "Data exceeds 1 TB, ingest > 10K/sec, or HA requirements across AZs",
      },
      {
        phase: "Phase 2 — Sharded multi-tier cluster",
        description:
          "Dedicated master tier (#08), ingest nodes, coordinating layer. ILM hot/warm rollover. _routing for multi-tenant locality. Thread pool monitoring and bulk backpressure. Snapshot to S3 every 15 min.",
        components: [
          "Dedicated masters",
          "Ingest pipelines",
          "Coordinating nodes",
          "ILM hot/warm",
          "_routing",
          "S3 snapshots",
        ],
        trigger: "50 TB scale, 20K QPS, 100K ingest/sec, cost pressure on storage",
      },
      {
        phase: "Phase 3 — Global managed search platform",
        description:
          "Hot/warm/cold/frozen ILM with searchable snapshots. Cross-cluster replication (#08) for DR. Per-tenant routing and quota enforcement. Query cache (#12) on coordinating nodes. Integration as sparse leg for #113 hybrid. Separate clusters per compliance boundary (PCI vs general).",
        components: [
          "Frozen tier (searchable snapshots)",
          "Cross-cluster replication",
          "Tenant quota API",
          "Query result cache",
          "Hybrid search coordinator (#113)",
        ],
        trigger: "Enterprise multi-region DR, 1-year retention at 50 TB+, hybrid RAG workloads",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Search p99 latency",
          target: "< 200ms (simple) / < 500ms (heavy aggs)",
          rationale: "20K QPS interactive search and dashboard queries",
        },
        {
          metric: "Indexing visibility lag",
          target: "< 5s p99 (refresh_interval=1s + pipeline)",
          rationale: "Logs and events searchable within seconds for incident response (#41)",
        },
        {
          metric: "Cluster availability",
          target: "99.9%",
          rationale: "Search outage blocks #41 log investigation and product search",
        },
        {
          metric: "Snapshot RPO",
          target: "< 15 min",
          rationale: "Primary shard loss recoverable without > 15 min data gap",
        },
        {
          metric: "Bulk reject rate",
          target: "< 0.1% under normal peak",
          rationale: "Sustained 429s mean clients must backoff — ingest lag grows unbounded",
        },
      ],
      incidents: [
        {
          scenario: "Red cluster — primary shard lost on hot node",
          detection: "cluster health: red; unassigned primaries alert; _cat/shards shows MISSING",
          mitigation:
            "If replica exists: wait for automatic promotion. If no replica: restore from latest S3 snapshot to new node. Never delete index. Post-incident: verify replica allocation across AZs",
        },
        {
          scenario: "Circuit breaker storm — all heavy aggs rejected",
          detection: "circuit_breaker.tripped metric spike; 503 on _search; fielddata memory in logs",
          mitigation:
            "Kill long-running tasks (_tasks API). Block offending aggregation dashboard. Increase breaker limit temporarily. Root fix: rewrite query to use keyword + doc_values; add data nodes",
        },
        {
          scenario: "Ingest lag — 30 min backlog during Black Friday catalog update",
          detection: "Indexing rate < ingest rate; thread_pool.bulk.rejected climbing; queue depth high",
          mitigation:
            "Scale ingest + data nodes; set refresh_interval=30s; throttle non-critical indexers; client backoff on 429. ILM rollover to prevent oversized shards mid-bulk",
        },
        {
          scenario: "Split-brain suspected — conflicting master elections",
          detection: "Two nodes claim master; cluster state version divergence; split index routing",
          mitigation:
            "Isolate minority partition (stop nodes); restore from quorum side; never boot full cluster without minimum_master_nodes. Post-mortem: verify dedicated master tier and odd node count",
        },
      ],
      costDrivers: [
        "Hot-tier NVMe storage (50 TB active — largest cost before ILM)",
        "Data node count (replicas double storage + compute)",
        "Frozen/searchable snapshot S3 (cheaper but query latency trade-off)",
        "Coordinating + ingest node fleet for 20K QPS / 100K ingest",
        "Cross-AZ replication bandwidth between data nodes",
      ],
      multiRegion:
        "Primary cluster in region A handles writes. Cross-cluster replication (CCR) to region B for read DR (#08). Search aliases route DR reads to follower indices. Snapshots replicated to S3 cross-region for cold/frozen recovery. Ingest always targets primary; followers lag < 30s for log search. Failover: promote follower, flip alias, accept write on B.",
    },
  } as any,
  title: "Design an Elasticsearch Search Cluster",
  order: 117,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether you are operating Elasticsearch as a managed product or building web search (#12) from scratch. Clarify ingest rate, search QPS, aggregation workloads, and whether #113 hybrid search uses ES as the sparse BM25 leg.</p>
          <ul>
          <li>
            <strong>Document indexing</strong>: Single-doc and bulk (_bulk) ingest with optional ingest
            pipelines (parse, enrich, drop)
          </li>
          <li>
            <strong>Full-text search</strong>: BM25 scoring over analyzed text fields with bool/match/phrase
            queries
          </li>
          <li>
            <strong>Structured filtering</strong>: Term, range, and bool filters on keyword/numeric/date fields
            via doc values
          </li>
          <li>
            <strong>Aggregations</strong>: Metrics (count, avg, percentiles) and bucket (terms, date_histogram)
            for analytics dashboards
          </li>
          <li>
            <strong>Index management</strong>: Create/delete indices, mappings, aliases, index templates, and
            ILM policies
          </li>
          <li>
            <strong>Shard routing</strong>: Custom <code>_routing</code> key for co-locating related documents
            on a single shard
          </li>
          <li>
            <strong>Replication</strong>: Configurable replica count per index for HA and read scaling
          </li>
          <li>
            <strong>Snapshots</strong>: Point-in-time backup and restore to object storage (S3)
          </li>
          <li>
            <strong>Multi-tenancy</strong>: Tenant isolation via routing, aliases, or dedicated indices
          </li>
          <li>
            <strong>Hybrid search integration</strong>: Serve sparse BM25 leg for #113 vector hybrid queries
          </li>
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
          <p>Your interviewer will stress-test the tension between near-real-time search (~1s refresh) and bulk ingest at 100K docs/sec — tuning <code>refresh_interval</code> per index is how you resolve it. ILM tiering controls cost at 50 TB; JVM heap and circuit breakers are what break first at 10× query load.</p>
          <ul>
          <li>
            <strong>Scale</strong>: 50 TB indexed data, 20K peak search QPS, 100K peak document ingest/sec
          </li>
          <li>
            <strong>Latency</strong>: p99 search &lt; 200ms for simple queries; &lt; 500ms for heavy
            aggregations
          </li>
          <li>
            <strong>Near-real-time</strong>: Documents searchable within ~1–5s of ingest (refresh interval
            tunable)
          </li>
          <li>
            <strong>Availability</strong>: 99.9% — replica shards, dedicated masters, multi-AZ allocation
          </li>
          <li>
            <strong>Durability</strong>: Replicated shards + S3 snapshots every 15 min (RPO)
          </li>
          <li>
            <strong>Elasticity</strong>: Add data/ingest/coordinating nodes without downtime (shard
            rebalancing)
          </li>
          <li>
            <strong>Cost efficiency</strong>: ILM tiering moves cold data to searchable snapshots (~10× cheaper
            than hot NVMe)
          </li>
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
          <p>Shard count drives query fan-out — run 50 TB ÷ target shard size before picking hardware. Unpaginated LIST at 500K pods is an OOM risk; coordinating node count follows from peak QPS.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            *Worst-case fan-out assumes no routing — production clusters use _routing and index aliases to
            limit shards touched per query. Target ~40 GB/shard → ~1,250 primaries for 50 TB. With 1 replica,
            ~2,500 shard copies across ~14 hot data nodes. Ingest: 100K docs/sec ÷ 14 nodes ≈ 7K docs/sec/node
            with bulk batching. Query: dedicated coordinating tier absorbs scatter-gather merge; data nodes
            execute ~200 shard-level queries/sec each at peak.
          </p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            Clarify scope first: this designs <strong>Elasticsearch as a managed search product</strong> — not a web crawler (#12) and not the upstream log pipeline (#41). Clients index via <code>_bulk</code> and query via <code>_search</code>; you own cluster health, shard sizing, and ILM.
          </p>
          <p>
            Data partitions into Lucene shards on data nodes; a dedicated master tier holds cluster state (#08). Coordinating nodes scatter queries to shards and merge results — at 20K QPS you scale coordinators horizontally without adding shard storage.
          </p>
          <p>
            I draw write path (ingest nodes → bulk → data shards) and read path (coordinator → scatter-gather → merge). #113 may consume ES as the <strong>sparse BM25 leg</strong> of hybrid semantic search — dense HNSW stays in the vector DB.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say: &quot;ES-as-product, not Google search.&quot; If they mention oversharding, warn that 1,250 primaries × 20K QPS is catastrophic fan-out without <code>_routing</code> — tenant queries should hit one shard, not all.</p>
          </div>
          <section>
            <h3>Query Scatter-Gather</h3>
            <AsciiDiagram diagram={queryScatterGatherAscii} />
          </section>
          <section>
            <h3>Inverted Index Internals</h3>
            <AsciiDiagram diagram={invertedIndexAscii} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Next we walk through each box. Node roles and shard routing are senior bread-and-butter — have split-brain prevention and the fielddata trap ready for staff depth.</p>
          <section>
            <p>At scale, dedicate masters and coordinators — data-node GC must not destabilize cluster elections.</p>
            <h3>1. Cluster Node Roles ⭐</h3>
            <ul>
              <li>
                <strong>Master-eligible</strong>: Maintains cluster state (indices, mappings, shard allocation).
                Only one active master (#08 leader election). 3 dedicated nodes at scale; odd count prevents
                split-brain.
              </li>
              <li>
                <strong>Data</strong>: Stores shard data on local disk (NVMe hot, HDD warm/cold). Executes
                indexing and shard-local search. JVM heap 50% RAM, max ~31 GB.
              </li>
              <li>
                <strong>Ingest</strong>: Runs ingest pipelines before docs reach data shards. Offloads grok/geoip
                CPU from data nodes during 100K/sec ingest.
              </li>
              <li>
                <strong>Coordinating</strong>: Stateless HTTP entry point. Scatter-gather, merge, sort. Scale
                horizontally for 20K QPS without adding shard storage.
              </li>
            </ul>
          </section>

          <section>
            <p>Primary count is fixed at index creation — <code>_routing</code> co-locates tenant docs so queries touch one shard instead of thousands.</p>
            <h3>2. Sharding, Replicas & Routing (#09)</h3>
            <CodeBlock
              language="text"
              code={`Index creation (shard count immutable without reindex):
  PUT /products
  { "settings": { "number_of_shards": 32, "number_of_replicas": 1 } }

Document routing:
  shard_id = hash(_routing ?? _id) % number_of_shards

  POST /products/_doc/123?routing=tenant_acme
  → always lands on same shard for tenant_acme

Query with routing (single-shard):
  GET /products/_search?routing=tenant_acme
  { "query": { "match": { "title": "laptop" } } }

Replica reads: coordinating node round-robins shard copies for load balance.
Never set replicas=0 in production — primary loss = red cluster + data at risk.`}
            />
          </section>

          <section>
            <p>429 on bulk means back off — more parallel workers without thread pool headroom makes rejection worse.</p>
            <h3>3. Bulk Indexing & Backpressure</h3>
            <CodeBlock language="text" code={bulkIndexingFlow} />
            <p>
              Thread pools on each data node: <code>write</code>, <code>bulk</code>, <code>search</code>. When
              queue is full, ES returns 429 — clients must backoff. Staff probe: increasing bulk workers beyond
              thread pool capacity makes rejection worse, not better.
            </p>
          </section>

          <section>
            <p>ILM moves cold data to searchable snapshots — ~10× cheaper than hot NVMe for year-long retention.</p>
            <h3>4. ILM Tiering (Hot / Warm / Cold / Frozen)</h3>
            <CodeBlock language="text" code={ilmPolicy} />
          </section>

          <section>
            <p>Odd-count dedicated masters and minimum_master_nodes prevent split-brain — never let data nodes be master-eligible at 50 TB scale.</p>
            <h3>5. Cluster State & Split-Brain Prevention (#08)</h3>
            <CodeBlock language="text" code={clusterStateManagement} />
          </section>

          <section>
            <p>doc_values on keyword fields for aggs; never enable fielddata on analyzed text at this scale.</p>
            <h3>6. JVM, Circuit Breakers & fielddata vs doc_values</h3>
            <ul>
              <li>
                <strong>doc_values</strong>: Columnar on-disk storage for sort, aggregation, scripting on
                keyword/numeric fields. Default on since ES 5.x. No heap load per query.
              </li>
              <li>
                <strong>fielddata</strong>: Legacy — loads entire text field into heap. Disabled by default;
                enabling on analyzed text at 50 TB scale causes OOM. Use <code>title.keyword</code> sub-field
                instead.
              </li>
              <li>
                <strong>Circuit breakers</strong>: Parent breaker caps aggregation memory. Trips → 503 rejection,
                not node crash. Tune <code>indices.breaker.total.limit</code> (default 70% heap).
              </li>
              <li>
                <strong>Query cache (#12)</strong>: Cache filter bitsets on shard. Invalidate on segment merge.
                Coordinating node can cache repeated tenant queries with short TTL.
              </li>
            </ul>
          </section>

          <section>
            <p>#12 builds search from scratch; #41 owns the log pipeline; #113 owns dense vectors — ES is the inverted-index engine product.</p>
            <h3>7. Relationship to Adjacent Problems</h3>
            <ul>
              <li>
                <strong>#12 Web Search Engine</strong>: Crawler, indexer, PageRank — builds a new search system
                from scratch. #117 operates Elasticsearch/Lucene as the engine product.
              </li>
              <li>
                <strong>#41 Log Aggregation</strong>: Kafka → shipper → ES sink. #41 owns the pipeline; #117
                owns cluster sizing, ILM, and query SLOs for that sink.
              </li>
              <li>
                <strong>#113 Vector Database</strong>: Dense HNSW ANN. ES provides sparse BM25 for hybrid RRF
                fusion — not a replacement for vector search.
              </li>
            </ul>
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
          <p>Elasticsearch APIs are index-centric — show bulk ingest with <code>_routing</code> for tenant locality, then search with bool filters on keyword fields. Always paginate LIST; deep pages use <code>search_after</code>, not <code>from/size</code>.</p>
          <section>
            <h3>Bulk Index Documents</h3>
            <CodeBlock
              language="http"
              code={`POST /events-2026.06.30/_bulk
Content-Type: application/x-ndjson

{"index":{"_id":"evt_1001","routing":"tenant_acme"}}
{"@timestamp":"2026-06-30T14:00:00Z","tenant_id":"tenant_acme","level":"ERROR","message":"payment timeout"}
{"index":{"_id":"evt_1002","routing":"tenant_acme"}}
{"@timestamp":"2026-06-30T14:00:01Z","tenant_id":"tenant_acme","level":"INFO","message":"retry succeeded"}

Response: 200 OK
{
  "took": 38,
  "errors": false,
  "items": [
    { "index": { "_index": "events-2026.06.30", "_id": "evt_1001", "status": 201, "result": "created" } },
    { "index": { "_index": "events-2026.06.30", "_id": "evt_1002", "status": 201, "result": "created" } }
  ]
}`}
            />
          </section>
          <section>
            <h3>Search with Filters and Aggregations</h3>
            <CodeBlock
              language="http"
              code={`GET /events-2026.06.30/_search?routing=tenant_acme
Content-Type: application/json

{
  "size": 20,
  "query": {
    "bool": {
      "must": [{ "match": { "message": "payment timeout" } }],
      "filter": [
        { "term": { "tenant_id": "tenant_acme" } },
        { "range": { "@timestamp": { "gte": "now-1h" } } }
      ]
    }
  },
  "aggs": {
    "errors_per_minute": {
      "date_histogram": { "field": "@timestamp", "fixed_interval": "1m" },
      "aggs": { "error_count": { "value_count": { "field": "_id" } } }
    }
  },
  "sort": [{ "@timestamp": "desc" }],
  "track_total_hits": true
}

Response: 200 OK
{
  "took": 47,
  "hits": {
    "total": { "value": 3, "relation": "eq" },
    "hits": [{ "_id": "evt_1001", "_score": 4.2, "_source": { ... } }]
  },
  "aggregations": { "errors_per_minute": { "buckets": [...] } }
}`}
            />
          </section>
          <section>
            <h3>Index Template + ILM Policy</h3>
            <CodeBlock
              language="http"
              code={`PUT _index_template/logs-template
{
  "index_patterns": ["logs-*"],
  "template": {
    "settings": {
      "number_of_shards": 8,
      "number_of_replicas": 1,
      "index.lifecycle.name": "logs-hot-warm-cold-frozen",
      "index.lifecycle.rollover_alias": "logs-write",
      "refresh_interval": "1s"
    },
    "mappings": {
      "properties": {
        "@timestamp": { "type": "date" },
        "tenant_id":    { "type": "keyword" },
        "message":      { "type": "text", "fields": { "keyword": { "type": "keyword" } } },
        "level":        { "type": "keyword" }
      }
    }
  }
}`}
            />
          </section>
          <section>
            <h3>Cluster Health & Shard Allocation</h3>
            <CodeBlock
              language="http"
              code={`GET /_cluster/health
Response: { "status": "green", "number_of_nodes": 21, "active_shards": 2500, ... }

GET /_cat/shards/events-2026.06.30?v&h=index,shard,prirep,state,docs,store,node
→ verify even distribution across AZs

PUT /_cluster/settings
{ "persistent": { "cluster.routing.allocation.enable": "all" } }
# Use "none" during rolling maintenance to prevent rebalance thrash`}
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
          <section>
            <h3>Index Mapping (Logs)</h3>
            <CodeBlock
              language="json"
              code={`{
  "mappings": {
    "properties": {
      "@timestamp": { "type": "date" },
      "tenant_id":    { "type": "keyword" },
      "service":      { "type": "keyword" },
      "level":        { "type": "keyword" },
      "trace_id":     { "type": "keyword" },
      "message": {
        "type": "text",
        "analyzer": "standard",
        "fields": {
          "keyword": { "type": "keyword", "ignore_above": 256 }
        }
      },
      "duration_ms":  { "type": "long" },
      "geo":          { "type": "geo_point" }
    }
  }
}

Design rules:
  - text for full-text search (inverted index)
  - keyword for filters, aggs, routing (#09)
  - Avoid dynamic mapping in production — explicit templates prevent mapping explosions`}
            />
          </section>
          <section>
            <h3>Index Naming & Aliases</h3>
            <CodeBlock
              language="text"
              code={`logs-2026.06.30     ← concrete index (ILM rollover target)
logs-write           ← alias → current write index (rollover)
logs-read            ← alias → last 7 days of indices (search)
tenant_acme-*        ← filtered alias for enterprise tenant

Rollover trigger: index > 50 GB OR age > 1 day
→ ILM creates logs-2026.07.01, moves logs-write alias`}
            />
          </section>
          <section>
            <h3>Cluster State (Master-Managed Metadata)</h3>
            <CodeBlock
              language="text"
              code={`Cluster state includes:
  - indices: { name, settings, mappings, aliases }
  - routing_table: shard_id → [node_ids] (primaries + replicas)
  - nodes: { id, roles, attributes (tier: hot/warm/cold) }
  - blocks: read-only flags (disk watermark flood stage)

Persisted to disk on master; gossiped to all nodes on every version bump.
Large cluster state (> 10K shards) slows master — another reason to avoid oversharding.`}
            />
          </section>
          <section>
            <h3>Snapshot Repository (S3)</h3>
            <CodeBlock
              language="json"
              code={`PUT _snapshot/s3-repo/daily-2026.06.30
{
  "indices": "logs-*",
  "ignore_unavailable": true,
  "include_global_state": false
}

Restore (DR):
  POST _snapshot/s3-repo/daily-2026.06.30/_restore
  { "indices": "logs-2026.06.30", "rename_pattern": "(.+)", "rename_replacement": "restored-$1" }`}
            />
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
          <section>
            <h3>Fault Tolerance Scenarios</h3>
            <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />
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
          <section>
            <h3>Pagination: search_after vs scroll vs from/size</h3>
            <p>
              <code>from/size</code> breaks at deep pages (10K+) — coordinating node sorts entire heap.
              <code>scroll</code> deprecated for user-facing search; OK for batch reindex.{" "}
              <code>search_after</code> with sort tiebreaker (<code>_shard_doc</code>) is the production pattern
              for deep pagination at 20K QPS.
            </p>
          </section>
          <section>
            <h3>Mapping Explosion</h3>
            <p>
              Dynamic mapping of high-cardinality fields (e.g., <code>user_agent</code> as keyword with millions
              of unique values) bloats cluster state and slows aggregations. Use{" "}
              <code>index.mapping.total_fields.limit</code> and reject unknown fields in production templates.
            </p>
          </section>
          <section>
            <h3>Security & Multi-Tenancy</h3>
            <p>
              Document-level security (Elastic Shield) or index-per-tenant for regulated workloads. At minimum:
              mandatory <code>tenant_id</code> filter on every query, enforced in API gateway — not trusting
              client queries alone. <code>_routing</code> co-locates tenant data for performance isolation.
            </p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Clarify: ES-as-product vs #12 web search vs #41 log… (5 min)</li>
                <li>node roles: dedicated masters, data, ingest,… (6 min)</li>
                <li>Shard sizing: 50 TB ÷ 40 GB</li>
                <li>~1,250 primaries; warn… (5 min)</li>
                <li>Inverted index + doc values; never fielddata on text (5 min)</li>
                <li>Bulk ingest: batch size, backoff on 429,… (4 min)</li>
              </ul>
            </li>
              <li>Clarify: ES-as-product vs #12 web search vs #41 log pipeline sink.</li>
              <li>Draw node roles: dedicated masters, data, ingest, coordinating.</li>
              <li>Shard sizing: 50 TB ÷ 40 GB → ~1,250 primaries; warn on oversharding fan-out.</li>
              <li>Inverted index + doc values; never fielddata on text.</li>
              <li>Bulk ingest: batch size, backoff on 429, refresh_interval tuning.</li>
              <li>Scatter-gather query path; _routing for tenant locality.</li>
              <li>ILM hot/warm/cold/frozen for cost at 50 TB.</li>
              <li>Split-brain: 3 masters, minimum_master_nodes (#08).</li>
              <li>Circuit breakers and JVM heap — what breaks at 10× load.</li>
              <li>Cross-link #113 sparse leg for hybrid search.</li>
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
          <section>
            <h3>More Shards vs Larger Shards</h3>
            <p>
              More primaries → better parallel indexing per node but worse query fan-out (every shard queried).
              Fewer, larger shards (50 GB) → fewer internal sub-queries but harder rebalance and slower recovery.
              Sweet spot: 20–50 GB/shard, ~1,250 primaries for 50 TB. Reindex to change count — plan upfront.
            </p>
          </section>
          <section>
            <h3>refresh_interval: 1s vs 30s vs -1</h3>
            <p>
              1s: near-real-time for interactive search and #41 log tailing. 30s: 3× indexing throughput during
              bulk backfill. -1: manual refresh only — maximum ingest, zero NRT. Toggle per index via ILM phase,
              not cluster-wide.
            </p>
          </section>
          <section>
            <h3>Replicas for Read Scale vs Storage Cost</h3>
            <p>
              Each replica doubles storage and indexing work (replicate to all copies). 1 replica: HA + 2× read
              capacity. 2 replicas: 3× cost for hot indices with heavy search. Frozen tier uses searchable
              snapshots with minimal replicas — trade latency for cost.
            </p>
          </section>
          <section>
            <h3>Index-per-Tenant vs Shared Index with Routing</h3>
            <p>
              Index-per-tenant: strong isolation, easy delete, but cluster state explodes at 10K tenants (10K
              indices × shards). Shared index + <code>_routing</code>: fewer shards, better density, but noisy
              neighbor risk if one tenant floods ingest. Enterprise: dedicated cluster; SMB: shared with quotas.
            </p>
          </section>
          <section>
            <h3>Elasticsearch vs #113 for Hybrid Search</h3>
            <p>
              ES excels at BM25 keyword retrieval; #113 excels at dense semantic similarity. Hybrid RRF needs
              both. Do not force ES dense_vector at billion scale without careful HNSW tuning — that overlaps
              #113&apos;s domain. Clean separation: ES = sparse leg, vector DB = dense leg, app fuses.
            </p>
          </section>
          <section>
            <h3>Combined vs Dedicated Node Roles</h3>
            <p>
              Combined roles simplify small clusters (3 nodes). At 50 TB / 20K QPS, dedicated masters prevent
              split-brain during data-node GC; dedicated coordinating prevents merge heap from starving indexing;
              dedicated ingest isolates pipeline CPU. Cost: more nodes, but predictable blast radius per role.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
