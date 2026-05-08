#!/usr/bin/env tsx
/**
 * Batch 01–10: Rich mermaid diagrams that capture EVERY concept in the ASCII art.
 * Run: npx tsx scripts/process-batch-01-10.ts
 */

import { execSync } from "child_process";
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { join, resolve } from "path";

const ROOT = resolve(__dirname, "..");
const PROBLEMS_DIR = join(ROOT, "system-design", "Problems");
const DIAGRAMS_DIR = join(ROOT, "web", "public", "diagrams");
const MMDC = "/opt/homebrew/bin/mmdc";

const THEME_INIT = `%%{init: {"theme":"dark","themeVariables":{"primaryColor":"#162828","primaryTextColor":"#d4eded","primaryBorderColor":"#2d5555","lineColor":"#4a9090","secondaryColor":"#0f1f1f","background":"#0b1414","mainBkg":"#162828","nodeBorder":"#2d5555","clusterBkg":"#0f1f1f","titleColor":"#7ecece","edgeLabelBackground":"#0b1414","fontFamily":"ui-sans-serif,system-ui,sans-serif","fontSize":"13px"},"flowchart":{"nodeSpacing":50,"rankSpacing":80,"padding":20,"htmlLabels":true,"useMaxWidth":false}}}%%\n`;

// ─── Rich diagram definitions ──────────────────────────────────────────────────

