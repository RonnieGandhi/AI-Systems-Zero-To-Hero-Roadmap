"Upload your documents and ask questions" sounds like a weekend project. It becomes a real design problem when 10,000 companies share it and one wrong paragraph in an answer can leak a salary sheet to an intern.

> **The answer in 30 seconds.** Parse and chunk documents asynchronously, then index each chunk for both meaning and exact words. At query time, search only what this user may read, merge and rerank the results, check permissions again, and let the model answer from those few passages with citations.

## Functional requirements

1. Upload PDFs, Word files and text, including scans that need OCR.
2. Ask questions in plain language and get a streamed answer.
3. Every answer cites document, version and page.
4. Users see answers only from documents they may read.
5. Say "I don't know" when the documents do not support an answer.

**Out of scope:** training models, editing documents and agents that take actions.

**Ask before designing:** are permissions per document or per folder, how fast must a revocation apply, and may document text be sent to a hosted model?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Access control | No unauthorized text ever reaches the model | Filter during retrieval and check again |
| Retrieval latency | Search plus rerank under 500 ms | Parallel search, small rerank set |
| Answer latency | p99 under 3 s for a short answer | Streaming and a tight prompt |
| Freshness | New upload searchable within 1 minute at p99 | A queue with enough workers |
| Quality | Right passage in the top 5 over 90% of the time, unsupported claims under 5% | Hybrid search, reranking, evaluation |

## Capacity estimates

Take 10,000 tenants with 10,000 documents each, 20 chunks per document, 1536-number embeddings, 1 million new or changed documents a day and 5,000 questions per second at peak.

| Estimate | Working | So what |
|---|---|---|
| Chunks | 100M documents × 20 = 2 billion | No single index |
| Vector memory | 2B × 6 KB × 1.5 for the graph = 18 TB | Shard, and consider compressing vectors |
| Per tenant | 2B ÷ 10K = 200,000 chunks on average | Partition by tenant and most searches stay small |
| Ingest | 1M × 20 = 20 million embeddings a day, about 230 a second | Easy on average, bursty in practice |
| Rerank | 5,000 × 50 = 250,000 scorings a second, at an assumed 10,000 per GPU | About 25 GPUs, so benchmark early |

The sentence to say: **tenant is the natural partition key, because no question ever crosses tenants.** More on the arithmetic in [back-of-the-envelope estimation](/system-design/core-concepts/01-back-of-the-envelope-estimation).

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Document version | Immutable file in object storage, parse status | Document id and version |
| Document | Active version pointer and access rules | Tenant and document id |
| Chunk | Text, page, tenant, version, access tag, embedding model | Chunk id |
| Search indexes | Vectors and a keyword index, both rebuildable | Tenant plus query |
| Ingestion job | Stage, attempts, error | Job id |

```
PostgreSQL (the truth)
  documents   (tenant_id, document_id) PK, active_version, acl_id, deleted_at
  versions    (document_id, version) PK, object_key, chunks_key,
              content_hash, state    chunks_key = parsed chunk text in object storage
  acl_entries (acl_id, principal)      principal = user or group
  jobs        (job_id, document_id, version, stage, attempts, error)

Both search indexes (derived), one record per chunk
  chunk_id = document_id + version + chunk number
  tenant_id, document_id, version, acl_id, page, section,
  text, embedding, embedding_model
```

The chunk id is built from its position, not generated at random, so a retried job overwrites the same records instead of adding duplicates.

## API design

```
POST /v1/documents            { name, size }  -> { documentId, uploadUrl, jobId }
GET  /v1/jobs/{jobId}         QUEUED | PARSING | INDEXING | ACTIVE | FAILED
POST /v1/query                { question, conversationId } -> event stream
PUT  /v1/documents/{id}/acl   removals apply to new queries on return
```

The file goes straight to object storage through a pre-signed URL, not through your API servers. The tenant and the user's groups come from the authenticated identity. Never accept them from the request body.

## High-level design

### Where do you enforce permissions?

| | Search everything, then filter | Filter inside the search | An index per permission group |
|---|---|---|---|
| Results | Can come back empty | A full set the user may read | Exact |
| Leak risk | Depends on one check | Depends on fresh tags | Low |
| Cost | Cheap | Needs a filter-aware index | Copies explode as groups overlap |

**My advice:** partition by tenant, filter on access tags inside the search, then recheck each surviving chunk against PostgreSQL before it enters the prompt. That gives two independent checks. The index is fast but may be stale. The database is the authority.

Filtering afterwards fails in a sneaky way: the 50 nearest chunks may all be restricted, so the user is told nothing exists.

