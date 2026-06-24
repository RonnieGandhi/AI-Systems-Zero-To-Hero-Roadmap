/**
 * Topic-specific probe answers for senior-depth generation.
 * Match on the probe TOPIC only — never apply one slug-wide template to every row.
 */

type ProbeTemplate = {
  keywords: RegExp;
  buildAnswer: (topic: string) => string;
};

/** Most specific patterns first */
const TOPIC_TEMPLATES: ProbeTemplate[] = [
  // --- Specific probes (must appear before broad catch-alls) ---
  {
    keywords: /idempotency key/i,
    buildAnswer: (t) =>
      `${t}: client sends idempotency_key header on every mutating request. Store (merchant_id, key) → response hash in Redis/DB with 24h TTL. On duplicate, return cached response without re-calling PSP. Key must be client-generated UUID — server cannot infer intent on retry after timeout.`,
  },
  {
    keywords: /two-phase payment|authorize.*capture/i,
    buildAnswer: (t) =>
      `${t}: authorize holds funds without capture; capture settles later (ship event). Separate auth_id and capture_id in ledger. Never capture more than authorized. Partial capture for split shipments. Timeout uncaptured auth (7 days typical) — auto-void job.`,
  },
  {
    keywords: /psp integration|\bpsp\b/i,
    buildAnswer: (t) =>
      `${t}: abstract PSP behind adapter interface (Stripe/Adyen swap). Webhooks for async outcomes — verify HMAC signature. Treat HTTP timeout as UNKNOWN, not failure — reconcile via webhook or polling. Circuit breaker per PSP; fallback routing for multi-PSP.`,
  },
  {
    keywords: /^reconciliation|\breconciliation\b/i,
    buildAnswer: (t) =>
      `${t}: nightly batch compares internal ledger to PSP settlement files. Flag mismatches (missing capture, duplicate refund). Idempotent reconciliation job keyed by settlement_date. Human queue for amount deltas > threshold. Never auto-adjust without audit trail.`,
  },
  {
    keywords: /ledger design|\bledger\b/i,
    buildAnswer: (t) =>
      `${t}: append-only double-entry — every debit has matching credit. Balance = SUM(entries), never updated in place. Partition by merchant_id. Immutable audit log for regulators. Snapshot balances periodically for fast reads.`,
  },
  {
    keywords: /pci compliance|\bpci\b/i,
    buildAnswer: (t) =>
      `${t}: tokenize PAN at edge — never store raw card in your DB. Minimize PCI scope: SAQ-A if iframe/hosted fields. TLS 1.2+, no card data in logs. Annual scan + network segmentation for cardholder environment.`,
  },
  {
    keywords: /snowflake id|\bsnowflake\b/i,
    buildAnswer: (t) =>
      `${t}: 64-bit: timestamp (41) + datacenter (5) + worker (5) + sequence (12). ~4096 IDs/ms per machine, k-sortable for B-tree locality. NTP sync required; on clock regression, wait until caught up or borrow bits from sequence.`,
  },
  {
    keywords: /uuid trade|uuid v4|\buuid\b/i,
    buildAnswer: (t) =>
      `${t}: UUID v4 = 122 random bits — no coordination, but random insert kills DB index locality (page splits). UUID v7 time-ordered is middle ground. Use UUID when global uniqueness without ordering is fine; Snowflake when sortable IDs matter.`,
  },
  {
    keywords: /clock skew/i,
    buildAnswer: (t) =>
      `${t}: Snowflake breaks if machine clock goes backward — IDs collide or sort wrong. Fix: wait until NTP catches up, or use logical epoch leap (skip timestamp bits). Monitor clock drift alert >500ms. Never rely on wall clock alone for distributed ordering.`,
  },
  {
    keywords: /ticket server|database ticket|hi.?lo/i,
    buildAnswer: (t) =>
      `${t}: DB allocates blocks (Hi/Lo): fetch block of 1000 IDs in one transaction, hand out from memory. Simple but DB is SPOF and bottleneck at high QPS. Batch size tunes DB round-trips vs waste on crash. Alternative: Snowflake removes DB from hot path.`,
  },
  {
    keywords: /k-sortable|ksortable|sortable id/i,
    buildAnswer: (t) =>
      `${t}: k-sortable = IDs roughly ordered by creation time — great for range scans and sharding by time. Snowflake/UUID v7/Twitter ID all k-sortable. Enables "give me IDs after T" without secondary index on created_at.`,
  },
  {
    keywords: /read receipt/i,
    buildAnswer: (t) =>
      `${t}: sender stores message_id → delivered/read bitmap per recipient. Recipient client ACKs read → server updates + notifies sender via WebSocket. At scale: batch ACKs every 2s. Privacy: disable read receipts per conversation setting.`,
  },
  {
    keywords: /group chat|group fan/i,
    buildAnswer: (t) =>
      `${t}: fan-out to N members on send — write once to Kafka topic partitioned by group_id. Each member's inbox gets copy async. Large groups (>256): lazy fan-out on read. Sequence number per group for ordering.`,
  },
  {
    keywords: /offline message|offline queue/i,
    buildAnswer: (t) =>
      `${t}: persist undelivered messages in inbox table keyed by user_id. On reconnect, client sends last_ack_seq → server streams gap. TTL on offline queue (30 days). Push notification triggers fetch, not full payload in push.`,
  },
  {
    keywords: /message ordering|ordering guarantee/i,
    buildAnswer: (t) =>
      `${t}: per-conversation monotonic sequence from single writer (partition by conversation_id). Client detects gaps and fetches range. Cross-conversation order irrelevant. For groups: total order via server-assigned seq, not client timestamp.`,
  },
  {
    keywords: /end-to-end encrypt|e2ee/i,
    buildAnswer: (t) =>
      `${t}: Signal protocol: X3DH key agreement + Double Ratchet for forward secrecy. Server stores ciphertext only — cannot read content. Key exchange on first message. Group E2EE uses sender keys — harder at scale; often E2EE for 1:1 only.`,
  },
  {
    keywords: /spell correct/i,
    buildAnswer: (t) =>
      `${t}: edit distance (Levenshtein ≤2) against dictionary + query log bigrams. Candidate generation from prefix trie. Personalization optional. Cache top corrections. Run async if p99 budget tight — show "Did you mean?" below results.`,
  },
  {
    keywords: /snippet gener/i,
    buildAnswer: (t) =>
      `${t}: store term offsets in inverted index at index time. At query time, pick best passage containing query terms (BM25 snippet score). Highlight with <em> tags. Precompute for head queries in cache.`,
  },
  {
    keywords: /index shard|index replic|shard.*replic/i,
    buildAnswer: (t) =>
      `${t}: shard by term hash (each shard owns subset of vocabulary) or document ID range. Replicate hot shards 3×. Scatter-gather query fans out to all shards, merge top-K. Rebalance when shard size skew >2×.`,
  },
  {
    keywords: /tf-idf|\bbm25\b|scoring model/i,
    buildAnswer: (t) =>
      `${t}: BM25 replaces TF-IDF — saturates term frequency, normalizes by doc length. Parameters k1=1.2, b=0.75 typical. IDF from corpus stats refreshed nightly. Score = sum over query terms; no ML needed for baseline.`,
  },
  {
    keywords: /query pars/i,
    buildAnswer: (t) =>
      `${t}: tokenize → lowercase → stopword removal → stem (Porter). Parse operators (site:, quotes for phrase). Expand synonyms from thesaurus. Malformed query → graceful degrade to AND of tokens.`,
  },
  {
    keywords: /url frontier|\bfrontier design\b/i,
    buildAnswer: (t) =>
      `${t}: priority queue per domain in Redis/Kafka — BFS vs DFS trade crawl depth vs breadth. URL normalize (lowercase host, strip fragment) before enqueue. Bloom filter front for dedup before disk. Coordinator assigns domain shards to workers.`,
  },
  {
    keywords: /robots\.txt/i,
    buildAnswer: (t) =>
      `${t}: fetch robots.txt per domain, cache with TTL (24h). Parse Disallow/Allow/Crawl-delay. Respect 403/401 as no-crawl. robots.txt failure → conservative default (allow root only). Separate politeness budget per robots rule.`,
  },
  {
    keywords: /simhash|minhash|duplicate detect/i,
    buildAnswer: (t) =>
      `${t}: Simhash 64-bit fingerprint — Hamming distance ≤3 = near duplicate. LSH buckets for O(1) candidate lookup. Minhash for Jaccard similarity on shingles. Confirm with full compare before skip. Saves index bloat and crawl waste.`,
  },
  {
    keywords: /dns resolution|dns cache/i,
    buildAnswer: (t) =>
      `${t}: local DNS cache per worker with TTL respect. Async resolve before fetch — don't block frontier. Rate-limit DNS queries; shared resolver pool. Handle NXDOMAIN as permanent skip. Refresh on TTL expiry, not every request.`,
  },
  {
    keywords: /politeness|crawl delay/i,
    buildAnswer: (t) =>
      `${t}: token bucket per domain — default 1 req/sec, honor Crawl-delay from robots.txt. Separate politeness queue from global frontier. Back off on 429/503 with Retry-After. Never crawl faster because you have spare workers.`,
  },
  {
    keywords: /file chunk|chunk.*dedup/i,
    buildAnswer: (t) =>
      `${t}: split files into 4MB chunks; content-hash (SHA-256) each chunk. Dedup: identical hash → store once, reference count. Upload only missing chunks (rsync-style). Metadata maps file → ordered chunk hash list.`,
  },
  {
    keywords: /delta sync|\brsync\b/i,
    buildAnswer: (t) =>
      `${t}: rolling hash (Rabin fingerprint) finds changed 4KB blocks without full file compare. Client sends weak hashes; server returns strong hash mismatches → client uploads delta blocks only. Bandwidth savings 90%+ on small edits.`,
  },
  {
    keywords: /conflict resolution/i,
    buildAnswer: (t) =>
      `${t}: detect conflict via version vector or file revision. Strategies: last-writer-wins (simple), keep both copies (Dropbox), or OT/CRDT for text. User prompt for manual merge on binary files. Never silent overwrite without user ack.`,
  },
  {
    keywords: /block-level storage|block level/i,
    buildAnswer: (t) =>
      `${t}: chunks addressed by content hash in object store — immutable, deduplicated. Metadata DB maps (user, path) → chunk list + revision. Garbage collect unreferenced chunks after retention. Encrypt at rest per tenant key optional.`,
  },
  {
    keywords: /metadata db|metadata design/i,
    buildAnswer: (t) =>
      `${t}: SQL for path tree, permissions, revision history. Blobs never in DB — only chunk hash refs. Index on (user_id, parent_path). Soft delete with tombstone; purge async after 30 days.`,
  },
  {
    keywords: /notification.*device|sync notification|notify.*change/i,
    buildAnswer: (t) =>
      `${t}: on file change, push delta notification via WebSocket/long-poll to connected devices. Offline devices catch up on reconnect with revision cursor. Debounce rapid saves (500ms) to avoid notification storm.`,
  },
  {
    keywords: /eviction polic|\blru\b|\blfu\b/i,
    buildAnswer: (t) =>
      `${t}: LRU = evict least recently used — good for temporal locality. LFU = evict least frequent — better for skewed access, needs aging to avoid one-hit wonders stuck forever. Redis: maxmemory-policy allkeys-lru. Sampled LRU approximates at O(1).`,
  },
  {
    keywords: /write-through|write-behind|write-around/i,
    buildAnswer: (t) =>
      `${t}: write-through: update cache + DB sync — consistent but 2× write latency. Write-behind: cache first, async flush — fast but data loss risk on crash. Write-around: skip cache on write, invalidate on read miss — good for write-heavy cold data.`,
  },
  {
    keywords: /cache stampede|thundering herd/i,
    buildAnswer: (t) =>
      `${t}: synchronized TTL expiry → all misses hit DB at once. Fix: TTL jitter ±10%, request coalescing (one thread rebuilds, others wait), early refresh before expiry. SET NX lock on miss path before DB query.`,
  },
  {
    keywords: /hot key mitig/i,
    buildAnswer: (t) =>
      `${t}: local L1 cache (60s) on app server for known hot keys. Read from Redis replicas. Split hot key into sub-keys with random suffix, aggregate on read. Pre-warm before viral event. Alert when single-key QPS >10K.`,
  },
  {
    keywords: /virtual node|consistent hash/i,
    buildAnswer: (t) =>
      `${t}: hash ring with 100–200 virtual nodes per physical node — even distribution. On add/remove node, only K/N keys move. Client-side consistent hashing or proxy (Twemproxy). Jump hash alternative for simpler rebalancing.`,
  },
  {
    keywords: /redlock|\bred lock\b/i,
    buildAnswer: (t) =>
      `${t}: acquire lock on N independent Redis masters with TTL; quorum = N/2+1. Contested — Martin Kleppmann critique: without fencing token, delayed holder can corrupt data. Prefer etcd/ZooKeeper for correctness-critical locks.`,
  },
  {
    keywords: /fencing token/i,
    buildAnswer: (t) =>
      `${t}: monotonic token issued with lock grant. Client passes token to storage layer; storage rejects writes with token ≤ last seen. Prevents stale lock holder from writing after TTL expiry. Essential with lease-based locks.`,
  },
  {
    keywords: /lease-based lock|\blease lock\b/i,
    buildAnswer: (t) =>
      `${t}: lock has TTL; holder must heartbeat to extend. If holder dies, lock auto-releases after TTL. Risk: GC pause exceeds TTL → split brain. Keep TTL > 3× p99 pause; use fencing token on resource access.`,
  },
  {
    keywords: /zookeeper vs etcd|\bzookeeper\b|\betcd\b/i,
    buildAnswer: (t) =>
      `${t}: both provide ephemeral nodes + watches for lock recipes. etcd: gRPC, Raft, K8s native. ZooKeeper: znodes, mature Java ecosystem. Use for lock/coordination, not high-throughput data. Session timeout = lock TTL semantics.`,
  },
  {
    keywords: /lock contention|fair lock/i,
    buildAnswer: (t) =>
      `${t}: exponential backoff + jitter on acquire failure. Fair queue (FIFO waiters) prevents starvation. Short critical sections — lock metadata not business logic. Metrics: lock wait time p99, hold time, contention rate.`,
  },
  {
    keywords: /clock drift.*lock|drift.*coord/i,
    buildAnswer: (t) =>
      `${t}: lease TTL assumes synchronized clocks — drift causes premature expiry or stuck locks. NTP on all nodes; alert drift >250ms. Logical clocks (fencing token) decouple correctness from wall clock. Never use wall clock alone for distributed lock expiry.`,
  },
  {
    keywords: /l4 vs l7|\bl4\b.*\bl7\b|layer 4|layer 7/i,
    buildAnswer: (t) =>
      `${t}: L4 (TCP) = fast, connection-level, no HTTP awareness — good for raw throughput. L7 (HTTP) = route by path/header/cookie, TLS termination, WAF. Hybrid: L4 front, L7 for app routing. L7 adds latency (~1ms) but enables canary by header.`,
  },
  {
    keywords: /health check/i,
    buildAnswer: (t) =>
      `${t}: TCP check = port open (weak). HTTP /health with dependency checks (DB ping). Consecutive failures (3×) before mark down; consecutive successes (2×) before mark up — avoids flapping. Passive checks from real traffic as supplement.`,
  },
  {
    keywords: /connection drain|draining/i,
    buildAnswer: (t) =>
      `${t}: on deploy, mark node draining → stop new connections, wait for in-flight to complete (SIGTERM grace 30s). LB health check returns 503 during drain. Force-kill after grace. Kubernetes preStop hook pattern.`,
  },
  {
    keywords: /sticky session|session affinity/i,
    buildAnswer: (t) =>
      `${t}: cookie or consistent hash routes same client to same backend — needed for in-memory session or WebSocket. Downside: uneven load, painful scale-down. Prefer external session store (Redis) to avoid stickiness requirement.`,
  },
  {
    keywords: /gslb|global server load|geographic load/i,
    buildAnswer: (t) =>
      `${t}: GeoDNS or Anycast routes to nearest healthy PoP. Health check per region; failover to next region. Latency-based routing vs geo-fencing for compliance. CDN overlap for static; GSLB for dynamic API origin selection.`,
  },
  {
    keywords: /direct server return|\bdsr\b/i,
    buildAnswer: (t) =>
      `${t}: LB routes inbound; server responds directly to client bypassing LB on return path. Requires LB and server on same L2 or IP tunnel. Doubles effective LB throughput. Client sees server IP — complicates SSL termination at LB.`,
  },
  {
    keywords: /consumer group|partitioning.*consumer/i,
    buildAnswer: (t) =>
      `${t}: consumer group = cooperative partition assignment — each partition consumed by one member max for ordering. Rebalance on member join/leave (sticky assigner minimizes movement). Scale consumers up to partition count, not beyond.`,
  },
  {
    keywords: /offset management|\boffset\b/i,
    buildAnswer: (t) =>
      `${t}: commit offset after successful process (at-least-once) or atomically with sink write (exactly-once). Auto-commit risky — crash between process and commit = duplicate or loss. Store offsets in __consumer_offsets or external store for EOS.`,
  },
  {
    keywords: /dead-letter|\bdlq\b/i,
    buildAnswer: (t) =>
      `${t}: after N retries (3 typical), route poison message to DLQ topic. Alert on DLQ rate spike. Manual replay after fix — with dedup on consumer. DLQ retention longer than main topic for investigation.`,
  },
  {
    keywords: /backpressure/i,
    buildAnswer: (t) =>
      `${t}: slow consumer → partition lag grows. Responses: pause fetch, scale consumers, increase partitions, or shed load (drop non-critical). Monitor consumer lag p99; autoscale on lag threshold. Never unbounded in-memory buffer.`,
  },
  {
    keywords: /\bisr\b|in-sync replica/i,
    buildAnswer: (t) =>
      `${t}: ISR = replicas caught up within replica.lag.time.max.ms. Producer acks=all waits for ISR commit — durability vs latency. min.insync.replicas=2 prevents write to under-replicated partition. Unclean leader election tradeoff on recovery.`,
  },
  {
    keywords: /append-only log|\bappend-only\b/i,
    buildAnswer: (t) =>
      `${t}: partition = ordered immutable log segment files. O(1) append at tail; sequential read for consumers. Retention by time or size. Contrast with queue: multiple consumer groups, replay, retention decoupled from consumption.`,
  },
  {
    keywords: /message replay|\breplay\b/i,
    buildAnswer: (t) =>
      `${t}: reset consumer offset to earlier position — reprocess history. Use for new consumer bootstrap, bug fix reprocessing, or audit. Idempotent consumers required. Time-bound replay window to control cost.`,
  },
  {
    keywords: /log compaction/i,
    buildAnswer: (t) =>
      `${t}: for changelog topics — retain latest value per key, discard older. Enables Kafka as KV store (KTables). Compaction runs in background; tombstone deletes key. Not for event streams where full history matters.`,
  },
  {
    keywords: /schema evolution|schema registry/i,
    buildAnswer: (t) =>
      `${t}: Avro/Protobuf with Schema Registry. Compatibility modes: BACKWARD (new consumer, old data), FORWARD, FULL. Never break readers — add optional fields with defaults. CI checks schema diff before deploy.`,
  },
  {
    keywords: /pull-based consum|pull based/i,
    buildAnswer: (t) =>
      `${t}: consumer requests next batch at its pace — natural backpressure. Contrast push (queue poll): consumer controls fetch size and interval. Long poll reduces empty fetches. max.poll.records tunes batch size.`,
  },
  {
    keywords: /two-tower|\btwo tower\b/i,
    buildAnswer: (t) =>
      `${t}: separate user and item encoders → dot product in embedding space for retrieval. Train with in-batch negatives. Inference: precompute item embeddings offline; user embedding online (<5ms). ANN index (FAISS/HNSW) for top-1K candidates.`,
  },
  {
    keywords: /candidate generation|ann search|\bann\b/i,
    buildAnswer: (t) =>
      `${t}: ANN (HNSW/IVF) retrieves top-1K from millions in <10ms. Recall@K tradeoff vs latency — tune ef_search. Refresh index on embedding model update. Fallback to popularity if ANN timeout.`,
  },
  {
    keywords: /ranking stage|\branking stage\b/i,
    buildAnswer: (t) =>
      `${t}: heavy cross-encoder or GBDT on top-50 candidates only — budget 50–100ms. Features: user history, item stats, context. Log scores for offline replay. A/B test ranking model changes with guardrail metrics.`,
  },
  {
    keywords: /^cold start|\bcold start\b/i,
    buildAnswer: (t) =>
      `${t}: new user → popularity + demographic defaults. New item → content features (category, tags) + explore slot. Separate cold-start model or ε-greedy boost. Measure separately — don't let cold-start noise hide ranking regressions.`,
  },
  {
    keywords: /exploration vs exploit|ε-greedy|epsilon.?greedy/i,
    buildAnswer: (t) =>
      `${t}: ε-greedy: show best item (1-ε) + random explore (ε). Thompson sampling for better regret. Cap exploration on low-trust items. Separate explore metrics from exploit in dashboards.`,
  },
  {
    keywords: /oauth 2|authorization code|\bpkce\b/i,
    buildAnswer: (t) =>
      `${t}: authorization code flow for server apps; PKCE mandatory for public clients (mobile/SPA). Short-lived auth code exchanged for tokens server-side. Never expose client secret in mobile. State param prevents CSRF.`,
  },
  {
    keywords: /jwt lifecycle|\bjwt\b/i,
    buildAnswer: (t) =>
      `${t}: access token JWT 15 min — validate signature at gateway (JWKS rotation). Claims: sub, exp, scope. Short TTL limits blast radius. No sensitive data in payload (base64 readable). RS256 over HS256 for multi-service.`,
  },
  {
    keywords: /refresh token/i,
    buildAnswer: (t) =>
      `${t}: opaque refresh token 30 days, stored hashed in DB. Rotate on each use — detect reuse (token family revoked). Bind to device fingerprint optional. Separate refresh endpoint with stricter rate limit.`,
  },
  {
    keywords: /rbac vs abac|\brbac\b|\babac\b/i,
    buildAnswer: (t) =>
      `${t}: RBAC = role → permissions in JWT claims — fast at gateway. ABAC = policy on attributes (resource.owner == user.id) — flexible, evaluated at service. Hybrid: RBAC coarse, ABAC fine-grained. Cache policy decisions 60s.`,
  },
  {
    keywords: /session management|user session|server-side session|session store/i,
    buildAnswer: (t) =>
      `${t}: server-side session in Redis with sliding TTL. Session ID in HttpOnly Secure cookie. Invalidate all sessions on password change. Concurrent session limit optional. vs JWT: easier revocation, harder to scale globally.`,
  },
  {
    keywords: /token revocation|revoke.*token/i,
    buildAnswer: (t) =>
      `${t}: short access TTL (15 min) + token_version in user record — bump version to invalidate all JWTs. Refresh token revoke via DB delete. For immediate revoke: token blocklist in Redis with TTL = remaining exp. Gateway checks blocklist.`,
  },
  {
    keywords: /partial failure|handling partial/i,
    buildAnswer: (t) =>
      `${t}: saga with compensation steps — capture succeeded but notify failed → retry notify, don't reverse capture. Idempotent each step. Mark transaction PENDING until all side effects complete. User sees clear state, not silent partial.`,
  },
  {
    keywords: /^feature store|\bfeature store\b/i,
    buildAnswer: (t) =>
      `${t}: offline features in warehouse (batch); online serving layer (Redis/Dynamo) with <10ms lookup. Same feature definitions both paths — point-in-time correct joins for training. Version features; shadow new definitions before cutover.`,
  },
  {
    keywords: /a\/b test|experiment.*integr/i,
    buildAnswer: (t) =>
      `${t}: hash user_id → sticky experiment bucket. Log exposure + outcome for analysis. Guardrail metrics (latency, error rate) auto-stop bad variants. Separate explore traffic from production ranking in metrics.`,
  },
  // --- Domain templates (broader; listed after specifics) ---
  {
    keywords: /windowing|tumbling|sliding|session window|\bsession\)$/i,
    buildAnswer: (t) =>
      `${t}: use event-time windows keyed by user/session ID. Tumbling = fixed non-overlapping buckets (e.g. 1 min); sliding = overlapping with slide interval for moving averages; session = gap-based (e.g. 30s inactivity closes window). Store aggregates in RocksDB keyed state; emit on watermark crossing window end. Allow 1–5 min lateness via allowedLateness + side output for corrections.`,
  },
  {
    keywords: /watermark|late data|allowed lateness|lateness/i,
    buildAnswer: (t) =>
      `${t}: watermarks bound event-time progress — per partition monotonic, merged upstream as the minimum. When watermark ≥ windowEnd, fire the window result. Late events: drop (strict SLA), route to side output, or update if within allowedLateness (trades accuracy for state retention cost). Idle sources need periodic watermark advancement to unblock downstream windows.`,
  },
  {
    keywords: /checkpoint|savepoint|barrier/i,
    buildAnswer: (t) =>
      `${t}: inject aligned barriers through the DAG; when all operators ack, snapshot keyed state + input offsets atomically. On failure, restart from last completed checkpoint — replay from Kafka offset with idempotent sinks. Savepoints enable code upgrades with state schema migration. Size checkpoints to remote storage (S3); tune interval vs recovery time (30s–5min typical).`,
  },
  {
    keywords: /stateful operator|rocksdb|keyed state|state backend/i,
    buildAnswer: (t) =>
      `${t}: partition state by key so each subtask owns disjoint keys (Kafka partition affinity). Use embedded RocksDB for large state; heap for small counters. On rescale, state redistributes via savepoint restore. Watch state size growth — TTL on windows, incremental cleanup on timer. Avoid unbounded ListState without compaction.`,
  },
  {
    keywords: /exactly-once|effectively-once|at-least-once|end-to-end/i,
    buildAnswer: (t) =>
      `${t}: true exactly-once end-to-end needs idempotent sinks + transactional offset commit (Kafka two-phase commit sink) or dedup table. At-least-once + idempotent writes is the pragmatic default. Define which side effects must be exactly-once (billing) vs can lag (analytics). Flink checkpoint + two-phase commit; Spark structured streaming uses WAL + idempotent foreachBatch.`,
  },
  {
    keywords: /flink|spark streaming|beam|structured streaming/i,
    buildAnswer: (t) =>
      `${t}: compare on state management, latency, and ops maturity. Flink: native streaming, event-time, large keyed state, lower latency. Spark: micro-batch simplicity, great if team already on Spark batch. Choose Flink for sub-second windows and complex event-time; Spark for unified batch+stream and simpler ops at minute-level SLAs.`,
  },
  {
    keywords: /kgs|key generation|base62|base58|hash.*url|301 vs 302|redirect/i,
    buildAnswer: (t) =>
      `${t}: KGS pre-generates unique keys offline — O(1) pop, zero collision retries at read time. Hashing dedups URLs but needs collision handling (re-hash or suffix). 301 = permanent (browsers/CDNs cache — bad for analytics rotation); 302/307 = temporary (count every click). Size keys for 10× headroom (7-char Base62 ≈ 3.5 trillion).`,
  },
  {
    keywords: /token bucket|sliding window|rate limit|429|throttl/i,
    buildAnswer: (t) =>
      `${t}: token bucket allows controlled bursts; sliding window log is precise but memory-heavy; sliding window counter is the Redis Lua sweet spot. Enforce at gateway (coarse) + service (weighted per endpoint). Return 429 with Retry-After. Shard counters by user_id; prefetch local tokens for hot keys to reduce Redis QPS.`,
  },
  {
    keywords: /snowflake|\bunique id generator\b/i,
    buildAnswer: (t) =>
      `${t}: Snowflake = timestamp + machine ID + sequence — k-sortable, 4096 IDs/ms per machine. Clock skew breaks ordering — wait or use logical clock leap. UUID v4 = random, no coordination, poor DB index locality. DB ticket batch (Hi/Lo) is simple but DB becomes bottleneck. State machine ID assignment for small clusters.`,
  },
  {
    keywords: /lsm|b-tree|lsm tree|compaction|wal|write-ahead/i,
    buildAnswer: (t) =>
      `${t}: LSM = append-friendly writes + periodic compaction (leveled vs tiered trade write amp vs read amp). B-tree = in-place updates, better point reads, harder write scale. WAL before memtable flush for durability. Tunable consistency: quorum W/R for strong reads; R=1 for eventual. Vector clocks only if multi-writer conflict resolution is in scope.`,
  },
  {
    keywords: /consistent hash|virtual node|hot key|stampede|thundering herd|evict|lru|lfu|cache-aside/i,
    buildAnswer: (t) =>
      `${t}: cache-aside with TTL jitter (±10%) prevents synchronized expiry. On miss, short lock (SET NX EX 5) before DB. Hot keys: local L1 (60s), read replicas, or dedicated shard. Consistent hashing + virtual nodes (100–200/vnode) for even rebalancing. Target 90%+ hit rate — at 100K RPS that caps DB at ~10K/sec.`,
  },
  {
    keywords: /fan-out on write|fan-out on read|hybrid fan|celebrity|timeline|news feed/i,
    buildAnswer: (t) =>
      `${t}: fan-out on write precomputes timelines — fast reads, painful for celebrities (millions of writes per post). Fan-out on read is write-cheap, read-expensive. Hybrid: write fan-out for normal users (<10K followers), read merge for celebrities. Cache hot timelines in Redis; async worker for fan-out with retry.`,
  },
  {
    keywords: /websocket|read receipt|group chat|offline message|connection management/i,
    buildAnswer: (t) =>
      `${t}: shard gateways by user_id hash; sticky sessions or shared pub/sub for cross-node delivery. Heartbeat 30s, offline TTL 2.5× interval. Per-conversation sequence numbers for ordering + gap fetch. Offline: persist to inbox queue, push on reconnect. Group fan-out: write once to Kafka, N delivery workers.`,
  },
  {
    keywords: /inverted index|bm25|tf-idf|spell correct|snippet|ranking pipeline/i,
    buildAnswer: (t) =>
      `${t}: pipeline = retrieve (postings list) → score (BM25) → re-rank (ML, top-1K only). Shard index by term or document ID; replicate hot shards. Spell correction via edit distance on query + bigram index. Snippets from offset maps in the index. Staleness of minutes OK for web search; seconds for typeahead.`,
  },
  {
    keywords: /trie|typeahead|autocomplete|top-k per prefix|prefix/i,
    buildAnswer: (t) =>
      `${t}: prefix trie or precomputed top-K per prefix in Redis (space vs compute). Collect queries via async pipeline; decay stale prefixes. Shard by first 2–3 chars. Return in <50ms p99 — cache hot prefixes aggressively. Personalization is optional second stage on top of global top-K.`,
  },
  {
    keywords: /crawl|frontier|robots\.txt|simhash|minhash|politeness|bloom filter.*url/i,
    buildAnswer: (t) =>
      `${t}: BFS frontier in priority queue per domain; politeness = 1 req/sec/domain default. robots.txt cached with TTL. Dedup: URL normalize → hash → Bloom then disk confirm. Simhash for near-duplicate pages. Distributed: central coordinator assigns domain shards to workers; respect DNS cache.`,
  },
  {
    keywords: /surge pricing|surge trigger|dynamic pricing/i,
    buildAnswer: (t) =>
      `${t}: compute supply/demand ratio per geo cell (available drivers / pending requests). Apply multiplier with cap and smoothing to avoid flicker. Show price upfront (requires demand forecast) vs surprise at trip end. Store multipliers in Redis with short TTL; recalculate every 30–60s.`,
  },
  {
    keywords: /eta prediction|estimated time|pickup eta|trip eta/i,
    buildAnswer: (t) =>
      `${t}: blend historical averages with live traffic on route graph edges. Pickup ETA = nearest driver distance + traffic; trip ETA updates en route. Cache hot routes; ML features: time-of-day, distance, road class. Display p90 padded estimate — riders care about upper bound.`,
  },
  {
    keywords: /supply.demand matching|supply\/demand|real-time matching/i,
    buildAnswer: (t) =>
      `${t}: partition map by H3 cell; track supply (idle drivers) vs demand (open requests) per cell in real time. Match within cell first, expand k-ring on timeout. Rebalance supply via driver incentives. Update counts on every location ping (2–4s). Metrics: match rate, time-to-match p99.`,
  },
  {
    keywords: /dispatch algorithm|driver matching/i,
    buildAnswer: (t) =>
      `${t}: greedy nearest-driver is O(log n) with geo index — good for 5s SLA. Batch assignment (Hungarian/min-cost flow) optimizes globally but adds latency; use for scheduled rides. Score by distance, rating, acceptance rate. Expand search radius on timeout.`,
  },
  {
    keywords: /trip state machine|trip lifecycle|ride lifecycle/i,
    buildAnswer: (t) =>
      `${t}: server-authoritative states: REQUESTED → MATCHED → EN_ROUTE → ARRIVED → IN_PROGRESS → COMPLETED → PAID | CANCELLED. CAS transitions with version field; append events to Kafka. Idempotent on client retry. Cancellation fees vary by state.`,
  },
  {
    keywords: /geospatial indexing|s2\/h3|h3 cell|\bs2\b|\bh3\b/i,
    buildAnswer: (t) =>
      `${t}: H3 hex cells give equidistant neighbors; S2 has edge distortion. Index driver_id in cell → Redis ZSET with last_seen. Resolution: res 9 (~174m) urban, res 8 highway. Update: remove from old cell, add to new on each ping.`,
  },
  {
    keywords: /photo upload|image upload|media upload pipeline/i,
    buildAnswer: (t) =>
      `${t}: pre-signed S3 multipart upload for large files. Async worker generates thumbnails + CDN purge. Metadata in SQL; serve via CDN. Moderation async before public visibility. Return 202 + poll or push when ready.`,
  },
  {
    keywords: /\bexplore feed\b|discovery feed/i,
    buildAnswer: (t) =>
      `${t}: mix ranked content from follow graph + interest model + trending. Two-stage: candidate generation (1000s) → rank (50). Cache page in Redis; cursor pagination. Exploration slots for new creators.`,
  },
  {
    keywords: /story rendering|ephemeral stor|24.?hour stor/i,
    buildAnswer: (t) =>
      `${t}: append-only per user with 24h TTL. Fan-out to followers on publish; CDN edge cache. View counts batch via Kafka. Story tray ranked by recency + affinity.`,
  },
  {
    keywords: /hashtag|#tag|tag search/i,
    buildAnswer: (t) =>
      `${t}: inverted index on normalized hashtag → post_ids. Trending = velocity (z-score), not raw count. Hot tags get dedicated cache. Async indexer on publish event.`,
  },
  {
    keywords: /catalog service|product catalog|faceted search|inventory reservation/i,
    buildAnswer: (t) =>
      `${t}: catalog read-heavy — CDN/Redis cache. Elasticsearch for faceted filters; CDC sync from catalog DB. Inventory hold with TTL during checkout; confirm on payment.`,
  },
  {
    keywords: /payment orchestration|seller.*buyer|marketplace split/i,
    buildAnswer: (t) =>
      `${t}: authorize → capture → split payout to sellers. Saga with compensation on failure. Idempotency on every money movement. Nightly reconciliation to PSP settlement files.`,
  },
  {
    keywords: /variant of ticketing|room availability|overbooking policy/i,
    buildAnswer: (t) =>
      `${t}: inventory as room-night units. Hold with TTL during checkout; row lock or Redis on confirm. Controlled overbooking with walk policy. Cancellation rules in policy table.`,
  },
  {
    keywords: /rpo|rto|backup|disaster recovery|failover orchestr/i,
    buildAnswer: (t) =>
      `${t}: define RPO/RTO per tier. Incremental backups + cross-region replication. Runbook: detect → promote replica → DNS cutover. DR drills quarterly.`,
  },
  {
    keywords: /ab test|experiment|feature flag|variant assignment/i,
    buildAnswer: (t) =>
      `${t}: hash user_id → sticky bucket. Guardrail metrics auto-stop bad variants. Feature flags decouple deploy from release; local cache + TTL on flag service.`,
  },
  {
    keywords: /p2p|bittorrent|peer transfer|swarm/i,
    buildAnswer: (t) =>
      `${t}: tracker for peer discovery; rarest-first chunk exchange. NAT via STUN/TURN. SHA-1 per chunk for integrity.`,
  },
  {
    keywords: /email service|smtp|imap|mailbox|threading/i,
    buildAnswer: (t) =>
      `${t}: SMTP ingest → queue → blob storage + SQL metadata. Thread by References headers + subject match. Search via inverted index. SPF/DKIM/DMARC on outbound.`,
  },
  {
    keywords: /image processing|thumbnail|resize pipeline/i,
    buildAnswer: (t) =>
      `${t}: queue → worker pool for renditions. Idempotent job per (asset_id, size). CDN serve; priority queue for user-visible work.`,
  },
  {
    keywords: /multiplayer|game server|anti-cheat|game state/i,
    buildAnswer: (t) =>
      `${t}: server-authoritative tick; client sends input only. Fixed tick rate; lag compensation optional. Shard by match_id. Validate speed, fire rate, hits server-side.`,
  },
  {
    keywords: /real.?time bid|ad auction|rtb|bid request/i,
    buildAnswer: (t) =>
      `${t}: bid fan-out <100ms; second-price auction. Pre-filter inventory; cache bidder rules. Log every bid for billing audit.`,
  },
  {
    keywords: /content moderation|nsfw|policy engine|human review queue/i,
    buildAnswer: (t) =>
      `${t}: ML classifier → policy rules → human queue for borderline. Action: remove, flag, shadow-ban. Audit trail + appeal workflow.`,
  },
  {
    keywords: /social graph|follower|following|friend request/i,
    buildAnswer: (t) =>
      `${t}: adjacency list sharded by followee (fan-out) or follower (timeline). Cache counts with reconciliation. Asymmetric follow vs mutual friend.`,
  },
  {
    keywords: /presence|online.?offline|last seen|heartbeat/i,
    buildAnswer: (t) =>
      `${t}: heartbeat 30s; offline after 2.5× TTL. Redis HSET + pub/sub for friend updates. Respect last-seen privacy setting.`,
  },
  {
    keywords: /map render|navigation|turn-by-turn|map tile/i,
    buildAnswer: (t) =>
      `${t}: vector tile pyramid; A* on road graph with live traffic weights. Cache routes by cell pair + time bucket.`,
  },
  {
    keywords: /geofenc|geo-fenc|virtual perimeter/i,
    buildAnswer: (t) =>
      `${t}: point-in-polygon or H3 overlap for enter/exit events. Stream locations through geofence index → Kafka.`,
  },
  {
    keywords: /flash sale|hot sku/i,
    buildAnswer: (t) =>
      `${t}: pre-warm cache; Redis Lua for atomic inventory decrement. Queue checkout if needed. Rate-limit per user.`,
  },
  {
    keywords: /review|rating|star rating|reputation/i,
    buildAnswer: (t) =>
      `${t}: one review per (user, entity). Incremental aggregate or async recompute. Verified purchase gate; fraud velocity checks.`,
  },
  {
    keywords: /coupon|discount engine|promo code/i,
    buildAnswer: (t) =>
      `${t}: rules engine on cart context. Stack policy explicit. Redemption limits global + per-user. Idempotent apply with order_id.`,
  },
  {
    keywords: /price comparison|price aggreg|scraper worker/i,
    buildAnswer: (t) =>
      `${t}: scrape per retailer with politeness. Normalize SKU (UPC, fuzzy title). Freshness SLA; stale price flags.`,
  },
  {
    keywords: /cryptocurrency|hot.?cold wallet|blockchain/i,
    buildAnswer: (t) =>
      `${t}: hot/warm/cold wallet tiers. In-memory matching per pair + WAL. Withdrawal whitelist + multi-sig for large moves.`,
  },
  {
    keywords: /podcast|audio stream|episode feed|rss feed/i,
    buildAnswer: (t) =>
      `${t}: RSS + CDN for audio bytes. Byte-range requests. Push notification on new episode.`,
  },
  {
    keywords: /video confer|webrtc|sfu|mcu|room server/i,
    buildAnswer: (t) =>
      `${t}: SFU forwards streams; TURN for NAT. Simulcast for adaptive quality. Signaling for SDP; media on UDP.`,
  },
  {
    keywords: /metrics aggreg|time.?series|prometheus/i,
    buildAnswer: (t) =>
      `${t}: scrape/push metrics; control label cardinality. Roll-up tiers by age. Alert on burn rate not raw CPU.`,
  },
  {
    keywords: /log aggreg|log search|index rotation|structured log/i,
    buildAnswer: (t) =>
      `${t}: agent → collector → Elasticsearch/Loki. JSON logs with trace_id. ILM rotate indices; hot-warm-cold tiers.`,
  },
  {
    keywords: /mention|@tag|tagging system/i,
    buildAnswer: (t) =>
      `${t}: parse @username on publish; async notification fan-out. Mentions inbox table with pagination.`,
  },
  {
    keywords: /shopping cart|add to cart/i,
    buildAnswer: (t) =>
      `${t}: Redis cart per user or guest session. Merge on login. Snapshot to immutable order at checkout start.`,
  },
  {
    keywords: /inventory management|stock level|warehouse/i,
    buildAnswer: (t) =>
      `${t}: SKU × warehouse qty; reserve on order, deduct on ship. Optimistic concurrency or Redis DECR with floor at zero.`,
  },
  {
    keywords: /proximity|nearby friends|yelp.*nearby/i,
    buildAnswer: (t) =>
      `${t}: geohash/H3 k-ring query; filter friend graph in app layer. Coarse location for privacy.`,
  },
  {
    keywords: /pastebin|text snippet|expiring link/i,
    buildAnswer: (t) =>
      `${t}: random key → blob storage; TTL expiry job. Rate-limit create; optional password as bcrypt hash.`,
  },
  {
    keywords: /blob storage|object storage|s3-compatible|multipart upload/i,
    buildAnswer: (t) =>
      `${t}: immutable objects by key; multipart for large files. Pre-signed URLs for direct upload. Erasure coding for durability.`,
  },
  {
    keywords: /time.?series db|influx|timescaledb/i,
    buildAnswer: (t) =>
      `${t}: append-only timestamp + tags; compression by column. Retention policies; downsampling queries.`,
  },
  {
    keywords: /service discovery|consul|eureka|registry/i,
    buildAnswer: (t) =>
      `${t}: register on startup with health check; client cache with TTL. DNS for K8s; API registry for health-aware routing.`,
  },
  {
    keywords: /top.?k|heavy hitter|count-min|space-saving/i,
    buildAnswer: (t) =>
      `${t}: Count-Min Sketch or Space-Saving for approximate counts. Distributed merge in reducer. Time-decay for sliding window.`,
  },
  {
    keywords: /like count|reaction count|live like|counter sharding/i,
    buildAnswer: (t) =>
      `${t}: shard counter by post_id % N. Batch flush every 1–2s. Approximate display OK; exact for billing not.`,
  },
  {
    keywords: /bike sharing|citibike|dock station|unlock/i,
    buildAnswer: (t) =>
      `${t}: GPS + dock occupancy. Unlock via server auth; async payment post-ride. Geo-fence service area.`,
  },
  {
    keywords: /digital wallet|top-up|withdraw|p2p transfer/i,
    buildAnswer: (t) =>
      `${t}: append-only ledger per wallet. Top-up via PSP webhook; P2P as double-entry transfer. Idempotency on all APIs.`,
  },
  {
    keywords: /multi-currency|fx rate|cross-border|settlement currency/i,
    buildAnswer: (t) =>
      `${t}: minor units + ISO currency. Lock FX rate at authorize. Rounding rules per currency (no fractional JPY).`,
  },
  {
    keywords: /on-call|escalation|pagerduty|incident severity/i,
    buildAnswer: (t) =>
      `${t}: route by service + severity. Escalation chain if unacked. Fair rotation; severity maps to response SLA.`,
  },
  {
    keywords: /cdc|change data capture|debezium|binlog/i,
    buildAnswer: (t) =>
      `${t}: read binlog/WAL → Kafka. Idempotent consumers. Use for index sync and cache invalidation, not primary writes.`,
  },
  {
    keywords: /workflow orchestr|temporal|saga orchestr|long.running/i,
    buildAnswer: (t) =>
      `${t}: durable workflow state; activities retry with backoff. Saga compensations on failure. Version workflows for safe deploy.`,
  },
  {
    keywords: /search ranking|learning to rank|ltr|relevance/i,
    buildAnswer: (t) =>
      `${t}: offline features → LambdaMART/neural LTR. Two-stage retrieve + rank. NDCG offline; A/B online.`,
  },
  {
    keywords: /ml feature store|online feature|offline feature/i,
    buildAnswer: (t) =>
      `${t}: warehouse for training; Redis/Dynamo <10ms for serving. Same definitions both paths. Point-in-time correct joins.`,
  },
  {
    keywords: /ad click prediction|ctr prediction|click-through/i,
    buildAnswer: (t) =>
      `${t}: GBDT or logistic baseline; calibrate predicted CTR. <10ms inference budget for auction.`,
  },
  {
    keywords: /shared calendar|recurring event|rrule|free.busy/i,
    buildAnswer: (t) =>
      `${t}: expand RRULE at read with cache. Free/busy bitmask per day. Conflict check on propose.`,
  },
  {
    keywords: /geohash|proximity server|nearby search/i,
    buildAnswer: (t) =>
      `${t}: geohash or H3 for radius query. k-ring cells union; filter in application layer. Cache hot regions.`,
  },
  {
    keywords: /redlock|fencing token|lease-based lock|zookeeper|etcd.*coord/i,
    buildAnswer: (t) =>
      `${t}: lease locks need TTL + heartbeat; stale holder loses lock on expiry. Fencing token (monotonic) passed to storage so old leader writes are rejected. Redlock debated — use etcd/ZooKeeper for correctness-critical paths. Contention: exponential backoff + jitter; fair queue optional.`,
  },
  {
    keywords: /isr|consumer group|offset|dead-letter|dlq|backpressure|log compaction|message replay/i,
    buildAnswer: (t) =>
      `${t}: partition by entity_id for ordering. Consumer groups = one consumer per partition max for strict order. Commit offset after process (at-least-once) or with txn (exactly-once). DLQ after N retries with alert on rate. ISR = min.in.sync.replicas for durability. Backpressure: pause consumption, scale consumers, or shed load.`,
  },
  {
    keywords: /append-only log|message broker|kafka-style|pull-based|schema evolution/i,
    buildAnswer: (t) =>
      `${t}: append-only partition log — O(1) append, sequential read. Pull consumers track offset; replay by resetting offset. Log compaction for changelog topics (last value per key). Schema Registry (Avro/Protobuf) with backward compatibility. Contrast with queue: retention, replay, and fan-out to many consumer groups.`,
  },
  {
    keywords: /idempotency key|authorize.*capture|two-phase payment|reconcil|ledger|pci|psp/i,
    buildAnswer: (t) =>
      `${t}: idempotency_key on every write — store hash + response, return cached on retry. Authorize → capture two-phase; never treat PSP timeout as decline (mark PENDING, reconcile). Ledger = append-only double-entry; balance = sum(entries). Tokenize PAN; PCI scope = smallest cardholder data footprint.`,
  },
  {
    keywords: /seat lock|double-booking|overbooking|pessimistic|optimistic lock/i,
    buildAnswer: (t) =>
      `${t}: hold seat with TTL (Redis SET NX EX 600) or DB SELECT FOR UPDATE. Confirm booking atomically decrements inventory. Double-booking = missing unique constraint on (event, seat) or race on read-then-write. Optimistic: version column; pessimistic: row lock for hot events. Waiting queue with fair FIFO on release.`,
  },
  {
    keywords: /hls|dash|transcod|adaptive bitrate|chunked upload|view count/i,
    buildAnswer: (t) =>
      `${t}: upload → queue → transcode ladder (360p–1080p) → CDN. ABR switches on buffer health + throughput estimate. Chunked/resumable upload for large files. View counts via Kafka aggregate — not synchronous on play path. Segments immutable with long Cache-Control.`,
  },
  {
    keywords: /pop architecture|cache invalidation|origin shield|geo-rout|tls termination/i,
    buildAnswer: (t) =>
      `${t}: edge PoP serves 80%+ requests; miss → shield → origin. Invalidation: surrogate keys on purge API (avoid URL-by-URL). Consistent hash origin shielding reduces origin load. Geo-DNS or Anycast for routing. TLS at edge; origin can be HTTP inside VPC.`,
  },
  {
    keywords: /delta sync|rsync|chunk|dedup|conflict resolution|block-level/i,
    buildAnswer: (t) =>
      `${t}: chunk files (4MB) with content hash — dedup identical blocks across users. Delta sync: rsync-style rolling hash for changed chunks only. Conflict: last-writer-wins vs version vectors for multi-device edit. Metadata in SQL; blobs in object store. Notify changes via long-poll or WebSocket.`,
  },
  {
    keywords: /span propagation|sampling|trace assembl|jaeger|zipkin|tail-based/i,
    buildAnswer: (t) =>
      `${t}: inject trace_id/span_id at gateway (W3C Trace Context). Head sampling for volume control; tail sampling keeps errors and high-latency traces. Collector assembles spans by trace_id — buffer until root completes or 30s timeout. Store in columnar DB; index by service + duration. Never log PII in span tags.`,
  },
  {
    keywords: /event sourcing|cqrs|projection|materialized view|saga|temporal quer/i,
    buildAnswer: (t) =>
      `${t}: event log = source of truth; projections rebuild read models async. CQRS separates write model from query-optimized views. Snapshots every N events for fast rebuild. Sagas for multi-step workflows with compensation steps. Version events for temporal "as-of" queries.`,
  },
  {
    keywords: /ot |operational transformation|crdt|cursor position|version vector|collaborative edit/i,
    buildAnswer: (t) =>
      `${t}: OT transforms concurrent ops against each other — needs central server ordering. CRDTs merge without coordination — better for offline, higher metadata cost. Cursor sync via presence channel + version vector per doc. Operational log for undo/redo. WebSocket for sub-100ms feel.`,
  },
  {
    keywords: /order book|matching engine|price-time|market data|nanosecond/i,
    buildAnswer: (t) =>
      `${t}: order book = price levels with FIFO queues per price (price-time priority). Matching in single thread per symbol for determinism. Lock-free ring buffer between gateway and matcher. Market data fan-out via multicast or dedicated feed handler. Audit every trade append-only for regulators.`,
  },
  {
    keywords: /two-tower|ann search|candidate generation|cold start|exploration|ndcg|feature store/i,
    buildAnswer: (t) =>
      `${t}: retrieve top-1K with ANN (embeddings), rank top-50 with heavy model. Two-tower for scalable retrieval; cross-encoder for precision on shortlist. Cold start: popularity + content features. ε-greedy exploration with guardrails. Feature store separates offline training from online serving (<10ms feature lookup).`,
  },
  {
    keywords: /fraud|rule engine|graph-based|false positive|chargeback/i,
    buildAnswer: (t) =>
      `${t}: rules for hard blocks (velocity, geo impossibility); ML for score-based review queue. Graph edges link devices/cards/merchants — ring detection via connected components. Optimize for precision on auto-decline (false positive = lost customer). Human review SLA for borderline scores. Never train on PII in logs.`,
  },
  {
    keywords: /oauth|pkce|jwt|refresh token|rbac|abac|sso|saml|oidc/i,
    buildAnswer: (t) =>
      `${t}: authorization code + PKCE for public clients. Access token 15 min; rotate refresh tokens with reuse detection. JWT validated at gateway; revoke via short TTL + token_version in DB. RBAC in claims; ABAC at service for fine-grained. MFA step-up for sensitive scopes.`,
  },
  {
    keywords: /cron|dag|job scheduler|task dedup|distributed lock.*job/i,
    buildAnswer: (t) =>
      `${t}: bucket scheduled time in Redis ZSET; workers atomic ZREM claim. Exactly-once execution = idempotent task handler + dedup key (task_id + run_date). DAG deps via counter (decrement when upstream completes). Missed fire: misfire policy (skip vs catch-up). Leader election for scheduler singleton.`,
  },
  {
    keywords: /consensus|raft|paxos|leader election|split-brain|quorum/i,
    buildAnswer: (t) =>
      `${t}: Raft = leader-based replicated log; majority quorum for commit. Split-brain prevented by requiring majority for leadership. Log compaction via snapshots. Use for control plane (config, locks), not hot data path. Latency = 2 RTT to followers on writes; batch for throughput.`,
  },
  {
    keywords: /load balanc|health check|sticky session|connection drain/i,
    buildAnswer: (t) =>
      `${t}: L4 for throughput; L7 when routing by path/header. Health checks: TCP + HTTP /health with consecutive failure threshold. Sticky sessions via cookie or consistent hash — needed for WebSocket. Drain connections on deploy (SIGTERM grace). Avoid single LB hotspot — ECMP or Anycast VIP.`,
  },
  {
    keywords: /circuit breaker|bulkhead|retry|timeout|cascade fail/i,
    buildAnswer: (t) =>
      `${t}: circuit opens after error rate threshold — fail fast, probe half-open. Bulkhead thread pools isolate dependencies. Retries with jitter on idempotent ops only. Timeout budget per hop (100ms × 3 hops = 300ms client budget). Shed load before retry storm collapses upstream.`,
  },
  {
    keywords: /slo|error budget|golden signal|burn rate|on-call|alert/i,
    buildAnswer: (t) =>
      `${t}: define SLI (p99 latency, availability) → SLO (99.9%) → error budget. Alert on burn rate (14.4× = page in 1h). Golden signals: latency, traffic, errors, saturation. First response: rollback/canary halt, then investigate. Structured logs with trace_id; cap metric cardinality.`,
  },
  {
    keywords: /shard|replicat|multi-region|failover|rpo|rto/i,
    buildAnswer: (t) =>
      `${t}: shard by tenant_id or hash(key); virtual nodes for even spread. RF=3, W=2 R=2 for strong quorum reads. Active-passive multi-region first; active-active needs conflict strategy. Automate failover with health checks + DNS/connection drain. State RPO/RTO explicitly in the design review.`,
  },
  {
    keywords: /notification|push|sms|email|dedup|template render|multi-channel/i,
    buildAnswer: (t) =>
      `${t}: priority queues (OTP > marketing). Dedup by (user, template, window) to prevent spam. Template render async; provider webhooks for delivery status. Push via FCM/APNs; SMS via Twilio with rate limits. Best-effort for marketing; at-least-once for transactional with idempotent send_id.`,
  },
  {
    keywords: /trending|velocity|time-decay|z-score|anomaly/i,
    buildAnswer: (t) =>
      `${t}: compare current window count to historical baseline (z-score or EWMA). Velocity = delta rate, not absolute count (prevents perennial topics dominating). Decay older windows exponentially. Per-shard counters in Redis; merge globally every N seconds. Bot filter before ranking.`,
  },
  {
    keywords: /leaderboard|sorted set|rank query|tie-break/i,
    buildAnswer: (t) =>
      `${t}: Redis ZSET for top-K (O(log N) update). Shard by game/board_id; merge for global board periodically. Tie-break: earliest timestamp wins (composite score = score + time fraction). For massive scale, approximate top-K with Count-Min + heap refinement.`,
  },
];

