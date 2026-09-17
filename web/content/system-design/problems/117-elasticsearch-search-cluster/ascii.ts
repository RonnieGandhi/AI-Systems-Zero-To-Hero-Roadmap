export const architectureAscii = `
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│                                      CLIENTS                                            │
│                                                                                         │
│  ┌────────────────┐   ┌────────────────┐   ┌────────────────────┐   ┌────────────────┐  │
│  │ App / ETL      │   │ Log Shipper    │   │ Hybrid Search      │   │ Kibana /       │  │
│  │                │   │                │   │ coordinator / app  │   │ Admin UI       │  │
│  │ _bulk ingest   │   │ _bulk ingest   │   │ sparse BM25 leg    │   │ cluster APIs   │  │
│  └───────┬────────┘   └───────┬────────┘   └──────────┬─────────┘   └───────┬────────┘  │
└──────────┼────────────────────┼───────────────────────┼─────────────────────┼───────────┘
           │ _bulk              │ _bulk                 │ _search             │ cluster API
           │                    │                       │                     │
           ├────────────────────┴───────────────────────┘                     │
           │                                                                  │
           ▼                                                                  ▼
┌──────────────────────────────────────────────┐                    ┌───────────────────────┐
│               INGEST EDGE                    │                    │ COORDINATING EDGE     │
│                                              │                    │                       │
│  Ingest nodes (optional dedicated tier)      │                    │ Coordinating nodes    │
│  • Parse / enrich / normalize                │                    │ stateless             │
│  • Grok / GeoIP pipelines                    │                    │                       │
│  • Backpressure on saturation                │                    │ • Parse / route       │
│  • Forward bulk batches to data primaries    │                    │ • Scatter / gather    │
└──────────────────────┬───────────────────────┘                    │ • Merge / sort top-K  │
                       │                                            │ • Return responses    │
                       │ bulk ingest                                └───────────┬───────────┘
                       │                                                        │
                       └──────────────────────────────┬─────────────────────────┘
                                                      │
                                                      ▼
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│                                  ELASTICSEARCH CLUSTER                                   │
│                                                                                          │
│  ┌──────────────────────┐   ┌─────────────────────────┐   ┌────────────────────────────┐ │
│  │ 3 Dedicated Master   │   │ Data Nodes              │   │ Hot / Warm / Cold / Frozen │ │
│  │ Eligible Nodes       │   │                         │   │ lifecycle tiers            │ │
│  │                      │   │ • Lucene shards         │   │                            │ │
│  │ • Cluster state      │   │ • Inverted index        │   │ • Hot: local NVMe          │ │
│  │ • Elections / quorum │   │ • doc_values            │   │ • Warm: lower cost storage │ │
│  │ • Shard allocation   │   │ • JVM / circuit breakers│   │ • Cold: searchable snapshot│ │
│  └──────────┬───────────┘   └────────────┬────────────┘   │ • Frozen: searchable       │ │
│             │                            │                │   snapshots / lower cost   │ │
│             │ cluster state              │                └────────────────────────────┘ │
│             │                            │                                               │
│             │                ┌───────────▼───────────────────────────────────────────┐   │
│             │                │                 INDEX / SHARDS                        │   │
│             │                │                                                       │   │
│             │                │  Rolled indices behind aliases:                       │   │
│             │                │    logs-write → current write index                   │   │
│             │                │    logs-read  → retained searchable indices           │   │
│             │                │                                                       │   │
│             │                │  Capacity: ~1,250 primary shards across retained data │   │
│             │                │  Target: ~40 GB / primary • 1 replica → ~2,500 copies │   │
│             │                │  Routing: hash(_routing) % num_primaries              │   │
│             │                │  Lucene segments on local NVMe                        │   │
│             │                │  Translog per shard for write durability              │   │
│             │                └──────────────────────┬────────────────────────────────┘   │
│             │                                       │                                    │
│             │                                       │ write path                         │
│             │                                       ▼                                    │
│             │                ┌────────────────────────────────────────────────────────┐  │
│             │                │ PRIMARY → REPLICAS → REFRESH                           │  │
│             │                │                                                        │  │
│             │                │ • Primary applies write and records translog           │  │
│             │                │ • Replicates to allocated replica shards               │  │
│             │                │ • ACK follows translog durability + active shard rule  │  │
│             │                │ • Refresh opens Lucene segment for search visibility   │  │
│             │                │                                                        │  │
│             │                │  durability acknowledgement ≠ search visibility        │  │
│             │                └──────────────────────┬─────────────────────────────────┘  │
└─────────────┼───────────────────────────────────────┼────────────────────────────────────┘
              │                                       │
              │ ILM rollover / tier movement          │ snapshots / recovery
              ▼                                       ▼
┌──────────────────────────────────────┐     ┌──────────────────────────────────────────────┐
│ MASTER MANAGED METADATA              │     │ DURABLE RECOVERY PLANE                       │
│                                      │     │                                              │
│ • Indices / mappings / aliases       │     │ Amazon S3 snapshots                          │
│ • Shard routing / allocation state   │     │ • Critical snapshots every 15 min            │
│ • ILM policies / templates           │     │ • Restore primary data after loss            │
│ • Persistent cluster settings        │     │ • Cold / frozen searchable snapshots         │
│ • Published cluster state versions   │     │                                              │
└──────────────────────────────────────┘     └──────────────────────────────────────────────┘

HYBRID SEARCH BOUNDARY:

┌───────────────────────────────┐                    ┌───────────────────────────────┐
│ Elasticsearch                 │                    │ Vector Database               │
│                               │                    │                               │
│ Sparse retrieval              │                    │ Dense HNSW ANN                │
│ BM25 + filters                │                    │ Semantic retrieval            │
└───────────────┬───────────────┘                    └───────────────┬───────────────┘
                │                                                    │
                └──────────────────────┬─────────────────────────────┘
                                       ▼
                           ┌────────────────────────┐
                           │ Application / Query    │
                           │ Coordinator            │
                           │ RRF result fusion      │
                           └────────────────────────┘
`;