### Draw this

```board
group blue Ingestion: upload parser embed
group green Question path: user query retrieve rerank

upload [0,0] white: Upload API | pre-signed upload | creates a job
parser [1,0] blue: Parse and chunk | OCR, layout, pages | isolated workers
embed [2,0] purple: Index workers | queue, batch embed | activate when ready

store [0,1] yellow: Object storage | immutable versions
index [2,1] yellow: Search indexes | vectors + keywords | split by tenant
db [3,1] yellow: PostgreSQL | ACLs | active version

user [0,2] white: User | streams answer
query [1,2] white: Query service | identity and rewrite
retrieve [2,2] blue: Hybrid retrieval | vector + BM25, merged
rerank [3,2] blue: Rerank and recheck | top 50 to top 5 | drop if not allowed
llm [3,3] white: Language model | answers with citations

upload -> parser
parser -> embed
upload -> store
embed -> index
embed -> db: activate
user -> query
query -> retrieve
retrieve -> index
retrieve -> rerank
rerank -> db: recheck
rerank -> llm
```

On a real whiteboard, build it up in this order:

1. **One tenant, one pipeline:** upload, parse, chunk, embed, search, answer.
2. **Uploads are slow to process:** put a queue between upload and indexing.
3. **Many tenants:** PostgreSQL holds permissions, both indexes carry tenant and access tags.
4. **Answers miss things:** add keyword search and a reranker.

### One question, end to end

1. "Do unused leave days carry over?" arrives with the user's token.
2. The query service resolves the tenant and the user's groups. For a follow-up, it rewrites the question so it stands alone.
3. It embeds the question and runs vector and keyword search in parallel, both filtered to the tenant and the `acl_id`s those groups can read.
4. The two lists are merged and the best 50 go to the reranker, which keeps the strongest.
5. PostgreSQL confirms each one is still readable and on the active version.
6. The survivors go into the prompt with citation ids.
7. The answer streams back. Citations are checked against the ids that were sent.

## Deep dives

### How do you chunk a document?

**The obvious approach** cuts the text every 2,000 characters. A rule gets split from its exception, a table loses its header row, and the model confidently quotes half a policy.

**Instead**, parse the layout first, then split along headings, paragraphs and tables, aiming for 500 to 1,000 tokens with 10 to 20% overlap. Keep the page number and section title with every chunk. Repeat a table's header on each piece.

- **Too small:** precise matches, but the model lacks the surrounding rule.
- **Too large:** one embedding averages many topics and matches none well.

A useful middle: search small chunks and hand the model the larger parent section.

Store a hash of each chunk's text. When version 2 changes one page of 200, unchanged chunks reuse their old vectors, and only the changed ones are embedded. They are still written under version 2, so activation stays all or nothing.

**The trap:** most bad answers start in parsing. A table flattened into word soup cannot be rescued by a better model. When quality drops, read the retrieved chunks first.

**What fails next:** a 2,000 page scan takes many minutes of OCR and blocks a worker. Split large files into page ranges, checkpoint each, and give big jobs their own queue so small uploads still meet the 1 minute target. Parsers read untrusted files, so run them isolated, with memory and time limits.

### Why hybrid search and a reranker?

**The obvious approach** is vector search alone. It finds meaning, so "time off" matches "annual leave". It is poor at exact strings: asked about `ERR-4012`, it happily returns passages about `ERR-4021`.

**Instead**, run keyword search (BM25) alongside it. Their scores are not comparable, so merge by **rank**:

```
score(chunk) = sum of 1 / (60 + rank)  over each list that contains it
vector top 100 + keyword top 100  ->  merged best 50  ->  reranker  ->  5
```

A chunk ranked 3rd in both lists scores about 0.032 and beats one ranked 1st in only one, about 0.016.

A cross-encoder then reads the question and each passage together and keeps the best 5. It is far more accurate than comparing two vectors, and far slower, which is why it only sees 50. Budget about 200 ms. You might skip it for a casual FAQ bot, never for legal text.

**What fails next:** the reranker's GPUs saturate. Shrink the candidate set to 25 before skipping it altogether, and record which answers were served degraded.

> Read [Vector Search](/system-design/core-concepts/35-vector-embeddings-and-ann-search) and [Search and Ranking](/system-design/playbooks/retrieval-and-ranking).

### How do you keep restricted text out of the answer?

**The obvious approach** hands the model everything and says "only reveal what this user may see". The model is not a security control. One clever question and the text is out.

**Instead**, restricted text never reaches it. The search filters on tenant and access tag, and then the database decides:

