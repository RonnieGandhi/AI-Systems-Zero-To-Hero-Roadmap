import Link from "@/components/link";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList, Formula } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, queryScatterGatherAscii, invertedIndexAscii } from "./ascii";

const capacityRows = [
  { metric: "Total indexed data", calculation: "Given", value: "50 TB" },
  { metric: "Peak search queries / sec", calculation: "Given", value: "20K" },
  { metric: "Peak document ingest / sec", calculation: "Given", value: "100K docs/sec" },
  { metric: "Avg logical document payload", calculation: "Logs average ~2 KB and product docs average ~5 KB, using 3 KB as a planning assumption", value: "~3 KB" },
  { metric: "Logical document count (approx)", calculation: "50 TB ÷ 3 KB, treating the 50 TB planning figure as source equivalent payload", value: "~17B docs" },
  { metric: "Target shard size", calculation: "Recommended range 10-50 GB/shard, with this design targeting ~40 GB/shard", value: "~40 GB/shard" },
  { metric: "Primary shards needed", calculation: "50 TB ÷ 40 GB", value: "~1,250 primaries" },
  { metric: "Replica factor", calculation: "1 replica for HA + read scale", value: "2x total (~100 TB primary + replica store before other overhead)" },
  { metric: "Data nodes (hot tier)", calculation: "100 TB replicated data ÷ 8 TB usable/node ≈ 12.5, then add headroom", value: "~14 hot nodes" },
  { metric: "Ingest throughput (raw)", calculation: "100K x 3 KB", value: "~300 MB/sec" },
  { metric: "Query fan out per request", calculation: "1,250 shards x 20K QPS (worst case)", value: "25M shard queries/sec*" },
  { metric: "Coordinating nodes", calculation: "20K QPS ÷ 2K QPS per node planning assumption, then add headroom", value: "~10-15 coordinating nodes" },
  { metric: "JVM heap per data node", calculation: "≤ 50% RAM and below compressed ordinary object pointer threshold", value: "~26-30 GB heap on 64 GB nodes, verify compressed oops" },
];

const ftRows = [
  {
    concern: "Split brain where two masters appear to elect simultaneously",
    solution:
      "Use at least 3 dedicated master eligible nodes. For this design, 3 is the baseline and 5 is appropriate when an additional master failure margin is required. Three masters tolerate one master failure, while five tolerate two, assuming the remaining voting configuration can still form quorum. For an HA cluster, at least 2 master eligible nodes should not be voting-only. Modern Elasticsearch manages the voting configuration automatically. Set cluster.initial_master_nodes only during the first bootstrap of a brand new cluster, then remove it. Avoid assigning data node workloads to master eligible nodes at this scale.",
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
    concern: "Circuit breaker trips due to query out of memory risks",
    solution:
      "Circuit breakers track estimated memory use and reject requests before heap exhaustion. Reduce aggregation cardinality with terms size limits, avoid fielddata on analyzed text by using keyword sub-fields and doc_values, and cancel pathological requests through the tasks API. Treat breaker limits as safety boundaries rather than the primary capacity control, and scale data nodes or reduce query fan out when sustained memory pressure remains.",
  },
  {
    concern: "Bulk indexing overwhelms cluster",
    solution:
      "Apply backpressure when Elasticsearch returns HTTP 429 because an execution queue or other capacity limit is saturated. Clients use exponential backoff. Tune bulk batches to 5-15 MB or 1K-5K documents. Increase refresh_interval to 30s during bulk operations, and deploy dedicated ingest nodes with index lifecycle rollover.",
  },
  {
    concern: "Hot node disk full causing blocked indexing",
    solution:
      "Trigger ILM rollover when the largest primary shard reaches the configured target, such as 50 GB, or the index reaches the age threshold of 1 day. Migrate older indices through warm, cold, and frozen phases. Configure low, high, and flood stage disk watermark alerts. Force-merge read only warm indices when measured segment reduction justifies the I/O cost.",
  },
  {
    concern: "Cross tenant query scans all shards",
    solution:
      "Use the _routing key (tenant_id) at index time so tenant queries can target one shard per targeted index. Provision dedicated indices or clusters for enterprise isolation where required. Use filtered aliases or document level security for access control on shared indices, and cache frequent safe queries at the coordinating layer using caching best practices. Routing improves locality but is not an authorization boundary.",
  },
];

const bulkIndexingFlow = `POST /logs-write/_bulk
Content-Type: application/x-ndjson

{"index":{"_id":"evt_1","routing":"tenant_acme"}}
{"@timestamp":"2026-06-30T10:00:00Z","tenant_id":"tenant_acme","message":"order placed"}
{"index":{"_id":"evt_2","routing":"tenant_acme"}}
{"@timestamp":"2026-06-30T10:00:01Z","tenant_id":"tenant_acme","message":"payment captured"}

Response: 200 OK
{"errors":false,"took":42,"items":[...]}`;

const ingestPipeline = `PUT _ingest/pipeline/enrich-geo
{
  "processors": [
    { "geoip": { "field": "ip" } },
    { "set": { "field": "env", "value": "prod" } }
  ]
}`;

const ilmPolicy = `// ILM Policy: logs-hot-warm-cold-frozen

{
  "policy": {
    "phases": {
      "hot": {
        "actions": {
          "rollover": { "max_primary_shard_size": "50gb", "max_age": "1d", "min_primary_shard_size": "10gb" },
          "set_priority": { "priority": 100 }
        }
      },
      "warm": {
        "min_age": "7d",
        "actions": {
          "forcemerge": { "max_num_segments": 1 },
          "read_only": {},
          "migrate": {},
          "set_priority": { "priority": 50 }
        }
      },
      "cold": {
        "min_age": "30d",
        "actions": {
          "read_only": {},
          "migrate": {},
          "set_priority": { "priority": 10 }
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
`;

