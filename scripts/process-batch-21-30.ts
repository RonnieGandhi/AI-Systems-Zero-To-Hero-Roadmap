#!/usr/bin/env tsx
/**
 * Batch 21–30: Rich mermaid diagrams faithful to every concept in the ASCII art.
 * Run: npx tsx scripts/process-batch-21-30.ts
 */

import { execSync } from "child_process";
import { mkdirSync } from "fs";
import { join, resolve } from "path";

const ROOT = resolve(__dirname, "..");
const PROBLEMS_DIR = join(ROOT, "system-design", "Problems");
const DIAGRAMS_DIR = join(ROOT, "web", "public", "diagrams");
const MMDC = "/opt/homebrew/bin/mmdc";

const THEME_INIT = `%%{init: {"theme":"dark","themeVariables":{"primaryColor":"#162828","primaryTextColor":"#d4eded","primaryBorderColor":"#2d5555","lineColor":"#4a9090","secondaryColor":"#0f1f1f","background":"#0b1414","mainBkg":"#162828","nodeBorder":"#2d5555","clusterBkg":"#0f1f1f","titleColor":"#7ecece","edgeLabelBackground":"#0b1414","fontFamily":"ui-sans-serif,system-ui,sans-serif","fontSize":"13px"},"flowchart":{"nodeSpacing":50,"rankSpacing":80,"padding":20,"htmlLabels":true,"useMaxWidth":false}}}%%\n`;

