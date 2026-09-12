import Link from "@/components/link";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, queryScatterGatherAscii, invertedIndexAscii } from "./ascii";

const capacityRows = [
  { metric: "Total indexed data", calculation: "Given", value: "50 TB" },
  { metric: "Peak search queries / sec", calculation: "Given", value: "20K" },
  { metric: "Peak document ingest / sec", calculation: "Given", value: "100K docs/sec" },
  { metric: "Avg document size", calculation: "Logs average ~2 KB and product docs average ~5 KB, using 3 KB on average", value: "~3 KB" },
  { metric: "Total documents (approx)", calculation: "50 TB ÷ 3 KB", value: "~17B docs" },
  { metric: "Target shard size", calculation: "Best practice 20-50 GB/shard", value: "~40 GB/shard" },
  { metric: "Primary shards needed", calculation: "50 TB ÷ 40 GB", value: "~1,250 primaries" },
  { metric: "Replica factor", calculation: "1 replica for HA + read scale", value: "2× total (2.5 PB raw)" },
  { metric: "Data nodes (hot tier)", calculation: "50 TB ÷ 8 TB usable/node", value: "~7 hot nodes (+ replicas → ~14)" },
  { metric: "Ingest throughput (raw)", calculation: "100K × 3 KB", value: "~300 MB/sec" },
  { metric: "Query fan-out per request", calculation: "1,250 shards × 20K QPS (worst case)", value: "25M shard queries/sec*" },
  { metric: "Coordinating nodes", calculation: "20K QPS ÷ 2K per node", value: "~10-15 coordinating nodes" },
  { metric: "JVM heap per data node", calculation: "50% RAM, max 32 GB (compressed pointers)", value: "31 GB heap on 64 GB nodes" },
];