export const content: ProblemContent = {
  slug: "117-elasticsearch-search-cluster",
  quickCard: {
    kind: "hld",
    archetype: "A sharded Lucene cluster at 50 TB where shard size, routing and node roles set query fan out, and ILM tiers keep storage cost bounded.",
    decisions: [
      { choice: "Target about 40 GB per primary shard", why: "It gives roughly 1,250 primaries for 50 TB, and every extra shard raises fan out because each one runs the query." },
      { choice: "Custom `_routing` by `tenant_id`", why: "Tenant queries touch one shard per targeted index, but routing is for locality and is not an authorization boundary." },
      { choice: "3 dedicated master-eligible nodes", why: "Data node GC pauses cannot trigger elections, and `cluster.initial_master_nodes` is set only at first bootstrap." },
      { choice: "Dedicated ingest and coordinating tiers", why: "Ingest nodes take grok and GeoIP work, and 10 to 15 stateless coordinating nodes merge results at 20K QPS." },
      { choice: "ILM hot, warm, cold and frozen with searchable snapshots", why: "Rollover at 50 GB or 1 day, then frozen on S3 at 90 days trades query latency for local disk cost." },
    ],
    numbers: [
      { label: "total indexed data", value: "50 TB" },
      { label: "peak search queries per second", value: "20K" },
      { label: "peak document ingest", value: "100K docs/sec" },
      { label: "primary shards at 40 GB each", value: "~1,250 primaries" },
    ],
    failures: [
      { what: "Red cluster after losing a primary shard", fix: "Wait for replica promotion, otherwise restore from the latest S3 snapshot, and never delete the index." },
      { what: "Bulk ingest overwhelms the data nodes", fix: "Clients back off exponentially on HTTP 429 instead of adding workers, and `refresh_interval` goes to 30s for the backfill." },
      { what: "Circuit breaker storm from heavy aggregations", fix: "Cancel via `_tasks`, rewrite to `keyword` with `doc_values`, cut cardinality, and do not raise breaker limits." },
    ],
    followUps: [
      "Why does `from/size` fail for deep pages, and what do you use instead?",
      "How do you stop one noisy tenant from hurting others without an index per tenant?",
      "How does this cluster serve the sparse BM25 leg of hybrid search next to a vector database?",
    ],
  },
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
    "40-search-and-inverted-index-fundamentals",
  ],
  seniorDepth: {
    slug: "117-elasticsearch-search-cluster",
    targetLevel: "senior",
    sheetGuidance: {
      arch25:
        "ES cluster: data/master/ingest roles, inverted index, primary shards + replicas, _bulk ingest, scatter and gather _search.",
      arch50:
        "Add _routing for tenant locality, ILM hot/warm/cold tiers, refresh interval tuning, thread pool backpressure, circuit breakers.",
      arch75:
        "Staff: 50 TB / 20K QPS / 100K ingest, split brain prevention through leader election, oversharding pitfalls, fielddata vs doc_values, and positioning as a log aggregation sink vs vector hybrid search sparse leg.",
    },
    preamble: {
      prompt:
        "Design a managed Elasticsearch search cluster in an Elastic Cloud style deployment holding 50 TB of indexed documents, serving 20K peak search queries per second and ingesting 100K documents per second. Cover cluster node roles, sharding and replication, inverted index internals, bulk indexing with backpressure, query scatter and gather, ILM tiering, cluster state management, and JVM circuit breaker failure modes.",
      clarifyingQuestions: [
        {
          question: "Is this Elasticsearch as a product or building Google web search?",
          why: "Web Search Engine is a web scale crawler, PageRank, and indexing pipeline for the public internet. This problem focuses on operating Elasticsearch as a managed search and log analytics engine with inverted Lucene indices, shard routing, and ILM rather than designing a search algorithm from scratch.",
        },
        {
          question: "How does this differ from Log Aggregation where Elasticsearch serves as the sink?",
          why: "Log Aggregation designs the ingestion pipeline from Kafka and log shippers to Elasticsearch. This problem owns the Elasticsearch cluster itself, including shard sizing, tiering, query performance, and cluster health. Log Aggregation is the upstream producer, while this problem is the search infrastructure product.",
        },
        {
          question: "What document types and query patterns?",
          why: "Mixed workloads include structured logs with timestamp and keyword filters plus aggregations, full text product search with BM25 scoring, and tenant scoped queries. This drives mapping design (text vs keyword), routing strategy, and cache invalidation patterns.",
        },
        {
          question: "Consistency vs near real time visibility?",
          why: "Elasticsearch search is near real time rather than transactionally consistent. In Elastic Stack deployments the refresh interval defaults to 1s for active indices, while backfills can use a longer interval. A staff level probe is search_after with point in time vs scroll for deep pagination.",
        },
        {
          question: "Single cluster or multi tenant SaaS?",
          why: "A multi tenant SaaS deployment can use _routing by tenant_id as the default locality strategy. Enterprise customers may receive dedicated indices or clusters. Access control still comes from authenticated tenant identity, filtered aliases, or document level security rather than routing alone.",
        },
      ],
      inScope: [
        "Cluster node roles: master eligible, data, ingest, coordinating",
        "Primary shards, replicas, and custom _routing keys",
        "Inverted index, doc values, refresh interval (NRT)",
        "Bulk indexing API with backpressure and thread pool limits",
        "Query scatter and gather on coordinating nodes",
        "ILM: hot/warm/cold/frozen storage tiers",
        "Cluster state management and split brain prevention",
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
        "99.9% cluster availability, with an RPO target under 15 minutes when snapshots complete successfully",
        "Multi-AZ deployment, with 1 replica as the minimum HA baseline",
        "Mixed workloads: 70% filter and aggregation queries (logs), 30% full text BM25 queries",
      ],
    },
    probes: [
      {
        question: "Explain the four node roles and when you dedicate each.",
        answer:
          "Master eligible nodes maintain and publish cluster state, coordinate shard allocation, and elect a single active master using quorum consensus. At scale, 3 dedicated masters with no data storage prevent garbage collection pauses on data nodes from destabilizing elections. Data nodes store shards and execute indexing and search locally. Ingest nodes run ingest pipelines (such as grok parsing and geo enrichment) so CPU intensive parsing does not steal heap from data nodes. Coordinating nodes are stateless: they receive client requests, scatter to shards, and merge results. Large clusters at 20K QPS add 10 to 15 coordinating only nodes so data nodes never parse HTTP or merge heaps. In smaller clusters, combining data, ingest, and coordinating roles is acceptable until thread pool queues grow.",
        level: "senior",
      },
      {
        question: "How do primary shards, replicas, and _routing interact?",
        answer:
          "Primary shard count is fixed at index creation and requires reindexing to change. The document identifier or custom _routing value hashes to a shard ID via hash(routing) % num_primaries. Replicas are copies of primaries for high availability and read scaling. For replicated searches, modern Elasticsearch can choose among eligible shard copies using adaptive replica selection based on observed response time and search queue pressure. Setting _routing to tenant_acme co locates all documents for that tenant on a single shard, so tenant scoped queries can touch 1 shard per targeted index instead of the full shard set, which is critical for 20K QPS. The trade off is that a hot tenant on one shard cannot split further without reindexing. A common staff pitfall is oversharding with too many primaries. For instance, 5,000 primaries at 20K QPS produces catastrophic coordination overhead because every query fans out across every shard.",
        level: "senior",
      },
      {
        question: "Walk through inverted index, doc values, and the refresh interval.",
        answer:
          "During ingestion, text fields pass through an analyzer that tokenizes and normalizes terms into an inverted index mapping each term to a posting list of matching document IDs, frequencies, and positions for BM25 ranking. Simultaneously, keyword, numeric, and date fields are written to doc_values, which are columnar on-disk data structures loaded into operating system page cache for fast sorting, aggregations, and script access without exhausting JVM heap. Lucene segments are immutable. Newly indexed documents accumulate in an in-memory buffer and cannot be queried until a refresh operation flushes them into a new searchable segment. The default 1-second refresh interval delivers near-real-time visibility for interactive queries, while bulk ingestion pipelines can increase refresh_interval to 30 seconds or disable it temporarily to minimize segment churn and merge I/O.",
        level: "senior",
      },
      {
        question: "How do you ingest 100K documents per second without crashing the cluster?",
        answer:
          "Ingesting 100K documents per second requires balancing batch sizing, client concurrency, node roles, and cluster refresh mechanics. Clients should batch writes into 3,000 to 5,000 documents or 5 to 15 MB per bulk request rather than sending single-document writes. Ingest pipelines run on dedicated ingest nodes to offload grok parsing and enrichments from data nodes. On the target index, increase refresh_interval from 1 second to 30 seconds during backfills to stop data nodes from creating thousands of tiny Lucene segments that trigger expensive background merges. When data nodes hit thread pool capacity limits, they return HTTP 429 rejections with EsRejectedExecutionException. Clients must implement exponential backoff with jitter rather than increasing concurrency, and use custom _routing keys so documents targeting the same tenant colocate onto predictable shards.",
        level: "senior",
      },
      {
        question: "Describe query scatter and gather and the fetch phase.",
        answer:
          "Search execution operates as a two-phase scatter-gather coordinated by stateless coordinating nodes. In the query phase, the coordinating node parses the query, resolves aliases, uses adaptive replica selection to choose one healthy copy (primary or replica) for each targeted shard, and broadcasts the request. Each shard executes BM25 scoring and local aggregations, returning only document IDs, ranking scores, and sort values back to the coordinator. The coordinating node heaps-merges these shard-level results to identify the global top-K documents. In the fetch phase, the coordinator sends targeted requests only to the specific shards holding those top-K documents to retrieve full _source payloads and stored fields, avoiding network and memory saturation. When queries omit a routing key across 1,250 primary shards, scatter-gather introduces massive coordination overhead, which is why tenant queries must specify _routing to target a single shard.",
        level: "senior",
      },
      {
        question: "Design ILM for a 50 TB log index with 1 year retention.",
        answer:
          "A 50 TB dataset with one-year retention requires Index Lifecycle Management (ILM) divided across four storage tiers to balance performance and infrastructure cost. In the hot tier, indices write to local NVMe SSDs with one replica and roll over when the primary shard reaches 50 GB or 1 day of age, keeping shards within the recommended 10 to 50 GB envelope. At 7 days, indices transition to the warm tier, where they become read-only, reduce replica priority, and run a force-merge to a single segment per shard to optimize search performance and reclaim tombstone space. At 30 days, indices migrate to the cold tier on lower-cost compute. At 90 days, indices enter the frozen tier, where data is partially mounted from Amazon S3 using searchable snapshots, eliminating local disk footprints at the expense of higher query latency. Finally, a delete phase safely removes indices once they exceed 365 days.",
        level: "staff",
      },
      {
        question: "How do you prevent split brain and manage cluster state?",
        answer:
          "Split-brain is prevented by maintaining an odd number of dedicated master-eligible nodes (typically 3 or 5) that do not store shard data or execute user searches. Modern Elasticsearch coordinates elections using an automatic voting configuration where state changes require quorum agreement from a majority of eligible nodes. One elected active master maintains cluster metadata, including index mappings, aliases, and shard routing tables, and publishes state updates in sequenced versions. Data nodes acknowledge state updates before they take effect. Dedicated masters prevent long garbage collection pauses or heavy query execution on data nodes from falsely triggering master re-elections. Furthermore, cluster.initial_master_nodes is strictly reserved for the initial bootstrapping of a brand-new cluster and must be removed afterward so isolated nodes never form independent clusters during network partitions.",
        level: "staff",
      },
      {
        question: "What breaks first under JVM heap pressure and how do circuit breakers help?",
        answer:
          "Elasticsearch runs on the JVM, where heap stores query caches, aggregation buffers, and (if misconfigured) fielddata. A common sizing rule is to keep the heap around 50% of RAM and below the compressed object pointer threshold used by the deployment. Fielddata on analyzed text fields materializes field values in JVM heap for operations that need them, which can create severe memory pressure at scale. Use keyword sub-fields with doc_values instead. Circuit breakers include the parent breaker (total heap budget for aggregations), fielddata breaker, and request breaker for single query limits. When tripped, requests are rejected, commonly with HTTP 429, rather than allowing memory pressure to progress toward an out of memory failure. Under 10x traffic spikes, old-generation garbage collection pauses cause query latency spikes and coordinating timeouts. Mitigations include adding data nodes, reducing aggregation cardinality, shrinking shard count, moving to doc_values, and expanding the coordinating tier while monitoring jvm.memory.heap.used, circuit_breaker.tripped, and thread_pool.rejected.",
        level: "staff",
      },
      {
        question: "How does hybrid search use Elasticsearch alongside a vector database?",
        answer:
          "The vector database manages dense HNSW approximate nearest neighbor search. Hybrid search runs dense and sparse retrieval in parallel and merges the result sets using Reciprocal Rank Fusion (RRF). Elasticsearch serves the sparse BM25 leg for keyword matching, SKUs, and acronyms that dense embeddings frequently miss. A query coordinator in the vector database or application layer fans out to both Elasticsearch _search and the vector database query endpoint, then fuses rankings. Elasticsearch is not the primary vector store in this architecture. It operates as the inverted index text retrieval layer with standard text analyzers and keyword subfields for exact filters.",
        level: "senior",
      },
      {
        question: "How do durability, replication, and refresh visibility differ on the write path?",
        answer:
          "Durability and search visibility are decoupled in Elasticsearch. When a bulk write arrives, the primary shard writes the operation to an in-memory indexing buffer and simultaneously appends it to an on-disk append-only translog. The primary replicates the operation in parallel to all active replica shards according to the wait_for_active_shards setting. With the default index.translog.durability=request, the translog is fsynced to disk on both primary and replicas before the HTTP request is acknowledged, guaranteeing crash recovery without data loss. However, documents in the indexing buffer remain invisible to searches. Search visibility only occurs when a refresh runs, which flushes the in-memory buffer into a newly opened Lucene segment. Acknowledging a write guarantees durable persistence through the translog, whereas search visibility depends on the periodic refresh interval.",
        level: "senior",
      },
      {
        question: "What is the first thing that breaks at 10x ingest?",
        answer:
          "The first likely failure is write thread pool rejection on data nodes, where the bulk queue exceeds capacity and clients receive HTTP 429 responses. The second is disk I/O saturation on the hot tier during concurrent Lucene segment merges. The third is master node overload if automatic index creation churns thousands of small indices. Mitigations include provisioning dedicated ingest nodes, increasing refresh_interval, using ILM rollover instead of creating tiny indices, scaling hot data nodes horizontally, and enforcing client side backoff. Replicas should never be disabled during ingest spikes because doing so sacrifices read high availability without fixing the write path bottleneck.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Single-cluster full text search",
        description:
          "3-node cluster with combined roles, a single index, and fixed shard count. Supports _bulk ingest, match queries, and basic replicas. Suitable for datasets under 1 TB and under 1K QPS as a product catalog search prototype.",
        components: ["3 data nodes", "Single index", "_bulk API", "_search API", "Basic replicas"],
        trigger: "Data exceeds 1 TB, ingest approaches the tested cluster throughput budget, or HA across AZs becomes mandatory",
      },
      {
        phase: "Phase 2: Sharded multi tier cluster",
        description:
          "Dedicated master tier with cluster coordination, ingest nodes, and a coordinating layer. ILM hot and warm rollover, _routing for multi tenant locality, thread pool monitoring with bulk backpressure, and S3 snapshots every 15 minutes.",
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
          "Hot, warm, cold, and frozen ILM with searchable snapshots. Cross cluster replication for disaster recovery, per tenant routing with quota enforcement, application or gateway query caching, and integration as the sparse leg for vector hybrid search. Separate clusters isolate compliance boundaries such as PCI vs general workloads.",
        components: [
          "Frozen tier (searchable snapshots)",
          "Cross cluster replication",
          "Tenant quota API",
          "Application or gateway query cache",
          "Hybrid search coordinator",
        ],
        trigger: "Enterprise multi region DR, 1 year retention at 50 TB+, hybrid RAG workloads",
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
          scenario: "Red cluster when a primary shard is lost on a hot node",
          detection: "cluster health: red, unassigned primaries alert, and _cat/shards shows UNASSIGNED",
          mitigation:
            "If replica exists: wait for automatic promotion. If no replica: restore from latest S3 snapshot to new node. Never delete index. After incident: verify replica allocation across AZs",
        },
        {
          scenario: "Circuit breaker storm when heavy aggregations are rejected",
          detection: "circuit breaker trip metric spike, HTTP 429 circuit_breaking_exception responses, and elevated fielddata memory",
          mitigation:
            "Cancel long running tasks through the _tasks API and block the offending dashboard query. Do not raise breaker limits as the primary mitigation. Rewrite expensive aggregations to use keyword plus doc_values, reduce cardinality, and add data nodes if capacity remains insufficient.",
        },
        {
          scenario: "Ingest lag with a 30-minute backlog during peak catalog updates",
          detection: "Indexing rate below ingest rate, thread pool rejection counters rising, and queue depth increasing",
          mitigation:
            "Scale ingest or data nodes as indicated by profiling, set refresh_interval=30s for the backfill, throttle non critical indexers, and back off on 429. Use ILM rollover with max_primary_shard_size to prevent oversized shards.",
        },
        {
          scenario: "Split brain suspected from conflicting master elections",
          detection: "Repeated failure to elect a master, discovery errors, cluster UUID mismatches, or evidence of accidental re bootstrap",
          mitigation:
            "Preserve the formed cluster identity, verify discovery.seed_hosts and master eligible node configuration, and restore quorum before making further changes. Never leave cluster.initial_master_nodes configured after the first bootstrap. Post incident, verify the dedicated master tier and quorum behavior during a planned failure test.",
        },
      ],
      costDrivers: [
        "Hot tier NVMe storage (50 TB active, largest cost before ILM)",
        "Data node count (replicas double storage + compute)",
        "Frozen/searchable snapshot S3 (cheaper but query latency trade off)",
        "Coordinating + ingest node fleet for 20K QPS / 100K ingest",
        "Cross-AZ replication bandwidth between data nodes",
      ],
      multiRegion:
        "Primary cluster in region A handles writes. Cross cluster replication (CCR) to region B provides disaster recovery through read only follower indices, while follower lag is monitored against the stated 30 second planning target. During failover, pause or stop ingestion to region A, convert the follower in region B to a regular writable index using the documented pause, close, unfollow, and open sequence, then redirect ingestion and search traffic to region B. Re establish replication in the new direction after recovery and reconcile any writes that occurred after the chosen recovery point.",
    },
  },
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
              <strong>Document indexing</strong>: Single document and bulk (<code>_bulk</code>) ingest with optional ingest pipelines for parsing, enrichment, and filtering.
            </li>
            <li>
              <strong>Full text search</strong>: BM25 scoring over analyzed text fields with bool, match, and phrase queries.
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
              <strong>Shard routing</strong>: Custom <code>_routing</code> key for colocating related documents on a single shard.
            </li>
            <li>
              <strong>Replication</strong>: Configurable replica count per index for high availability and read scaling.
            </li>
            <li>
              <strong>Snapshots</strong>: Point in time backup and restore to object storage (Amazon S3).
            </li>
            <li>
              <strong>Multi tenancy</strong>: Tenant locality through routing and access control through filtered aliases, document level security, or dedicated indices and clusters.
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
      title: "Non Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>
            Interviewers frequently stress-test the operational tension between near real time search (~1s refresh) and bulk ingestion at 100K docs/sec. Tuning <code>refresh_interval</code> per index resolves this trade off. Index lifecycle management tiering controls storage costs at 50 TB, while JVM heap saturation and circuit breaker trips represent the primary failure points under 10x query load.
          </p>
          <ul>
            <li>
              <strong>Scale</strong>: 50 TB indexed data, 20K peak search QPS, and 100K peak document ingest/sec.
            </li>
            <li>
              <strong>Latency</strong>: p99 search latency &lt; 200ms for simple queries and &lt; 500ms for heavy aggregations.
            </li>
            <li>
              <strong>Near real time</strong>: Documents become searchable after refresh, with ~1 to 5 seconds as the planning target and longer intervals during bulk backfills.
            </li>
            <li>
              <strong>Availability</strong>: 99.9% uptime target supported by replica shards, dedicated masters, and multi-AZ allocation.
            </li>
            <li>
              <strong>Durability</strong>: Replicated shards and Amazon S3 snapshots taken every 15 minutes to meet the stated recovery point objective when snapshots complete successfully.
            </li>
            <li>
              <strong>Elasticity</strong>: Add data, ingest, and coordinating nodes without planned downtime, with background shard relocation and rebalancing managed by the cluster.
            </li>
            <li>
              <strong>Cost efficiency</strong>: ILM tiering can materially reduce local storage cost by moving colder data to searchable snapshots. This design uses approximately 10x as a planning assumption rather than a universal savings guarantee.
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
            Shard count directly dictates query fan out, requiring teams to evaluate 50 TB against target shard sizes before provisioning hardware. Unpaginated list queries at high volume introduce severe out of memory risks, and coordinating node capacity directly mirrors peak query throughput.
          </p>
          <CapacityTable rows={capacityRows} />
          <p>
            *Worst-case fan out assumes queries execute without routing, whereas production clusters can use <code>_routing</code> to reduce the shard set for tenant scoped requests. Targeting ~40 GB per primary yields approximately 1,250 primary shards for a 50 TB dataset. With 1 replica per shard, that is roughly 2,500 shard copies. At 8 TB usable capacity per node, ~14 hot data nodes provide about 112 TB of usable capacity before operational headroom. Ingestion at 100K docs/sec and 3 KB average size produces ~300 MB/sec of raw payload. Actual shard level query QPS depends on routing, query mix, replica selection, and workload skew, so it should be benchmarked rather than inferred from a fixed per node number.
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
            The architecture separates the write path, where ingest nodes pass bulk batches to data shards, from the read path, where coordinating nodes execute scatter and gather queries and merge the results. A <Link prefetch={false} href="/system-design/problems/113-vector-database-semantic-search" className="content-internal-link">Vector Database & Semantic Search</Link> platform can also consume this cluster as the <strong>sparse BM25 leg</strong> of hybrid semantic search, preserving dense HNSW search inside the vector database.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">
              Say: &quot;Elasticsearch as a managed service, not a Google web crawler.&quot; If the interviewer mentions oversharding, explain that 1,250 primaries at 20K QPS creates a dangerous fan out pattern when requests cannot be routed to a narrow shard set. Tenant queries should use <code>_routing</code> when the data model permits it.
            </p>
          </div>
          <section>
            <h3>Query Scatter and Gather</h3>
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
          <section>
            <h3>1. Cluster Node Roles ⭐</h3>
            <p>
              Next we walk through each component. Node roles and shard routing represent the essential core mechanics, while cluster coordination and JVM fielddata traps demonstrate staff level depth.
            </p>
            <p>
              At scale, dedicating master and coordinating roles reduces the chance that data node garbage collection pauses destabilize cluster coordination.
            </p>
            <ul>
              <li>
                <strong>Master-eligible</strong>: Maintains cluster state including indices, mappings, and shard allocations. One active master coordinates cluster state changes through Elasticsearch cluster coordination. Three dedicated master eligible nodes provide a resilient voting configuration while keeping master duties separate from data workloads.
              </li>
              <li>
                <strong>Data</strong>: Stores shard data on local disk, using fast storage for hot tiers and lower cost storage for colder tiers. Executes indexing and shard local search. Keep heap at no more than about 50% of RAM and below the compressed ordinary object pointer threshold, which commonly means roughly 26 to 30 GB on a 64 GB host.
              </li>
              <li>
                <strong>Ingest</strong>: Runs pre-indexing ingestion pipelines before documents reach data shards. Offloads compute heavy grok parsing and GeoIP lookups from data nodes during 100K docs/sec ingestion bursts.
              </li>
              <li>
                <strong>Coordinating</strong>: Stateless entry points that handle client requests, scatter queries to relevant shards, and merge and sort result sets. They scale horizontally for 20K QPS without adding shard storage.
              </li>
            </ul>
          </section>

          <section>
            <h3>2. Sharding, Replicas, and Routing</h3>
            <p>
              Primary shard counts are fixed at index creation. Using <code>_routing</code> co locates tenant documents so tenant scoped queries can touch one shard instead of thousands, as detailed in <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link>.
            </p>
            <p>Index creation fixes the shard count unless the data is reindexed:</p>
            <CodeBlock
              language="http"
              code={`PUT /products
{ "settings": { "number_of_shards": 32, "number_of_replicas": 1 } }`}
            />
            <Formula>{String.raw`\mathrm{shard\_id} = \mathrm{hash}(\mathrm{\_routing\ ??\ \_id}) \bmod \mathrm{number\_of\_shards}`}</Formula>
            <CodeBlock
              language="http"
              code={`POST /products/_doc/123?routing=tenant_acme
# Always lands on the same shard for tenant_acme

GET /products/_search?routing=tenant_acme
{ "query": { "match": { "title": "laptop" } } }`}
            />
            <p>
              For replica reads, coordinating nodes normally use adaptive replica selection to choose among eligible shard copies using observed response time, service time, and search queue load. For this HA baseline, keep at least 1 replica per primary. A zero replica index can still be valid for explicitly disposable or fully rebuildable data, but it removes protection against a primary node failure.
            </p>
          </section>

          <section>
            <h3>3. Bulk Indexing and Backpressure</h3>
            <p>
              Receiving HTTP 429 during bulk ingestion indicates thread pool saturation, meaning clients must apply exponential backoff rather than increasing worker concurrency.
            </p>
            <CodeBlock language="http" code={bulkIndexingFlow} />
            <p>Client best practices for the 100K docs/sec target are:</p>
            <FlowList items={[
              { title: "Size bulk requests", children: "Batch 3K to 5K docs or 5 MB to 15 MB per bulk request." },
              { title: "Tune concurrency", children: "Start with 8 to 16 parallel bulk workers per ingest pipeline and tune from measured thread pool pressure." },
              { title: "Control refreshes", children: <>Set <code>refresh_interval: 30s</code> during backfill, then restore 1s afterward.</> },
              { title: "Route tenant documents", children: <>Use <code>_routing</code> for colocated tenant docs.</> },
              { title: "Back off on rejection", children: <>On 429 or <code>EsRejectedExecutionException</code>, use exponential backoff: 1s, 2s, 4s, and so on.</> },
              { title: "Monitor queues", children: "Monitor bulk, write, and search thread pool queue depth." },
            ]} />
            <p>An optional ingest node pipeline normalizes documents before they reach the data node shard:</p>
            <CodeBlock language="http" code={ingestPipeline} />
            <p>
              Each data node has execution pools for indexing and search work. When capacity is exhausted, Elasticsearch can reject requests with HTTP 429. Clients should back off rather than simply adding more workers, because additional concurrency can deepen queue pressure and increase segment merge contention.
            </p>
            <p>
              The write is acknowledged according to translog durability and active shard requirements, not according to search visibility. With the default translog durability, acknowledged operations are durably committed to the primary and allocated replicas before the request succeeds, while refresh separately controls when the document becomes searchable.
            </p>
            <FlowList items={[
              { title: "Receive the request", children: <>The client sends a <code>_bulk</code> request to the coordinating or ingest tier.</> },
              { title: "Route to the primary", children: "The request is routed to the primary shard." },
              { title: "Record the operation", children: "The primary applies the operation and records it in the translog." },
              { title: "Replicate", children: "The operation is replicated to allocated replica shards." },
              { title: "Acknowledge durable writes", children: <>With <code>index.translog.durability = request</code>, the default, the translog is fsynced and committed before the write request is acknowledged.</> },
              { title: "Make writes searchable", children: "A later refresh opens the new Lucene segment for search visibility." },
            ]} />
            <p>
              <strong>Durability acknowledgement is not search visibility.</strong> Translog durability protects acknowledged writes before the next Lucene commit, while refresh controls when those writes become visible to <code>_search</code>.
            </p>
            <p>
              For write availability, <code>wait_for_active_shards</code> controls how many shard copies must be active before the write proceeds. The default is 1, meaning the primary must be active.
            </p>
          </section>

          <section>
            <h3>4. ILM Tiering (Hot, Warm, Cold, and Frozen)</h3>
            <p>
              Index Lifecycle Management can move aging indices through hot, warm, cold, and frozen phases. Searchable snapshots can materially reduce local storage requirements, and this policy introduces them in the frozen tier after cold retention. Actual savings depend on access patterns, replicas, snapshot storage, and licensing.
            </p>
            <CodeBlock language="json" code={ilmPolicy} />
            <ContentTable
              headers={["Tier", "Storage and Behavior"]}
              rows={[
                { tier: "Hot", storageAndBehavior: "NVMe, full read/write, frequent refresh, replicas for query scale" },
                { tier: "Warm", storageAndBehavior: "Lower cost storage for read mostly indices, with force merge as a measured optimization. This design does not shrink the index because the hot tier already targets about 40 GB per primary, while a 50 GB shrink target would usually leave the primary count unchanged." },
                { tier: "Cold", storageAndBehavior: "Lower-cost read-only data nodes retain regular shards and replicas in this policy" },
                { tier: "Frozen", storageAndBehavior: "Partially mounted searchable snapshots provide the lowest-cost searchable retention" },
              ]}
            />
            <p>Searchable snapshots require a deployment and license tier that supports the feature, such as the Enterprise license in current Elastic documentation.</p>
          </section>

          <section>
            <h3>5. Cluster State and Split Brain Prevention</h3>
            <p>
              Deploy a small dedicated master tier and let modern Elasticsearch maintain the voting configuration and quorum automatically. Data nodes should not carry master responsibilities at this scale. The important operational rule is to avoid obsolete quorum settings and to treat <code>cluster.initial_master_nodes</code> as a bootstrap only setting.
            </p>
            <p>
              Cluster state is a master tier responsibility. It contains index definitions, mappings, aliases, the shard routing table, ILM policies, ingest pipelines, and persistent cluster settings.
            </p>
            <FlowList items={[
              { title: "Receive a change", children: "The master receives a create-index, mapping change, or shard started event." },
              { title: "Validate", children: "The master checks shard limits and mapping conflicts." },
              { title: "Publish", children: "The master publishes a new cluster state version to all nodes." },
              { title: "Apply allocation", children: "Data nodes move or create shards." },
            ]} />
            <ul>
              <li>Use 3 dedicated master eligible nodes for this cluster.</li>
              <li>Modern Elasticsearch manages the voting configuration and quorum automatically.</li>
              <li><code>cluster.initial_master_nodes</code> is used only for the first bootstrap of a brand-new cluster, then removed.</li>
              <li>Voting-only masters participate in elections without storing document data.</li>
            </ul>
            <p>Dangerous operations include:</p>
            <ul>
              <li>Deleting an index without a verified snapshot.</li>
              <li>Closing an index and forgetting that reads and writes are blocked until it is reopened.</li>
              <li>Changing the type or incompatible mapping of an existing field, which requires reindexing.</li>
              <li>Allowing uncontrolled dynamic field creation, which can cause mapping explosion.</li>
            </ul>
          </section>

          <section>
            <h3>6. JVM, Circuit Breakers, and fielddata vs doc_values</h3>
            <p>
              Enforce doc_values on keyword fields for aggregations and sorting, and strictly disallow fielddata on analyzed text fields at production scale.
            </p>
            <ul>
              <li>
                <strong>doc_values</strong>: Columnar on disk storage used for sorting, aggregations, and field value access. It is enabled by default for most field types, but not for <code>text</code>.
              </li>
              <li>
                <strong>fielddata</strong>: On heap field values used for operations such as aggregations on fields that do not have suitable doc_values. It is disabled by default on <code>text</code> fields. Enabling it for large analyzed text fields can create severe heap pressure, so use <code>keyword</code> subfields with doc_values where exact aggregation or sorting is required.
              </li>
              <li>
                <strong>Circuit breakers</strong>: Parent and child breakers prevent requests from reserving excessive memory. Circuit breaker rejections return HTTP 429. Keep modern defaults unless measurements justify a change, and fix sustained memory pressure by reducing query demand or scaling the cluster rather than raising limits blindly.
              </li>
              <li>
                <strong>Query cache</strong>: Caches eligible filter context query results at the node level using an LRU policy. Segment changes can invalidate cached results. A gateway or application cache can add short time to live caching for safe repeated tenant queries.
              </li>
            </ul>
          </section>

          <section>
            <h3>7. Relationship to Adjacent Systems</h3>
            <p>
              Understanding how Elasticsearch integrates with surrounding systems clarifies why it functions as a managed inverted index engine rather than a general crawler or vector database.
            </p>
            <ul>
              <li>
                <strong><Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Web Search Engine</Link></strong>: Focuses on crawling, HTML document extraction, link graph indexing, and PageRank scoring to construct a search engine from scratch. In contrast, this design operates Elasticsearch and Lucene as a distributed search product.
              </li>
              <li>
                <strong><Link prefetch={false} href="/system-design/problems/41-log-aggregation-search" className="content-internal-link">Log Aggregation & Search</Link></strong>: Focuses on the end to end ingestion pipeline across Kafka and shippers into Elasticsearch. Log aggregation owns the ingestion topology, while this design governs cluster sizing, ILM tiering, and query performance for that sink.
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
          <section>
            <h3>Bulk Index Documents</h3>
            <p>
              Elasticsearch APIs are index centric. Demonstrate bulk ingestion with <code>_routing</code> for tenant locality, followed by search requests that use bool filters on keyword fields. Always paginate list operations, and use <code>search_after</code> instead of <code>from/size</code> for deep pages.
            </p>
            <CodeBlock
              language="http"
              code={`POST /logs-write/_bulk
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
    { "index": { "_index": "logs-000001", "_id": "evt_1001", "status": 201, "result": "created" } },
    { "index": { "_index": "logs-000001", "_id": "evt_1002", "status": 201, "result": "created" } }
  ]
}`}
            />
          </section>
          <section>
            <h3>Search with Filters and Aggregations</h3>
            <CodeBlock
              language="http"
              code={`GET /logs-read/_search?routing=tenant_acme
Content-Type: application/json

{
  "size": 20,
  "query": {
    "bool": {
      "must": [{ "match": { "message": "payment timeout" } }],
      "filter": [
        { "term": { "tenant_id": "tenant_acme" } },
        { "term": { "level": "ERROR" } },
        { "range": { "@timestamp": { "gte": "now-1h" } } }
      ]
    }
  },
  "aggs": {
    "errors_per_minute": {
      "date_histogram": { "field": "@timestamp", "fixed_interval": "1m" }
    }
  },
  "sort": [{ "@timestamp": "desc" }],
  "track_total_hits": 10000
}

Response: 200 OK
{
  "took": 47,
  "hits": {
    "total": { "value": 3, "relation": "eq" },
    "hits": [{ "_id": "evt_1001", "_score": 4.2, "_source": { ... } }]
  },
  "aggregations": { "errors_per_minute": { "buckets": [{ "key_as_string": "...", "doc_count": 3 }] } }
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
      "number_of_shards": 10,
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
  },
  "aliases": {
    "logs-read": {}
  }
}`}
            />
            <p>
              The first concrete index must exist before the rollover alias can accept writes. The template attaches logs-read to each generated index, while ILM owns creation of subsequent indices and advances logs-write atomically.
            </p>
            <p>
              The example template uses 10 primary shards to keep the API example concrete. The 50 TB capacity model is separate: it targets approximately 1,250 primary shards across the retained index set, so production shard counts per rolled index must be selected from target shard size, rollover cadence, and query workload.
            </p>
            <CodeBlock
              language="http"
              code={`PUT logs-000001
{
  "aliases": {
    "logs-write": { "is_write_index": true }
  }
}`}
            />
          </section>
          <section>
            <h3>Cluster Health and Shard Allocation</h3>
            <CodeBlock
              language="http"
              code={`GET /_cluster/health
Response: { "status": "green", "number_of_nodes": 27, "active_shards": 2500, ... }

GET /_cat/shards/logs-000001?v&h=index,shard,prirep,state,docs,store,node
→ verify even distribution across AZs

PUT /_cluster/settings
{ "persistent": { "cluster.routing.allocation.enable": "all" } }
# During tightly controlled rolling maintenance, use "none" only when shard recovery and failover are deliberately managed`}
            />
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
}`}
            />
            <ul>
              <li>Use <code>text</code> for full text search through the inverted index.</li>
              <li>Use <code>keyword</code> for filters, aggregations, and routing.</li>
              <li>Avoid dynamic mapping in production because explicit templates prevent mapping explosions.</li>
            </ul>
          </section>
          <section>
            <h3>Index Naming and Aliases</h3>
            <ContentTable
              headers={["Name", "Role"]}
              rows={[
                { name: "logs-000001", role: "Concrete index and ILM rollover target" },
                { name: "logs-write", role: "Write alias for the current write index" },
                { name: "logs-read", role: "Read alias for all retained search indices" },
                { name: "tenant_acme-*", role: "Filtered alias for an enterprise tenant" },
              ]}
            />
            <p>
              Rollover triggers when the largest primary shard reaches 50 GB or age exceeds 1 day. ILM creates the next write index and moves <code>logs-write</code>.
            </p>
          </section>
          <section>
            <h3>Cluster State (Master Managed Metadata)</h3>
            <CodeBlock
              language="yaml"
              code={`indices: { name, settings, mappings, aliases }