const SCALE_10X_BY_SLUG: { test: RegExp; answer: string }[] = [
  {
    test: /stream|flink|analytics|pipeline|metrics|log-aggregation/,
    answer:
      "Consumer lag and state backend size — partition skew leaves hot keys processing 10× events while others idle. Checkpoint duration exceeds interval, so recovery never catches up. Fix: rebalance partitions, increase parallelism on hot operators, tune RocksDB compaction, and alert on lag p99 before SLO breach.",
  },
  {
    test: /cache|cdn|rate-limiter/,
    answer:
      "Hot keys and cache stampedes — a few keys absorb disproportionate traffic; miss storm after TTL sync overwhelms origin. Fix: local L1, request coalescing, TTL jitter, and pre-warm before known spikes.",
  },
  {
    test: /feed|social|twitter|instagram|reddit|chat|notification/,
    answer:
      "Fan-out write amplification for celebrities — one post becomes millions of timeline writes. Fix: hybrid fan-out (write for normal, read merge for celebrities), async workers with backpressure, and rate limits on publish.",
  },
  {
    test: /payment|wallet|ledger|banking|ticketing|ecommerce|order/,
    answer:
      "Database connection pool exhaustion and lock contention on hot inventory rows — p99 latency spikes cause timeout retries that make it worse. Fix: queue writes, partition ledger, shorten transactions, idempotent retries with dedup.",
  },
  {
    test: /search|index|crawler|typeahead/,
    answer:
      "Index freshness vs query QPS — merge and segment I/O cannot keep up; tail latency on popular queries. Fix: shard index, separate hot tier, async refresh pipeline, and query cache for head terms.",
  },
  {
    test: /geo|ride|delivery|map|proximity|vehicle/,
    answer:
      "Location update ingestion — write QPS to geo-index exceeds single-cell capacity; matching latency degrades. Fix: partition by H3 cell, batch location pings, scale matching service independently from ingestion.",
  },
];

