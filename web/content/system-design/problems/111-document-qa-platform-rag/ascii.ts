export const ingestionAscii = `

--- Data Ingestion & Indexing Pipeline ---

┌──────────────────────────────┐      ┌──────────────────────────────┐
│ Document Upload API / Auth   │─────►│ S3 Source of Truth           │
│ • authenticated principal    │      │ • private immutable versions │
│ • idempotency key            │      │ • raw PDF / Word / text      │
└──────────────┬───────────────┘      └──────────────┬───────────────┘
               │                                     │
               │ document metadata                   ▼
               ▼                          ┌──────────────────────────────┐
┌──────────────────────────────┐          │ Document Parser              │
│ PostgreSQL Metadata Store    │          │ • OCR / layout extraction    │
│ • tenant ownership           │          │ • JSON / text normalization  │
│ • ACL policy + policy version│          │ • file / page limits         │
│ • document versions          │          │ • malware / parser isolation │
│ • active_version pointer     │          └──────────────┬───────────────┘
│ • ingestion job state        │                         │
└──────────────┬───────────────┘                         ▼
               │                           ┌──────────────────────────────┐
               │ delete / ACL revocation   │ Semantic Chunker             │
               │ → tombstone + cache       │ • 512–1024 tokens            │
               │   invalidation            │ • 10–20% overlap             │
               │ → async cleanup           │ • section / header boundaries│
               │                           │ • page / provenance metadata │
               │                           └─────────────┬────────────────┘
               │                                         │
               │                                         │ chunk events
               │                                         ▼
               │                           ┌──────────────────────────────┐
               │                           │ Kafka Ingestion Queue        │
               │                           │ • asynchronous workers       │
               │                           │ • bounded retries + backoff  │
               │                           │ • idempotent processing      │
               │                           └─────────────┬────────────────┘
               │                                         │
               │                         ┌───────────────┴──────────────┐
               │                         │                              │
               │                         ▼                              ▼
               │              ┌─────────────────────┐        ┌─────────────────────┐
               │              │ Embedding Worker    │        │ BM25 Indexer        │
               │              │ • model version     │        │ • inverted index    │
               │              │ • 1536-dim vectors  │        │ • exact term search │
               │              │ • provider batching │        │ • tenant / ACL /    │
               │              │ • bounded retries   │        │   version metadata  │
               │              └──────────┬──────────┘        └──────────┬──────────┘
               │                         │                              │
               │                         ▼                              ▼
               │              ┌──────────────────────┐        ┌──────────────────────┐
               │              │ Vector Database      │        │ Elasticsearch / BM25 │
               │              │ Pinecone / Milvus    │        │ Inverted Index       │
               │              │ + HNSW               │        │                      │
               │              │ • chunk + document   │        │ • document/version   │
               │              │   version            │        │ • tenant + ACL       │
               │              │ • tenant + ACL       │        │ • source provenance  │
               │              │ • provenance/hash    │        └──────────┬───────────┘
               │              │ • embedding version  │                   │
               │              └──────────┬───────────┘                   │
               │                         │                               │
               │                         └──────────────┬────────────────┘
               │                                        │
               │                                        │ all required derived indexes ready
               │                                        ▼
               │                         ┌──────────────────────────────┐
               │                         │ Version Activation           │
               │                         │ PostgreSQL atomically        │
               └────────────────────────►│ switches active_version      │
                                         │ only after vector + BM25     │
                                         │ generations are ready        │
                                         │ Old versions cleaned async   │
                                         └──────────────────────────────┘
`;

export const retrievalAscii = `

--- Retrieval Augmented Generation (RAG) Flow ---

  ┌─────────────────┐
  │  User Query     │
  │ "What is the    │
  │ refund policy?" │
  └────────┬────────┘
           │
           ▼
  ┌───────────────────────────────────┐
  │ Query + Authorization Context     │
  │ • authenticated tenant / user     │
  │ • effective ACL policy + version  │
  │ • active document versions        │
  │ • tenant / residency / provider   │
  │   policy                          │
  └────────┬──────────────────────────┘
           │
           ▼
  ┌───────────────────────────────────┐
  │ Retrieval Cache (optional)        │
  │ Key includes tenant, policy       │
  │ version, active version, query,   │
  │ retrieval config, model versions  │
  │ Invalidate on policy/version      │
  │ changes, and stale auth must fail │
  │ closed                            │
  └────────┬───────────────┬──────────┘
           │ cache miss    │ cache hit
           │               │
           ▼               └────────────────────────┐
  ┌─────────────────┐                               │
  │ Query Transform │                               │
  │ Optional LLM:   │                               │
  │ rewrite / expand│                               │
  │ / bounded split │                               │
  │ / HyDE           │                              │
  └────────┬────────┘                               │
           │                                        │
           ├──────────────────────────────┐         │
           │                              │         │
           ▼                              ▼         │
  ┌────────────────────────┐    ┌────────────────┐  │
  │ Dense ANN Retrieval    │    │ BM25 Retrieval │  │
  │ Vector DB + HNSW       │    │ Elasticsearch  │  │
  │ tenant + ACL filters   │    │ tenant + ACL   │  │
  │ active version filter  │    │ + version      │  │
  │ Top-100 candidates     │    │ Top-100        │  │
  └───────────┬────────────┘    └───────┬────────┘  │
              │                         │           │
              └────────────┬────────────┘           │
                           ▼                        │
                ┌──────────────────────┐            │
                │ RRF Merge            │            │
                │ Top-50 unified       │            │
                │ candidates           │            │
                └───────────┬──────────┘            │
                            │                       │
                            ▼                       │
                ┌────────────────────────┐          │
                │ Cross-Encoder Reranker │          │
                │ Cohere / MiniLM        │          │
                │ ~150–250ms GPU         │          │
                │ Top-5 final chunks     │          │
                │ Bypass only when low   │          │
                │ stakes, but mandatory  │          │
                │ for legal / compliance │          │
                └────────────┬───────────┘          │
                             │                      │
                             └──────────┬───────────┘
                                        ▼
                           ┌─────────────────────────┐
                           │ Evidence / ACL Validator│
                           │                         │
                           │ • authorized result set │
                           │ • active version check  │
                           │ • citation provenance   │
                           │ • policy revalidation   │
                           │ • reject unauthorized   │
                           └────────────┬────────────┘
                                        │
                                        ▼
                           ┌─────────────────────────┐
                           │ Context Builder         │
                           │                         │
                           │ • delimit retrieved text│
                           │ • source/version/page/  │
                           │   chunk headers         │
                           │ • strict evidence rules │
                           │ • no tool instructions  │
                           └────────────┬────────────┘
                                        │
                                        ▼
                           ┌─────────────────────────┐
                           │ LLM Generation          │
                           │                         │
                           │ • authorized evidence   │
                           │ • approved provider     │
                           │ • generate answer       │
                           │ • abstain if evidence   │
                           │   is insufficient       │
                           └────────────┬────────────┘
                                        │
                                        ▼
                           ┌─────────────────────────┐
                           │ Citation / Output Gate  │
                           │                         │
                           │ • citation IDs belong   │
                           │   to authorized results │
                           │ • document/version      │
                           │   provenance matches    │
                           │ • reject invalid output │
                           └────────────┬────────────┘
                                        │
                                        │ citations + streamed answer
                                        ▼
                           ┌─────────────────────────┐
                           │ SSE / Q&A Response      │
                           │ target p99 < 3s         │
                           └─────────────────────────┘

  Retrieval + reranking target: < 500ms before the LLM call.
  Source documents remain private and direct object access uses the
  same authenticated tenant + effective ACL policy boundary.
`;
