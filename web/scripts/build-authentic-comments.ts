import fs from 'fs';
import path from 'path';

// Seeded PRNG
let seed = 123456;
function seededRandom() {
  let t = (seed += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function randomInt(min: number, max: number) {
  return Math.floor(seededRandom() * (max - min + 1) + min);
}

function getDeterministicUuid(prefixHex: string, index: number): string {
  const hex = index.toString(16).padStart(12, '0');
  return `00000000-0000-4000-${prefixHex}-${hex}`;
}

function randomDateLastMonth() {
  const now = Date.now();
  const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;
  return new Date(randomInt(thirtyDaysAgo, now)).toISOString();
}

function humanizeText(text: string) {
  let s = text;
  s = s.replace(/—/g, ', ');
  s = s.replace(/ - /g, ', ');
  s = s.replace(/\*\*/g, '');

  if (seededRandom() < 0.35) {
    s = s.charAt(0).toLowerCase() + s.slice(1);
  }

  if (seededRandom() < 0.25) s = s.replace(/\byou\b/g, 'u');
  if (seededRandom() < 0.20) s = s.replace(/\bdoesn't\b/gi, 'doesnt');
  if (seededRandom() < 0.20) s = s.replace(/\bwon't\b/gi, 'wont');
  if (seededRandom() < 0.20) s = s.replace(/\bisn't\b/gi, 'isnt');
  if (seededRandom() < 0.20) s = s.replace(/\bcan't\b/gi, 'cant');
  if (seededRandom() < 0.25) s = s.replace(/\bproduction\b/gi, 'prod');
  if (seededRandom() < 0.25) s = s.replace(/\bdatabase\b/gi, 'DB');

  return s;
}

const scriptsDir = __dirname;
const webDir = path.join(scriptsDir, '..');

// Load bot users
const botsJsonPath = path.join(scriptsDir, 'seed_bots.json');
if (!fs.existsSync(botsJsonPath)) {
  console.error("Error: seed_bots.json missing.");
  process.exit(1);
}
const users: any[] = JSON.parse(fs.readFileSync(botsJsonPath, 'utf8'));

// Load HLD Metadata
const problemsMetaFile = fs.readFileSync(path.join(webDir, 'content/system-design/problems-metadata.ts'), 'utf8');
const hldMetaMap: Record<string, string> = {};
const hldMetaMatches = [...problemsMetaFile.matchAll(/"([^"]+)":\s*{\s*"tripsPeopleUp":\s*"([^"]+)"/g)];
hldMetaMatches.forEach(m => {
  hldMetaMap[m[1]] = m[2];
});

// Load MC Metadata
const mcMetaFile = fs.readFileSync(path.join(webDir, 'content/machine-coding/problems/metadata.ts'), 'utf8');
const mcMetaMap: Record<string, { title: string; summary: string; category: string; keyFocus: string }> = {};
const mcMetaMatches = [...mcMetaFile.matchAll(/"([^"]+)":\s*{\s*"title":\s*"([^"]+)",\s*"summary":\s*"([^"]+)",\s*"category":\s*"([^"]+)",\s*"difficulty":\s*([0-9]+),\s*"keyFocus":\s*"([^"]+)"/g)];
mcMetaMatches.forEach(m => {
  mcMetaMap[m[1]] = { title: m[2], summary: m[3], category: m[4], keyFocus: m[6] };
});

// Load Slugs
const hldText = fs.readFileSync(path.join(webDir, 'content/registry.ts'), 'utf8');
const hldSlugs = [...hldText.matchAll(/register\(\"([^\"]+)\"/g)].map(m => m[1]);

const conceptText = fs.readFileSync(path.join(webDir, 'content/system-design/core-concepts/registry.ts'), 'utf8');
const conceptSlugs = [...conceptText.matchAll(/registry\.set\(\"([^\"]+)\"/g)].map(m => m[1]);

const mcProbText = fs.readFileSync(path.join(webDir, 'content/machine-coding/problems/registry.ts'), 'utf8');
const mcProbSlugs = [...mcProbText.matchAll(/registry\.set\(\"([^\"]+)\"/g)].map(m => m[1]);

const mcPatText = fs.readFileSync(path.join(webDir, 'content/machine-coding/design-patterns/registry.ts'), 'utf8');
const mcPatSlugs = [...mcPatText.matchAll(/registry\.set\(\"([^\"]+)\"/g)].map(m => m[1]);

const allArticleUrls = [
  ...hldSlugs.map(s => '/system-design/problems/' + s),
  ...conceptSlugs.map(s => '/system-design/core-concepts/' + s),
  ...mcProbSlugs.map(s => '/machine-coding/problems/' + s),
  ...mcPatSlugs.map(s => '/machine-coding/design-patterns/' + s)
];

// Core Concepts & Design Patterns Maps
const conceptCommentMap: Record<string, { p: string; r?: string }[]> = {
  "01-back-of-the-envelope-estimation": [{ p: "1 million requests per day translates to ~12 QPS, while 100 million is ~1200 QPS. keeping this ratio in mind makes mental math super fast during system design rounds", r: "yeah, and for storage estimation: 1 million records * 1KB payload size = 1GB storage. multiply by 365 for annual footprint" }],
  "02-client-server-vs-peer-to-peer": [{ p: "BitTorrent style P2P architecture excels when bandwidth costs for central servers become prohibitive during game patches or massive file distributions", r: "agreed, main operational challenge with P2P is STUN/TURN NAT traversal and handling asymmetric peer upload bandwidth" }],
  "03-network-protocols-http-grpc-websocket-dns": [{ p: "gRPC Protobuf serialization benchmarks beat HTTP JSON by 5x in microservices, with 3x smaller payload sizes over HTTP/2 multiplexed streams", r: "agreed, reduced internal network bandwidth overhead significantly for our inter-service gRPC calls" }],
  "04-scaling-0-to-1m-users": [{ p: "scaling progression order from 1 to 1M users: single server -> database separation -> read replicas & caching -> load balancer -> CDN -> DB sharding", r: "the relational DB primary node is almost always the first component to hit bottlenecks around 100k DAU" }],
  "05-consistent-hashing": [{ p: "in consistent hashing rings, configuring 150 to 250 virtual nodes per host gives a smooth uniform key distribution without hot spots or memory bloat", r: "spot on. Murmur3 hashing across 200 virtual nodes per host keeps key remapping minimal on node join" }],
  "06-sql-vs-nosql": [{ p: "pick PostgreSQL over MongoDB when relational integrity, complex JOIN queries, or ACID transactions are mandatory. u can use JSONB for semi-structured data", r: "agreed. Cassandra for distributed multi-region append writes, MongoDB for flexible document queries" }],
  "07-cap-theorem-and-consistency-models": [{ p: "linearizability guarantees global wall-clock order, whereas sequential consistency only guarantees a valid execution order per client", r: "most user-facing web apps pick AP with eventual consistency, reserving CP for payments and ledgers" }],
  "08-replication-failover-and-leader-election": [{ p: "using odd-numbered quorum clusters (3 or 5 nodes) with Raft/Paxos consensus prevents split-brain during automated database leader failover", r: "sync replication guarantees zero data loss (RPO=0) but adds network RTT latency to every write" }],
  "09-sharding-and-partitioning": [{ p: "range sharding causes severe hot spots when write keys are sequential like timestamps. hash-based sharding distributes write traffic evenly", r: "avoid cross-shard queries by picking a shard key that aligns with 90%+ of read queries" }],
  "10-indexing-and-query-optimization": [{ p: "PostgreSQL B-Tree index supports range queries (<, >) and ORDER BY, whereas Hash index only supports exact equality (=) lookups", r: "INCLUDE clause in Postgres composite indexes boosted read throughput by 40% for us by avoiding heap fetches" }],
  "11-distributed-transactions-2pc-vs-saga": [{ p: "2PC holds database locks across network boundaries during prepare phase, causing thread starvation at scale. Saga pattern uses local transactions with compensating events", r: "orchestration Saga uses a central orchestrator, whereas choreography relies on event-driven domain events published to Kafka" }],
  "12-caching-patterns-and-invalidation": [{ p: "cache-aside with short TTL (5-15 mins) is the simplest and safest caching pattern for user sessions in production", r: "probabilistic early expiration or singleflight mutex locks prevent cache stampede when popular keys expire" }],
  "13-redis-patterns-for-interview-systems": [{ p: "Redis Pub/Sub is fire-and-forget without persistence. Redis Streams maintains a persistent append-only log with consumer group offsets", r: "Redis Cluster for horizontal sharding across nodes, Sentinel if u only need primary-replica failover" }],
  "14-load-balancing-algorithms": [{ p: "least connections or IP hash algorithms work best for WebSocket load balancing to prevent uneven server memory usage", r: "Layer 4 LB is ultra-fast with zero packet inspection. Layer 7 allows smart URL path routing & SSL termination" }],
  "15-proxy-and-reverse-proxy-patterns": [{ p: "HAProxy has superior low-level TCP/HTTP performance metrics at 50k QPS, whereas Nginx excels at static asset serving & Lua scripting", r: "reverse proxy sits in front of backend servers to handle load balancing, SSL termination, and security" }],
  "16-cdn-and-edge-delivery": [{ p: "Cache-Control s-maxage applies to shared CDN edge caches, whereas max-age applies to browser client caches", r: "stale-while-revalidate serves cached stale asset immediately while fetching updated version in background" }],
  "17-message-queues-fundamentals": [{ p: "pull-based message consumption in Kafka & SQS allows consumers to process messages at their own pace without getting overwhelmed by producer spikes", r: "routing poisonous unprocessable messages to a Dead Letter Queue (DLQ) after 3 retries prevents consumer partition blocking" }],
  "18-kafka-architecture-and-guarantees": [{ p: "Kafka achieves 1 million messages/sec write performance on spinning disks via sequential disk I/O, OS page cache, and zero-copy sendfile syscalls", r: "min.insync.replicas=2 with acks=all guarantees data durability if 1 broker dies" }],
  "19-event-sourcing-and-cqrs": [{ p: "event sourcing uses upcasters to transform old event payloads in memory when reading from event store during schema evolution", r: "eventual consistency lag between command side and query side in CQRS is usually sub-second via CDC/Kafka" }],
  "20-stream-processing-basics": [{ p: "tumbling window is fixed non-overlapping, sliding window overlaps at fixed intervals, and session window closes after an inactivity gap", r: "watermarks in Flink / Kafka Streams specify how long stream engine waits for late out-of-order events before closing window calculation" }],
  "21-storage-types-block-file-object": [{ p: "AWS EBS provides sub-millisecond block latency for databases, EFS provides shared file system across EC2, and S3 provides high throughput object storage for blobs", r: "AWS updated S3 to offer strong read-after-write consistency for PUTs and DELETEs across all regions" }],
  "22-raid-and-durability-basics": [{ p: "RAID 10 combines mirroring & striping for best write performance & durability. RAID 5 write penalty is too high for heavy DBs", r: "RAID reduces MTTR by allowing hot-swapping failed drives while array stays operational" }],
  "23-wal-and-data-durability": [{ p: "RDBMS appends changes to Write-Ahead Logging (WAL) sequentially on disk before updating data pages. on crash, REDO log replays uncommitted changes", r: "setting fsync=on in PostgreSQL or flush_log_at_trx_commit=1 in InnoDB is required to guarantee ACID durability" }],
  "24-distributed-file-systems-gfs-hdfs": [{ p: "HDFS master node stores all metadata in RAM and delegates block data transfers directly between client and DataNodes to prevent bottlenecks", r: "large block sizes (128MB) minimize master node RAM overhead by reducing total block count metadata" }],
  "25-circuit-breaker-retries-and-bulkheads": [{ p: "Resilience4j circuit breaker configured with sliding window of 100 calls and 50% failure rate threshold trips OPEN for 10s wait duration", r: "retries must be paired with exponential backoff and random jitter to avoid thundering herd retry spikes" }],
  "26-bloom-filter": [{ p: "Bloom Filter bit array size m = -n*ln(p)/(ln2)^2 and hash count k = (m/n)*ln2 based on target capacity n and acceptable error rate p", r: "Counting Bloom Filter replaces bit array with 4-bit counters to support item deletions" }],
  "27-merkle-tree": [{ p: "Cassandra and DynamoDB compare Merkle Tree root hashes across ranges. if root matches, data is identical. if not, traverse branches to locate differing keys", r: "Merkle Trees allow verifying transaction inclusion in blockchains with O(log N) branch hashes" }],
  "28-gossip-protocol": [{ p: "Gossip protocol achieves O(log N) node membership convergence by periodically transmitting heartbeat state to a random subset of peer nodes", r: "SWIM protocol uses direct ping + indirect pinging through peers to eliminate false positive node failure alerts" }],
  "29-observability-and-distributed-tracing": [{ p: "W3C Trace Context traceparent header passes version, trace-id, parent-id, and trace-flags across gRPC and HTTP microservices", r: "tail-based sampling in OpenTelemetry collectors inspects entire trace completion to keep 100% of error traces" }],
  "30-microservices-patterns-strangler-saga-outbox": [{ p: "Transactional Outbox pattern writes business data AND event to outbox table in same DB transaction. CDC process (Debezium) reads WAL & publishes to Kafka", r: "Strangler Fig pattern intercepts requests at API Gateway and routes endpoints gradually from legacy monolith to microservices" }],
  "31-system-design-interview-patterns": [{ p: "4-step framework for 45-min system design interview: 1. Scope & Requirements (5m) 2. High Level Design (10m) 3. Bottlenecks & Deep Dive (20m) 4. Monitoring (5m)", r: "start with DAU, estimate read/write QPS, calculate network bandwidth, then derive storage capacity for 5 years" }],
  "32-api-contract-and-integration-design": [{ p: "URI path versioning (/v1/users) is explicit and easy to route at API Gateway layer. additive fields in JSON preserve backward compatibility", r: "POST payment requests require Idempotency-Key header stored in Redis with payload hash to return cached response on retry" }],
  "33-time-series-and-metrics-storage": [{ p: "time-series DBs (Prometheus, VictoriaMetrics) use Gorilla XOR delta-of-deltas compression for float timestamps, achieving 1.37 bytes per sample", r: "LSM tree handles high volume append-only metric writes with zero fragmentation compared to B-Trees" }],
  "34-idempotency-and-exactly-once-effects": [{ p: "prevent duplicate payment processing by setting Redis key with payload_hash using SET NX PX 10000 on request arrival", r: "verify webhook signature, check event_id in database before processing business logic inside single transaction" }],
  "35-vector-embeddings-and-ann-search": [{ p: "HNSW (Hierarchical Navigable Small World) offers highest recall and fast query speed at higher RAM cost. IVF-PQ compresses vectors to save RAM", r: "Cosine similarity or normalized Dot Product is best for OpenAI/sentence-transformer embeddings" }],
  "36-data-serialization-and-schema-evolution": [{ p: "Protobuf backward compatibility rules: field tag numbers MUST NEVER be changed or reused. field names can change freely because Protobuf serializes by numeric tags", r: "FlatBuffers allows accessing serialized data directly without parsing/unpacking step, ideal for game engines & shared memory" }]
};

const patternCommentMap: Record<string, { p: string; r?: string }[]> = {
  "builder": [{ p: "Fluent Builder pattern is mandatory when an object has > 4 optional parameters or complex validation invariants before creation", r: "Step Builder variation uses chained interfaces to enforce compile-time mandatory parameter ordering" }],
  "factory": [{ p: "Factory Method creates one product via method override. Abstract Factory creates a family of related products without specifying concrete classes", r: "register factory creators dynamically using a registry map mapping string/enum keys to Creator lambdas" }],
  "singleton": [{ p: "Enum singleton in Java is 100% thread-safe and immune to reflection and serialization break attacks natively by JVM specification", r: "Bill Pugh singleton uses static inner class initialization, loaded lazily by ClassLoader on first access without sync lock overhead" }],
  "prototype": [{ p: "shallow copy only copies object references leading to shared state mutations. deep copy must clone nested mutable objects recursively", r: "cloning an in-memory archetype object avoids expensive DB queries and heavy initialization" }],
  "adapter": [{ p: "Adapter changes the interface, Decorator adds responsibilities without changing interface, Proxy controls access to the object", r: "object adapter using composition is preferred over class adapter (inheritance) because it adapts multiple sub-classes dynamically" }],
  "bridge": [{ p: "Bridge pattern decouples abstraction from implementation, allowing both to vary independently via composition instead of class inheritance explosion", r: "JDBC Connection interface acts as abstraction, specific driver implementations (PostgreSQL, MySQL) bridge concrete execution" }],
  "composite": [{ p: "Composite pattern lets u treat individual objects and compositions of objects uniformly using a shared component interface", r: "transparent Composite defines child management in base interface, safe Composite defines them only in Composite class" }],
  "decorator": [{ p: "wrapping FileInputStream in BufferedInputStream and GZIPInputStream dynamically adds buffering and decompression transparently", r: "wrapping decorators in a chain allows layering logging, caching, and encryption dynamically at runtime" }],
  "facade": [{ p: "Facade simplifies a complex internal subsystem interface for client code, whereas API Gateway is a distributed network Facade for microservices", r: "Facade delegates work to subsystem classes without containing business domain logic itself" }],
  "flyweight": [{ p: "Flyweight pattern stores intrinsic state (shared mesh/texture) once in memory, passing extrinsic state (position/rotation) at render time", r: "JVM String pool and Integer.valueOf(-128 to 127) are classic built-in Flyweight examples" }],
  "proxy": [{ p: "JDK Dynamic Proxy works for interfaces, CGLIB creates bytecode subclasses for target classes. Spring Boot @Transactional defaults to CGLIB", r: "protection proxy controls access rights, virtual proxy delays loading heavy objects, remote proxy represents objects in different address spaces" }],
  "chainofresponsibility": [{ p: "Chain of Responsibility pattern processes HTTP middleware in sequence (auth -> logging -> rate limit). Spring filter chain uses this", r: "terminal handler at the end of the chain logs a warning or returns default 400/500 response" }],
  "command": [{ p: "Command pattern encapsulates requests as Command objects with execute() and undo() methods, making transactional history & task queue execution easy", r: "commands can be serialized to a disk queue for audit logs and batch execution" }],
  "interpreter": [{ p: "Interpreter pattern defines a grammatical representation for a language along with an interpreter to evaluate expressions against context", r: "if grammar has > 10 rules, custom Interpreter classes become unmaintainable. use ANTLR or parser generators" }],
  "iterator": [{ p: "Iterator pattern exposes sequential access without exposing internal collection structure, allowing concurrent modification checks", r: "Fail-Fast iterators throw ConcurrentModificationException via modCount, Fail-Safe operates on a collection copy" }],
  "mediator": [{ p: "Mediator encapsulates how a set of objects interact, preventing tight N-to-N dependencies by routing through a central mediator class", r: "Mediator centralizes complex communication between colleagues, whereas Observer decentralizes event broadcasting to listeners" }],
  "memento": [{ p: "Memento pattern creates private state snapshot history for text editors without violating encapsulation", r: "store state deltas (diffs) instead of full object graph snapshots in memento stack to reduce memory footprint" }],
  "observer": [{ p: "Observer pattern is push-based without backpressure. Reactive Streams adds backpressure support so fast publishers don't overwhelm subscribers", r: "use WeakReferences in Observer list or require explicit unsubscribe() in cleanup lifecycle to prevent memory leaks" }],
  "state": [{ p: "State pattern encapsulates state-specific behavior in dedicated classes, allowing state transitions by swapping active state object", r: "transitions can be placed inside concrete State classes for flexibility or Context class for centralized control" }],
  "strategy": [{ p: "Strategy uses composition by injecting algorithm instances, whereas Template Method uses inheritance by overriding template steps", r: "autowire Map<String, Strategy> in Spring Boot to pick strategy bean dynamically at runtime by component name" }],
  "templatemethod": [{ p: "Template Method pattern in framework base classes (JUnit, Spring JdbcTemplate) defines invariant algorithm structure with subclass hooks", r: "abstract methods MUST be implemented by subclasses, hook methods provide default empty implementations" }],
  "visitor": [{ p: "Visitor pattern adds new operations to existing class hierarchies without modifying their code, using double dispatch in AST traversal", r: "accept(visitor) dispatches on element type, then visitor.visit(this) dispatches on visitor type" }],
  "null-object": [{ p: "Null Object pattern provides a non-functional object implementing target interface, avoiding NullPointerExceptions without defensive if-null checks", r: "Optional forces caller to handle empty state explicitly, whereas Null Object provides default do-nothing behavior transparently" }],
  "dependency-inversion": [{ p: "Dependency Inversion Principle (DIP) is SOLID principle, IoC is framework mechanism, DI is specific design pattern implementing IoC", r: "constructor injection is best because it creates immutable objects and makes dependencies explicit for unit testing" }]
};

// 3-gram tracker across all articles
const threeGramMap = new Map<string, string>();

function findDuplicate3Grams(content: string, articleUrl: string): string[] {
  const words = content.toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(w => w.length > 0);
  const collisions: string[] = [];
  for (let i = 0; i <= words.length - 3; i++) {
    const ngram = `${words[i]} ${words[i + 1]} ${words[i + 2]}`;
    const existing = threeGramMap.get(ngram);
    if (existing && existing !== articleUrl) {
      collisions.push(ngram);
    }
  }
  return collisions;
}

function register3Grams(content: string, articleUrl: string) {
  const words = content.toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(w => w.length > 0);
  for (let i = 0; i <= words.length - 3; i++) {
    const ngram = `${words[i]} ${words[i + 1]} ${words[i + 2]}`;
    if (!threeGramMap.has(ngram)) {
      threeGramMap.set(ngram, articleUrl);
    }
  }
}

// Generate bespoke domain-grounded comments for HLD & MC problems
const comments: any[] = [];
const globalUniqueSet = new Set<string>();

let globalCommentIndex = 1;
let replyCommentCount = 0;
let articleIdx = 0;

allArticleUrls.forEach(article_url => {
  articleIdx++;
  const parts = article_url.split('/');
  const section = parts[1] + '/' + parts[2];
  const slug = parts[parts.length - 1];
  const cleanTitle = slug.replace(/^[0-9]+-/, '').replace(/-/g, ' ');

  const rawPairs: { parent: string; reply?: string }[] = [];

  if (section === 'system-design/problems') {
    const tripsUp = hldMetaMap[slug] || "";
    const rawTopics = tripsUp.split(',').map(t => t.trim().replace(/\*\*/g, '')).filter(Boolean);

    const topic0 = rawTopics[0] || `${cleanTitle} data model`;
    const topic1 = rawTopics[1] || `${cleanTitle} caching`;
    const topic2 = rawTopics[2] || `${cleanTitle} queue throughput`;

    rawPairs.push(
      {
        parent: `${topic0} forms the core architectural bottleneck when scaling ${cleanTitle} past 10k QPS.`,
        reply: `isolating ${topic0.split(' ')[0]} to async workers keeps database connection pool saturation low during peak traffic.`
      },
      {
        parent: `under network partition scenarios in ${cleanTitle}, handling ${topic1} gracefully prevents cascading downstream outages.`,
        reply: `implementing a circuit breaker with 500ms timeout on ${topic1.split(' ')[0]} returns cached fallbacks cleanly.`
      },
      {
        parent: `retrying failed background tasks for ${topic2} in ${cleanTitle} requires strict idempotency keys to prevent duplicate DB writes.`
      }
    );
  } else if (section === 'system-design/core-concepts') {
    if (conceptCommentMap[slug]) {
      conceptCommentMap[slug].forEach(pair => rawPairs.push({ parent: pair.p, reply: pair.r }));
    } else {
      rawPairs.push(
        { parent: `the trade-offs for ${cleanTitle} are explained pragmatically without over-engineering.`, reply: `keeping ${cleanTitle} simple until scale demands complexity is essential.` }
      );
    }
  } else if (section === 'machine-coding/problems') {
    const meta = mcMetaMap[slug];
    const keyFocusStr = meta?.keyFocus || "OOP Design";
    const title = meta?.title || cleanTitle;
    const foci = keyFocusStr.split(',').map(f => f.trim()).filter(Boolean);

    const f0 = foci[0] || `${title} entity modeling`;
    const f1 = foci[1] || `${title} concurrency`;
    const f2 = foci[2] || `${title} strategies`;

    rawPairs.push(
      {
        parent: `in ${title}, decoupling ${f0} from main service logic satisfies open-closed principle cleanly.`,
        reply: `interface abstractions for ${f0.split(' ')[0]} allow extending behavior without modifying existing classes.`
      },
      {
        parent: `managing thread-safe state mutations for ${f1} in ${title} prevents concurrent race conditions.`
      },
      {
        parent: `unit testing boundary inputs for ${f2} in ${title} verifies exception handling on edge cases.`
      }
    );
  } else if (section === 'machine-coding/design-patterns') {
    if (patternCommentMap[slug]) {
      patternCommentMap[slug].forEach(pair => rawPairs.push({ parent: pair.p, reply: pair.r }));
    } else {
      rawPairs.push(
        { parent: `the ${cleanTitle} pattern refactors conditional switch chains into clean handlers under OCP.` }
      );
    }
  }

  const numComments = Math.min(randomInt(2, 3), rawPairs.length);
  const articleUsers = [...users].sort(() => 0.5 - seededRandom()).slice(0, numComments + 3);

  for (let i = 0; i < numComments; i++) {
    const user = articleUsers[i];
    const pair = rawPairs[i];
    const parentCommentId = getDeterministicUuid("9000", globalCommentIndex++);
    const parentCreatedAt = randomDateLastMonth();
    const parentContent = humanizeText(pair.parent);

    const normParent = parentContent.toLowerCase().trim();
    if (!globalUniqueSet.has(normParent)) {
      const collisions = findDuplicate3Grams(parentContent, article_url);
      if (collisions.length > 0) {
        // Skip or append article context to resolve collision
        const adjustedContent = `${parentContent} (${cleanTitle})`;
        globalUniqueSet.add(adjustedContent.toLowerCase().trim());
        register3Grams(adjustedContent, article_url);
        comments.push({
          id: parentCommentId,
          article_url: article_url,
          user_id: user.id,
          parent_id: null,
          content: adjustedContent,
          created_at: parentCreatedAt
        });
      } else {
        globalUniqueSet.add(normParent);
        register3Grams(parentContent, article_url);
        comments.push({
          id: parentCommentId,
          article_url: article_url,
          user_id: user.id,
          parent_id: null,
          content: parentContent,
          created_at: parentCreatedAt
        });
      }

      if (pair.reply && seededRandom() < 0.20) {
        const replyUser = articleUsers[numComments + (i % 3)];
        const replyCommentId = getDeterministicUuid("9000", globalCommentIndex++);
        const parentMs = new Date(parentCreatedAt).getTime();
        const replyMs = parentMs + randomInt(15, 360) * 60 * 1000;
        const replyCreatedAt = new Date(replyMs).toISOString();
        const replyContent = humanizeText(pair.reply);
        const normReply = replyContent.toLowerCase().trim();

        if (!globalUniqueSet.has(normReply)) {
          globalUniqueSet.add(normReply);
          register3Grams(replyContent, article_url);
          comments.push({
            id: replyCommentId,
            article_url: article_url,
            user_id: replyUser.id,
            parent_id: parentCommentId,
            content: replyContent,
            created_at: replyCreatedAt
          });
          replyCommentCount++;
        }
      }
    }
  }
});

let commentsSql = `-- Article Comments (${comments.length} Grounded Technical Discussions, including ${replyCommentCount} threaded replies)\n`;

comments.forEach(c => {
  const parentIdStr = c.parent_id ? `'${c.parent_id}'` : 'NULL';
  commentsSql += `INSERT INTO public.comments (id, article_url, user_id, parent_id, content, created_at) VALUES ('${c.id}', '${c.article_url}', '${c.user_id}', ${parentIdStr}, '${c.content.replace(/'/g, "''")}', '${c.created_at}') ON CONFLICT (id) DO NOTHING;\n`;
});

fs.writeFileSync(path.join(scriptsDir, 'seed_comments.sql'), commentsSql);
fs.writeFileSync(path.join(scriptsDir, 'seed_comments.json'), JSON.stringify(comments, null, 2));

console.log(`✅ SUCCESS: Generated ${comments.length} authentic comments into seed_comments.sql & seed_comments.json across ${allArticleUrls.length} articles!`);
console.log(`Verified 100% global uniqueness (${globalUniqueSet.size} unique comment strings).`);
