export const diagram1 = `
  Inverted index and query merging on a four-document corpus (positions count from 1)

  Documents after analysis (lowercase, stemmed)                 length
  D1  quick brown fox                                           3
  D2  brown dog chase brown fox                                 5
  D3  quick red fox                                             3
  D4  old brown dog                                             3
  N = 4 documents, average length = (3 + 5 + 3 + 3) / 4 = 3.5

  Inverted index: sorted term dictionary, each term points to a postings list sorted by doc id

  term    df   postings, written doc:tf[positions]
  -----   --   -------------------------------------
  brown   3    D1:1[2]    D2:2[1,4]    D4:1[2]
  chase   1    D2:1[3]
  dog     2    D2:1[2]    D4:1[3]
  fox     3    D1:1[3]    D2:1[5]      D3:1[3]
  old     1    D4:1[1]
  quick   2    D1:1[1]    D3:1[1]
  red     1    D3:1[2]

  Query evaluation: merge sorted lists with two pointers, always advance the smaller doc id

  quick AND fox        quick [D1, D3]   fox [D1, D2, D3]
                       D1 = D1 emit, D3 > D2 so skip D2, D3 = D3 emit   result [D1, D3]
  quick OR dog         quick [D1, D3]   dog [D2, D4]
                       union of two sorted lists stays sorted           result [D1, D2, D3, D4]
  "brown fox" phrase   AND gives [D1, D2], then require position(fox) = position(brown) + 1
                       D1 brown@2 fox@3 yes, D2 brown@4 fox@5 yes       result [D1, D2]
  "quick fox" phrase   AND gives [D1, D3], then require position(fox) = position(quick) + 1
                       D1 quick@1 fox@3 no, D3 quick@1 fox@3 no         result []`;

export const diagram2 = `
  Write path and segment lifecycle (a segment is immutable once written)

  client write
      │
      ▼
  ┌──────────────────────┐   append   ┌────────────────────────┐
  │ in-memory buffer     ├───────────►│ translog (WAL)         │
  │ not searchable yet   │            │ fsynced before the ack │
  └──────────┬───────────┘            └────────────────────────┘
             │ refresh (default 1 s in Elasticsearch): the buffer becomes a new segment
             ▼
  ┌───────┐ ┌───────┐ ┌───────┐ ┌───────┐
  │ seg A │ │ seg B │ │ seg C │ │ seg D │    each segment is a small complete inverted index
  └───┬───┘ └───┬───┘ └───┬───┘ └───┬───┘    a query searches every segment, then merges hits
      └─────────┴────┬────┴─────────┘
                     │ background merge: copy live docs only, drop tombstoned docs
                     ▼
              ┌─────────────┐
              │    seg E    │    A to D are deleted only after E is searchable
              └─────────────┘

  delete(doc)  mark the doc in that segment's live-docs bitmap (a tombstone), postings stay on disk
  update(doc)  tombstone the old version, index the new version into the buffer
  space of deleted docs returns only when a merge rewrites the segment that held them`;

export const diagram3 = `
  Query path: scatter-gather over document-partitioned shards, then two-stage ranking

  client ───► coordinator (stateless): analyze the query once, check the result cache
                  │
                  │ scatter to ONE replica of every shard (pick by latency, hedge slow ones)
       ┌──────────┴───┬────────────────┬──────────────┐
       ▼              ▼                ▼              ▼
  ┌──────────┐   ┌──────────┐     ┌──────────┐   ┌──────────┐
  │ shard 0  │   │ shard 1  │ ... │ shard 98 │   │ shard 99 │   each shard owns a slice of the
  │ BM25     │   │ BM25     │     │ BM25     │   │ BM25     │   documents and searches its own
  │ top 100  │   │ top 100  │     │ top 100  │   │ top 100  │   segments, replicas sit behind it
  └────┬─────┘   └────┬─────┘     └────┬─────┘   └────┬─────┘
       └──────────────┴───────┬────────┴──────────────┘
                              ▼ gather: k-way merge of 100 lists, global IDF keeps scores comparable
                       top 1,000 candidates                    stage 1: cheap, built for recall
                              ▼
                       re-ranker scores 1,000, keeps 10        stage 2: costly, built for precision
                              ▼
                       fetch: titles and snippets for the final 10 only, from the owning shards`;