export const queryScatterGatherAscii = `
QUERY SCATTER AND GATHER (COORDINATING NODE):

  Client: GET /products/_search?q=laptop&size=20
              │
              ▼
  ┌──────────────────────────────────────────────────────────┐
  │ Coordinating node                                        │
  │ 1. Parse query                                           │
  │ 2. Resolve index / aliases / routing                     │
  │ 3. Select one copy for each target shard                 │
  │    (primary OR replica)                                  │
  └───────────────────────────┬──────────────────────────────┘
                              │
                 SCATTER      │
      ┌───────────────────────┼───────────────────────────┐
      │                       │                           │
      ▼                       ▼                           ▼
   Shard 1                 Shard 2                     Shard N
 primary OR replica       primary OR replica           primary OR replica
      │                       │                           │
      │ local BM25 / filters / aggregations               │
      └───────────────────────┼───────────────────────────┘
                              ▼
  ┌──────────────────────────────────────────────────────────┐
  │ QUERY PHASE                                              │
  │ Each selected shard returns candidate IDs, scores,       │
  │ sort values, and partial aggregation state               │
  └───────────────────────────┬──────────────────────────────┘
                              │ GATHER
                              ▼
  ┌──────────────────────────────────────────────────────────┐
  │ Coordinating node                                        │
  │ • Heap merge top-K shard results                         │
  │ • Merge aggregation states                               │
  │ • Apply global ordering and pagination                   │
  └───────────────────────────┬──────────────────────────────┘
                              │
                              │ FETCH PHASE
                              │ selected IDs only
                              ▼
  ┌──────────────────────────────────────────────────────────┐
  │ Target shard copies                                      │
  │ Retrieve _source / stored fields for final top-K docs    │
  └───────────────────────────┬──────────────────────────────┘
                              ▼
                       Final response

Worst-case planning model without routing:
  1,250 primary shards x 20K QPS
  ≈ 25M shard-level query executions/sec*

  *This is a planning worst case. Actual shard-level query load depends on
   routing, query mix, replica selection, and workload skew.

With tenant routing:
  _routing = tenant_id can reduce each tenant-scoped query to
  one target shard per targeted index instead of the full shard set.

Deep pagination:
  search_after + optional point in time (PIT) for a stable view
  rather than repeatedly increasing from/size offsets.
`;

export const invertedIndexAscii = `
INVERTED INDEX + DOC VALUES (PER SHARD):

  DOCUMENT INGEST
        │
        ▼
  ┌───────────────────────────────────────────────────────────┐
  │ Analysis chain                                            │
  │ analyzer-dependent tokenization / normalization           │
  │ Example: "Elasticsearch cluster" → terms such as          │
  │ "elasticsearch", "cluster"                                │
  └──────────────────────────────┬────────────────────────────┘
                                 │
                                 ├──────────────► Translog
                                 │                durable write path
                                 │
                                 ▼
  ┌──────────────────────────────────────────────────────────┐
  │ IN-MEMORY INDEX BUFFER                                   │
  │                                                          │
  │ Newly indexed documents are not yet searchable until     │
  │ a refresh opens a Lucene segment.                        │
  └──────────────────────────────┬───────────────────────────┘
                                 │ refresh
                                 ▼
  ┌──────────────────────────────────────────────────────────┐
  │ INVERTED INDEX                                           │
  │                                                          │
  │ term → posting list                                      │
  │                                                          │
  │ "search"  → [doc_1, doc_7, doc_99, ...]                  │
  │ "cluster" → [doc_1, doc_4, doc_99, ...]                  │
  │                                                          │
  │ Posting data can include term frequency and positions    │
  └──────────────────────────────┬───────────────────────────┘
                                 │
                                 │ lexical retrieval
                                 ▼
  ┌──────────────────────────────────────────────────────────┐
  │ BM25                                                     │
  │ • term frequency                                         │
  │ • inverse document frequency                             │
  │ • field / length normalization                           │
  └──────────────────────────────┬───────────────────────────┘
                                 │
             ┌───────────────────┴────────────────────┐
             │                                        │
             ▼                                        ▼
  ┌─────────────────────────────┐        ┌─────────────────────────────┐
  │ doc_values                  │        │ _source / stored fields     │
  │                             │        │                             │
  │ Columnar on disk values     │        │ Fetches selected documents  │
  │ for keyword / numeric /     │        │ after the query phase       │
  │ date fields                 │        │                             │
  │                             │        │                             │
  │ • sorting                   │        │                             │
  │ • aggregations              │        │                             │
  │ • field value access        │        │                             │
  └─────────────────────────────┘        └─────────────────────────────┘

NEAR REAL TIME (NRT):

  1. Write reaches the primary shard and translog.
  2. Replica shards receive the operation according to active shard settings.
  3. With translog.durability=request, the durable write path is acknowledged
     after the required translog durability conditions are satisfied.
  4. Refresh opens a Lucene segment for search visibility.
  5. Default active-index refresh target ≈ 1s.
  6. Bulk backfill can use refresh_interval=30s.
  7. refresh_interval=-1 disables automatic refresh until explicitly refreshed.

KEY DISTINCTION:
  durability acknowledgement != search visibility

FIELD RULE:
  text     → inverted index for full-text retrieval
  keyword  → doc_values for filters / aggregations / sorting / routing
  Avoid enabling fielddata on large analyzed text fields because it uses heap.
`;
