export const architectureAscii = `
┌──────────────┐  ┌──────────────┐  ┌─────────────────┐  ┌──────────────┐
│ App / ETL    │  │ Log Shipper  │  │ Hybrid Search   │  │ Kibana /     │
│ (bulk index) │  │(beats/fluent)│  │ (sparse leg)    │  │ Admin UI     │
└──────┬───────┘  └──────┬───────┘  └────────┬────────┘  └──────┬───────┘
       │ _bulk           │ _bulk             │ _search          │ cluster API
┌──────▼─────────────────▼───────────────────▼──────────────────▼───────────┐
│                    Coordinating Nodes (stateless)                         │
│   Parse query → scatter to shards → gather/merge → sort → return hits     │
└──────┬────────────────────────────────────────────────────────────────────┘
       │
┌──────▼─────────────────────────────────────────────────────────────────────┐
│                         Elasticsearch Cluster                              │
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────────────┐     │
│  │ Master-eligible │  │ Ingest nodes    │  │ Data nodes (hot/warm/   │     │
│  │ (cluster state) │  │ (pipelines)     │  │ cold/frozen tiers)      │     │
│  │ quorum leader   │  │ grok, enrich    │  │ inverted index +        │     │
│  │ election        │  │                 │  │ doc_values on disk      │     │
│  └────────┬────────┘  └──────┬──────────┘  └────────────┬────────────┘     │
│           │                  │                          │                  │
│  ┌────────▼──────────────────▼──────────────────────────▼────────────────┐ │
│  │  Index: logs-2026.06  (50 primary shards + 1 replica each)            │ │
│  │  Routing: hash(_routing) % num_primary_shards → shard_id              │ │
│  │  Segment files on local NVMe; translog WAL per shard (durability)     │ │
│  └───────────────────────────────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────────────────────┘
          │ ILM rollover                    │ Snapshot to S3 (frozen tier)
┌─────────▼────────────────────────────────────────────────────────────────────┐
│  Cluster State (metadata): indices, mappings, shard allocation, ILM policy   │
│  Stored on master; replicated to all master-eligible nodes (consensus)       │
└──────────────────────────────────────────────────────────────────────────────┘
`;

export const queryScatterGatherAscii = `
QUERY SCATTER-GATHER (coordinating node):

  Client: GET /products/_search?q=laptop&size=20

  1. Coordinating node parses query, resolves index → shard routing table
  2. SCATTER: fan out to every shard (primary OR replica, load-balanced):
       shard-0 (data-node-A)  → local inverted index lookup → top 20 local hits
       shard-1 (data-node-B)  → ...
       ...
       shard-N (data-node-Z)  → top 20 local hits each
  3. GATHER: merge shard results on coordinating node:
       - Combine score-sorted hit lists (heap merge)
       - Dedupe by _id if routing caused duplicates (rare)
       - Apply global sort, pagination (from/size or search_after)
  4. FETCH (optional second round): retrieve _source for final top-K docs
  5. Return unified response to client

  Cost scales with shard count: 500 shards × 20K QPS = millions of internal
  sub-requests. Keep shards per GB guideline (~20-50 GB/shard) and avoid oversharding.

  _routing key: index with routing=user_id. All documents for the user land on
  one shard, so scatter-gather touches 1 shard instead of N (10× faster for tenant queries).
`;

export const invertedIndexAscii = `
INVERTED INDEX + DOC VALUES (per shard):

  Document ingest:
    { "title": "Elasticsearch cluster design", "price": 49.99, "tags": ["search"] }
         │
         ▼
  ┌─────────────────────────────────────────────────────────────┐
  │ Analysis chain (index time): lowercase → tokenize → stem    │
  │ "Elasticsearch" → [elastic, search]  (inverted index terms) │
  └─────────────────────────────────────────────────────────────┘
         │
         ├── Inverted index (text fields): term → [doc_id, positions, freq]
         │      "search" → [doc_1: pos 2, doc_7: pos 0, doc_99: pos 5]
         │
         └── Doc values (sort/agg/filter): columnar on disk
                price column: [49.99, 12.00, ...]  (no fielddata heap load)

  Near-real-time (NRT):
    - Doc written to translog + in-memory buffer (not yet searchable)
    - refresh interval (default 1s): buffer → new Lucene segment → searchable
    - Trade-off: refresh=1s → 1s indexing lag; refresh=-1 → manual/bulk only

  NEVER use fielddata on text fields at query time (loads entire field into heap).
  Use keyword sub-field or doc_values for aggregations/sorts.
`;