const DIAGRAMS: Record<string, string> = {

"01_URL_Shortener": `flowchart TD
  subgraph WRITE["WRITE PATH — POST /api/v1/urls"]
    Client["Client"]
    GW_W["API Gateway\\nAuth JWT · Rate limit per-user"]
    WS["Write Service\\nValidate long_url · custom_alias · expiry"]
    KGS["Key Generation Service\\nPre-generated Base62 keys (6 chars)\\nfrom unused_keys table"]
    KDB["Key DB\\nMySQL\\nunused_keys | used_keys"]
    RCache["Redis Cache\\ncode → long_url · TTL 24 h\\nwrite-through on shorten"]
    DB["URL DB\\nMySQL — sharded by short_code\\ncode · long_url · user_id · created_at · expires_at"]
    Client -->|POST /api/v1/urls| GW_W --> WS
    WS --> KGS --> KDB
    WS --> RCache
    WS --> DB
  end

  subgraph READ["READ PATH — GET short code"]
    Browser["Browser"]
    CDN["CDN\\nEdge nodes — cache popular codes\\n302 redirect served at edge"]
    GW_R["API Gateway"]
    RS["Read Service"]
    Browser -->|GET short-code| CDN
    CDN -->|cache miss| GW_R --> RS
    RS --> RCache
    RCache -->|cache miss| DB
    RS -->|302 Found: Location header| Browser
  end

  DB --> Analytics["Analytics Writer\\nKafka → ClickHouse\\nclicks · user agent · referer · geo"]
  WS --> Analytics
`,

"02_API_Rate_Limiter": `flowchart TD
  Clients["Clients"] --> LB["L7 Load Balancer"]
  LB --> RL["Rate Limiter Middleware\\nMiddleware / Envoy Sidecar\\nruns before every API call"]

  subgraph RLFlow["Rate Limiter Decision (per request)"]
    E1["1. Extract client ID\\nAPI key · user_id · IP"]
    E2["2. Load rules\\nLocal cache — refresh every 30 s via Kafka"]
    E3["3. Redis atomic check\\nLua: INCR key · EXPIRE key\\nKey: ratelimit:{client_id}:{endpoint}:{window}"]
    E4{Under limit?}
    E5["4a. Allow\\nAdd X-RateLimit-Remaining header"]
    E6["4b. Reject\\nHTTP 429 + Retry-After header"]
    E1 --> E2 --> E3 --> E4
    E4 -->|yes| E5
    E4 -->|no| E6
  end

  RL --> E1
  E5 --> API1["API Server 1"]
  E5 --> API2["API Server 2"]
  E5 --> APIN["API Server N"]

  API1 & API2 & APIN --> Redis["Redis Cluster\\n3 masters + 3 replicas\\nAtomic INCR+EXPIRE per key-window\\nSingle-threaded — no locking needed"]

  RL --> RulesCache["Local Rules Cache\\nper-instance in-memory\\nrefreshed via Kafka on rule change"]
  RulesCache --> RulesDB["Rules DB\\nMySQL\\nlimits per tier · per endpoint · per client"]
  RulesDB --> CfgSvc["Rules Config Service\\nAdmin Dashboard\\nPublish rule changes → Kafka → all instances"]
`,

"03_Key_Value_Store": `flowchart TD
  Client["Client\\nput(key,val,consistency=QUORUM)\\nget(key,consistency=QUORUM)"]

  subgraph COORD["CLIENT LIBRARY / COORDINATOR"]
    Hash["1. hash(key) → position on ring"]
    Walk["2. Walk clockwise → first vnode = coordinator"]

    subgraph WP["WRITE PATH"]
      W1["1. Append to local WAL (fsync)"]
      W2["2. Write to MemTable (skip list)"]
      W3["3. Forward to N−1 replicas"]
      W4["4. Wait for W acks → return success"]
      WH["If replica DOWN:\\nHinted Handoff → write to substitute\\nForward when target recovers"]
      W1 --> W2 --> W3 --> W4
      W4 --- WH
    end

    subgraph RP["READ PATH"]
      R1["1. Send read to N replicas"]
      R2["2. Wait for R responses"]
      R3["3. Return highest timestamp value"]
      R4["If versions differ:\\nRead Repair → send latest to stale replicas"]
      R5["Per node: MemTable → Bloom Filter → SSTable index → data block"]
      R1 --> R2 --> R3
      R3 --- R4
      R3 --- R5
    end

    Hash --> Walk
    Walk --> WP & RP
  end

  Client --> COORD

  subgraph RING["CONSISTENT HASH RING"]
    RD["Each physical node → 150-200 vnodes\\nKey hashes → walk clockwise → first vnode\\nNext N−1 distinct physical nodes = replicas\\nAdding node: ~1/N keys migrate"]
  end

  subgraph NODE["STORAGE NODE (each of N nodes)"]
    Mem["MemTable\\nSorted skip list O(log n)\\nThreshold 64 MB → flush as SSTable\\nConcurrent reads during flush"]
    WAL["WAL — Write-Ahead Log\\nAppend-only · fsynced every write\\nOn crash: replay WAL → rebuild MemTable\\nTruncated after flush completes"]
    SST["SSTables (Immutable on Disk)\\nL0: freshly flushed — may overlap\\nL1: compacted — non-overlapping\\nL2: 10× larger — leveled compaction\\nEach: data blocks · sparse index · Bloom filter · footer"]
    BF["Bloom Filter per SSTable\\nFalse positive ~1% → eliminates 99% disk reads"]
    MT["Merkle Tree (Anti-Entropy)\\nLeaf=hash(k+v) · Parent=hash(children)\\nCompare root with replica → walk to divergent leaves\\nSync only divergent keys"]
    Mem -->|64 MB full| WAL
    WAL --> SST
    SST --> BF
    SST --> MT
  end

  subgraph GOSSIP["CLUSTER MANAGEMENT"]
    G["Gossip Protocol\\nEvery 1 s: pick random peer\\nExchange: {node_id,status,heartbeat,tokens,load}\\nMerge: max(heartbeat_counter) per node"]
    PHI["Phi Accrual Failure Detector\\nphi = −log10(P(no heartbeat this long))\\nphi > 8 → suspect · phi > 12 → dead"]
    G --> PHI
  end

  COORD --> NODE
  RING --> COORD
  GOSSIP --> RING
`,

"04_Unique_ID_Generator": `flowchart TD
  subgraph BITS["64-bit Snowflake ID Layout"]
    B0["Bit 0: Sign — always 0"]
    B1["Bits 1-41: Timestamp (41 bits)\\nMilliseconds since custom epoch (2020-01-01)\\n= 69 years of IDs"]
    B2["Bits 42-46: Datacenter ID (5 bits = 32 DCs)"]
    B3["Bits 47-51: Worker/Machine ID (5 bits = 32 per DC)"]
    B4["Bits 52-63: Sequence Number (12 bits = 4096 per ms per machine)"]
    B0 --- B1 --- B2 --- B3 --- B4
  end

  ZK["ZooKeeper / etcd\\nWorker ID Assignment\\nEphemeral sequential znodes\\nNode dies → znode deleted → ID reusable"]

  ZK -->|one-time registration at startup| GEN1["ID Gen Node\\nDC=0 · W=0\\nSnowflake Engine\\n(in-process library)"]
  ZK -->|one-time registration at startup| GEN2["ID Gen Node\\nDC=0 · W=1\\nSnowflake Engine\\n(in-process library)"]
  ZK -->|one-time registration at startup| GEN3["ID Gen Node\\nDC=1 · W=0\\nSnowflake Engine\\n(in-process library)"]

  subgraph ENGINE["Snowflake Engine (In-Process Library)"]
    S1["1. Get current ms since epoch"]
    S2{"Same ms as last?"}
    S3["Increment sequence counter"]
    S4{"Sequence > 4095?"}
    S5["Wait until next ms"]
    S6{"Clock moved backward?"}
    S7["Reject — throw exception"]
    S8["Combine: (ts << 22) | (dc_id << 17) | (w_id << 12) | seq"]
    S1 --> S2
    S2 -->|yes| S3 --> S4
    S4 -->|yes| S5 --> S1
    S4 -->|no| S8
    S2 -->|no| S6
    S6 -->|yes| S7
    S6 -->|no| S8
  end

  NTP["NTP Server\\nClock sync — within 10 ms acceptable\\nAll servers sync to same NTP pool"]

  GEN1 & GEN2 & GEN3 --> ENGINE
  NTP --> GEN1 & GEN2 & GEN3

  ENGINE --> Apps["Application Services\\nCall local generator — zero network hop\\nBatch API: nextIds(count) for bulk"]
`,

"05_Notification_System": `flowchart TD
  SvcA["Service A\\n(e.g., Social Network)"] & SvcB["Service B\\n(e.g., Orders)"] & Sched["Scheduler\\n(Cron / Campaigns)"] --> NS

  NS["Notification Service — API Layer\\n1. Validate (required fields, valid user IDs)\\n2. Check user preferences + quiet hours\\n3. Apply rate limit (max 10 push/hour/user)\\n4. Render template with variables\\n5. Idempotency: check request_id in Redis dedup\\n6. Fan out to Kafka topics per channel"]

  NS --> UPS["User Pref & Template Service\\nPrefs: per type (marketing,order,social)\\nPer channel (push/email/SMS)\\nQuiet hours · language\\nTemplates: variable substitution\\nA/B test variants · per-channel format"]

  UPS --> Kafka["Kafka\\nRF=3 · min.insync.replicas=2\\nPartitioned by user_id (in-order per user)\\nRetention: 7 days"]

  Kafka --> PushTopic["Topic: push_notifications"]
  Kafka --> EmailTopic["Topic: email_notifications"]
  Kafka --> SMSTopic["Topic: sms_notifications"]

  PushTopic --> PW["Push Worker Pool\\nPersistent HTTP/2 connections\\nto APNs + FCM\\nHandle token invalidation"]
  EmailTopic --> EW["Email Worker Pool\\nRender HTML template\\nPrimary: SendGrid\\nFailover: AWS SES\\nTrack bounce/complaint webhooks"]
  SMSTopic --> SW["SMS Worker Pool\\nProviders: Twilio · Nexmo/Vonage\\nCountry-specific routing\\nRate limited (cost per SMS)"]

  PW --> APNs["APNs (iOS)\\nHTTP/2 persistent conn"]
  PW --> FCM["FCM (Android + Web)\\nREST API · topic messaging"]
  EW --> SG["SendGrid / SES\\nSPF · DKIM · DMARC\\nIP warm-up for bulk"]
  SW --> Twilio["Twilio / Nexmo\\nRegion-optimized routing"]

  APNs & FCM & SG & Twilio --> DT["Delivery Tracker\\nWebhook callbacks from providers\\nUpdate status per notification"]

  DT --> Cass["Cassandra\\nNotification Log\\nPK: user_id · SK: created_at"]
  DT --> Redis["Redis\\nDedup cache — request_id → status"]
  DT --> CH["ClickHouse\\nDelivery analytics\\nopen rates · CTR per channel"]
`,

"06_News_Feed_System": `flowchart TD
  Client["Client (App/Web)"] --> GW["API Gateway\\nAuth · Rate limit · Routing"]

  subgraph WRITE["WRITE PATH — create post"]
    GW --> PS["Post Service\\nValidate · Store post\\nUpload media → S3 + CDN\\nPublish new-post event"]
    PS --> PostDB["Post DB\\nMySQL — sharded by user_id\\npost_id (Snowflake) · content\\nmedia_urls · privacy · created_at"]
    PS --> Kafka["Kafka\\nnew-posts topic"]
    Kafka --> FOS["Fan-Out Service\\nFor each new post:\\n1. Query Social Graph for follower list"]

    FOS --> SG["Social Graph Service\\nRedis: followers:{uid} → SET\\nbacked by MySQL (durable)\\nCelebrity: paginated from Cassandra"]

    FOS -->|followers < 10K — normal user| FanWrite["Fan-out on Write ⭐\\nZADD feed:{follower_id} score=ts post_id\\nto each follower's Redis ZSET\\n(push model — O(1) reads)"]
    FOS -->|followers ≥ 10K — celebrity| FanSkip["Skip Fan-out\\n(celebrity — pull on read)\\nBackground job classifies users\\nby follower count threshold"]

    FanWrite --> FeedCache["Feed Cache — Redis\\nZSET per user: feed:{user_id}\\nMax 500 post_ids · score=timestamp\\nZREVRANGEBYSCORE 0 20 per request"]
  end

  subgraph READ["READ PATH — get feed"]
    GW --> FS["Feed Service\\n1. Fetch pre-computed feed from Redis\\n2. Fetch celebrity posts on-the-fly (pull)\\n3. Merge candidate lists\\n4. Pass to Ranking Service\\n5. Hydrate post objects from Post DB/Cache\\n6. Return enriched feed to client"]
    FS --> FeedCache
    FS --> PostDB
    FS --> RS["Ranking Service\\nML model: TensorFlow Serving\\nScore = α×recency + β×engagement\\n     + γ×affinity + δ×content type\\nRe-rank top 500 → return top 20\\nFallback: reverse-chrono if ML down"]
  end
`,

"07_Real_Time_Chat": `flowchart TD
  subgraph CLIENTS["CLIENT LAYER"]
    C["Client (Mobile/Web/Desktop)\\nLocal msg DB: SQLite/IndexedDB\\nE2EE: encrypt with recipient public key\\nWebSocket — persistent full-duplex\\nSync: track last_synced_message_id\\nTyping indicator (ephemeral, not persisted)"]
  end

  C -->|WebSocket persistent| LB["L4 Load Balancer\\nConsistent hash on user_id\\n(sticky sessions — same server per user)"]

  subgraph CHAT_SVR["CHAT SERVER LAYER (~1,000 servers)"]
    CS["Chat Server Instance\\nIn-memory: user_id → WebSocket conn\\nOn connect: register in Session Service\\nOn disconnect: remove session · set last_seen"]

    subgraph MSG_FLOW["On Message Received"]
      M1["1. Validate (auth · rate limit · content size)"]
      M2["2. Persist to Cassandra (before ACK — durability)"]
      M3["3. ACK to sender: message_id + sent status"]
      M4["4. Lookup recipient server via Session Service"]
      M5a["5a. Recipient ONLINE — same server\\n→ deliver via local WebSocket"]
      M5b["5b. Recipient ONLINE — different server\\n→ publish to Message Router (Kafka/Redis P/S)\\n→ recipient Chat Server delivers via WebSocket"]
      M5c["5c. Recipient OFFLINE\\n→ publish to Push Notification Service (Kafka)\\n→ message in Cassandra (synced on reconnect)"]
      M1 --> M2 --> M3 --> M4
      M4 --> M5a & M5b & M5c
    end
  end

  LB --> CS
  CS --> MSG_FLOW

  Session["Session Service — Redis\\nsession:{uid} = {server_id, device_id, connected_at}\\npresence:{uid} = 'online' TTL 60s\\n(heartbeat refreshes TTL every 30s)"]
  Router["Message Router\\nKafka: per-server topic / partition\\nRedis Pub/Sub: fast path for online\\nHybrid: Redis P/S online, Kafka durable fallback"]
  MsgSvc["Message Service\\nAssign Snowflake message_id\\nPersist + retrieve messages\\nPaginated: conv_id + msg_id cursor"]
  Cass["Cassandra — Messages\\nPK: conversation_id\\nCK: message_id (time-ordered)\\nMsg stored once (not N copies for groups)"]

  CS --> Session & Router & MsgSvc
  MsgSvc --> Cass

  subgraph SUPPORT["SUPPORTING SERVICES"]
    Push["Push Notification Svc\\nKafka: push-notifications topic\\nAPNs (iOS) · FCM (Android)\\nCollapse: 'Alice sent 5 msgs' not 5 pushes\\nRate: max 1 push/conv/30s"]
    Group["Group Service\\nGroup CRUD · membership · admin roles\\nMsg fan-out: fetch all members\\n→ route to each member's Chat Server\\nLarge groups (1000+): Kafka topic per group"]
    Media["Media Service\\nUpload via HTTP (not WebSocket)\\n1. Upload → S3, generate CDN URL\\n2. Send URL in message over WS\\nThumbnail: <10 KB low-res inline in msg"]
    E2EE["E2EE Key Service\\nPublic key directory\\nX3DH key exchange on first msg\\nDouble Ratchet: new key per message\\nPre-keys: 100 at a time · rotate on use"]
  end

  M5c --> Push
  CS --> Group & Media & E2EE
`,

"08_Twitter_Timeline": `flowchart TD
  Client["Client (Web/Mobile)"] --> GW["API Gateway\\nAuth JWT · Rate limit · Routing"]

  subgraph WRITE["WRITE PATH — post tweet"]
    GW --> TS["Tweet Service\\nValidate (280 chars · content mod)\\nStore in MySQL\\nMedia → S3 + CDN\\nPublish tweet-events to Kafka"]
    TS --> TweetDB["Tweet DB\\nMySQL — sharded by user_id\\ntweet_id (Snowflake) · content\\nmedia_urls · created_at"]
    TS --> Kafka["Kafka\\ntweet-events topic"]
    Kafka --> FOS["Fan-Out Service\\nFor each tweet:\\n1. Query Social Graph for follower list"]
    FOS --> SocGraph["Social Graph Service\\nRedis: followers:{uid} → SET\\nMySQL: durable follow graph\\nLarge graphs: paginated from Cassandra"]
    FOS -->|followers < 10K — normal| FanWrite["Fan-out on Write ⭐\\nZADD timeline:{follower_id} score=ts tweet_id\\nto each follower's Redis ZSET"]
    FOS -->|followers ≥ 10K — celebrity| FanSkip["Skip fan-out\\nCelebrity flag set by background classifier\\nTimeline Service fetches on-the-fly at read time"]
    FanWrite --> TLCache["Timeline Cache — Redis\\nZSET per user: timeline:{user_id}\\nMax 800 tweet_ids · score=timestamp"]
  end

  subgraph READ["READ PATH — get home timeline"]
    GW --> TLS["Timeline Service\\n1. Fetch pre-computed feed from Redis ZSET\\n2. Fetch celebrity tweets on-the-fly (pull model)\\n3. Merge candidate lists\\n4. Rank via ML scoring\\n5. Hydrate tweet IDs → full objects from DB/cache\\n6. Return to client"]
    TLS --> TLCache
    TLS --> TweetDB
    TLS --> Rank["ML Ranking Service\\nScore = recency + engagement + affinity + content relevance\\nLightweight ONNX/TF Serving inference"]
  end

  subgraph ASYNC["ASYNC CONSUMERS (Kafka)"]
    Search["Search Indexer\\nElasticsearch\\nfull-text tweet search"]
    Notif["Notification Service\\n@ mentions · replies\\nAPNs / FCM"]
    Analytics["Analytics Pipeline\\nFlink → ClickHouse\\ntrend detection · engagement"]
    Kafka --> Search & Notif & Analytics
  end
`,

"09_Instagram": `flowchart TD
  Client["Client (iOS/Android/Web)"] --> CDN_In["CDN (CloudFront)\\nServes images · videos · stories\\nEdge-cached — first hit"]
  CDN_In --> GW["API Gateway\\nAuth JWT · Rate limit · Geo-routing"]

  GW --> PostSvc["Post Service\\nUpload + meta + event\\nMedia → S3 via pre-signed URL"]
  GW --> FeedSvc["Feed Service\\nHybrid fan-out + ML rank"]
  GW --> StorySvc["Story Service\\n24h TTL — ephemeral\\nSequential view tracking"]
  GW --> SearchSvc["Search Service\\nUsers · Tags · Locations\\nElasticsearch"]
  GW --> ExploreSvc["Explore Service\\nContent recommendation\\nCollaborative filter + ML"]
  GW --> SocialSvc["Social Service\\nFollow · Like · Comment\\nNotifications"]

  PostSvc & FeedSvc & StorySvc & SocialSvc --> Kafka["Kafka\\npost-events · story-events · like-events\\nfollow-events · comment-events · notification-events"]

  FeedSvc --> FeedCache["Redis\\nFeed Cache — ZSET per user\\nNormal user: push on write\\nCelebrity (≥10K): pull on read"]

  subgraph CONSUMERS["ASYNC KAFKA CONSUMERS"]
    FanOut["Fan-Out Service\\nNormal user (< 10K followers):\\n→ ZADD to each follower's Redis feed\\nCelebrity (≥ 10K):\\n→ skip (feed svc fetches on read)"]

    MediaPipe["Media Processing Pipeline\\n• Resize → 4 resolutions\\n• Blurhash placeholder\\n• EXIF metadata strip\\n• NSFW ML content moderation\\n• Video: transcode HLS multi-bitrate\\n  (240p/480p/720p/1080p)"]

    NotifSvc["Notification Service\\nAPNs (iOS) · FCM (Android)\\n'X liked your photo'\\n'X started following you'\\nBatch: 'and 42 others liked it'"]

    AnalyticsPipe["Analytics Pipeline\\nFlink → ClickHouse\\nEngagement metrics\\nCreator analytics · Reel performance"]
  end

  Kafka --> FanOut & MediaPipe & NotifSvc & AnalyticsPipe

  MediaPipe --> S3["S3 — Object Store\\nOriginal + processed images\\nHLS video segments"]
  S3 --> CDN_Out["CDN\\nServe media at edge"]

  SearchSvc --> ES["Elasticsearch\\nUsers · hashtags · locations"]
  ExploreSvc --> RecML["ML Ranking Service\\nCollaborative filtering\\n+ content embeddings"]
`,

"10_Reddit_Discussion_Forum": `flowchart TD
  Client["Client (Web/Mobile)"] --> GW["API Gateway\\nAuth · Rate limiting · Bot detection"]

  GW --> PostSvc["Post Service\\nCRUD · Media upload → S3\\nFlair · Publish post-events"]
  GW --> CommentSvc["Comment Service\\nNested tree (materialized path)\\nSort: best · top · new · controversial"]
  GW --> VoteSvc["Vote Service\\nDedup check in Redis\\nKafka buffer → async DB write"]
  GW --> FeedSvc["Feed Service\\nHome feed — merge from subscribed subs\\nRank by hot / top / new / rising"]
  GW --> SearchSvc["Search Service\\nFull-text posts · subreddit name search\\nElasticsearch"]
  GW --> SubSvc["Subreddit Service\\nCreate · Join/Leave · Rules\\nModerators · Ban users"]

  VoteSvc --> VoteRedis["Redis\\nVote counts per post/comment\\nUser vote state (upvote/downvote/none)\\nAtomically updated — fast reads"]
  FeedSvc --> FeedRedis["Redis\\nRanked feeds per sub + home feed\\nSorted sets by hot/top score\\nInvalidated on Ranking Worker update"]
  SearchSvc --> ES["Elasticsearch\\nFull-text index: posts · comments\\nSub name autocomplete"]

  PostSvc & CommentSvc & VoteSvc --> Kafka["Kafka\\npost-events · comment-events · vote-events"]

  subgraph ASYNC["ASYNC CONSUMERS"]
    Rank["Ranking Worker\\nConsume vote + post events\\nRecompute hot score:\\n  hot = log(ups) + age_factor\\n  controversial = ups ≈ downs\\nUpdate Redis sorted sets\\nper-sub + home feed"]

    Mod["Moderation Pipeline\\nSpam ML classifier\\nToxicity detection\\nReport queue (human review)\\nAuto-remove threshold violations"]
  end

  Kafka --> Rank & Mod
  Rank --> FeedRedis

  subgraph DATA["DATA LAYER"]
    PDB["PostgreSQL\\nPosts · Comments\\nSubreddits · Users\\nAwards"]
    CDB["Cassandra\\nVote log — append-only\\ntimestamp · user_id · target_id · direction"]
  end

  PostSvc & CommentSvc --> PDB
  VoteSvc --> CDB
`,

};