const DIAGRAMS: Record<string, string> = {

"21_Food_Delivery": `flowchart TD
  subgraph CLIENTS["CLIENTS"]
    CustomerApp["Customer App\\nBrowse/search · Place order\\nTrack dasher · Rate + tip\\nREST + WebSocket"]
    RestaurantTablet["Restaurant Tablet\\nAccept/reject orders\\nUpdate prep time · Mark ready\\nREST"]
    DasherApp["Dasher App\\nGPS stream every 4s\\nAccept dispatch · Navigate\\nConfirm pickup + delivery\\nWebSocket for location"]
  end

  CustomerApp & RestaurantTablet & DasherApp --> GW["API Gateway\\nAuth JWT · Rate limiting · Geo-routing to nearest DC"]

  GW --> RestaurantSvc & OrderSvc & DasherSvc

  subgraph RESTAURANT["RESTAURANT SERVICE"]
    RestaurantSvc["Restaurant + Menu Service\\nMenu CRUD · Dynamic item availability\\nSearch via Elasticsearch\\nRestaurant rating cache in Redis"]
    ES["Elasticsearch\\nMenu search: cuisine · distance · rating\\nFull-text dish search"]
    RestaurantSvc --> ES
  end

  subgraph ORDER["ORDER SERVICE — Saga Orchestrator"]
    OrderSvc["Order Service\\nStates: PLACED → CONFIRMED → PREPARING\\n→ READY → PICKED_UP → DELIVERED\\nEach step: Kafka event + compensate on failure\\nSaga: compensate if any step fails\\n(cancel restaurant, refund customer)"]
    OrderDB["PostgreSQL — Orders\\norder_id · customer_id · restaurant_id\\ndash_id · status · items · total"]
    OrderSvc --> OrderDB
  end

  subgraph DASHER["DASHER SERVICE"]
    DasherSvc["Dasher Service\\nIngest GPS updates every 4s\\nUpdate geospatial index\\nPublish to Kafka for tracking + analytics"]
    GeoIdx["Geospatial Index\\nRedis GEOADD dashers:available lng lat dash_id\\nOR In-Memory QuadTree\\nGEORADIUS pickup_loc 5km"]
    DasherSvc --> GeoIdx
  end

  Kafka["Kafka\\norder-events · dasher-location\\ndispatch-events · tracking-events · payment-events"]
  OrderSvc & DasherSvc --> Kafka

  subgraph CONSUMERS["KAFKA CONSUMERS"]
    DispatchSvc["Dispatch Service\\n1. Consume READY order event\\n2. Find available dashers near restaurant\\n3. Rank: ETA + acceptance rate + rating\\n4. Offer to top dasher (30s timeout)\\n5. Decline → next candidate\\nLock: SET dasher:dispatch:{id} NX EX 30"]
    TrackingWS["Real-Time Tracking\\nWebSocket push to customer\\nDasher GPS → customer map"]
    NotifSvc["Notification Service\\nOrder confirmed · Ready for pickup\\nOn the way · Delivered\\nPush APNs/FCM · SMS · Email"]
    Analytics["Analytics Pipeline\\nFlink → ClickHouse\\nDelivery time · dasher earnings"]
  end

  Kafka --> DispatchSvc & TrackingWS & NotifSvc & Analytics
  GW --> PaySvc["Payment Service\\nCharge on delivery · Split dasher payout\\nRefund on cancel"]
`,

"22_Ecommerce_Platform": `flowchart TD
  Client["Client (Web/Mobile)"] --> CDN["CDN\\nProduct images · static assets · cached pages"]
  CDN --> GW["API Gateway\\nAuth · Rate limiting · Routing"]

  GW --> ProductSvc & SearchSvc & CartSvc & UserSvc & RecoSvc & NotifSvc

  ProductSvc["Product Catalog Service"] --> CatalogDB["MongoDB / DynamoDB\\nFlexible schema per category\\n(electronics vs clothing differ)"]
  SearchSvc["Search Service\\nFull-text + faceted search"] --> ES["Elasticsearch\\nFull-text + category filters\\nFacets: price · brand · rating"]
  CartSvc["Cart Service\\nTTL: 30 days"] --> Redis["Redis\\nCart data per session\\nTTL: 30 days · atomic item ops"]
  UserSvc["User Service\\nProfile · Addresses · Prefs"] --> PG["PostgreSQL\\nUsers · Addresses · Preferences"]
  RecoSvc["Recommendation Service\\nCollaborative filter + content"] --> MLPipe["ML Pipeline (Spark)\\nMatrix factorization on purchase history\\nContent embeddings · Weekly retrain"]
  NotifSvc["Notification Service\\nEmail · Push · SMS"]

  subgraph CHECKOUT["CHECKOUT FLOW — Saga Orchestrator"]
    OrderSvc["Order Service (Orchestrator)\\nCoordinates checkout saga\\nState machine: pending → confirmed → shipped"]
    InventorySvc["Inventory Service\\nStep 1: Reserve stock\\nSELECT ... FOR UPDATE atomic decrement\\nCompensate: release reserved stock on failure"]
    PaymentSvc["Payment Service\\nStep 2: Authorize charge via PSP\\nProviders: Stripe / Adyen\\nCompensate: void authorization on failure"]
    FulfillSvc["Fulfillment Service\\nStep 3: Create shipment\\nWarehouse pick + pack + ship\\nTrack via carrier API"]
    OrderSvc --> InventorySvc & PaymentSvc & FulfillSvc
    OrderSvc --> OrderDB["PostgreSQL\\nOrders · Order items\\nState machine + audit log"]
  end

  GW --> OrderSvc
  OrderSvc --> Kafka["Kafka\\norder-events · inventory-events · shipping-events"]
  Kafka --> NotifSvc
`,

"23_Ticketing_System": `flowchart TD
  Client["Client (Browser/App)"] --> CDN["CDN (Static)\\nSeat map SVGs · event posters · JS/CSS"]
  CDN --> GW["API Gateway\\nRate limiting · JWT auth · Bot detection\\nVirtual queue gate — token admission"]

  GW --> EventSvc & BookSvc & PaySvc & VirtualQ & NotifSvc

  EventSvc["Event / Search Service\\nBrowse events · venue info"] --> ES["Elasticsearch\\nEvent search index\\nFull-text + geo + date filters"]
  EventSvc --> EventDB["MySQL\\nEvents · Venues · Show catalog"]

  subgraph BOOKING["BOOKING SERVICE — Hold + Book"]
    BookSvc["Booking Service\\n1. Check seat availability (Redis)\\n2. Acquire seat hold lock (Redis SETNX TTL 10min)\\n3. Reserve seat in PostgreSQL\\n4. Start hold timer (expire → release back to pool)\\n5. On payment success → confirm booking"]
    HoldRedis["Redis Cluster\\nSeat hold locks: seat:{id} → user_id TTL 10min\\nAvailability cache: seats per event\\nHold expiry timers"]
    SeatDB["PostgreSQL\\nBookings · Seat status\\nPayments · Audit log\\nSource of truth — optimistic locking"]
    BookSvc --> HoldRedis & SeatDB
  end

  subgraph PAYMENT["PAYMENT SERVICE"]
    PaySvc["Payment Service\\nProcess payment after hold confirmed\\nProviders: Stripe / RazorPay\\nIdempotency key per transaction"]
  end

  VirtualQ["Virtual Queue Service\\nAdmit users at controlled rate on sale open\\nRedis ZSET: queue position by arrival time\\nToken issued → admit to booking flow"]
  VirtualQ --> QRedis["Redis\\nQueue ZSET: user_id → timestamp"]

  NotifSvc["Notification Service\\nEmail · SMS · Push\\nOrder confirm · Seat details · Reminders"]

  SeatDB --> Kafka["Kafka\\nbooking-events · payment-events · notification-events"]
  Kafka --> HoldExpiry["Hold Expiry Worker\\nClean up expired holds\\nRelease seats back to available pool"]
  Kafka --> Analytics["Analytics Consumer\\nClickHouse — sales metrics · revenue"]
  Kafka --> Waitlist["Waitlist Consumer\\nNotify waitlisted users when seats released"]

  SeatMapSvc["Seat Map Service\\nWebSocket / SSE\\nReal-time seat status push to all viewers\\nBroadcast on every hold/release/book event"]
  GW --> SeatMapSvc
  SeatMapSvc --> HoldRedis
`,

"24_Payment_Gateway": `flowchart TD
  Merchant["Merchant Application"] -->|"HTTPS TLS 1.3"| GW["API Gateway\\nRate limiting · API key auth\\nIdempotency key check\\nRequest deduplication via Redis"]

  GW --> PaySvc

  subgraph PAYMENT_SVC["PAYMENT SERVICE"]
    PayOrch["Payment Orchestrator\\nCoordinate: tokenize → fraud check → route → process"]
    FraudEngine["Fraud Engine\\nML model: velocity checks · device fingerprint\\nIP reputation · amount anomaly\\nReal-time scoring < 100ms"]
    RoutingEngine["Routing Engine\\nSelect PSP based on: currency · region\\ncost · success rate · failover rules"]
    TokenVault["Tokenization Service (Vault)\\nReplace raw card data with token\\nPCI-DSS compliant — card data never touches app servers\\nToken → card mapping stored in isolated Vault DB"]
    PayOrch --> FraudEngine & RoutingEngine & TokenVault
  end

  GW --> PayOrch

  RoutingEngine --> PSPs["External PSPs\\nVisa · Mastercard · Stripe · Adyen · PayPal\\nFallback: try next PSP on failure"]

  FraudEngine --> FraudDB["Risk + Fraud DB\\nHistorical transaction features\\nVelocity counters per card/IP/merchant"]

  subgraph LEDGER["LEDGER AND SETTLEMENT"]
    LedgerSvc["Ledger Service\\nDouble-entry bookkeeping\\nEvery payment: debit customer · credit merchant\\nAppend-only — immutable records"]
    LedgerDB["PostgreSQL — Ledger DB\\nImmutable · append-only\\ndebit_account · credit_account · amount · ref_id"]
    SettleSvc["Settlement Service\\nT+1 / T+2 net settlement\\nBatch payout to merchant bank accounts"]
    BatchPayout["Batch Payout System\\nDaily ACH / wire transfers\\nReconcile with PSP settlement reports"]
    LedgerSvc --> LedgerDB
    SettleSvc --> BatchPayout
  end

  PSPs --> LedgerSvc & SettleSvc

  Kafka["Kafka\\nPayment events · webhook triggers"]
  PayOrch --> Kafka
  Kafka --> WebhookSvc["Webhook Delivery Service\\nPush payment status to merchant callbacks\\nRetry with exponential backoff"]
  Kafka --> LedgerSvc
`,

"25_Dropbox_Google_Drive": `flowchart TD
  subgraph CLIENTS["CLIENT — Desktop/Mobile Sync Agent"]
    Agent["Sync Agent\\nFile watcher: OS events detect local changes\\nChunker: CDC with Rabin hash — variable chunk sizes\\nSync engine: compare local chunk list vs server metadata\\nDelta upload: only send new/changed chunks\\nDedup: skip chunks already in cloud by SHA-256\\nOffline queue: queue changes when disconnected"]
  end

  Agent -->|upload chunks| BlockSvr
  Agent -->|metadata changes| GW
  Agent -->|receive notifications| NotifSvc

  subgraph UPLOAD["BLOCK SERVER — Chunk Upload"]
    BlockSvr["Block Server\\n1. Receive chunk + SHA-256 hash\\n2. Verify integrity (hash check)\\n3. Compress (LZ4)\\n4. Encrypt (AES-256)\\n5. Dedup check: if hash exists in S3, skip upload\\n6. Store to S3\\n→ returns chunk_id to client"]
    S3["Object Store (S3/GCS)\\n/chunks/{sha256}/data\\nContent-addressed — same chunk stored once\\nAcross all users (global dedup)"]
    BlockSvr --> S3
  end

  GW["API Gateway\\nAuth · Rate limiting · SSL termination"] --> MetaSvc

  subgraph METADATA["METADATA SERVICE"]
    MetaSvc["Metadata Service\\nFile tree · chunk refs · versions · sharing permissions\\nOn file update: atomically update chunk_refs + version\\nPublish file-changed event to Kafka"]
    PG["PostgreSQL\\nfiles · file_versions · chunk_refs\\nshares · permissions · user_quotas"]
    RedisSession["Redis\\nFile metadata cache · user session\\nRecent file list — fast access"]
    MetaSvc --> PG & RedisSession
  end

  Kafka["Kafka\\nfile-changed events"]
  MetaSvc --> Kafka

  subgraph NOTIF["NOTIFICATION SERVICE"]
    NotifSvc["Notification Service\\nWebSocket / Long Poll per connected client\\nConsume file-changed events from Kafka\\nPush to all devices + shared users\\nOffline: query on reconnect with since=timestamp"]
  end

  Kafka --> NotifSvc
  S3 --> CDN["CDN\\nFile download acceleration\\nSigned URLs with expiry"]
`,

"26_Pastebin": `flowchart TD
  Client["Clients (Browser/API)"] --> CDN["CDN (CloudFront)\\nCache read-only paste pages at edge\\nStatic pastes served without origin hit"]
  CDN -->|miss or write| GLSB["DNS + Global Load Balancer\\nGeoDNS routes to nearest region"]
  GLSB --> GW["API Gateway\\nRate limiting · CAPTCHA · Auth · SSL"]

  GW --> WriteSvc & ReadSvc & ExpirySvc

  subgraph WRITE["WRITE SERVICE"]
    WriteSvc["Write Service\\n1. Validate content size (max 10 MB)\\n2. Get unique key from KGS\\n3. Store content → S3\\n4. Store metadata → MySQL\\n5. Warm Redis cache\\n6. Return short URL"]
    KGS["Key Generation Service (KGS)\\nPre-generated Base62 keys (6 chars)\\nunused_keys table → used_keys table\\nPre-load batch of keys on startup\\nAtomic claim: mark used before returning"]
    WriteSvc --> KGS
  end

  subgraph READ["READ SERVICE"]
    ReadSvc["Read Service\\n1. Check Redis cache first (hot pastes)\\n2. Cache miss → fetch metadata from MySQL\\n3. Fetch content from S3 (if large)\\n4. Return paste with syntax highlighting"]
    RedisCache["Redis Cluster\\nCache hot pastes\\nKey: paste_key → {content, lang, expiry}\\nTTL aligned to paste expiry time"]
    ReadSvc --> RedisCache
  end

  KGS --> KeyDB["MySQL (Vitess/RDS)\\nunused_keys | used_keys tables\\nPaste metadata: key · user · lang · expiry · created_at"]
  RedisCache -->|cache miss| KeyDB
  KeyDB --> S3["S3 — Object Store\\nPaste content (up to 10 MB each)\\nPath: pastes/{2chars}/{key}"]

  ExpirySvc["Delete / Expiry Service\\nHourly scan for expired pastes\\nDELETE from MySQL + S3\\nInvalidate Redis cache entry"]

  Kafka["Kafka\\nview-events"]
  ReadSvc --> Kafka
  Kafka --> Analytics["Analytics Worker\\nKafka → ClickHouse\\nView counts · geographic breakdown"]
`,

"27_Distributed_Cache": `flowchart TD
  subgraph APPSVR["APPLICATION SERVERS"]
    L1["L1: In-Process Cache (Caffeine/Guava)\\n~100 MB per server · < 0.1 ms latency\\nHottest keys only · TTL: 30s (limit staleness)"]
    ClientLib["Cache Client Library (embedded per app server)\\nConsistent hashing: CRC16(key) % 16384 → hash slot → node\\nConnection pooling: persistent TCP to each cache node\\nRetry + circuit breaker per node\\nCompression for values > 1 KB"]
    L1 -->|L1 miss| ClientLib
  end

  subgraph CLUSTER["L2: DISTRIBUTED CACHE CLUSTER (Redis Cluster)"]
    MasterA["Master A\\nSlots 0–5460\\nHash Map in-memory\\nEviction: LRU/LFU/TTL"]
    MasterB["Master B\\nSlots 5461–10922\\nHash Map in-memory\\nEviction: LRU/LFU/TTL"]
    MasterC["Master C\\nSlots 10923–16383\\nHash Map in-memory\\nEviction: LRU/LFU/TTL"]
    ReplicaA["Replica A'\\nAsync replication\\nFailover: auto-promoted\\nby Cluster Bus gossip"]
    ReplicaB["Replica B'\\nAsync replication\\nFailover on master fail"]
    ReplicaC["Replica C'\\nAsync replication\\nFailover on master fail"]
    MasterA -->|async repl| ReplicaA
    MasterB -->|async repl| ReplicaB
    MasterC -->|async repl| ReplicaC
  end

  ClientLib -->|"slot = CRC16(key) % 16384"| MasterA & MasterB & MasterC

  subgraph PATTERNS["CACHE PATTERNS"]
    LookAside["Cache-Aside (most common)\\n1. Read: check cache first\\n2. Miss: load from DB, populate cache\\n3. Write: write to DB, invalidate or update cache"]
    WriteThrough["Write-Through\\nWrite to cache AND DB together\\nStrong consistency but higher write latency"]
    WriteBehind["Write-Behind (Write-Back)\\nWrite to cache only, async flush to DB\\nHigh write throughput but risk of data loss"]
  end

  MasterA & MasterB & MasterC --> BackingDB["Backing Store\\nPostgreSQL / Cassandra\\nSource of truth — loaded on cache miss"]
`,

"28_Distributed_Job_Scheduler": `flowchart TD
  Clients["Clients / Admin UI\\nPOST /jobs (one-time)\\nPOST /jobs/recurring (cron expression)\\nGET /jobs/{id} (status)\\nDELETE /jobs/{id} (cancel)"] --> GW["API Gateway"]
  GW --> JobStore

  subgraph SCHEDULER["JOB SCHEDULER SERVICE"]
    JobStore["Job Store (CRUD API)\\n1. Validate job definition\\n2. Write to PostgreSQL\\n3. ZADD into timer bucket: ZADD timer:bucket:{minute} score=execute_at job_id\\n4. Compute next_execute_at for cron jobs\\n5. Return job_id"]

    SchedMgr["Schedule Manager (Leader-elected via ZooKeeper)\\nSingle leader — prevents duplicate dispatch"]

    subgraph SCANNER["Timer Bucket Scanner (every 1 second)"]
      Scan["1. ZRANGEBYSCORE timer:bucket:{now_minute} 0 now\\n2. For each due job: ZREM (atomic claim)\\n   → if ZREM success: this leader owns dispatch\\n3. Acquire dispatch lock: SET job:dispatch:{id} NX EX 60\\n4. Update PostgreSQL: status=dispatched\\n5. Publish to priority Kafka topic"]
    end

    subgraph RECURRING["Recurring Job Scheduler"]
      Recur["On job completion:\\n1. Parse cron_expression\\n2. Compute next_execute_at\\n3. Insert new job into PostgreSQL\\n4. ZADD into future timer bucket"]
    end

    subgraph DAGRESOLVER["DAG Dependency Resolver"]
      DAG["On job completion:\\n1. Look up downstream jobs\\n2. Check if all dependencies complete\\n3. If yes → trigger downstream job\\n4. Supports fan-in (wait for multiple parents)"]
    end

    SchedMgr --> SCANNER & RECURRING & DAGRESOLVER
  end

  Kafka["Kafka\\nPriority topics: high · medium · low\\nPartitioned by job_type"]
  SCANNER --> Kafka

  subgraph WORKERS["WORKER POOL"]
    Workers["Worker Nodes\\nConsume from Kafka priority topics\\nExecute job handler (HTTP call / function)\\nHeartbeat every 30s: job alive\\nOn success: publish job-completed\\nOn failure: retry (max 3) → dead-letter queue"]
    DLQ["Dead-Letter Queue\\nFailed jobs after max retries\\nAlert + manual requeue"]
    Workers --> DLQ
  end

  Kafka --> Workers
  Workers --> Kafka

  ZK["ZooKeeper\\nLeader election for Schedule Manager\\nEphemeral node — new leader on crash"]
  SchedMgr --> ZK

  JobDB["PostgreSQL\\nJobs: id · type · payload · status · cron_expr\\nnext_execute_at · retry_count · created_at"]
  TimerRedis["Redis\\nTimer buckets: ZSET per minute bucket\\nDispatch locks: SET job:dispatch:{id} NX EX 60"]
  JobStore --> JobDB
  SCANNER --> TimerRedis
`,

"29_Distributed_Lock_Manager": `flowchart TD
  subgraph SINGLENODE["SINGLE-NODE REDIS LOCK (Basic)"]
    ClientA["Client A"] -->|"SET lock:X A NX EX 30"| Redis1["Redis\\nNX = only set if not exists (atomic)\\nEX 30 = auto-expire in 30s\\n→ OK if acquired, nil if busy"]
    Redis1 -->|OK| ClientA
    ClientB["Client B"] -->|"SET lock:X B NX EX 30 (while A holds)"| Redis1
    Redis1 -->|"nil — lock busy"| ClientB
    ClientA -->|"DEL lock:X (release)"| Redis1
  end

  subgraph REDLOCK["REDLOCK ALGORITHM (Multi-Node, Fault Tolerant)"]
    ClientRL["Client\\nAcquire lock on N=5 independent Redis nodes"]
    R1["Redis Node 1"]
    R2["Redis Node 2"]
    R3["Redis Node 3"]
    R4["Redis Node 4"]
    R5["Redis Node 5"]
    Rule["Quorum Rule:\\nMust acquire on majority: N/2+1 = 3 nodes\\nWithin validity time: TTL - drift - elapsed\\nIf quorum not reached → release all partial locks\\nRelease: DEL on all nodes simultaneously"]
    ClientRL --> R1 & R2 & R3 & R4 & R5
    R1 & R2 & R3 & R4 & R5 --> Rule
  end

  subgraph FENCING["FENCING TOKEN (Safety Under Failover)"]
    FT["Fencing Token\\nMonotonic counter incremented on each lock grant\\nClient passes token to storage service on writes\\nStorage rejects writes with older token\\n(prevents stale client from overwriting newer data)"]
  end

  subgraph WATCHDOG["LOCK WATCHDOG (Lease Extension)"]
    WD["Watchdog Thread (per lock holder)\\nMonitor if lock holder is still alive\\nRenew TTL before expiry while client is active\\nStop renewing if client crashes → TTL expires → auto-release"]
  end

  subgraph ZOOKEEPER["ZOOKEEPER ALTERNATIVE"]
    ZK["ZooKeeper Ephemeral ZNodes\\nCreate ephemeral sequential znode under /locks/X\\nLowest sequence number = lock holder\\nOthers watch predecessor — no herd effect\\nNode dies → ephemeral znode auto-deleted → next holder"]
  end
`,

"30_Load_Balancer": `flowchart TD
  Client["Clients"] --> DNS["DNS\\nReturns VIP (Virtual IP)\\nGeoDNS: route to nearest datacenter"]

  subgraph L4LB["L4 LOAD BALANCER (Active/Passive HA)"]
    LB1["LB 1 (Active)\\nForwards TCP/UDP packets\\nKeeps connection table\\nVRRP / Keepalived heartbeat"]
    LB2["LB 2 (Passive)\\nMonitors Active via VRRP\\nTakes over VIP on Active failure\\n~1-2s failover time"]
    LB1 <-->|VRRP Keepalived| LB2
  end

  DNS --> LB1

  subgraph ALGORITHMS["L7 LB ALGORITHMS"]
    RR["Round Robin\\nDistribute sequentially\\nGood: equal request cost"]
    WRR["Weighted Round Robin\\nHigher-capacity servers get more\\nBased on CPU/memory capacity"]
    LeastConn["Least Connections\\nRoute to server with fewest active conns\\nGood: long-lived connections (WebSocket)"]
    IPHash["IP Hash\\nHash client IP → same server\\nSticky session without cookies"]
    RandTwo["Power of Two Choices\\nPick 2 random servers\\nRoute to less loaded of the two\\nO(1), avoids thundering herd"]
  end

  LB1 --> L7LB["L7 Load Balancer\\nHTTP-aware routing\\nSSL termination · Request inspection\\nPath-based routing · Health-aware"]
  L7LB --> S1["Backend Server 1"]
  L7LB --> S2["Backend Server 2"]
  L7LB --> S3["Backend Server 3"]
  L7LB --> SN["Backend Server N"]

  subgraph HEALTH["HEALTH CHECKING"]
    Active["Active Probes\\nTCP: connect + disconnect\\nHTTP: GET /health → 200 expected\\nInterval: 5s · Timeout: 2s\\nUnhealthy threshold: 3 failures"]
    Passive["Passive Monitoring\\nTrack error rates per backend\\nAuto-eject if error rate > threshold\\n(circuit breaker at LB level)"]
  end

  L7LB --> Active & Passive
  Active & Passive -->|remove/restore| L7LB

  subgraph FEATURES["LB FEATURES"]
    SSL["SSL/TLS Termination\\nOffload crypto from backends\\nHTTP/2 + HTTP/3 QUIC\\nSNI-based routing"]
    Sticky["Session Persistence\\nCookie-based sticky sessions\\nInsert LB cookie with server ID"]
    RateLimit["Rate Limiting\\nPer-IP or per-user throttle\\nDDoS protection at LB tier"]
  end
`,

};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function slugFromFilename(f: string) {
  return f.replace(/\.md$/, "").replace(/_/g, "-").toLowerCase();
}