const DEFAULT_SCALE_10X =
  "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.";

function buildScaleProbeAnswer(slug: string): string {
  for (const entry of SCALE_10X_BY_SLUG) {
    if (entry.test.test(slug)) return entry.answer;
  }
  return DEFAULT_SCALE_10X;
}

function buildContextualFallback(topic: string, slug: string): string {
  const shortSlug = slug.replace(/^\d+-/, "").replace(/-/g, " ");
  const focus = topic.toLowerCase();
  return `${topic}: When designing ${focus} in ${shortSlug}, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare ${focus} to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.`;
}

export function buildProbeAnswer(topic: string, slug: string): string {
  const normalized = topic.replace(/\*\*/g, "").trim();

  if (/^scale bottleneck|fan-out queue lag$/i.test(normalized)) {
    return buildScaleProbeAnswer(slug);
  }

  for (const tpl of TOPIC_TEMPLATES) {
    if (tpl.keywords.test(normalized)) {
      return tpl.buildAnswer(normalized);
    }
  }

  return buildContextualFallback(normalized, slug);
}

export function buildProbeQuestion(topic: string): string {
  const cleaned = topic.replace(/\*\*/g, "").trim();
  if (cleaned.length < 60) {
    return `How would you design ${cleaned}?`;
  }
  const short = cleaned.split(/[,–—]/)[0]?.trim() ?? cleaned;
  return `How would you handle ${short}?`;
}