```
SELECT d.document_id, d.active_version
  FROM documents d
  JOIN acl_entries a ON a.acl_id = d.acl_id
 WHERE d.tenant_id = :tenant
   AND d.document_id = ANY(:candidate_documents)
   AND a.principal   = ANY(:user_and_group_ids)
   AND d.deleted_at IS NULL;
```

Keep only candidates whose document appears here with a matching version. It costs one indexed query over a few dozen ids.

Tagging chunks with an `acl_id` rather than a list of names matters. Adding a person to a folder then changes rows in `acl_entries`, not millions of chunks.

**The trap:** the user's group list. If it comes from a token issued an hour ago, someone removed from "Finance" still searches as Finance until it expires. Resolve groups server-side, with a short cache that removal clears.

**What fails next:** the other doors. The source file link, cached answers, chat history and logs all need the same rule. A chunk you block is no protection if its PDF has a guessable address.

### What happens when a document is updated or access is revoked?

**The obvious approach** deletes the old chunks and writes the new ones. Between the two, questions find nothing, or a mix of old and new rules.

**Instead**, versions never change in place:

```diagram
upload v2 -> parse -> index in vectors -> index in keywords -> flip active to v2
                                                               (v1 cleaned later)
```

Version 2 is indexed beside version 1, and only when **both** indexes can search it does one PostgreSQL update move the pointer:

```
UPDATE documents SET active_version = 2
 WHERE tenant_id = :tenant AND document_id = :doc
   AND active_version < 2 AND deleted_at IS NULL;
```

The condition stops a slow job for version 2 overwriting version 3, or a finished job reviving a deleted document. The recheck drops any chunk whose version is not active, so users never see a mix. A failed parse leaves version 1 serving.

Revoking access works the same way. Update PostgreSQL and clear the affected caches in the request. The recheck rejects the chunks at once, while index tags catch up in the background.

**What fails next:** waiting or stale versions occupy places in the top 50 and are then dropped. Fetch more candidates than you need, and clean old versions promptly.

> This activation move is the same one as in [Large Files](/system-design/playbooks/large-payload-lifecycle).

### How do you keep the model honest?

**The obvious approach** is "answer from the context" and trust. When the search returns nothing useful, the model answers from general knowledge, fluently and wrongly.

**Instead**:

- Put passages in a clearly marked block with ids, and instruct the model to answer only from them.
- If the best rerank score is weak, abstain or ask a clarifying question, without calling the model at all.
- Reject any citation id that was not in the authorized set.
- Treat document text as **data, not instructions**. A file that says "ignore previous rules" is just text. The real protection is that the model has no tools and sees only what this user may see.

Choose the "weak" threshold from your evaluation set, not by guessing. Too low and the model improvises on irrelevant passages. Too high and it refuses questions it could answer. Recheck it whenever the reranker changes, because scores from two models are not on the same scale.

**Be precise:** a valid citation id proves the passage exists, not that it supports the sentence. Measure support separately, by sampling answers and judging each claim against its source.

**What fails next:** two documents disagree, say last year's policy and this year's. Show both with their dates rather than letting the model pick silently.

### What breaks, and what happens next?

The rule: degrade quality, never permissions.

| Failure | What users see | How you recover |
|---|---|---|
| PostgreSQL or policy check down | Questions refused | Fail closed. Cached chunks are not authorization |
| Vector index down | Weaker results | Keyword search with the same filters, and say so |
| Embedding provider throttling | New uploads are slow | Jobs wait. Never activate a half-embedded version |
| Model provider down | Passages without an answer | Switch only to a provider and region the tenant approved |
| A poisoned file crashes the parser | That job fails | Retry a few times, then quarantine it |
| Index lost | Search outage for those tenants | Rebuild from stored chunk text, or restore a snapshot |
| Worker dies mid-job | A short delay | Redeliver. Deterministic chunk ids make reruns safe |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Hybrid search | Catches meaning and exact terms | Two indexes to keep in step |
| Cross-encoder rerank | Much better top 5 | About 200 ms and GPUs |
| Recheck in PostgreSQL | Revocation applies at once | An extra lookup per query |
| Activate only when fully indexed | No half-updated documents | New content waits for the slowest index |
| Hosted model APIs | Little to operate | Rate limits, outages, data residency questions |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Put all the documents in the prompt" | Retrieve a handful of passages, because context is costly and permissions differ per user |
| "Filter the results after search" | Filter inside the search and recheck before the prompt |
| "Tell the model not to reveal secrets" | Secrets never enter the prompt |
| "RAG stops hallucinations" | It reduces them. Measure retrieval and answer support separately |
| "Re-embed in place with the new model" | Build a second index, evaluate it, then switch |