const ftRows = [
  {
    concern: "Split-brain where two masters elect simultaneously",
    solution:
      "Dedicated master-eligible nodes (3 or 5, never an even count). Configure discovery.zen.minimum_master_nodes = (N/2)+1 following leader election principles. Prefer Elastic 7+ with voting-only master nodes, and never let data nodes be master-eligible at scale.",
  },
  {
    concern: "Yellow cluster with unassigned replica shards",
    solution:
      "Add data nodes or reduce replica count temporarily. Check disk watermark thresholds because flood stage blocks allocation. Enforce shard allocation awareness to spread replicas across availability zones following replication best practices. Use cluster reroute API for manual rebalances.",
  },
  {
    concern: "Red cluster when a primary shard is lost",
    solution:
      "Restore from S3 snapshots. If a replica exists on another node, promote replica to primary automatically. Never delete an index to resolve a red cluster because that causes permanent data loss. Run snapshots every 15 minutes for critical indices.",
  },
  {
    concern: "Circuit breaker trips due to query out-of-memory risks",
    solution:
      "Parent circuit breaker limits total JVM heap for aggregations. Reduce aggregation cardinality by enforcing terms size limits. Avoid fielddata by using keyword sub-fields and doc_values. Cancel long-running queries via the tasks API, and add data nodes or reduce shard count as needed.",
  },
  {
    concern: "Bulk indexing overwhelms cluster",
    solution:
      "Apply backpressure by returning HTTP 429 from coordinating nodes when thread pools saturate. Clients execute exponential backoff. Tune bulk batches to 5-15 MB or 1K-5K documents. Increase refresh_interval to 30s during bulk operations, and deploy dedicated ingest nodes with index lifecycle rollover.",
  },
  {
    concern: "Hot node disk full causing blocked indexing",
    solution:
      "Trigger ILM rollover to a new index when size exceeds 50 GB or age exceeds 1 day. Migrate older indices to warm and cold tiers. Configure low, high, and flood stage disk watermark alerts. Force-merge read-only warm indices to reclaim segment space.",
  },
  {
    concern: "Cross-tenant query scans all shards",
    solution:
      "Use the _routing key (tenant_id) at index time so tenant queries hit a single shard. Provision dedicated indices for enterprise tenants. Use alias filters on tenant_id for shared indices, and cache frequent queries at the coordinating layer using caching best practices.",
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
  1. Batch 3-5K docs or 5-15 MB per bulk request
  2. 8-16 parallel bulk workers per ingest pipeline (tune to thread pool)
  3. Set refresh_interval: 30s during backfill; restore 1s after
  4. Use _routing for co-located tenant docs
  5. On 429 / EsRejectedExecutionException: exponential backoff (1s, 2s, 4s...)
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
Cold: searchable snapshots on S3: 10× cheaper storage, higher latency OK
Frozen: coldest tier, cache-on-read, compliance retention without hot-node cost`;

const clusterStateManagement = `Cluster State (master node responsibility):

  Contents: index definitions, mappings, aliases, shard routing table,
            ILM policies, ingest pipelines, persistent cluster settings

  Update flow:
    1. Master receives create-index / mapping change / shard started event
    2. Validates (shard limits, mapping conflicts)
    3. Publishes new cluster state version to all nodes
    4. Data nodes apply allocation: move or create shards

  Split-brain prevention (consensus and replication):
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
        "Staff: 50 TB / 20K QPS / 100K ingest, split-brain prevention through leader election, oversharding pitfalls, fielddata vs doc_values, and positioning as a log aggregation sink vs vector hybrid search sparse leg.",
    },
    preamble: {
      prompt:
        "Design a managed Elasticsearch search cluster (Elastic Cloud / Amazon OpenSearch style) holding 50 TB of indexed documents, serving 20K peak search queries per second and ingesting 100K documents per second. Cover cluster node roles, sharding and replication, inverted-index internals, bulk indexing with backpressure, query scatter-gather, ILM tiering, cluster state management, and JVM/circuit-breaker failure modes.",
      clarifyingQuestions: [
        {
          question: "Is this Elasticsearch-as-product or building Google web search?",
          why: "Web Search Engine is a web-scale crawler, PageRank, and indexing pipeline for the public internet. This problem focuses on operating Elasticsearch as a managed search and log analytics engine with inverted Lucene indices, shard routing, and ILM rather than designing a search algorithm from scratch.",
        },
        {
          question: "How does this differ from Log Aggregation where Elasticsearch serves as the sink?",
          why: "Log Aggregation designs the ingestion pipeline from Kafka and log shippers to Elasticsearch. This problem owns the Elasticsearch cluster itself, including shard sizing, tiering, query performance, and cluster health. Log Aggregation is the upstream producer, while this problem is the search infrastructure product.",
        },
        {
          question: "What document types and query patterns?",
          why: "Mixed: structured logs with timestamp and keyword filters plus aggregations, full-text product search with BM25 scoring, and tenant-scoped queries. This drives mapping design (text versus keyword), routing strategy, and cache invalidation patterns.",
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
        "Cluster state management and split-brain prevention",
        "JVM heap limits, circuit breakers, fielddata vs doc_values",
      ],
      outOfScope: [
        "Building a web crawler or PageRank (Web Search Engine)",
        "Log shipper and Kafka pipeline design (Log Aggregation serves as the upstream producer)",
        "Vector ANN search (Vector Database serves dense HNSW, while Elasticsearch serves the sparse BM25 leg)",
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
          "Master-eligible nodes hold cluster state, coordinate shard allocation, and elect a single active master using quorum consensus. At scale, 3 dedicated masters with no data storage prevent garbage collection pauses on data nodes from destabilizing elections. Data nodes store shards and execute indexing and search locally. Ingest nodes run ingest pipelines (such as grok parsing and geo enrichment) so CPU-heavy parsing does not steal heap from data nodes. Coordinating nodes are stateless: they receive client requests, scatter to shards, and merge results. Large clusters at 20K QPS add 10 to 15 coordinating-only nodes so data nodes never parse HTTP or merge heaps. In smaller clusters, combining data, ingest, and coordinating roles is acceptable until thread pool queues grow.",
        level: "senior",
      },
      {
        question: "How do primary shards, replicas, and _routing interact?",
        answer:
          "Primary shard count is fixed at index creation and requires reindexing to change. The document identifier or custom _routing value hashes to a shard ID via hash(routing) % num_primaries. Replicas are copies of primaries for high availability and read scaling, and queries load-balance across primaries and replicas. Setting _routing to tenant_acme co-locates all documents for that tenant on a single shard, so tenant-scoped queries touch 1 shard instead of 1,250, which is critical for 20K QPS. The trade-off is that a hot tenant on one shard cannot split further without reindexing. A common staff pitfall is oversharding with too many primaries, where every query fans out across every shard; for instance, 5,000 primaries at 20K QPS produces catastrophic coordination overhead.",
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
          "Elasticsearch runs on the JVM, where heap stores query caches, aggregation buffers, and (if misconfigured) fielddata. The golden rule is capping heap at 50% of RAM up to ~31 GB to maintain compressed object pointers. Fielddata on analyzed text fields loads the entire inverted field into heap per query, which is forbidden at scale; use keyword sub-fields with doc_values instead. Circuit breakers include the parent breaker (total heap budget for aggregations), fielddata breaker, and request breaker for single query limits. When tripped, queries are rejected with HTTP 503 rather than crashing the node with an OOM error. Under 10× traffic spikes, old-generation garbage collection pauses cause query latency spikes and coordinating timeouts. Mitigations include adding data nodes, reducing aggregation cardinality, shrinking shard count, moving to doc_values, and expanding the coordinating tier while monitoring jvm.memory.heap.used, circuit_breaker.tripped, and thread_pool.rejected.",
        level: "staff",
      },
      {
        question: "How does hybrid search use Elasticsearch alongside a vector database?",
        answer:
          "The vector database manages dense HNSW approximate nearest neighbor search, while hybrid search runs dense and sparse retrieval in parallel and merges results using Reciprocal Rank Fusion (RRF). Elasticsearch serves the sparse BM25 leg for keyword matching, SKUs, and acronyms that dense embeddings frequently miss. A query coordinator in the vector database or application layer fans out to both Elasticsearch _search and the vector database query endpoint, then fuses rankings. Elasticsearch is not the primary vector store in this architecture; it operates as the inverted-index text retrieval layer with standard text analyzers and keyword sub-fields for exact filters.",
        level: "senior",
      },
      {
        question: "What is the first thing that breaks at 10× ingest?",
        answer:
          "The first failure is write thread pool rejection on data nodes, where the bulk queue exceeds capacity and clients receive HTTP 429 responses. The second is disk I/O saturation on the hot tier during concurrent Lucene segment merges. The third is master node overload if automatic index creation churns thousands of small indices. Mitigations include provisioning dedicated ingest nodes, increasing refresh_interval, using ILM rollover instead of creating tiny indices, scaling hot data nodes horizontally, and enforcing client-side backoff. Replicas should never be disabled during ingest spikes because doing so sacrifices read high availability without fixing the write path bottleneck.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Single-cluster full-text search",
        description:
          "3-node cluster with combined roles, a single index, and fixed shard count. Supports _bulk ingest, match queries, and basic replicas. Suitable for datasets under 1 TB and under 1K QPS as a product catalog search prototype.",
        components: ["3 data nodes", "Single index", "_bulk API", "_search API", "Basic replicas"],
        trigger: "Data exceeds 1 TB, ingest > 10K/sec, or HA requirements across AZs",
      },
      {
        phase: "Phase 2: Sharded multi-tier cluster",
        description:
          "Dedicated master tier with leader election, ingest nodes, and a coordinating layer. ILM hot and warm rollover, _routing for multi-tenant locality, thread pool monitoring with bulk backpressure, and S3 snapshots every 15 minutes.",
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
        phase: "Phase 3: Global managed search platform",
        description:
          "Hot, warm, cold, and frozen ILM with searchable snapshots. Cross-cluster replication for disaster recovery, per-tenant routing with quota enforcement, query result caching on coordinating nodes, and integration as the sparse leg for vector hybrid search. Separate clusters isolate compliance boundaries such as PCI versus general workloads.",
        components: [
          "Frozen tier (searchable snapshots)",
          "Cross-cluster replication",
          "Tenant quota API",
          "Query result cache",
          "Hybrid search coordinator",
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
          rationale: "Logs and events searchable within seconds for incident response in log platforms",
        },
        {
          metric: "Cluster availability",
          target: "99.9%",
          rationale: "Search outage blocks log analytics and production search",
        },
        {
          metric: "Snapshot RPO",
          target: "< 15 min",
          rationale: "Primary shard loss recoverable without > 15 min data gap",
        },
        {
          metric: "Bulk reject rate",
          target: "< 0.1% under normal peak",
          rationale: "Sustained 429s mean clients must back off, causing ingest lag to grow unbounded",
        },
      ],
      incidents: [
        {
          scenario: "Red cluster when primary shard is lost on hot node",
          detection: "cluster health: red; unassigned primaries alert; _cat/shards shows MISSING",
          mitigation:
            "If replica exists: wait for automatic promotion. If no replica: restore from latest S3 snapshot to new node. Never delete index. Post-incident: verify replica allocation across AZs",
        },
        {
          scenario: "Circuit breaker storm when heavy aggregations are rejected",
          detection: "circuit_breaker.tripped metric spike; 503 on _search; fielddata memory in logs",
          mitigation:
            "Kill long-running tasks (_tasks API). Block offending aggregation dashboard. Increase breaker limit temporarily. Root fix: rewrite query to use keyword + doc_values; add data nodes",
        },
        {
          scenario: "Ingest lag with a 30-minute backlog during peak catalog updates",
          detection: "Indexing rate < ingest rate; thread_pool.bulk.rejected climbing; queue depth high",
          mitigation:
            "Scale ingest + data nodes; set refresh_interval=30s; throttle non-critical indexers; client backoff on 429. ILM rollover to prevent oversized shards mid-bulk",
        },
        {
          scenario: "Split-brain suspected from conflicting master elections",
          detection: "Two nodes claim master; cluster state version divergence; split index routing",
          mitigation:
            "Isolate minority partition (stop nodes); restore from quorum side; never boot full cluster without minimum_master_nodes. Post-mortem: verify dedicated master tier and odd node count",
        },
      ],
      costDrivers: [
        "Hot-tier NVMe storage (50 TB active, largest cost before ILM)",
        "Data node count (replicas double storage + compute)",
        "Frozen/searchable snapshot S3 (cheaper but query latency trade-off)",
        "Coordinating + ingest node fleet for 20K QPS / 100K ingest",
        "Cross-AZ replication bandwidth between data nodes",
      ],
      multiRegion:
        "Primary cluster in region A handles writes. Cross-cluster replication (CCR) to region B provides read disaster recovery. Search aliases route disaster-recovery reads to follower indices, and snapshots replicate to cross-region S3 buckets for cold and frozen tier recovery. Ingest always targets the primary, while followers lag under 30 seconds for log searches. On failover, promote the follower, flip the alias, and accept writes in region B.",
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
          <p>
            Start by asking your interviewer whether you are operating Elasticsearch as a managed product or building a <Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Web Search Engine</Link> from scratch. Clarify ingest rate, search QPS, aggregation workloads, and whether a <Link prefetch={false} href="/system-design/problems/113-vector-database-semantic-search" className="content-internal-link">Vector Database & Semantic Search</Link> system uses Elasticsearch as the sparse BM25 leg.
          </p>
          <ul>
            <li>
              <strong>Document indexing</strong>: Single-document and bulk (<code>_bulk</code>) ingest with optional ingest pipelines for parsing, enrichment, and filtering.
            </li>
            <li>
              <strong>Full-text search</strong>: BM25 scoring over analyzed text fields with bool, match, and phrase queries.
            </li>
            <li>
              <strong>Structured filtering</strong>: Term, range, and bool filters on keyword, numeric, and date fields via doc values.
            </li>
            <li>
              <strong>Aggregations</strong>: Metrics (count, average, percentiles) and bucket aggregations (terms, date_histogram) for analytics dashboards.
            </li>
            <li>
              <strong>Index management</strong>: Create and delete indices, mappings, aliases, index templates, and ILM policies.
            </li>
            <li>
              <strong>Shard routing</strong>: Custom <code>_routing</code> key for co-locating related documents on a single shard.
            </li>
            <li>
              <strong>Replication</strong>: Configurable replica count per index for high availability and read scaling.
            </li>
            <li>
              <strong>Snapshots</strong>: Point-in-time backup and restore to object storage (Amazon S3).
            </li>
            <li>
              <strong>Multi-tenancy</strong>: Tenant isolation through routing, aliases, or dedicated indices.
            </li>
            <li>
              <strong>Hybrid search integration</strong>: Serve the sparse BM25 leg for <Link prefetch={false} href="/system-design/problems/113-vector-database-semantic-search" className="content-internal-link">Vector Database & Semantic Search</Link> hybrid queries.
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
          <p>
            Interviewers frequently stress-test the operational tension between near-real-time search (~1s refresh) and bulk ingestion at 100K docs/sec. Tuning <code>refresh_interval</code> per index resolves this trade-off. Index lifecycle management tiering controls storage costs at 50 TB, while JVM heap saturation and circuit breaker trips represent the primary failure points under 10× query load.
          </p>
          <ul>
            <li>
              <strong>Scale</strong>: 50 TB indexed data, 20K peak search QPS, and 100K peak document ingest/sec.
            </li>
            <li>
              <strong>Latency</strong>: p99 search latency &lt; 200ms for simple queries and &lt; 500ms for heavy aggregations.
            </li>
            <li>
              <strong>Near-real-time</strong>: Documents searchable within ~1 to 5 seconds of ingestion with tunable refresh intervals.
            </li>
            <li>
              <strong>Availability</strong>: 99.9% uptime backed by replica shards, dedicated masters, and multi-AZ allocation.
            </li>
            <li>
              <strong>Durability</strong>: Replicated shards and Amazon S3 snapshots taken every 15 minutes to guarantee recovery point objectives.
            </li>
            <li>
              <strong>Elasticity</strong>: Seamless addition of data, ingest, and coordinating nodes without downtime via background shard rebalancing.
            </li>
            <li>
              <strong>Cost efficiency</strong>: ILM tiering migrates cold data to searchable snapshots, reducing storage costs by approximately 10× compared to hot NVMe.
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
          <p>
            Shard count directly dictates query fan-out, requiring teams to evaluate 50 TB against target shard sizes before provisioning hardware. Unpaginated list queries at high volume introduce severe out-of-memory risks, and coordinating node capacity directly mirrors peak query throughput.
          </p>
          <CapacityTable rows={capacityRows} />
          <p>
            *Worst-case fan-out assumes queries execute without routing, whereas production clusters leverage <code>_routing</code> and index aliases to restrict the number of shards touched per query. Targeting ~40 GB per shard yields approximately 1,250 primary shards for a 50 TB dataset. With 1 replica per shard, roughly 2,500 shard copies distribute across approximately 14 hot data nodes. For ingestion, handling 100K docs/sec across 14 nodes requires roughly 7K docs/sec per node through bulk batching. On the query path, a dedicated coordinating tier absorbs scatter-gather result merging while data nodes process approximately 200 shard-level queries per second each at peak.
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
            Clarify scope early: this system designs <strong>Elasticsearch as a managed search product</strong> rather than a <Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Web Search Engine</Link> or the upstream pipeline in <Link prefetch={false} href="/system-design/problems/41-log-aggregation-search" className="content-internal-link">Log Aggregation & Search</Link>. Clients index documents via <code>_bulk</code> and query via <code>_search</code>, while the platform maintains cluster health, shard sizing, and index lifecycle management.
          </p>
          <p>
            Data partitions into Lucene shards hosted on data nodes, while a dedicated master tier manages cluster state through <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">leader election and consensus</Link>. Coordinating nodes scatter queries across relevant shards and merge results. At 20K QPS, coordinating nodes scale horizontally without requiring additional shard storage.
          </p>
          <p>
            The architecture separates the write path (ingest nodes passing bulk batches to data shards) from the read path (coordinating nodes executing scatter-gather merges). A <Link prefetch={false} href="/system-design/problems/113-vector-database-semantic-search" className="content-internal-link">Vector Database & Semantic Search</Link> platform can also consume this cluster as the <strong>sparse BM25 leg</strong> of hybrid semantic search, preserving dense HNSW search inside the vector database.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">
              Say: &quot;Elasticsearch as a managed service, not a Google web crawler.&quot; If the interviewer mentions oversharding, emphasize that 1,250 primaries at 20K QPS creates catastrophic fan-out without <code>_routing</code>, because tenant queries should target a single shard rather than the entire cluster.
            </p>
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
          <p>
            Next we walk through each component. Node roles and shard routing represent essential core mechanics, while split-brain prevention and JVM fielddata traps demonstrate staff-level depth.
          </p>
          <section>
            <h3>1. Cluster Node Roles ⭐</h3>
            <p>
              At scale, dedicating master and coordinating roles prevents data-node garbage collection pauses from destabilizing cluster elections.
            </p>
            <ul>
              <li>
                <strong>Master-eligible</strong>: Maintains cluster state including indices, mappings, and shard allocations. Only one active master is elected via <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">leader election and consensus</Link>. Three dedicated nodes at scale provide an odd quorum count that prevents split-brain scenarios.
              </li>
              <li>
                <strong>Data</strong>: Stores shard data on local disk (NVMe for hot tiers and HDD for warm or cold tiers). Executes indexing and shard-local search. Limits JVM heap to 50% of RAM, capped at ~31 GB to preserve compressed pointers.
              </li>
              <li>
                <strong>Ingest</strong>: Runs pre-indexing ingestion pipelines before documents reach data shards. Offloads compute-heavy grok parsing and geo-IP lookups from data nodes during 100K docs/sec ingestion bursts.
              </li>
              <li>
                <strong>Coordinating</strong>: Stateless HTTP entry points that handle client requests, scatter queries to shards, and merge and sort result sets. Scales horizontally for 20K QPS without adding redundant shard storage.
              </li>
            </ul>
          </section>

          <section>
            <h3>2. Sharding, Replicas, and Routing</h3>
            <p>
              Primary shard counts are immutable after index creation. Using <code>_routing</code> co-locates tenant documents so queries touch a single shard instead of thousands, as detailed in <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link>.
            </p>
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
Never set replicas=0 in production because primary loss causes a red cluster with data at risk.`}
            />
          </section>

          <section>
            <h3>3. Bulk Indexing and Backpressure</h3>
            <p>
              Receiving HTTP 429 during bulk ingestion indicates thread pool saturation, meaning clients must apply exponential backoff rather than increasing worker concurrency.
            </p>
            <CodeBlock language="text" code={bulkIndexingFlow} />
            <p>
              Each data node maintains dedicated thread pools for <code>write</code>, <code>bulk</code>, and <code>search</code>. When thread queues saturate, Elasticsearch responds with HTTP 429, signaling clients to back off. In senior interviews, emphasize that increasing bulk workers beyond thread pool capacity aggravates rejections instead of improving throughput.
            </p>
          </section>

          <section>
            <h3>4. ILM Tiering (Hot, Warm, Cold, and Frozen)</h3>
            <p>
              Index Lifecycle Management automatically transitions aging indices to searchable snapshots on object storage, reducing storage costs by approximately 10× compared to hot NVMe drives over annual retention cycles.
            </p>
            <CodeBlock language="text" code={ilmPolicy} />
          </section>

          <section>
            <h3>5. Cluster State and Split-Brain Prevention</h3>
            <p>
              Deploying an odd number of dedicated master nodes alongside strict quorum thresholds prevents split-brain conditions, ensuring data nodes never participate in master elections at 50 TB scale, following <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">Replication, Failover, and Leader Election</Link>.
            </p>
            <CodeBlock language="text" code={clusterStateManagement} />
          </section>

          <section>
            <h3>6. JVM, Circuit Breakers, and fielddata vs doc_values</h3>
            <p>
              Enforce doc_values on keyword fields for aggregations and sorting, and strictly disallow fielddata on analyzed text fields at production scale.
            </p>
            <ul>
              <li>
                <strong>doc_values</strong>: Columnar on-disk storage for sorting, aggregations, and scripting on keyword or numeric fields. Enabled by default since Elasticsearch 5.x, avoiding per-query heap overhead.
              </li>
              <li>
                <strong>fielddata</strong>: Legacy mechanism that loads entire analyzed text fields into JVM heap. Disabled by default, enabling fielddata on analyzed text at 50 TB scale triggers immediate out-of-memory errors. Use <code>title.keyword</code> sub-fields with doc_values instead.
              </li>
              <li>
                <strong>Circuit breakers</strong>: Parent breaker caps total aggregation memory. When tripped, requests fail with HTTP 503 instead of crashing the JVM process. Tune <code>indices.breaker.total.limit</code> to roughly 70% of heap.
              </li>
              <li>
                <strong>Query cache</strong>: Caches filter bitsets on shards and invalidates upon segment merges, following <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>. Coordinating nodes can additionally cache repetitive tenant queries with short time-to-live windows.
              </li>
            </ul>
          </section>

          <section>
            <h3>7. Relationship to Adjacent Systems</h3>
            <p>
              Understanding how Elasticsearch integrates with surrounding systems clarifies why it functions as a managed inverted-index engine rather than a general crawler or vector database.
            </p>
            <ul>
              <li>
                <strong><Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Web Search Engine</Link></strong>: Focuses on crawling, HTML document extraction, link graph indexing, and PageRank scoring to construct a search engine from scratch. In contrast, this design operates Elasticsearch and Lucene as a distributed search product.
              </li>
              <li>
                <strong><Link prefetch={false} href="/system-design/problems/41-log-aggregation-search" className="content-internal-link">Log Aggregation & Search</Link></strong>: Focuses on the end-to-end ingestion pipeline across Kafka and shippers into Elasticsearch. Log aggregation owns the ingestion topology, while this design governs cluster sizing, ILM tiering, and query performance for that sink.
              </li>
              <li>
                <strong><Link prefetch={false} href="/system-design/problems/113-vector-database-semantic-search" className="content-internal-link">Vector Database & Semantic Search</Link></strong>: Focuses on dense HNSW approximate nearest neighbor search. Elasticsearch supplies the complementary sparse BM25 retrieval leg for Reciprocal Rank Fusion, functioning alongside rather than replacing vector databases.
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
          <p>
            Elasticsearch APIs are index-centric: demonstrate bulk ingestion with <code>_routing</code> for tenant locality, followed by search requests utilizing bool filters on keyword fields. Always paginate list operations, and use <code>search_after</code> instead of <code>from/size</code> for deep pages.
          </p>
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
            <h3>Index Template and ILM Policy</h3>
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
            <h3>Cluster Health and Shard Allocation</h3>
            <CodeBlock
              language="http"
              code={`GET /_cluster/health
Response: { "status": "green", "number_of_nodes": 21, "active_shards": 2500, ... }

GET /_cat/shards/events-2026.06.30?v&h=index,shard,prirep,state,docs,store,node
→ verify even distribution across AZs

PUT /_cluster/settings
{ "persistent": { "cluster.routing.allocation.enable": "all" } }
# Use "none" during rolling maintenance to prevent rebalance thrashing`}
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
  - keyword for filters, aggregations, and routing
  - Avoid dynamic mapping in production: explicit templates prevent mapping explosions`}
            />
          </section>
          <section>
            <h3>Index Naming and Aliases</h3>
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
Large cluster state (> 10K shards) slows master, reinforcing why oversharding must be avoided.`}
            />
          </section>
          <section>
            <h3>Snapshot Repository (Amazon S3)</h3>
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
              The standard <code>from/size</code> parameter degrades on deep pages exceeding 10,000 documents because the coordinating node must collect and sort the entire heap. The <code>scroll</code> API is deprecated for user-facing search and reserved for batch reindexing. In contrast, <code>search_after</code> combined with a unique sort tiebreaker such as <code>_shard_doc</code> provides an efficient production pattern for deep pagination at 20K QPS.
            </p>
          </section>
          <section>
            <h3>Mapping Explosion</h3>
            <p>
              Dynamic mapping of high-cardinality fields (such as <code>user_agent</code> as a keyword with millions of unique strings) bloats cluster state and slows aggregations. Configure <code>index.mapping.total_fields.limit</code> and strictly reject unknown fields in production templates.
            </p>
          </section>
          <section>
            <h3>Security and Multi-Tenancy</h3>
            <p>
              Document-level security or index-per-tenant isolation for regulated workloads. At minimum, enforce a mandatory <code>tenant_id</code> filter on every query at the API gateway rather than trusting client queries alone. Custom <code>_routing</code> co-locates tenant data for performance isolation.
            </p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute interview structure</strong>
                <ul className="minute-cut-list">
                  <li>Clarify scope: Elasticsearch as a managed service vs web search crawler vs log aggregation sink (5 min)</li>
                  <li>Cluster node roles: dedicated masters, data nodes, ingest pipelines, and coordinating nodes (6 min)</li>
                  <li>Shard sizing and capacity: 50 TB ÷ 40 GB yielding ~1,250 primaries, with warnings on oversharding fan-out (5 min)</li>
                  <li>Inverted index and doc values: why fielddata on text is strictly avoided (5 min)</li>
                  <li>Bulk ingestion: batch sizes, thread pool limits, refresh interval tuning, and exponential backoff on HTTP 429 (4 min)</li>
                </ul>
              </li>
              <li>Scatter-gather query path: coordinating node heap merges and custom <code>_routing</code> for tenant locality.</li>
              <li>ILM tiering: automated transitions across hot, warm, cold, and frozen storage to manage cost at 50 TB.</li>
              <li>Split-brain prevention: 3 dedicated masters, odd node counts, and quorum voting rules.</li>
              <li>Circuit breakers and JVM heap: identifying bottlenecks and failure modes under 10× traffic spikes.</li>
              <li>Hybrid search integration: positioning Elasticsearch as the sparse BM25 leg alongside vector search.</li>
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
              Configuring more primary shards improves parallel indexing per node but increases query fan-out because every shard must execute the query. Conversely, fewer and larger shards (around 50 GB) reduce internal sub-query overhead but slow down shard relocations and node recovery. The ideal target is 20 to 50 GB per shard, producing approximately 1,250 primaries for 50 TB. Because changing primary shard counts requires full reindexing, teams must plan this allocation upfront.
            </p>
          </section>
          <section>
            <h3>refresh_interval: 1s vs 30s vs -1</h3>
            <p>
              A 1-second refresh interval delivers near-real-time visibility for interactive search and log tailing in <Link prefetch={false} href="/system-design/problems/41-log-aggregation-search" className="content-internal-link">Log Aggregation & Search</Link>. A 30-second interval triples indexing throughput during bulk ingest backfills. Setting the interval to -1 disables automatic refreshes entirely, maximizing ingestion speed at the expense of real-time searchability. Teams should toggle these values per index through ILM phases rather than applying cluster-wide overrides.
            </p>
          </section>
          <section>
            <h3>Replicas for Read Scale vs Storage Cost</h3>
            <p>
              Each replica doubles required disk storage and replication network traffic across nodes. Maintaining 1 replica provides high availability and doubles read throughput capacity. Using 2 replicas triples storage costs for hot, heavily queried indices. The frozen storage tier uses searchable snapshots with minimal replicas, trading query latency for significant cost reductions.
            </p>
          </section>
          <section>
            <h3>Index-per-Tenant vs Shared Index with Routing</h3>
            <p>
              An index-per-tenant model guarantees strict physical isolation and simplified data deletion, but cluster state metadata bloats severely at 10,000 tenants. A shared index using <code>_routing</code> minimizes shard count and maximizes hardware density, but introduces noisy-neighbor risks if one tenant floods ingestion. A standard architecture provisions dedicated clusters for enterprise accounts and shared routed indices with strict rate quotas for SMB tenants.
            </p>
          </section>
          <section>
            <h3>Elasticsearch vs Dedicated Vector Databases for Hybrid Search</h3>
            <p>
              Elasticsearch excels at BM25 lexical keyword retrieval, whereas platforms like <Link prefetch={false} href="/system-design/problems/113-vector-database-semantic-search" className="content-internal-link">Vector Database & Semantic Search</Link> excel at dense semantic similarity. Hybrid retrieval using Reciprocal Rank Fusion requires both paradigms. Attempting to use Elasticsearch dense vectors at billion-scale without dedicated vector infrastructure risks performance degradation. The cleanest architecture designates Elasticsearch as the sparse BM25 leg and a vector database as the dense vector leg, allowing the application layer to fuse ranked results.
            </p>
          </section>
          <section>
            <h3>Combined vs Dedicated Node Roles</h3>
            <p>
              Combined node roles simplify small clusters of three nodes. At 50 TB and 20K QPS, dedicating master nodes prevents split-brain scenarios during data-node garbage collection. Dedicated coordinating nodes prevent merge heap allocations from starving indexing threads, and dedicated ingest nodes isolate compute-heavy parsing pipelines. While dedicated roles require more instances, they ensure predictable blast radiuses across workloads.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