// ─── Helpers (same as main script) ────────────────────────────────────────────

function slugFromFilename(filename: string): string {
  return filename.replace(/\.md$/, "").replace(/_/g, "-").toLowerCase();
}

function buildMermaidFile(chart: string): string {
  return THEME_INIT + chart;
}

function transformMarkdown(content: string, slug: string): string {
  let lines = content.split("\n");

  // Step 1: Replace ASCII code block in HLD section with image ref
  let asciiStart = -1, asciiEnd = -1;
  let inHLD = false, inCodeBlock = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^## \d+\. High.Level Design/i.test(line)) { inHLD = true; continue; }
    if (inHLD && /^## /.test(line)) { inHLD = false; }
    if (inHLD && line.trim() === "```" && asciiStart === -1 && !inCodeBlock) {
      asciiStart = i; inCodeBlock = true; continue;
    }
    if (inHLD && inCodeBlock && line.trim() === "```" && asciiStart !== -1) {
      asciiEnd = i; break;
    }
  }

  if (asciiStart !== -1 && asciiEnd !== -1) {
    lines.splice(asciiStart, asciiEnd - asciiStart + 1,
      `![${slug} HLD](/diagrams/${slug}-hld.svg)`);
  }

  // Step 2: Extract ### Component Deep Dive → ## 5. Component Deep Dives
  let rebuilt = lines.join("\n");
  lines = rebuilt.split("\n");

  let compStart = -1, hldEnd = -1;
  inHLD = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^## \d+\. High.Level Design/i.test(line)) { inHLD = true; continue; }
    if (inHLD) {
      if (/^## /.test(line)) { hldEnd = i; inHLD = false; break; }
      if (/^### Component Deep Dive/i.test(line) && compStart === -1) compStart = i;
    }
  }

  if (compStart !== -1 && hldEnd !== -1) {
    const compLines = lines.slice(compStart, hldEnd).map(l => l.replace(/^#### /, "### "));
    lines.splice(compStart, hldEnd - compStart);

    // Renumber ## sections after HLD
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

    // Insert new section
    let insertAt = -1;
    inHLD = false;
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

// ─── Main ─────────────────────────────────────────────────────────────────────

function main() {
  mkdirSync(DIAGRAMS_DIR, { recursive: true });

  const BATCH = [
    "01_URL_Shortener.md",
    "02_API_Rate_Limiter.md",
    "03_Key_Value_Store.md",
    "04_Unique_ID_Generator.md",
    "05_Notification_System.md",
    "06_News_Feed_System.md",
    "07_Real_Time_Chat.md",
    "08_Twitter_Timeline.md",
    "09_Instagram.md",
    "10_Reddit_Discussion_Forum.md",
  ];

  for (const filename of BATCH) {
    const prefix = filename.replace(/\.md$/, "");
    const slug = slugFromFilename(filename);
    const mdPath = join(PROBLEMS_DIR, filename);
    const svgPath = join(DIAGRAMS_DIR, `${slug}-hld.svg`);

    console.log(`\n▶ ${filename}`);

    // Render SVG
    if (DIAGRAMS[prefix]) {
      const mmdContent = buildMermaidFile(DIAGRAMS[prefix]);
      const tmpFile = `/tmp/${slug}.mmd`;
      require("fs").writeFileSync(tmpFile, mmdContent);
      try {
        execSync(`${MMDC} -i "${tmpFile}" -o "${svgPath}" -b transparent -w 1400`, { stdio: "pipe" });
        console.log(`  ✓ SVG → ${svgPath}`);
      } catch (e: any) {
        console.error(`  ✗ SVG render failed: ${e.stderr?.toString().slice(0, 400) || e.message}`);
      }
    } else {
      console.log(`  ⚠ No diagram definition`);
    }

    // Transform markdown (skip 01 — already has image ref)
    if (prefix === "01_URL_Shortener") {
      console.log(`  ↷ Markdown already transformed — only re-rendered SVG`);
      continue;
    }

    const content = require("fs").readFileSync(mdPath, "utf8");
    const transformed = transformMarkdown(content, slug);
    if (transformed !== content) {
      require("fs").writeFileSync(mdPath, transformed, "utf8");
      console.log(`  ✓ Markdown transformed`);
    } else {
      console.log(`  — Markdown unchanged`);
    }
  }

  console.log("\n✅ Batch 01–10 done!");
}

main();