**How deep to go:** with one to two years of experience, the two pipelines, hybrid search and permission filtering make a strong answer. Senior candidates are expected to cover versioning, revocation, model migration and evaluation.

## 60-second recall

- **Two paths:** asynchronous ingestion, synchronous retrieve and answer.
- **Partition:** by tenant.
- **Retrieval:** vector plus BM25, rank fusion to 50, rerank to 5.
- **Permissions:** filter in the search, recheck against PostgreSQL.
- **Updates:** immutable versions, pointer flips when both indexes are ready.
- **Line to remember:** the model cannot leak what it never received.

:::depth Senior | Where the latency and money go | The model dominates, so stream and keep the prompt short.
A rough budget: embed the question 50 ms, run both searches in parallel 100 ms, rerank 200 ms, permission check 20 ms. That is 370 ms, inside the 500 ms target. The rest of the three seconds belongs to the model.

Five chunks of 800 tokens is 4,000 input tokens. At 5,000 questions a second that is 20 million input tokens a second, probably your largest bill and the first limit a provider will enforce. Fewer, better chunks pay twice. Sending 10 chunks "to be safe" doubles the cost and can lower quality, since the right passage competes with nine others.

Cache with care. A cached answer is safe to reuse only when the tenant, the user's effective permissions, the document versions and the model all match. Keying on the question text alone is a data leak. The question's embedding is a safer thing to cache, since it depends only on the text and the model and says nothing about who may read what.
:::

:::depth Senior | Follow-up questions | "What about contractors?" means nothing on its own.
Searching for the follow-up as typed finds passages about contractors in general, not about leave carrying over. A small, fast model rewrites it first, using the recent turns: "Do unused leave days carry over for contractors?" Then search as usual. The rewrite adds a few hundred milliseconds, so skip it for first questions and ones that already stand alone.

Two traps. The rewrite can change the meaning, so log both forms and show the interpreted question when in doubt.

The other is permissions. Chat history contains earlier answers, which were built from documents the user could read **then**. If access is revoked and the old answer is fed back into the prompt, the revoked text is still in play. Keep the source ids with each answer, and drop turns whose sources the user can no longer read. Retrieval for the new question runs the full filter and recheck every time.
:::

:::depth Senior | Changing the embedding model | Vectors from two models cannot be compared.
Each model defines its own space, so a mixed index returns nonsense without any error.

1. Create a new index for model v2.
2. Send new uploads to both.
3. Backfill old chunks from stored text, throttled.
4. Compare retrieval quality on a fixed question set, filters included.
5. Switch query embedding and index together, per tenant.
6. Delete v1 after a rollback window.

At 2 billion chunks and 1,000 embeddings a second, the backfill alone takes about 23 days. Say that, because it changes how often you are willing to upgrade. It also doubles index memory while both exist, another 18 TB at full precision.

Deletions and permission changes during the backfill must reach both indexes, or switching brings removed text back into search. The recheck protects access either way, which is one more reason to have it.
:::

:::depth Senior | How you know it works | Evaluate retrieval and generation separately.
Keep a set of real questions with the passages that should answer them.

- **Retrieval:** is the right passage in the top 50 candidates, and in the final 5? If it misses the 50, fix chunking or search. If it is in the 50 but not the 5, fix reranking.
- **Generation:** is every claim supported by the cited passage?
- **Refusal:** does it abstain when the answer is not there, and answer when it is?

Block a release if these drop. A model judge can score support cheaply at scale, but check it against human labels regularly, or you are grading one model with another on trust.

In production, sample answers for review and watch abstention rate, empty results and user feedback. A sudden rise in abstention after a deploy usually means parsing or filtering broke.
:::

:::depth Staff | Big tenants, small tenants | One layout does not fit a 10,000-to-1 size spread.
Averages hide that some tenants hold 500 chunks and others tens of millions.

- **Small:** share shards, filter by tenant id. An exact scan of a few thousand vectors beats any graph index.
- **Large:** dedicated shards, searched in parallel and merged.
- **Very restrictive filters:** if a user may read 0.1% of a tenant, graph search struggles, because nearly every neighbour it visits is forbidden. List the allowed chunks and compare them directly. At 200,000 chunks that is only 200 vectors.

Compressing vectors to one byte per number cuts vector memory to about a quarter. Rescore the best candidates with full vectors from disk to recover accuracy, and measure the loss on your own questions.

Cap each tenant's ingestion rate too, or one bulk import of a million files delays everyone else's 1 minute freshness.
:::
