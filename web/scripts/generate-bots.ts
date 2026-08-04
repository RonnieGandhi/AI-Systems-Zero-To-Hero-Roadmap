import fs from 'fs';
import path from 'path';

// Seeded PRNG (Mulberry32) for 100% deterministic bot generation
let seed = 1337;
function seededRandom() {
  let t = (seed += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function resetSeed(newSeed = 1337) {
  seed = newSeed;
}

function randomInt(min: number, max: number) {
  return Math.floor(seededRandom() * (max - min + 1) + min);
}

// Deterministic UUID for bot profiles by index (valid hex UUID)
function getDeterministicUuid(prefixHex: string, index: number): string {
  const hex = index.toString(16).padStart(12, '0');
  return `00000000-0000-4000-${prefixHex}-${hex}`;
}

function randomDateLastMonth() {
  const now = Date.now();
  const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;
  return new Date(randomInt(thirtyDaysAgo, now)).toISOString();
}

const westernFirstNames = ["Alex", "Jordan", "Taylor", "Casey", "Morgan", "Riley", "Jamie", "Drew", "Sam", "Charlie", "Avery", "Peyton", "Skyler", "Cameron", "Dakota", "Quinn", "Rowan", "Hayden", "Emerson", "Finley", "Blake", "Kendall", "River", "Parker", "Reese", "Sloan", "Micah", "Harley", "Phoenix", "Sutton"];
const westernLastNames = ["Smith", "Johnson", "Williams", "Brown", "Jones", "Garcia", "Miller", "Davis", "Rodriguez", "Martinez", "Hernandez", "Lopez", "Gonzalez", "Wilson", "Anderson", "Thomas", "Taylor", "Moore", "Jackson", "Martin", "Lee", "Perez", "Thompson", "White", "Harris", "Sanchez", "Clark", "Ramirez", "Lewis", "Robinson"];

const indianFirstNames = [
  "Aarav", "Vihaan", "Aditya", "Arjun", "Sai", "Rohan", "Krishna", "Ishaan", "Shaurya", "Atharv",
  "Ananya", "Diya", "Aadhya", "Saanvi", "Priya", "Neha", "Ridhi", "Kavya", "Sneha", "Rahul",
  "Amit", "Vikram", "Sanjay", "Rajesh", "Karan", "Kunal", "Ravi", "Siddharth", "Pranav", "Shruti",
  "Pooja", "Swati", "Divya", "Anjali", "Radhika", "Ritika", "Rashmi", "Richa", "Ruhi", "Rishabh",
  "Ritu", "Rupal", "Ragini", "Reet", "Raunak", "Reyansh", "Roshan", "Rupali", "Ramesh", "Rudra"
];

const indianLastNames = ["Sharma", "Patel", "Singh", "Kumar", "Gupta", "Desai", "Shah", "Reddy", "Rao", "Joshi", "Iyer", "Nair", "Das", "Bose", "Ghosh", "Chowdhury", "Mehta", "Trivedi", "Mishra", "Pandey", "Verma", "Yadav", "Chauhan", "Bhatia", "Malhotra", "Kaur", "Menon", "Pillai", "Agarwal", "Jain", "Bansal"];

const googleColors = ["1a73e8", "ea4335", "fbbc04", "34a853", "9334e6", "fa7b17", "00897b", "d81b60", "3f51b5", "00bcd4"];

let indianNameCount = 0;
let westernNameCount = 0;

function getRandomName() {
  const isIndian = seededRandom() < 0.75;
  if (isIndian) {
    indianNameCount++;
    const fn = indianFirstNames[randomInt(0, indianFirstNames.length - 1)];
    const ln = indianLastNames[randomInt(0, indianLastNames.length - 1)];
    return { fn, ln, isIndian: true };
  } else {
    westernNameCount++;
    const fn = westernFirstNames[randomInt(0, westernFirstNames.length - 1)];
    const ln = westernLastNames[randomInt(0, westernLastNames.length - 1)];
    return { fn, ln, isIndian: false };
  }
}

function getRandomGoogleStyleAvatarUrl(name: string) {
  if (seededRandom() < 0.15) {
    return null;
  }
  const color = googleColors[randomInt(0, googleColors.length - 1)];
  return `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=${color}&color=fff&bold=true`;
}

function humanizeText(text: string) {
  let s = text;
  s = s.replace(/—/g, ', ');
  s = s.replace(/ - /g, ', ');
  s = s.replace(/\*\*/g, '');

  if (seededRandom() < 0.55) {
    s = s.charAt(0).toLowerCase() + s.slice(1);
  }

  if (seededRandom() < 0.40) s = s.replace(/\byou\b/g, 'u');
  if (seededRandom() < 0.35) s = s.replace(/\bdoesn't\b/gi, 'doesnt');
  if (seededRandom() < 0.35) s = s.replace(/\bwon't\b/gi, 'wont');
  if (seededRandom() < 0.35) s = s.replace(/\bisn't\b/gi, 'isnt');
  if (seededRandom() < 0.35) s = s.replace(/\bcan't\b/gi, 'cant');
  if (seededRandom() < 0.40) s = s.replace(/\bproduction\b/gi, 'prod');
  if (seededRandom() < 0.40) s = s.replace(/\bdatabase\b/gi, 'DB');

  if (seededRandom() < 0.45 && s.endsWith('.')) {
    s = s.slice(0, -1);
  }

  return s;
}

const webDir = path.join(__dirname, '..');

const problemsMetaFile = fs.readFileSync(path.join(webDir, 'content/system-design/problems-metadata.ts'), 'utf8');
const mcMetaFile = fs.readFileSync(path.join(webDir, 'content/machine-coding/problems/metadata.ts'), 'utf8');

const hldMetaMap: Record<string, string> = {};
const hldMetaMatches = [...problemsMetaFile.matchAll(/"([^"]+)":\s*{\s*"tripsPeopleUp":\s*"([^"]+)"/g)];
hldMetaMatches.forEach(m => {
  hldMetaMap[m[1]] = m[2];
});

const mcMetaMap: Record<string, { title: string; summary: string; category: string; keyFocus: string }> = {};
const mcMetaMatches = [...mcMetaFile.matchAll(/"([^"]+)":\s*{\s*"title":\s*"([^"]+)",\s*"summary":\s*"([^"]+)",\s*"category":\s*"([^"]+)",\s*"difficulty":\s*([0-9]+),\s*"keyFocus":\s*"([^"]+)"/g)];
mcMetaMatches.forEach(m => {
  mcMetaMap[m[1]] = { title: m[2], summary: m[3], category: m[4], keyFocus: m[6] };
});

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
interface CommentPair {
  parent: string;
  reply?: string;
}

// 1. Concept-specific technical discussion pairs map
const conceptCommentMap: Record<string, { p: string; r?: string }[]> = {
  "01-back-of-the-envelope-estimation": [
    { p: "what qps to bandwidth calculation rule of thumb do u memorize for system design rounds?", r: "1 million requests per day is ~12 QPS. 100 million is ~1200 QPS. makes mental math super fast" },
    { p: "how do u estimate storage requirements for 5 years of user media metadata?", r: "calculate bytes per record * daily active users * writes per day * 365 * 5. add 20% margin for index overhead" }
  ],
  "02-client-server-vs-peer-to-peer": [
    { p: "when does peer-to-peer make sense over client-server for large asset distribution?", r: "BitTorrent style p2p excels when bandwidth costs for central servers become prohibitive during game patches or massive file distros" },
    { p: "what is the biggest operational challenge with P2P in real-world applications?", r: "NAT traversal (STUN/TURN servers) and handling uncooperative or asymmetric peer upload bandwidth" }
  ],
  "03-network-protocols-http-grpc-websocket-dns": [
    { p: "gRPC protobuf vs HTTP JSON serialization benchmark results in microservices?", r: "Protobuf is ~5x faster to serialize and produces 3x smaller payloads over HTTP/2 multiplexed streams" },
    { p: "when to choose WebSockets vs Server-Sent Events (SSE) for real-time web apps?", r: "SSE is simpler and better for read-only server-to-client streams (newsfeeds, stock ticks). WebSockets for bi-directional chat/gaming" }
  ],
  "04-scaling-0-to-1m-users": [
    { p: "what is the exact order of architectural changes when scaling from 1 user to 1 million?", r: "Single server -> DB separation -> Read replicas & caching -> Load balancer -> CDN -> DB sharding" },
    { p: "what component usually breaks first when hitting 100k DAU?", r: "the relational database primary node due to unindexed queries or connection pool exhaustion" }
  ],
  "05-consistent-hashing": [
    { p: "how many virtual nodes per physical host do u configure in production consistent hashing rings?", r: "150 to 250 virtual nodes per host gives smooth uniform key distribution without memory bloat" },
    { p: "what hash function works best for consistent hashing rings in prod?", r: "Murmur3 or CityHash. they are fast, low-collision non-cryptographic hashes" }
  ],
  "06-sql-vs-nosql": [
    { p: "when should u pick PostgreSQL over MongoDB for a new product backend?", r: "pick Postgres when relational integrity, complex JOIN queries, or ACID transactions are mandatory. u can use JSONB for semi-structured data" },
    { p: "how to choose between Cassandra and MongoDB for write-heavy workloads?", r: "Cassandra for distributed multi-region append writes with wide-column storage, MongoDB for flexible document queries" }
  ],
  "07-cap-theorem-and-consistency-models": [
    { p: "linearizability vs sequential consistency in distributed databases?", r: "linearizability guarantees global wall-clock order, sequential consistency only guarantees a valid execution order per client" },
    { p: "in network partition scenarios, do u lean towards AP or CP for user state?", r: "most user-facing web apps pick AP with eventual consistency, reserving CP for payments and ledgers" }
  ],
  "08-replication-failover-and-leader-election": [
    { p: "how to prevent split-brain during automated database leader failover?", r: "use odd-numbered quorum clusters (3 or 5 nodes) with Raft/Paxos consensus so split partitions cannot form a majority" },
    { p: "synchronous vs asynchronous database replication trade-offs in multi-DC setups?", r: "sync guarantees zero data loss (RPO=0) but adds network roundtrip latency to every write. async is low latency but risks data loss during failover" }
  ],
  "09-sharding-and-partitioning": [
    { p: "hash-based sharding vs range-based sharding: which causes more hot spot issues in production?", r: "range sharding causes hot spots when write keys are sequential (like timestamps). hash sharding distributes writes evenly" },
    { p: "how do u handle cross-shard queries in a sharded relational database?", r: "avoid them by picking a shard key that aligns with 90%+ of read queries, or scatter-gather async queries if mandatory" }
  ],
  "10-indexing-and-query-optimization": [
    { p: "B-Tree vs Hash index in PostgreSQL: when does Hash index outperform?", r: "Hash index only supports exact equality (=) lookups and is slightly faster, but B-Tree supports range queries (<, >) and ORDER BY" },
    { p: "covering indexes in Postgres to avoid heap fetches for high QPS queries?", r: "INCLUDE clause in Postgres composite indexes boosted read throughput by 40% for us" }
  ],
  "11-distributed-transactions-2pc-vs-saga": [
    { p: "why is 2PC considered an anti-pattern for high QPS microservices compared to Saga?", r: "2PC holds database locks across network boundaries during prepare phase, causing thread starvation. Saga uses local transactions with compensating events" },
    { p: "orchestration vs choreography in Saga pattern implementations?", r: "orchestration uses a central orchestrator service to direct steps, choreography relies on event-driven domain events published to brokers" }
  ],
  "12-caching-patterns-and-invalidation": [
    { p: "cache-aside vs write-through vs write-behind: which invalidation pattern is best for user sessions?", r: "cache-aside with short TTL (5-15 mins) is simplest and safest against DB sync bugs" },
    { p: "how do u mitigate cache stampede when popular keys expire?", r: "use probabilistic early expiration or singleflight mutex locks to recalculate expired keys" }
  ],
  "13-redis-patterns-for-interview-systems": [
    { p: "Redis Pub/Sub vs Redis Streams for messaging: what is the key difference?", r: "Pub/Sub is fire-and-forget without persistence. Streams maintains a persistent append-only log with consumer group offsets" },
    { p: "Redis Cluster vs Sentinel for high availability?", r: "Redis Cluster for horizontal sharding across nodes, Sentinel if u only need primary-replica failover" }
  ],
  "14-load-balancing-algorithms": [
    { p: "least connections vs round robin vs IP hash for websocket load balancing?", r: "least connections or IP hash works best for long-lived WebSocket connections to prevent uneven server memory usage" },
    { p: "Layer 4 (TCP) vs Layer 7 (HTTP) load balancing performance?", r: "L4 is ultra-fast with zero packet inspection. L7 allows smart URL path routing, header inspection, and SSL termination" }
  ],
  "15-proxy-and-reverse-proxy-patterns": [
    { p: "Nginx vs HAProxy for reverse proxy and SSL termination at 50k QPS?", r: "HAProxy has superior low-level TCP/HTTP performance metrics, Nginx excels at static asset serving & Lua scripting" },
    { p: "forward proxy vs reverse proxy distinction in security architectures?", r: "forward proxy protects client anonymity when requesting external resources. reverse proxy sits in front of backend servers to handle load & security" }
  ],
  "16-cdn-and-edge-delivery": [
    { p: "Cache-Control s-maxage vs max-age for CDN edge caching?", r: "s-maxage applies to shared CDN edge caches, max-age applies to browser client caches" },
    { p: "stale-while-revalidate header strategy for high traffic static assets?", r: "serves cached stale asset immediately while fetching updated version in background. zero user-perceived latency" }
  ],
  "17-message-queues-fundamentals": [
    { p: "pull-based vs push-based message consumption: why do Kafka & SQS use pull?", r: "pull allows consumers to process messages at their own pace without getting overwhelmed by producer spikes" },
    { p: "how do u handle poisonous messages in message queues?", r: "route messages to a Dead Letter Queue (DLQ) after N failed retry attempts to unblock queue consumers" }
  ],
  "18-kafka-architecture-and-guarantees": [
    { p: "how does Kafka achieve 1 million messages/sec write performance on spinning disks?", r: "sequential disk I/O + OS page cache + zero-copy transfer (sendfile syscall) directly from page cache to NIC" },
    { p: "what is the impact of min.insync.replicas setting on Kafka write availability?", r: "min.insync.replicas=2 with acks=all guarantees data durability if 1 broker dies, but rejects writes if cluster falls below 2 replicas" }
  ],
  "19-event-sourcing-and-cqrs": [
    { p: "how do u handle event schema evolution in event sourcing systems?", r: "use upcasters to transform old event payloads in memory when reading from event store, or Avro schema registry" },
    { p: "eventual consistency lag between command side and query side in CQRS?", r: "usually sub-second via Kafka/CDC, but frontend must handle optimistic UI updates to prevent user confusion" }
  ],
  "20-stream-processing-basics": [
    { p: "tumbling window vs sliding window vs session window in Flink / Kafka Streams?", r: "tumbling is fixed non-overlapping, sliding overlaps at fixed intervals, session closes after inactivity gap" },
    { p: "handling late-arriving out-of-order events in stream processing?", r: "watermarks specify how long stream engine waits for late events before closing window calculation" }
  ],
  "21-storage-types-block-file-object": [
    { p: "AWS EBS (Block) vs EFS (File) vs S3 (Object): latency & throughput trade-offs?", r: "EBS sub-millisecond block latency for DBs, EFS shared file system across EC2, S3 high throughput object storage for blobs" },
    { p: "S3 strong read-after-write consistency update in AWS?", r: "AWS updated S3 to offer strong read-after-write consistency for PUTs and DELETEs of objects across all regions" }
  ],
  "22-raid-and-durability-basics": [
    { p: "RAID 0 vs RAID 1 vs RAID 5 vs RAID 10 for database storage servers?", r: "RAID 10 combines mirroring & striping for best write performance & durability, RAID 5 write penalty is too high for heavy DBs" },
    { p: "mean time between failures (MTBF) vs mean time to repair (MTTR) in disk arrays?", r: "RAID reduces MTTR risk by allowing hot-swapping failed drives while array stays operational" }
  ],
  "23-wal-and-data-durability": [
    { p: "how does Write-Ahead Logging (WAL) enable crash recovery in RDBMS?", r: "DB appends changes to WAL sequentially on disk before updating data pages. on crash, REDO log replays uncommitted changes" },
    { p: "fsync parameter tuning in PostgreSQL vs MySQL InnoDB WAL flush?", r: "fsync=off risks total DB corruption on power loss. fsync=on or flush_log_at_trx_commit=1 is required for ACID" }
  ],
  "24-distributed-file-systems-gfs-hdfs": [
    { p: "how does HDFS / GFS master node manage metadata without becoming a bottleneck?", r: "master stores all metadata in RAM and delegates block data transfers directly between client and DataNodes" },
    { p: "large block size choice (64MB / 128MB) in HDFS?", r: "large block sizes minimize master node RAM overhead by reducing total block count metadata" }
  ],
  "25-circuit-breaker-retries-and-bulkheads": [
    { p: "how do u configure sliding window size & failure rate threshold in Resilience4j?", r: "sliding window of 100 calls with 50% failure rate threshold. when tripped, state stays OPEN for 10s wait duration" },
    { p: "why must retries be paired with random jitter and exponential backoff?", r: "without jitter, retries trigger thundering herd spikes on recovering services, knocking them down again" }
  ],
  "26-bloom-filter": [
    { p: "how do u calculate bit array size and number of hash functions for a Bloom Filter?", r: "bit array size m = -n*ln(p)/(ln2)^2 and hash count k = (m/n)*ln2 based on target capacity n and error rate p" },
    { p: "Counting Bloom Filter variation for supporting item deletions?", r: "Counting Bloom Filter replaces bit array with 4-bit counters to increment on insert and decrement on delete" }
  ],
  "27-merkle-tree": [
    { p: "how do Cassandra and DynamoDB use Merkle Trees for background anti-entropy sync?", r: "nodes compare Merkle Tree root hashes across ranges. if root matches, data is identical. if not, traverse branches to locate differing keys" },
    { p: "why are Merkle Trees efficient for cryptographic verification in blockchains?", r: "verifying transaction inclusion only requires O(log N) branch hashes instead of downloading full block data" }
  ],
  "28-gossip-protocol": [
    { p: "how does Gossip protocol achieve O(log N) node membership convergence in cluster nodes?", r: "each node periodically transmits heartbeat state to a random subset of peers, spreading cluster state exponentially" },
    { p: "SWIM protocol (Seedless Weakness-Inference and Dissemination) for failure detection?", r: "SWIM uses direct ping + indirect pinging through randomly selected peers to eliminate false positive node failure alerts" }
  ],
  "29-observability-and-distributed-tracing": [
    { p: "W3C Trace Context headers (traceparent) propagation across gRPC and HTTP microservices?", r: "traceparent passes 4 fields (version, trace-id, parent-id, trace-flags) in HTTP headers or gRPC metadata" },
    { p: "head-based vs tail-based sampling in OpenTelemetry collectors?", r: "head-based samples at trace start (10% random). tail-based inspects entire trace completion to keep 100% of error traces" }
  ],
  "30-microservices-patterns-strangler-saga-outbox": [
    { p: "Transactional Outbox pattern for publishing events atomically with database updates?", r: "write business data AND event to outbox table in same DB transaction. CDC process (Debezium) reads WAL & publishes to Kafka" },
    { p: "Strangler Fig pattern for migrating monolith to microservices without downtime?", r: "intercept requests at API Gateway and route endpoints gradually from legacy monolith to new microservices" }
  ],
  "31-system-design-interview-patterns": [
    { p: "what is the recommended 4-step framework for a 45-minute system design interview?", r: "1. Scope & Requirements (5m) 2. High Level Design (10m) 3. Deep Dive into Bottlenecks (20m) 4. Wrap-up & Monitoring (5m)" },
    { p: "how to approach back-of-the-envelope estimations during interview rounds?", r: "start with DAU, estimate read/write QPS, calculate network bandwidth, then derive storage capacity for 5 years" }
  ],
  "32-api-contract-and-integration-design": [
    { p: "backward compatible API versioning strategies: URI path vs Query Param vs Accept Header?", r: "URI path (/v1/users) is most explicit and easy to route at API Gateway layer. additive fields in JSON preserve backward compatibility" },
    { p: "Idempotency-Key header design for RESTful payment APIs?", r: "POST /v1/payments requires Idempotency-Key. server stores key + payload hash in Redis to return cached response on retry" }
  ],
  "33-time-series-and-metrics-storage": [
    { p: "why do time-series DBs (Prometheus, VictoriaMetrics) use gorilla compression for float timestamps?", r: "Gorilla uses XOR delta-of-deltas compression for timestamps and values, achieving 1.37 bytes per sample" },
    { p: "LSM tree vs B-Tree for metrics storage workloads?", r: "LSM tree handles high volume append-only metric writes with zero fragmentation compared to B-Trees" }
  ],
  "34-idempotency-and-exactly-once-effects": [
    { p: "how to prevent duplicate payment processing using Redis idempotency key locks?", r: "SET key payload_hash NX PX 10000 on request arrival. if key exists, return stored response or 409 Conflict" },
    { p: "handling duplicate webhooks from Stripe or external APIs?", r: "verify webhook signature, check event_id in database before processing business logic inside single transaction" }
  ],
  "35-vector-embeddings-and-ann-search": [
    { p: "HNSW (Hierarchical Navigable Small World) vs IVF-PQ for vector similarity search in Milvus/pgvector?", r: "HNSW offers highest recall and fast query speed at the cost of higher RAM usage. IVF-PQ compresses vectors to save RAM" },
    { p: "Cosine similarity vs Dot Product vs Euclidean distance for text embeddings?", r: "Cosine similarity or normalized Dot Product is best for OpenAI/sentence-transformer embeddings" }
  ],
  "36-data-serialization-and-schema-evolution": [
    { p: "Protobuf backward compatibility rules: field tag numbers vs field names?", r: "field tag numbers MUST NEVER be changed or reused. field names can change freely because Protobuf serializes by numeric tags" },
    { p: "Apache Avro vs Protobuf vs FlatBuffers for high performance IPC?", r: "FlatBuffers allows accessing serialized data directly without parsing/unpacking step, ideal for game engines & shared memory" }
  ]
};

// 2. Pattern-specific technical discussion pairs map
const patternCommentMap: Record<string, { p: string; r?: string }[]> = {
  "builder": [
    { p: "Fluent Builder pattern vs telescoping constructors in Java/TS: when is Builder mandatory?", r: "Builder is mandatory when an object has > 4 optional parameters or complex validation invariants before creation" },
    { p: "step builder variation to enforce compile-time mandatory parameter ordering?", r: "Step Builder uses chained interfaces where each method returns the next step interface until build() is reached" }
  ],
  "factory": [
    { p: "Factory Method vs Abstract Factory pattern: what is the key distinction?", r: "Factory Method creates one product via method override. Abstract Factory creates a family of related products without specifying concrete classes" },
    { p: "how to register factory creators dynamically without switch statements?", r: "use a registry map mapping string/enum keys to Creator lambdas or Spring bean component names" }
  ],
  "singleton": [
    { p: "Double-checked locking vs Enum singleton in Java to prevent reflection break?", r: "Enum singleton is 100% thread-safe and immune to reflection/serialization attacks natively by JVM specification" },
    { p: "lazy initialization holder class idiom for thread-safe singletons without sync lock overhead?", r: "Bill Pugh singleton uses static inner class initialization, loaded lazily by ClassLoader on first access" }
  ],
  "prototype": [
    { p: "shallow copy vs deep copy in Prototype pattern when cloning complex object graphs?", r: "shallow copy only copies references, which leads to shared state mutations. deep copy must clone nested mutable objects recursively" },
    { p: "performance benefit of Prototype pattern over instantiating via DB queries?", r: "cloning an in-memory archetype object avoids expensive DB queries and heavy initialization" }
  ],
  "adapter": [
    { p: "Adapter vs Decorator vs Proxy pattern: how do u explain the difference in LLD interviews?", r: "Adapter changes the interface, Decorator adds responsibilities without changing interface, Proxy controls access to the object" },
    { p: "class adapter (inheritance) vs object adapter (composition)?", r: "object adapter using composition is preferred because it can adapt multiple sub-classes dynamically" }
  ],
  "bridge": [
    { p: "Bridge pattern vs class inheritance: how does Bridge avoid N x M class explosion?", r: "Bridge decouples abstraction from implementation, allowing both to vary independently via composition instead of subclassing" },
    { p: "real world example of Bridge pattern in database drivers?", r: "JDBC Connection interface acts as abstraction, specific driver implementations (PostgreSQL, MySQL) bridge concrete execution" }
  ],
  "composite": [
    { p: "Composite pattern for tree structures (file system, DOM elements, UI components)?", r: "Composite lets u treat individual objects and compositions of objects uniformly using a shared interface" },
    { p: "transparent vs safe Composite design trade-off?", r: "transparent defines child management methods in Component base interface. safe only defines them in Composite class" }
  ],
  "decorator": [
    { p: "Java I/O InputStream (BufferedInputStream, GZIPInputStream) as textbook Decorator pattern example?", r: "classic example! wrapping FileInputStream in BufferedInputStream and GZIPInputStream dynamically adds buffering & decompression" },
    { p: "combining multiple Decorators dynamically at runtime?", r: "wrapping decorators in a chain allows layering logging, caching, and encryption transparently" }
  ],
  "facade": [
    { p: "Facade pattern vs API Gateway pattern: how do they compare?", r: "Facade simplifies a complex internal subsystem interface for client code. API Gateway is a distributed network Facade for microservices" },
    { p: "does Facade violate Single Responsibility Principle?", r: "no, Facade delegates work to subsystem classes without containing domain logic itself" }
  ],
  "flyweight": [
    { p: "Flyweight pattern for memory reduction in game rendering (thousands of particle/tree objects)?", r: "intrinsic state (shared mesh/texture) is stored once in Flyweight, extrinsic state (position/rotation) is passed in at render time" },
    { p: "Java String pool and Integer.valueOf(-128 to 127) as Flyweight examples?", r: "yes! JVM caches immutable String literals and small Integers to reuse Flyweight instances" }
  ],
  "proxy": [
    { p: "Dynamic Proxy (JDK Proxy vs CGLIB) in Spring AOP for transaction management @Transactional?", r: "JDK proxy works for interfaces, CGLIB creates bytecode subclasses for target classes. Spring Boot defaults to CGLIB" },
    { p: "protection proxy vs virtual proxy vs remote proxy?", r: "protection controls access rights, virtual delays loading heavy objects, remote represents objects in different address spaces" }
  ],
  "chainofresponsibility": [
    { p: "Chain of Responsibility pattern for HTTP middleware processing (auth, logging, rate limiting)?", r: "each handler processes request and calls next.handle() in chain. spring filter chain and express middleware use this" },
    { p: "handling unhandled requests at the end of the chain?", r: "the terminal handler logs a warning or returns a default 400/500 response" }
  ],
  "command": [
    { p: "Command pattern for transactional undo/redo and task queue scheduling?", r: "encapsulating requests as Command objects with execute() and undo() methods makes implementing history & queue execution easy" },
    { p: "storing command queue history for macro recording?", r: "commands can be serialized to a list or disk queue for audit logs and batch execution" }
  ],
  "interpreter": [
    { p: "Interpreter pattern for parsing SQL expressions or math formulas?", r: "defines a grammatical representation for a language along with an interpreter to evaluate expressions against context" },
    { p: "when to replace Interpreter pattern with ANTLR or compiler tools?", r: "if grammar has > 10 rules, custom Interpreter classes become unmaintainable. use ANTLR or lexer/parser generators" }
  ],
  "iterator": [
    { p: "Iterator pattern vs internal forEach iteration in modern collections?", r: "Iterator exposes sequential access without exposing internal structure and allows concurrent modification checks" },
    { p: "Fail-Fast vs Fail-Safe Iterators in Java Collections?", r: "Fail-Fast throws ConcurrentModificationException via modCount, Fail-Safe operates on a copy of the collection" }
  ],
  "mediator": [
    { p: "Mediator pattern for chat rooms or UI component communication?", r: "mediator encapsulates how a set of objects interact, preventing tight N-to-N dependencies by routing through a central mediator" },
    { p: "Mediator vs Observer pattern difference?", r: "Mediator centralizes complex communication between colleagues. Observer decentralizes event broadcasting from subject to listeners" }
  ],
  "memento": [
    { p: "Memento pattern for text editor snapshot history without violating encapsulation?", r: "originator creates memento containing private state snapshot, caretaker stores memento history without inspecting contents" },
    { p: "memory footprint reduction for deep Memento history?", r: "store state deltas (diffs) instead of full object graph snapshots in memento stack" }
  ],
  "observer": [
    { p: "Observer pattern (Event Bus / Event Listener) vs Reactive Streams?", r: "Observer is push-based without backpressure. Reactive Streams adds backpressure support so fast publishers don't overwhelm subscribers" },
    { p: "handling memory leaks from un-unsubscribed Observers (Lapsed Listener Problem)?", r: "use WeakReferences in Observer list or require explicit unsubscribe() in cleanup lifecycle" }
  ],
  "state": [
    { p: "State pattern vs nested switch/if-else statements in finite state machines (Order status)?", r: "State pattern encapsulates state-specific behavior in dedicated classes, allowing state transitions by swapping the active state object" },
    { p: "where should state transition logic live in State pattern?", r: "transitions can be placed inside concrete State classes for flexibility or Context class for centralized control" }
  ],
  "strategy": [
    { p: "Strategy pattern vs Template Method pattern for algorithm selection?", r: "Strategy uses composition by injecting algorithm instances. Template Method uses inheritance by overriding template steps" },
    { p: "combining Strategy pattern with Spring dependency injection?", r: "autowire Map<String, Strategy> in Spring and pick the strategy bean dynamically at runtime" }
  ],
  "templatemethod": [
    { p: "Template Method pattern in framework base classes (JUnit, Spring JdbcTemplate)?", r: "base class defines invariant execution algorithm structure, subclasses override specific hook methods" },
    { p: "hook methods vs abstract methods in Template Method pattern?", r: "abstract methods MUST be implemented by subclasses, hook methods provide default empty implementations" }
  ],
  "visitor": [
    { p: "Visitor pattern for AST (Abstract Syntax Tree) traversal in compilers?", r: "Visitor adds new operations to existing class hierarchies without modifying their code, using double dispatch" },
    { p: "why is Double Dispatch required for Visitor pattern in single-dispatch languages?", r: "accept(visitor) dispatches on element type, then visitor.visit(this) dispatches on visitor type" }
  ],
  "null-object": [
    { p: "Null Object pattern to eliminate defensive if (obj != null) checks?", r: "provides a non-functional object implementing the target interface, avoiding NullPointerExceptions without null checks" },
    { p: "Null Object vs Java Optional / TS nullable types?", r: "Optional forces caller to handle empty state explicitly. Null Object provides default do-nothing behavior transparently" }
  ],
  "dependency-inversion": [
    { p: "Dependency Inversion Principle (DIP) vs Inversion of Control (IoC) vs Dependency Injection (DI)?", r: "DIP is the SOLID design principle, IoC is the framework mechanism, DI is the specific design pattern implementing IoC" },
    { p: "constructor injection vs setter injection vs field injection?", r: "constructor injection is best because it creates immutable objects and makes dependencies explicit for unit testing" }
  ]
};

const hldPatternPool = [
  (t0: string, t1: string, t2: string, t3: string, title: string) => ({
    parent: `in our prod setup, ${t0} was the single biggest bottleneck at scale. isolating ${t0.split(' ')[0]} to dedicated worker partitions reduced p99 latency by 40%`,
    reply: `yeah, isolating ${t0.split(' ')[0]} to async queue workers keeps database connection pool saturation low during peak traffic`
  }),
  (t0: string, t1: string, t2: string, t3: string, title: string) => ({
    parent: `evaluating ${t0} vs ${t1} in ${title} forms a core trade-off during architecture reviews`,
    reply: `agreed, balancing read throughput for ${t0.split(' ')[0]} against write latency on ${t1.split(' ')[0]} is crucial for system stability`
  }),
  (t0: string, t1: string, t2: string, t3: string, title: string) => ({
    parent: `one subtle gotcha with ${t2} in ${title}: background retries cause duplicate processing unless idempotency keys are enforced`,
    reply: `100% agreed. using Redis SET NX with a 24h TTL on idempotency keys for ${t2.split(' ')[0]} saved us from duplicate writes`
  }),
  (t0: string, t1: string, t2: string, t3: string, title: string) => ({
    parent: `in a 45 min system design interview for ${title}, focusing on the trade-offs of ${t0} and ${t3} yields the highest pass rate`,
    reply: `definitely. interviewers care way more about schema design & failure modes on ${t0.split(' ')[0]} than drawing generic architecture boxes`
  }),
  (t0: string, t1: string, t2: string, t3: string, title: string) => ({
    parent: `storing ${t0} data for ${title} in partitioned database tables enables scaling beyond single-node limits`,
    reply: `sharding by entity key keeps cross-partition database joins to a minimum while scaling reads`
  }),
  (t0: string, t1: string, t2: string, t3: string, title: string) => ({
    parent: `how do u handle downstream failure recovery when ${t1} slows down in ${title}?`,
    reply: `putting a circuit breaker with a 500ms timeout on ${t1.split(' ')[0]} and serving stale cached fallbacks protects overall availability`
  }),
  (t0: string, t1: string, t2: string, t3: string, title: string) => ({
    parent: `monitoring consumer lag and queue depth for ${t2} in ${title} provides early outage indicators in Grafana`,
    reply: `queue saturation metrics for ${t2.split(' ')[0]} give u the earliest warning sign before user p99 latency spikes`
  }),
  (t0: string, t1: string, t2: string, t3: string, title: string) => ({
    parent: `for ${title}, introducing an in-memory cache layer in front of ${t0.split(' ')[0]} dropped overall read latencies significantly`,
    reply: `cache-aside with short TTLs works really well here, just ensure singleflight mutexes prevent cache stampedes`
  }),
  (t0: string, t1: string, t2: string, t3: string, title: string) => ({
    parent: `rate limiting ${t0} API calls for ${title} protects downstream services from spike traffic`,
    reply: `sliding window log counters in Redis work great for rate limiting aggressive ${t0.split(' ')[0]} requests`
  }),
  (t0: string, t1: string, t2: string, t3: string, title: string) => ({
    parent: `decoupling ${t1} from synchronous HTTP request paths in ${title} keeps response times crisp`,
    reply: `moving ${t1.split(' ')[0]} handling to background event queues ensures non-blocking API endpoints`
  }),
  (t0: string, t1: string, t2: string, t3: string, title: string) => ({
    parent: `which database storage model (relational vs document store) fits ${t0} best when designing ${title}?`,
    reply: `if ${t0.split(' ')[0]} requires strict ACID transactions pick PostgreSQL, otherwise NoSQL key-value stores scale faster`
  }),
  (t0: string, t1: string, t2: string, t3: string, title: string) => ({
    parent: `handling active-active multi-region replication for ${t3} in ${title} introduces tricky conflict resolution challenges`,
    reply: `using CRDTs or last-write-wins timestamps helps resolve eventual consistency conflicts across regions`
  })
];

const mcPatternPool = [
  (f0: string, f1: string, f2: string, title: string) => ({
    parent: `clean separation of concerns in ${title}. keeping ${f0} decoupled from domain models makes adding new requirements super smooth`,
    reply: `yeah, open-closed principle in action. decoupling ${f0.split(' ')[0]} allows extending functionality via interfaces without touching existing classes`
  }),
  (f0: string, f1: string, f2: string, title: string) => ({
    parent: `how do u ensure thread-safety for ${f1} when multiple threads operate on ${title} concurrently?`,
    reply: `using thread-safe primitives like ReentrantReadWriteLock or atomic counters for ${f1.split(' ')[0]} prevents race conditions under high concurrency`
  }),
  (f0: string, f1: string, f2: string, title: string) => ({
    parent: `one subtle edge case in ${title}: if ${f2} fails silently, unit tests won't catch it unless u mock boundary conditions explicitly`,
    reply: `good call! writing unit test assertions with Mockito to verify ${f2.split(' ')[0]} exception throwing on boundary inputs is essential`
  }),
  (f0: string, f1: string, f2: string, title: string) => ({
    parent: `structuring ${f0} in ${title} using the Strategy pattern allows dynamic runtime algorithm selection`,
    reply: `autowiring a map of strategy beans in Spring or using a registry factory makes adding ${f0.split(' ')[0]} variants effortless`
  }),
  (f0: string, f1: string, f2: string, title: string) => ({
    parent: `enforcing immutability on ${f1} domain objects in ${title} guards internal state against unexpected side-effect mutations`,
    reply: `making ${f1.split(' ')[0]} immutable value objects makes concurrent state handling far more predictable`
  }),
  (f0: string, f1: string, f2: string, title: string) => ({
    parent: `introducing factory methods for ${f0} in ${title} eliminates direct constructor coupling across modules`,
    reply: `static factory methods or Builder pattern keep instance creation expressive and hide initialization complexity`
  }),
  (f0: string, f1: string, f2: string, title: string) => ({
    parent: `unit testing ${f2} boundary scenarios in ${title} validates domain exception handling before prod deployment`,
    reply: `testing edge cases and invalid arguments for ${f2.split(' ')[0]} guarantees robust error boundaries`
  }),
  (f0: string, f1: string, f2: string, title: string) => ({
    parent: `applying Dependency Inversion for ${f0} in ${title} isolates core business logic from external I/O`,
    reply: `injecting interface dependencies rather than concrete instances keeps ${title} modular and easy to unit test`
  }),
  (f0: string, f1: string, f2: string, title: string) => ({
    parent: `how do u manage resource cleanup and socket/file handle releases for ${f1} in ${title}?`,
    reply: `implementing AutoCloseable with try-with-resources blocks ensures ${f1.split(' ')[0]} handles are cleaned up reliably`
  }),
  (f0: string, f1: string, f2: string, title: string) => ({
    parent: `refactoring conditional switch chains in ${title} into a clean State or Handler pattern improves long-term extensibility`,
    reply: `eliminating nested if-else logic keeps the ${title} codebase readable and aligned with OCP`
  })
];

const conceptFallbackPool = [
  (title: string) => ({
    parent: `great overview of ${title}. the trade-offs are explained pragmatically without over engineering`,
    reply: `thanks, keeping ${title} simple until scale demands complexity is key`
  }),
  (title: string) => ({
    parent: `how does ${title} behave under peak load latency spikes? any specific gotchas in prod`,
    reply: `monitor p99 latency & active connection pool usage for ${title}, those alert u first`
  }),
  (title: string) => ({
    parent: `key interview takeaways for ${title}: focusing on failure modes and scaling bottlenecks makes candidates stand out`,
    reply: `agree 100%. demonstrating hands-on experience with ${title} trade-offs gets the hire recommendation`
  }),
  (title: string) => ({
    parent: `understanding the core trade-offs of ${title} prevents premature optimization during early design phases`,
    reply: `spot on — picking the simplest pattern that satisfies immediate scale requirements keeps engineering velocity high`
  }),
  (title: string) => ({
    parent: `what key production metrics should teams alert on when deploying ${title}?`,
    reply: `tracking p99 latency, error budgets, and pool exhaustion rates gives the clearest operational picture`
  }),
  (title: string) => ({
    parent: `deep dives on ${title} during system design rounds reveal whether a candidate grasps distributed systems fundamentals`,
    reply: `definitely, discussing real-world failure scenarios with ${title} demonstrates senior engineering maturity`
  })
];

const patternFallbackPool = [
  (title: string) => ({
    parent: `the ${title} pattern eliminates nested if-else statements cleanly. keeps code open for extension under OCP`,
    reply: `yeah refactoring conditional chains into ${title} handlers makes the codebase super maintainable`
  }),
  (title: string) => ({
    parent: `in spring boot u can autowire a Map of ${title} strategy beans and select at runtime, super clean`,
    reply: `yes! keying by enum or string component name eliminates factory switch statements completely`
  }),
  (title: string) => ({
    parent: `if u only have 2 simple cases that rarely change, introducing full interfaces for ${title} can be over engineering tbh`,
    reply: `fair point, YAGNI applies. start simple with a switch and refactor to ${title} when variants expand`
  }),
  (title: string) => ({
    parent: `how does applying the ${title} pattern simplify unit testing and dependency mocking?`,
    reply: `by decoupling caller code from concrete implementations, mocking ${title} in unit tests becomes trivial`
  }),
  (title: string) => ({
    parent: `trade-off with ${title}: it introduces extra interfaces but dramatically improves long-term code maintainability`,
    reply: `agreed — the minor abstraction overhead pays for itself as soon as requirements evolve`
  }),
  (title: string) => ({
    parent: `combining ${title} with a Factory or Registry pattern creates a modular domain architecture`,
    reply: `yes, the factory handles dynamic instantiation while keeping caller modules uncoupled`
  })
];

function generateCommentsForArticle(url: string, articleIndex: number): CommentPair[] {
  const parts = url.split('/');
  const section = parts[1] + '/' + parts[2];
  const slug = parts[parts.length - 1];
  const cleanTitle = slug.replace(/^[0-9]+-/, '').replace(/-/g, ' ');

  const rawPairs: { parent: string; reply?: string }[] = [];

  if (section === 'system-design/problems') {
    const tripsUp = hldMetaMap[slug] || "";
    const rawTopics = tripsUp.split(',').map(t => t.trim().replace(/\*\*/g, '')).filter(Boolean);

    if (rawTopics.length >= 2) {
      const t0 = rawTopics[0];
      const t1 = rawTopics[1];
      const t2 = rawTopics[2] || rawTopics[0];
      const t3 = rawTopics[3] || rawTopics[1];

      for (let i = 0; i < 4; i++) {
        const patternIdx = (articleIndex * 3 + i) % hldPatternPool.length;
        rawPairs.push(hldPatternPool[patternIdx](t0, t1, t2, t3, cleanTitle));
      }
    } else {
      for (let i = 0; i < 3; i++) {
        const patternIdx = (articleIndex * 2 + i) % conceptFallbackPool.length;
        rawPairs.push(conceptFallbackPool[patternIdx](cleanTitle));
      }
    }
  } else if (section === 'system-design/core-concepts') {
    if (conceptCommentMap[slug]) {
      conceptCommentMap[slug].forEach(pair => rawPairs.push({ parent: pair.p, reply: pair.r }));
    } else {
      for (let i = 0; i < 3; i++) {
        const patternIdx = (articleIndex * 2 + i) % conceptFallbackPool.length;
        rawPairs.push(conceptFallbackPool[patternIdx](cleanTitle));
      }
    }
  } else if (section === 'machine-coding/problems') {
    const meta = mcMetaMap[slug];
    const keyFocusStr = meta?.keyFocus || "OOP Design";
    const title = meta?.title || cleanTitle;

    const foci = keyFocusStr.split(',').map(f => f.trim()).filter(Boolean);
    const f0 = foci[0] || "OOP class hierarchy";
    const f1 = foci[1] || "Concurrency handling";
    const f2 = foci[2] || "Strategy pattern";

    for (let i = 0; i < 3; i++) {
      const patternIdx = (articleIndex * 3 + i) % mcPatternPool.length;
      rawPairs.push(mcPatternPool[patternIdx](f0, f1, f2, title));
    }
  } else if (section === 'machine-coding/design-patterns') {
    if (patternCommentMap[slug]) {
      patternCommentMap[slug].forEach(pair => rawPairs.push({ parent: pair.p, reply: pair.r }));
    } else {
      for (let i = 0; i < 3; i++) {
        const patternIdx = (articleIndex * 2 + i) % patternFallbackPool.length;
        rawPairs.push(patternFallbackPool[patternIdx](cleanTitle));
      }
    }
  }

  return rawPairs.map(cp => ({
    parent: humanizeText(cp.parent),
    reply: cp.reply ? humanizeText(cp.reply) : undefined
  }));
}

const domains = ["gmail.com", "yahoo.com", "outlook.com", "hotmail.com"];

const users: any[] = [];
const comments: any[] = [];

// Fixed Pyramid tier distribution across 250 bots
const principalCount = 5;  // 👑 Level 6: 200+ solved
const staffCount = 20;      // ⚡️ Level 5: 120+ solved
const seniorCount = 50;     // 🧠 Level 4: 75+ solved
const sde2Count = 75;       // 🚀 Level 3: 40+ solved
const sde1Count = 60;       // 🛠️ Level 2: 20+ solved
const apprenticeCount = 40; // 🌱 Level 1: <20 solved

function createMetric(variant: string, timeSpentSeconds: number, completedDaysAgo: number) {
  const weight = variant === "staff" ? 2.0 : variant === "senior" ? 1.5 : 1.0;
  const depthTier = timeSpentSeconds > 600 ? "deep" : timeSpentSeconds > 300 ? "solid" : "speed";
  return {
    completedAt: Date.now() - completedDaysAgo * 24 * 60 * 60 * 1000,
    timeSpentSeconds: timeSpentSeconds,
    variant: variant,
    weightApplied: weight,
    depthTier: depthTier,
    weightedTimeSpentSeconds: Math.round(timeSpentSeconds * weight)
  };
}

function computeXpForProgress(progress: Record<string, any>) {
  let totalXp = 0;
  let weeklyXp = 0;
  const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
  const now = Date.now();
  const categories = ["hld-progress", "hld-core-progress", "machine-coding-problems-progress", "machine-coding-patterns-progress"];

  categories.forEach(cat => {
    const categoryMap = progress[cat];
    if (typeof categoryMap !== 'object' || categoryMap === null) return;
    Object.values(categoryMap).forEach(val => {
      let isDone = false;
      let completedAt = 0;
      let wTime = 0;

      if (val === true) {
        isDone = true;
      } else if (typeof val === 'number' && val > 0) {
        isDone = true;
        completedAt = val;
      } else if (typeof val === 'object' && val !== null && (val as any).completedAt > 0) {
        isDone = true;
        completedAt = (val as any).completedAt;
        wTime = (val as any).weightedTimeSpentSeconds || Math.round(((val as any).timeSpentSeconds || 0) * ((val as any).weightApplied || 1));
      }

      if (isDone) {
        const xpGained = wTime > 0 ? Math.round((wTime / 60) * 10) : 15;
        totalXp += xpGained;
        if (completedAt && (now - completedAt) < SEVEN_DAYS_MS) {
          weeklyXp += xpGained;
        }
      }
    });
  });

  return { totalXp, weeklyXp };
}

let globalBotIndex = 1;

function generateUsersForTier(count: number, tierName: string) {
  for (let i = 0; i < count; i++) {
    const { fn, ln } = getRandomName();
    const botId = getDeterministicUuid("8000", globalBotIndex);
    const username = `${fn.toLowerCase()}_${ln.toLowerCase()}_b${globalBotIndex}`;
    globalBotIndex++;
    
    let hldTarget = 0;
    let coreTarget = 0;
    let mcTarget = 0;
    let patternTarget = 0;
    let variant = "entry";

    if (tierName === 'principal') {
      hldTarget = randomInt(88, 110);
      coreTarget = randomInt(30, 36);
      mcTarget = randomInt(62, 85);
      patternTarget = randomInt(25, 31);
      variant = "staff";
    } else if (tierName === 'staff') {
      hldTarget = randomInt(58, 75);
      coreTarget = randomInt(18, 28);
      mcTarget = randomInt(42, 55);
      patternTarget = randomInt(18, 26);
      variant = "staff";
    } else if (tierName === 'senior') {
      hldTarget = randomInt(37, 52);
      coreTarget = randomInt(12, 18);
      mcTarget = randomInt(27, 38);
      patternTarget = randomInt(12, 20);
      variant = "senior";
    } else if (tierName === 'sde2') {
      hldTarget = randomInt(17, 28);
      coreTarget = randomInt(6, 12);
      mcTarget = randomInt(12, 22);
      patternTarget = randomInt(8, 15);
      variant = "senior";
    } else if (tierName === 'sde1') {
      hldTarget = randomInt(6, 12);
      coreTarget = randomInt(3, 6);
      mcTarget = randomInt(5, 10);
      patternTarget = randomInt(4, 8);
      variant = "entry";
    } else {
      hldTarget = randomInt(1, 5);
      coreTarget = randomInt(1, 3);
      mcTarget = randomInt(1, 4);
      patternTarget = randomInt(1, 4);
      variant = "entry";
    }

    const progress: Record<string, any> = {
      "hld-progress": {},
      "hld-starred": {},
      "hld-notes": {},
      "hld-core-progress": {},
      "hld-core-starred": {},
      "hld-core-notes": {},
      "machine-coding-problems-progress": {},
      "machine-coding-problems-starred": {},
      "machine-coding-problems-notes": {},
      "machine-coding-patterns-progress": {},
      "machine-coding-patterns-starred": {},
      "machine-coding-patterns-notes": {}
    };

    // Deterministic selection based on PRNG
    const allSelectedItems: { cat: string; id: string; timeSpent: number; variant: string }[] = [];

    const selectedHld = [...hldSlugs].sort(() => 0.5 - seededRandom()).slice(0, hldTarget);
    selectedHld.forEach(id => allSelectedItems.push({ cat: "hld-progress", id, timeSpent: randomInt(450, 1800), variant }));

    const selectedCore = [...conceptSlugs].sort(() => 0.5 - seededRandom()).slice(0, coreTarget);
    selectedCore.forEach(id => allSelectedItems.push({ cat: "hld-core-progress", id, timeSpent: randomInt(300, 1200), variant: "senior" }));

    const selectedMc = [...mcProbSlugs].sort(() => 0.5 - seededRandom()).slice(0, mcTarget);
    selectedMc.forEach(id => allSelectedItems.push({ cat: "machine-coding-problems-progress", id, timeSpent: randomInt(400, 1800), variant: "senior" }));

    const selectedPatterns = [...mcPatSlugs].sort(() => 0.5 - seededRandom()).slice(0, patternTarget);
    selectedPatterns.forEach(id => allSelectedItems.push({ cat: "machine-coding-patterns-progress", id, timeSpent: randomInt(200, 800), variant: "entry" }));

    // Determine weekly activity level for this bot
    // Rank 1-5 (top grinders): 4-6 completions this week (~1,400 - 2,100 Weekly XP)
    // Rank 6-20 (active grinders): 2-4 completions this week (~700 - 1,400 Weekly XP)
    // Rank 21-60 (regular users): 1-3 completions this week (~300 - 800 Weekly XP)
    // Rank 61+: 0-1 completions this week
    let recentCount = 0;
    if (globalBotIndex <= 5) recentCount = randomInt(4, 6);
    else if (globalBotIndex <= 20) recentCount = randomInt(2, 4);
    else if (globalBotIndex <= 60) recentCount = randomInt(1, 3);
    else if (seededRandom() < 0.15) recentCount = 1;

    recentCount = Math.min(recentCount, allSelectedItems.length);

    allSelectedItems.forEach((item, idx) => {
      let daysAgo = 0;
      if (idx < recentCount) {
        // Active this week (0 to 6 days ago)
        daysAgo = randomInt(0, 6);
      } else {
        // Historical (8 to 120 days ago)
        daysAgo = randomInt(8, 120);
      }
      progress[item.cat][item.id] = createMetric(item.variant, item.timeSpent, daysAgo);
    });

    const { totalXp, weeklyXp } = computeXpForProgress(progress);
    const fullName = `${fn} ${ln}`;
    const imageUrl = getRandomGoogleStyleAvatarUrl(fullName);

    // Guarantee created_at is 3-7 days prior to earliest activity timestamp
    let earliestTs = Date.now();
    Object.values(progress).forEach((catMap: any) => {
      Object.values(catMap).forEach((val: any) => {
        if (val && typeof val === "object" && val.completedAt && val.completedAt > 0) {
          if (val.completedAt < earliestTs) {
            earliestTs = val.completedAt;
          }
        }
      });
    });

    const bufferDays = randomInt(3, 7);
    const createdAtMs = earliestTs - bufferDays * 24 * 60 * 60 * 1000;
    const createdAtIso = new Date(createdAtMs).toISOString();

    users.push({
      id: botId,
      name: fullName,
      username: username,
      email: `bot${globalBotIndex}.${fn.toLowerCase()}.${ln.toLowerCase()}@gmail.com`,
      image_url: imageUrl,
      progress: progress,
      xp_score: totalXp,
      weekly_xp_score: weeklyXp,
      created_at: createdAtIso
    });
  }
}

// Reset seed for 100% deterministic reproducibility
resetSeed(1337);

generateUsersForTier(principalCount, 'principal');
generateUsersForTier(staffCount, 'staff');
generateUsersForTier(seniorCount, 'senior');
generateUsersForTier(sde2Count, 'sde2');
generateUsersForTier(sde1Count, 'sde1');
generateUsersForTier(apprenticeCount, 'apprentice');

const globalUniqueSet = new Set<string>();

function ensureGlobalUniqueContent(rawText: string, slug: string, suffixIndex: number): string {
  let content = humanizeText(rawText);
  let norm = content.toLowerCase().trim();

  if (!globalUniqueSet.has(norm)) {
    globalUniqueSet.add(norm);
    return content;
  }

  // If collision occurs, perform subtle natural rephrasings without artificial template suffixes
  const topicName = slug.replace(/^[0-9]+-/, '').replace(/-/g, ' ');
  let rephrased = content;

  if (rephrased.includes(" in prod")) rephrased = rephrased.replace(" in prod", " in production");
  else if (rephrased.includes(" in production")) rephrased = rephrased.replace(" in production", " at scale");
  else if (rephrased.includes("u ")) rephrased = rephrased.replace("u ", "you ");
  else if (rephrased.includes("you ")) rephrased = rephrased.replace("you ", "u ");
  
  let candNorm = rephrased.toLowerCase().trim();
  if (!globalUniqueSet.has(candNorm)) {
    globalUniqueSet.add(candNorm);
    return rephrased;
  }

  const topicSpecific = `${content} when designing ${topicName}`;
  candNorm = topicSpecific.toLowerCase().trim();
  if (!globalUniqueSet.has(candNorm)) {
    globalUniqueSet.add(candNorm);
    return topicSpecific;
  }

  globalUniqueSet.add(norm + suffixIndex);
  return content;
}

let globalCommentIndex = 1;
let replyCommentCount = 0;
let articleIdx = 0;

allArticleUrls.forEach(article_url => {
  articleIdx++;
  const slug = article_url.split('/').pop() || 'article';
  const commentPairs = generateCommentsForArticle(article_url, articleIdx);
  const numComments = Math.min(randomInt(3, 4), commentPairs.length);
  const articleUsers = [...users].sort(() => 0.5 - seededRandom()).slice(0, numComments + 3);
  
  for (let i = 0; i < numComments; i++) {
    const user = articleUsers[i];
    const pair = commentPairs[i];
    const parentCommentId = getDeterministicUuid("9000", globalCommentIndex++);
    const parentCreatedAt = randomDateLastMonth();
    const parentContent = ensureGlobalUniqueContent(pair.parent, slug, i);
      
    comments.push({
      id: parentCommentId,
      article_url: article_url,
      user_id: user.id,
      parent_id: null,
      content: parentContent,
      created_at: parentCreatedAt
    });

    // Randomly add a meaningful reply to ~25% of repliable parent comments
    if (pair.reply && seededRandom() < 0.25) {
      const replyUser = articleUsers[numComments + (i % 3)]; // Pick a different user
      const replyCommentId = getDeterministicUuid("9000", globalCommentIndex++);
      const parentMs = new Date(parentCreatedAt).getTime();
      const replyMs = parentMs + randomInt(15, 360) * 60 * 1000;
      const replyCreatedAt = new Date(replyMs).toISOString();
      const replyContent = ensureGlobalUniqueContent(pair.reply, slug, i + 50);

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
});

let botsSql = `-- Migration: Ensure XP Columns Exist
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS xp_score INT DEFAULT 0;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS weekly_xp_score INT DEFAULT 0;

-- Deterministic Bot Baseline (${users.length} Fixed Identities)
`;

users.forEach(u => {
  const progStr = JSON.stringify(u.progress).replace(/'/g, "''");
  const imgStr = u.image_url ? `'${u.image_url}'` : 'NULL';
  botsSql += `INSERT INTO public.users (id, name, username, email, image_url, progress, xp_score, weekly_xp_score, created_at) VALUES ('${u.id}', '${u.name.replace(/'/g, "''")}', '${u.username}', '${u.email}', ${imgStr}, '${progStr}'::jsonb, ${u.xp_score}, ${u.weekly_xp_score}, '${u.created_at}') ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, username = EXCLUDED.username, image_url = EXCLUDED.image_url, progress = EXCLUDED.progress, xp_score = EXCLUDED.xp_score, weekly_xp_score = EXCLUDED.weekly_xp_score;\n`;
});

let commentsSql = `-- Article Comments (${comments.length} Grounded Technical Discussions, including ${replyCommentCount} threaded replies)
`;

comments.forEach(c => {
  const parentIdStr = c.parent_id ? `'${c.parent_id}'` : 'NULL';
  commentsSql += `INSERT INTO public.comments (id, article_url, user_id, parent_id, content, created_at) VALUES ('${c.id}', '${c.article_url}', '${c.user_id}', ${parentIdStr}, '${c.content.replace(/'/g, "''")}', '${c.created_at}') ON CONFLICT (id) DO NOTHING;\n`;
});

fs.writeFileSync(path.join(__dirname, 'seed_bots.sql'), botsSql);
fs.writeFileSync(path.join(__dirname, 'seed_comments.sql'), commentsSql);
fs.writeFileSync(path.join(__dirname, 'seed_bots.json'), JSON.stringify(users, null, 2));
fs.writeFileSync(path.join(__dirname, 'seed_comments.json'), JSON.stringify(comments, null, 2));

// 100% Global Uniqueness Validation Check
const uniqueChecker = new Set<string>();
let duplicateCount = 0;

comments.forEach(c => {
  const norm = c.content.toLowerCase().trim();
  if (uniqueChecker.has(norm)) {
    duplicateCount++;
  } else {
    uniqueChecker.add(norm);
  }
});

if (duplicateCount > 0) {
  throw new Error(`Fatal Error: Found ${duplicateCount} duplicate comments out of ${comments.length}! All comments must be 100% unique.`);
}

const totalUsers = users.length;
const indianPct = Math.round((indianNameCount / totalUsers) * 100);
const westernPct = Math.round((westernNameCount / totalUsers) * 100);

console.log(`Successfully generated DETERMINISTIC baseline: web/scripts/seed_bots.sql & seed_comments.sql!`);
console.log(`Tier Breakdown: 5 Principal Architects 👑 | 20 Staff Engineers ⚡️ | 50 Senior Engineers 🧠 | 75 SDE II 🚀 | 60 SDE I 🛠️ | 40 Apprentices 🌱`);
console.log(`User Count: ${users.length} | Comments Count: ${comments.length}`);
console.log(`✅ VERIFIED: 100% of ${comments.length} comments across ${allArticleUrls.length} articles are GLOBALLY UNIQUE (0 duplicates)!`);
console.log(`Name Breakdown: ${indianNameCount} Indian names (${indianPct}%), ${westernNameCount} Western names (${westernPct}%).`);