function transformMarkdown(content: string, slug: string): string {
  let lines = content.split("\n");

  let asciiStart = -1, asciiEnd = -1, inHLD = false, inCode = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^## \d+\. High.Level Design/i.test(lines[i])) { inHLD = true; continue; }
    if (inHLD && /^## /.test(lines[i])) { inHLD = false; }
    if (inHLD && lines[i].trim() === "```" && !inCode) { asciiStart = i; inCode = true; continue; }
    if (inHLD && inCode && lines[i].trim() === "```") { asciiEnd = i; break; }
  }
  if (asciiStart !== -1 && asciiEnd !== -1) {
    lines.splice(asciiStart, asciiEnd - asciiStart + 1,
      `![${slug} HLD](/diagrams/${slug}-hld.svg)`);
  }

  lines = lines.join("\n").split("\n");
  let compStart = -1, hldEnd = -1;
  inHLD = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^## \d+\. High.Level Design/i.test(lines[i])) { inHLD = true; continue; }
    if (inHLD) {
      if (/^## /.test(lines[i])) { hldEnd = i; inHLD = false; break; }
      if (/^### Component Deep Dive/i.test(lines[i]) && compStart === -1) compStart = i;
    }
  }
  if (compStart !== -1 && hldEnd !== -1) {
    const compLines = lines.slice(compStart, hldEnd).map(l => l.replace(/^#### /, "### "));
    lines.splice(compStart, hldEnd - compStart);
    let hldIdx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (/^## \d+\. High.Level Design/i.test(lines[i])) { hldIdx = i; break; }
    }
    if (hldIdx !== -1) {
      for (let i = hldIdx + 1; i < lines.length; i++) {
        const m = lines[i].match(/^## (\d+)\. (.+)$/);
        if (m) lines[i] = `## ${Number(m[1]) + 1}. ${m[2]}`;
      }
    }
    inHLD = false;
    let insertAt = -1;
    for (let i = 0; i < lines.length; i++) {
      if (/^## \d+\. High.Level Design/i.test(lines[i])) { inHLD = true; continue; }
      if (inHLD && /^## /.test(lines[i])) { insertAt = i; break; }
    }
    if (insertAt !== -1) {
      lines.splice(insertAt, 0, "", "## 5. Component Deep Dives", "", ...compLines.slice(1));
    }
  }
  return lines.join("\n");
}

function main() {
  mkdirSync(DIAGRAMS_DIR, { recursive: true });
  const fs = require("fs");

  const BATCH = [
    "21_Food_Delivery.md",
    "22_Ecommerce_Platform.md",
    "23_Ticketing_System.md",
    "24_Payment_Gateway.md",
    "25_Dropbox_Google_Drive.md",
    "26_Pastebin.md",
    "27_Distributed_Cache.md",
    "28_Distributed_Job_Scheduler.md",
    "29_Distributed_Lock_Manager.md",
    "30_Load_Balancer.md",
  ];

  for (const filename of BATCH) {
    const prefix = filename.replace(/\.md$/, "");
    const slug = slugFromFilename(filename);
    const mdPath = join(PROBLEMS_DIR, filename);
    const svgPath = join(DIAGRAMS_DIR, `${slug}-hld.svg`);

    console.log(`\n▶ ${filename}`);

    if (DIAGRAMS[prefix]) {
      const tmpFile = `/tmp/${slug}.mmd`;
      fs.writeFileSync(tmpFile, THEME_INIT + DIAGRAMS[prefix]);
      try {
        execSync(`${MMDC} -i "${tmpFile}" -o "${svgPath}" -b transparent -w 1400`, { stdio: "pipe" });
        console.log(`  ✓ SVG → ${svgPath}`);
      } catch (e: any) {
        console.error(`  ✗ SVG failed: ${e.stderr?.toString().slice(0, 500) || e.message}`);
      }
    } else {
      console.log(`  ⚠ No diagram definition`);
    }

    const content = fs.readFileSync(mdPath, "utf8");
    const transformed = transformMarkdown(content, slug);
    if (transformed !== content) {
      fs.writeFileSync(mdPath, transformed, "utf8");
      console.log(`  ✓ Markdown transformed`);
    } else {
      console.log(`  — Markdown unchanged`);
    }
  }

  console.log("\n✅ Batch 21–30 done!");
}

main();