export function sheetGuidanceFor(
  order: number,
  title: string,
  arch25: number[],
  arch50: number[],
  arch75: number[],
) {
  const in25 = arch25.includes(order);
  const in50 = arch50.includes(order);
  const in75 = arch75.includes(order);
  if (!in25 && !in50 && !in75) return undefined;

  const g: Record<string, string> = {};
  if (in25) {
    g.arch25 = `Cover end-to-end design, capacity math with derivations, and 2–3 domain trade-offs for ${title}. Include API errors and failure modes.`;
  }
  if (in50 && !in25) {
    g.arch50 = `Show domain depth beyond the baseline: async pipelines, consistency semantics, and operational SLOs.`;
  } else if (in50) {
    g.arch50 = `Extend the Arch 25 answer with idempotency, queue/event design, and what breaks at 10× scale.`;
  }
  if (in75 && !in50) {
    g.arch75 = `Staff level: multi-region, cost at scale, migration path, and production metrics.`;
  } else if (in75) {
    g.arch75 = `Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers.`;
  }
  return g;
}

/** For validation — count unique answer bodies in a probe list */
export function probeAnswerBodies(answers: string[]): number {
  const bodies = answers.map((a) => {
    const idx = a.indexOf(": ");
    return idx >= 0 ? a.slice(idx + 2) : a;
  });
  return new Set(bodies).size;
}