routing_table: shard_id -> [node_ids] # primaries + replicas
nodes: { id, roles, attributes (tier: hot/warm/cold) }
blocks: read only flags (disk watermark flood stage)`}
            />
            <p>
              The cluster coordination layer persists cluster state and publishes it to participating nodes on each version change. Large cluster state, above 10K shards, increases master processing and publication cost, reinforcing why oversharding must be avoided.
            </p>
          </section>
          <section>
            <h3>Snapshot Repository (Amazon S3)</h3>
            <CodeBlock
              language="http"
              code={`PUT _snapshot/s3-repo/daily-2026.06.30
{
  "indices": "logs-*",
  "ignore_unavailable": true,
  "include_global_state": false
}

Restore (DR):
  POST _snapshot/s3-repo/daily-2026.06.30/_restore
  { "indices": "logs-000001", "rename_pattern": "(.+)", "rename_replacement": "restored-$1" }`}
            />
            <p>
              Because this example sets <code>include_global_state</code> to false, cluster level configuration such as templates, aliases, and other recovery metadata must be managed separately. The backup plan should therefore cover both indexed data and the configuration required to recreate the write and read paths.
            </p>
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
              The default <code>from/size</code> result window is 10,000 hits, and deep pagination becomes expensive because the coordinating node must collect and sort skipped hits. The <code>scroll</code> API is intended for batch style extraction rather than interactive user pagination. For user facing deep pagination, use <code>search_after</code>, often with a point in time snapshot when a stable view across refreshes is required, plus an explicit unique sort order.
            </p>
          </section>
          <section>
            <h3>Mapping Explosion</h3>
            <p>
              Mapping explosion comes from an excessive number of mapped fields, not simply from high cardinality values inside one field. Dynamic object keys can create thousands of distinct fields and inflate cluster state and mapping metadata. Configure <code>index.mapping.total_fields.limit</code>, prefer explicit mappings and templates, and reject unexpected fields in production ingestion paths. High cardinality values such as millions of distinct <code>user_agent</code> strings are a separate aggregation and memory concern.
            </p>
          </section>
          <section>
            <h3>Security and Multi Tenancy</h3>
            <p>
              Use document level security, filtered aliases, or dedicated indices and clusters for regulated workloads. Enforce tenant authorization from authenticated identity at the gateway and search layer rather than trusting a client supplied <code>tenant_id</code>. Custom <code>_routing</code> co locates tenant data for performance and query locality, but it is not an authorization boundary.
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
                  <li>Shard sizing and capacity: 50 TB ÷ 40 GB yielding ~1,250 primaries, with warnings on oversharding fan out (5 min)</li>
                  <li>Inverted index and doc values: why fielddata on text is strictly avoided (5 min)</li>
                  <li>Bulk ingestion: batch sizes, thread pool limits, refresh interval tuning, and exponential backoff on HTTP 429 (4 min)</li>
                </ul>
              </li>
              <li>Scatter and gather query path: coordinating node heap merges and custom <code>_routing</code> for tenant locality.</li>
              <li>ILM tiering: automated transitions across hot, warm, cold, and frozen storage to manage cost at 50 TB.</li>
              <li>Split brain prevention: 3 dedicated masters, odd node counts, and quorum voting rules.</li>
              <li>Circuit breakers and JVM heap: identifying bottlenecks and failure modes under 10x traffic spikes.</li>
              <li>Hybrid search integration: positioning Elasticsearch as the sparse BM25 leg alongside vector search.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>More Shards vs Larger Shards</h3>
            <p>
              Configuring more primary shards improves parallel indexing per node but increases query fan out because every shard must execute the query. Conversely, fewer and larger shards (around 50 GB) reduce internal sub-query overhead but slow down shard relocations and node recovery. The planning target is 20 to 50 GB per shard, with this design using approximately 40 GB and therefore about 1,250 primaries for 50 TB. Because changing primary shard counts requires full reindexing, teams must plan this allocation upfront.
            </p>
          </section>
          <section>
            <h3>refresh_interval: 1s vs 30s vs -1</h3>
            <p>
              A 1-second refresh interval delivers near real time visibility for interactive search and log tailing in <Link prefetch={false} href="/system-design/problems/41-log-aggregation-search" className="content-internal-link">Log Aggregation & Search</Link>. A 30-second interval can materially increase indexing throughput during bulk ingest backfills, depending on workload and segment merge pressure. Setting the interval to -1 disables automatic refreshes entirely, maximizing ingestion speed at the expense of real-time searchability. Teams should toggle these values per index through ILM phases rather than applying cluster-wide overrides.
            </p>
          </section>
          <section>
            <h3>Replicas for Read Scale vs Storage Cost</h3>
            <p>
              Each replica doubles required disk storage and replication network traffic across nodes. Maintaining 1 replica provides a second shard copy for high availability and can add search capacity, subject to query mix, node resources, and replica allocation. Using 2 replicas triples storage costs for hot, heavily queried indices. The frozen storage tier uses searchable snapshots with minimal replicas, trading query latency for significant cost reductions.
            </p>
          </section>
          <section>
            <h3>Index per Tenant vs Shared Index with Routing</h3>
            <p>
              An index per tenant model provides clear logical isolation and simpler per tenant deletion, but does not create a physical hardware boundary unless tenants also receive separate nodes or clusters. Cluster state metadata can also grow substantially at 10,000 tenants. A shared index using <code>_routing</code> minimizes shard count and improves hardware density, but introduces noisy neighbor risk if one tenant floods ingestion. A common architecture provisions dedicated clusters for enterprise accounts and shared routed indices with strict rate quotas for SMB tenants.
            </p>
          </section>
          <section>
            <h3>Elasticsearch vs Dedicated Vector Databases for Hybrid Search</h3>
            <p>
              Elasticsearch excels at BM25 lexical keyword retrieval, while platforms like <Link prefetch={false} href="/system-design/problems/113-vector-database-semantic-search" className="content-internal-link">Vector Database & Semantic Search</Link> provide dense semantic retrieval. Modern Elasticsearch also supports vector search, but this architecture keeps dense ANN in a dedicated vector tier so ANN memory and tuning remain isolated from the 50 TB lexical workload. Hybrid retrieval uses Reciprocal Rank Fusion to combine the sparse BM25 and dense result sets in the application or query coordinator.
            </p>
          </section>
          <section>
            <h3>Combined vs Dedicated Node Roles</h3>
            <p>
              Combined node roles simplify small clusters of three nodes. At 50 TB and 20K QPS, dedicated master nodes reduce election instability when data node garbage collection pauses occur. Dedicated coordinating nodes isolate merge heap allocations from indexing work, and dedicated ingest nodes isolate compute heavy parsing pipelines. While dedicated roles require more instances, they provide more predictable failure domains across workloads.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
