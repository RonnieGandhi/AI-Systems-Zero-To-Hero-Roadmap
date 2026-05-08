#!/usr/bin/env tsx
/**
 * Batch 11–20: Rich mermaid diagrams faithful to every concept in the ASCII art.
 * Run: npx tsx scripts/process-batch-11-20.ts
 */

import { execSync } from "child_process";
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { join, resolve } from "path";

const ROOT = resolve(__dirname, "..");
const PROBLEMS_DIR = join(ROOT, "system-design", "Problems");
const DIAGRAMS_DIR = join(ROOT, "web", "public", "diagrams");
const MMDC = "/opt/homebrew/bin/mmdc";

const THEME_INIT = `%%{init: {"theme":"dark","themeVariables":{"primaryColor":"#162828","primaryTextColor":"#d4eded","primaryBorderColor":"#2d5555","lineColor":"#4a9090","secondaryColor":"#0f1f1f","background":"#0b1414","mainBkg":"#162828","nodeBorder":"#2d5555","clusterBkg":"#0f1f1f","titleColor":"#7ecece","edgeLabelBackground":"#0b1414","fontFamily":"ui-sans-serif,system-ui,sans-serif","fontSize":"13px"},"flowchart":{"nodeSpacing":50,"rankSpacing":80,"padding":20,"htmlLabels":true,"useMaxWidth":false}}}%%\n`;

const DIAGRAMS: Record<string, string> = {

"11_Typeahead_Autocomplete": `flowchart TD
  subgraph ONLINE["ONLINE PATH — Serve autocomplete suggestions"]
    Client["Client\\nDebounce: send request only after 100ms of no typing"]
    CDN["CDN\\nCache popular prefixes at edge\\n(top-100 prefix responses cached)"]
    GW["API Gateway"]
    AS["Autocomplete Service\\nStateless servers\\nIn-memory Trie lookup"]
    Trie["Trie (In-Memory per server)\\nPre-built, periodically refreshed from S3 blob\\nNode stores: prefix → top-K (word, score) pairs\\nLookup: O(prefix length + K)"]
    Personalization["Personalization Layer\\nBoost results from user's own search history\\nRe-rank top-K with user affinity score"]
    Client -->|type keystroke| CDN
    CDN -->|cache miss| GW --> AS
    AS --> Trie --> Personalization
    Personalization -->|return top suggestions| Client
  end

  subgraph OFFLINE["OFFLINE DATA PIPELINE — Build the Trie"]
    SearchLogs["Search Logs\\n(raw query events per user)"]
    Kafka["Kafka\\nsearch-events topic\\nPartitioned by query prefix"]
    Flink["Flink / Spark\\nAggregate: count queries per term\\nSliding window: last 7 days"]
    AggDB["Aggregated Query DB\\nquery → count\\nMySQL / Cassandra"]
    TrieBuilder["Trie Builder (Offline Job)\\n1. Fetch top-N queries per prefix from AggDB\\n2. Build Trie in-memory\\n3. Serialize to blob (Protobuf / Kryo)"]
    S3Blob["Trie Blob Store\\nS3 / HDFS\\nSerialized trie — versioned snapshots\\nNew version published every hour"]
    SearchLogs --> Kafka --> Flink --> AggDB --> TrieBuilder --> S3Blob
  end

  S3Blob -->|"pulled on refresh — reload every 1h, zero-downtime swap"| AS
`,

"12_Search_Engine": `flowchart TD
  subgraph QUERY["ONLINE QUERY PATH"]
    User["User"]
    QS["Query Service\\nTokenize · Spell-check · Synonym expand\\nQuery understanding + intent detection"]
    IS["Index Service\\nDistributed Inverted Index (Sharded)\\nEach shard holds a subset of the web"]
    RS["Ranking Service\\nPageRank + TF-IDF + ML learning-to-rank\\nFeatures: anchor text · freshness · click CTR\\nRe-rank top-1000 → return top-10"]
    SG["Snippet Generator\\nExtract relevant sentence around query terms\\nHighlight matched terms in result"]
    Cache["Result Cache\\nRedis — popular query → result set\\nTTL: 1h for fresh results"]
    User --> QS --> IS --> RS --> SG --> User
    QS --> Cache --> User
  end

  subgraph CRAWL["OFFLINE: CRAWL AND INDEX PIPELINE"]
    WWW["Web (WWW)"]
    Frontier["URL Frontier\\nPriority Queue + Politeness Queue per domain\\nBudget: politeness delay per domain"]
    Crawlers["Crawler Workers\\nHTTP downloader — timeout + redirect handling"]
    ContentStore["Content Store\\nGFS / S3 — raw HTML pages"]
    Parser["Parser / Extractor\\nExtract: text · outlinks · metadata\\nCharset detection · HTML cleanup"]
    PageRankComp["PageRank Computer\\nIterative MapReduce over link graph\\nConverge after ~50 iterations"]
    IndexBuilder["Index Builder\\nTokenize · Normalize · Stopwords\\nBuild posting lists: term → [docId, tf, pos...]\\nCompress: delta encoding + VByte"]
    InvertedIndex["Inverted Index (Sharded)\\nShard by term hash\\nEach shard: {term → sorted docId list with TF}\\nIn-memory index for hot terms\\nDisk (SSTable) for cold terms"]
    WWW --> Frontier --> Crawlers --> ContentStore
    ContentStore --> Parser
    Parser --> PageRankComp & IndexBuilder
    IndexBuilder --> InvertedIndex
  end

  InvertedIndex --> IS
`,

"13_Web_Crawler": `flowchart TD
  Seeds["Seed URLs"] --> Frontier

  subgraph FRONTIER["URL FRONTIER"]
    Frontier["URL Frontier\\nPriority Queue: high-importance URLs first\\nPoliteness Queue: one queue per domain\\nPoliteness delay: min 1s between requests to same domain\\nStored in Redis + Cassandra for persistence"]
  end

  Frontier --> DNS["DNS Resolver\\nLocal DNS cache per crawler node\\nReduce DNS lookup latency\\nTTL-based eviction"]

  DNS --> Fetcher["Fetcher Workers\\nHTTP downloader\\nTimeout handling · Redirect following (max 5 hops)\\nRespect robots.txt\\nUser-Agent: Googlebot/2.1"]

  Fetcher --> ContentDedup["Content Dedup\\nContent fingerprint: SimHash / MD5\\nBloom Filter for fast seen-URL check\\nIf duplicate → discard · do not store"]

  ContentDedup -->|new content| ContentStore["Content Store\\nS3 / GFS\\nRaw HTML — compressed (gzip)\\nContent-addressed by URL hash"]

  ContentStore --> Parser["Parser / Extractor\\nExtract: text · outlinks · metadata\\nCharset detection\\nHTML cleanup + normalization"]

  Parser --> URLFilter["URL Filter + Dedup\\nBloom Filter: O(1) membership test\\n~1 billion URLs → ~1.2 GB RAM\\nFalse positive rate ~0.1%\\n→ May re-crawl rare URLs (acceptable)"]

  Parser --> IndexPipeline["Index Pipeline\\nSend parsed content to Search Engine Indexer"]

  URLFilter -->|new URLs discovered| Frontier

  subgraph CONTROLS["CRAWL CONTROLS"]
    Robots["robots.txt Checker\\nFetch + cache per domain\\nHonor Disallow directives"]
    Politeness["Politeness Controller\\nDomain-level rate limiting\\nBlacklist abusive domains"]
    Priority["Priority Scorer\\nPageRank estimate · freshness · domain authority\\nDetermines queue position in Frontier"]
  end

  Fetcher --> Robots & Politeness
  Parser --> Priority --> Frontier
`,

"14_Top_K_Rankings": `flowchart TD
  PurchaseSvc["Purchase Service"] & DownloadSvc["Download Service"] & OtherSvc["Other Event Sources"] --> Kafka

  Kafka["Kafka\\nranking-events topic\\nPartitioned by item_id"]

  subgraph REALTIME["REAL-TIME PATH — Flink stream processing"]
    Flink["Apache Flink\\nReal-time aggregation\\nSliding window: 1min · 1hr · 24hr\\nCount events per item_id per window"]
    TopKHeap["Top-K Heap (per window per Flink task)\\nMin-heap of size K\\nFor each event: if score > heap.min → insert + evict min\\nMerge heaps across parallel tasks → global top-K"]
    RedisZSet["Redis Sorted Sets\\ntopk:1hr · topk:24hr · topk:7day\\nZADD: O(log K) per update\\nZREVRANGE top K: O(log K + K)\\nAtomic: no double-counting across windows"]
    Flink --> TopKHeap --> RedisZSet
  end

  subgraph BATCH["BATCH RECALIBRATION — Spark hourly job"]
    Spark["Spark Batch Pipeline\\nHourly recalibration: recount from raw events\\nEliminate skew from Flink approximation\\nRecalculate exact counts → overwrite Redis"]
    CassandraStore["Cassandra / ClickHouse\\nHistorical rankings + raw events\\nPartition key: time_bucket\\nLong-term trend analysis"]
    Spark --> RedisZSet
    Spark --> CassandraStore
  end

  Kafka --> Flink
  Kafka --> CassandraStore

  RankingAPI["Ranking Service API\\nQuery Redis for current top-K\\nSupport filters: by category · region · time window"]
  RedisZSet --> RankingAPI
  Client["Clients"] --> RankingAPI
`,

"15_Video_Streaming_Platform": `flowchart TD
  subgraph UPLOAD["UPLOAD PATH"]
    Creator["Upload Client\\nPre-signed S3 URL upload\\n(direct to S3 — no proxy)"]
    UploadSvc["Upload Service\\n1. Generate pre-signed S3 URL\\n2. Insert metadata record (status=processing)\\n3. Publish video-uploaded event to Kafka"]
    RawS3["Object Store — Raw\\nS3 — original video file"]
    Creator --> UploadSvc --> RawS3
    RawS3 --> Kafka["Kafka\\nvideo-uploaded events"]
  end

  subgraph PIPELINE["VIDEO PROCESSING PIPELINE (DAG Scheduler)"]
    Split["Split into 10s segments\\n(parallel processing per segment)"]
    T240["Transcode\\n240p / 360p / 480p"]
    T720["Transcode\\n720p / 1080p"]
    T4K["Transcode 4K\\n(only if source is 4K)"]
    Thumb["Thumbnail Generation\\nExtract frame at 10% · 30% · 50%\\nStore 3 thumbnails per video"]
    NSFW["Content Moderation\\nML: NSFW · violence · copyright\\nAuto-flag for review if score > threshold"]
    AudioTrans["Audio Extraction\\nAAC transcode · normalize loudness"]
    Subtitle["Speech-to-Text\\nGenerate subtitle tracks (SRT/WebVTT)"]
    Merge["Merge + HLS/DASH Packaging + DRM\\n.m3u8 manifest + .ts segments\\nWidevine (Android) / FairPlay (iOS)\\nCMAF for low-latency streaming"]
    Kafka --> Split
    Split --> T240 & T720 & T4K & Thumb & NSFW & AudioTrans & Subtitle
    T240 & T720 & T4K & AudioTrans & Subtitle --> Merge
  end

  Merge --> OriginS3["Origin Storage — S3\\nTranscoded HLS/DASH segments\\n+ DRM-encrypted manifests"]
  OriginS3 --> CDN["CDN (Edge Servers worldwide)\\nAdaptive bitrate: player switches quality\\nbased on bandwidth estimate\\nCache: edge → origin shield → origin"]

  subgraph PLAY["PLAYBACK PATH"]
    Viewer["Viewer Client\\nHLS/DASH adaptive bitrate player\\nPrefetch next 3 segments\\nResolution switch on bandwidth change"]
    MetaSvc["Metadata Service\\nVideo info · thumbnail URL · DRM token"]
    Viewer -->|stream request| CDN
    Viewer --> MetaSvc
  end

  UploadSvc --> MetaDB["Metadata DB\\nMySQL — video_id · status · urls · owner\\nUpdated at each pipeline stage"]
  Merge --> MetaDB
`,

"16_Distributed_Stream_Processing": `flowchart TD
  subgraph SOURCES["DATA SOURCES"]
    Kafka_In["Kafka Topics\\n(unbounded stream)"]
    Kinesis["Kinesis Streams"]
    S3Files["S3 Files\\n(bounded batch)"]
    CDC["CDC — Debezium\\n(database change stream)"]
  end

  SOURCES --> JM

  subgraph FLINK["FLINK CLUSTER"]
    JM["JobManager (Master)\\nLeader elected via ZooKeeper / K8s HA\\nStandby JM takes over on failure"]

    subgraph JM_ROLES["JobManager Responsibilities"]
      JobGraph["Job Graph Compiler\\nParse user job (DataStream API)\\nOptimize DAG\\nAssign operator parallelism\\nSchedule tasks to task slots"]
      CheckpointCoord["Checkpoint Coordinator\\nInject barriers into stream\\nCollect acks from all operators\\nCommit checkpoint to S3\\nTrigger restore on failure"]
      ResourceMgr["Resource Manager\\nRequest slots from TaskManagers\\nTrack slot allocation\\nAuto-scale TaskManagers"]
      Dispatcher["Dispatcher\\nAccept job submissions\\nMaintain job history\\nREST API: submit/cancel/savepoint"]
    end

    TM1["TaskManager 1\\nN task slots (1 per CPU core)\\nExecute operator sub-tasks\\nLocal state: RocksDB\\nNetwork buffers for inter-TM shuffle"]
    TM2["TaskManager 2\\nSame as TM1"]
    TMN["TaskManager N"]
    JM --> TM1 & TM2 & TMN
  end

  subgraph STATE["STATE MANAGEMENT"]
    RocksDB["RocksDB (per TaskManager)\\nLocal persistent state backend\\nKeyed state: window counts · aggregates\\nSurvives TM restart"]
    S3Checkpoint["S3 Checkpoints\\nIncremental checkpoint every 30s\\nBarrier-based: exactly-once semantics\\nRestore: replay from last checkpoint offset"]
    RocksDB --> S3Checkpoint
  end

  TM1 & TM2 & TMN --> RocksDB

  subgraph SINKS["OUTPUT SINKS"]
    ES["Elasticsearch\\nReal-time search + dashboards"]
    CH["ClickHouse\\nOLAP analytics queries"]
    Kafka_Out["Kafka (output topic)\\nPipeline chaining"]
    Alerts["Alertmanager\\nThreshold violations → PagerDuty"]
  end

  TM1 & TM2 & TMN --> ES & CH & Kafka_Out & Alerts
`,

"17_CDN": `flowchart TD
  User["User"] --> DNS

  DNS["DNS Resolver\\nGeoDNS / Anycast routing\\nResolves to nearest PoP IP\\nBased on: client IP geolocation · PoP health · load"]

  subgraph POPS["POINTS OF PRESENCE (PoPs)"]
    PopNYC["PoP: NYC\\nEdge Servers\\n(Cache Layer)\\nNginx / Varnish\\nSSD + RAM tiered cache"]
    PopLDN["PoP: London\\nEdge Servers\\n(Cache Layer)"]
    PopTKY["PoP: Tokyo\\nEdge Servers\\n(Cache Layer)"]
    DNS --> PopNYC & PopLDN & PopTKY
  end

  PopNYC & PopLDN & PopTKY -->|"cache miss — check mid-tier"| Shield

  Shield["Origin Shield\\nRegional mid-tier cache\\nCollapse cache misses from all edge PoPs\\nOne request to origin for N edge misses\\n(reduces origin load by ~90%)"]

  Shield -->|"still a miss — fetch from origin"| Origin["Origin Server\\nCustomer's server or S3\\nSource of truth for all content"]

  Origin --> Shield --> PopNYC & PopLDN & PopTKY

  subgraph CACHING["CACHE MECHANICS"]
    TTL["TTL-based expiry\\nCache-Control: max-age header\\nOrigin sets TTL per asset type\\nImages: 1 week · HTML: 5 min · API: no-cache"]
    Purge["Cache Purge API\\nInstant invalidation by URL or tag\\nBroadcast purge to all PoPs\\nUse after deployments or content updates"]
    Vary["Vary / Accept-Encoding\\nSeparate cache entries per\\ncompression (gzip vs brotli)\\nand device type (mobile/desktop)"]
  end

  subgraph FEATURES["CDN FEATURES"]
    TLS["TLS Termination at Edge\\nCertificate management\\nHTTP/2 + HTTP/3 (QUIC)"]
    WAF["WAF / DDoS Protection\\nLayer 7 filtering at edge\\nRate limiting per IP"]
    Comp["Compression\\nBrotli / gzip on the fly\\nMinify JS/CSS"]
  end
`,

"18_Music_Streaming": `flowchart TD
  subgraph CLIENT["CLIENT LAYER"]
    Player["Audio Player\\nAdaptive bitrate streaming\\nPrefetch next track\\nGapless playback\\nHTTP Range requests"]
    Browse["Browse / Search\\nAutocomplete + fuzzy search\\nHTTPS API calls"]
    Playlist["Playlist Manager\\nCollaborative playlists\\nOffline downloads (DRM-encrypted)"]
    Connect["Spotify Connect\\nDevice switch (handoff)\\nWebSocket / MQTT"]
  end

  Player -->|HTTP Range requests| CDN["CDN (Audio Edge Servers)\\nStream audio chunks\\nObject Store: /track_id/24.ogg · 96.ogg · 160.ogg · 320.ogg\\nAdaptive: switch bitrate on bandwidth change"]
  CDN --> S3["Object Store — S3\\nAudio files at 4 bitrates\\nper track (24/96/160/320 kbps)"]

  Browse & Playlist & Connect --> GW["API Gateway\\nAuth JWT · Rate limiting · Geo-routing"]

  GW --> CatalogSvc["Music Catalog Service\\nTrack · Album · Artist · Label metadata"]
  GW --> SearchSvc["Search Service\\nElasticsearch\\nAutocomplete · fuzzy · faceted filters"]
  GW --> PlaylistSvc["Playlist Service\\nCRUD + collab playlists\\nOffline sync"]
  GW --> DeviceSvc["Device Session Service\\nSpotify Connect\\nRedis: session + device map\\nActive device handoff"]

  CatalogSvc --> MySQL["MySQL\\nMetadata: tracks · albums · artists\\nLicensing + rights data"]
  PlaylistSvc --> Cass["Cassandra\\nPlaylists + listen history\\nPK: user_id · SK: created_at"]
  SearchSvc --> ES["Elasticsearch\\nTrack / artist / album index"]

  subgraph RECPIPELINE["RECOMMENDATION PIPELINE"]
    SparkML["Spark Batch ML\\nCollaborative filtering + audio embeddings\\nMatrix factorization on listen history\\nRuns weekly: Discover Weekly · Daily Mix"]
    ModelServing["Model Serving\\nEmbedding ANN lookup (FAISS)\\nNearest neighbor tracks/artists"]
    RecoCache["Redis\\nReco cache: discover_weekly · daily_mix\\nPre-computed per user — refreshed weekly"]
    RecoSvc["Recommendation Service\\nServes /recommend endpoint\\nReal-time context: current track context"]
    SparkML --> ModelServing --> RecoCache --> RecoSvc
  end

  GW --> RecoSvc

  subgraph ANALYTICS["ANALYTICS PIPELINE"]
    KafkaEvents["Kafka\\nlisten-events · skip-events · like-events"]
    Flink["Flink\\nReal-time: play counts · skip rates\\nTrending tracks per region"]
    CHAnalytics["ClickHouse\\nArtist dashboard · label analytics\\nLicensing royalty calculation"]
    KafkaEvents --> Flink --> CHAnalytics
  end

  Player & Browse --> KafkaEvents
`,

"19_Ride_Hailing_Uber": `flowchart TD
  subgraph CLIENTS["CLIENTS"]
    RiderApp["Rider App\\nRequest ride · Track driver\\nRate + pay\\nREST + WebSocket"]
    DriverApp["Driver App\\nGPS stream every 4s\\nAccept/decline requests\\nNavigation\\nWebSocket for location"]
  end

  RiderApp & DriverApp --> GW["API Gateway\\nAuth JWT · Rate limiting · Geo-routing to nearest DC"]

  GW --> RideSvc & LocationSvc & MatchSvc & PricingSvc & PaySvc

  subgraph RIDE["RIDE SERVICE — Trip State Machine"]
    RideSvc["Ride Service\\nStates: requested → matched → driver_en_route\\n→ arrived → in_progress → completed → payment_done\\nEach transition: PostgreSQL UPDATE WHERE status=expected (optimistic lock)\\nOn cancel: refund if applicable · release driver lock · re-queue driver\\nDispute: manual review queue"]
    TripDB["Trip DB — PostgreSQL\\ntrip_id · rider_id · driver_id · status\\npickup_loc · dropoff_loc · fare"]
    RideSvc --> TripDB
  end

  subgraph LOCATION["LOCATION SERVICE — 500K updates/sec"]
    LocationSvc["Location Service\\nIngest 500K GPS updates/sec\\nUpdate in-memory geospatial index\\nPublish to Kafka for tracking + analytics"]

    subgraph GEOINDEX["Geospatial Index (In-Memory)"]
      QuadTree["QuadTree / H3 Hexagonal Index\\nH3: resolution 9 ≈ 0.1 km² per cell\\nFind neighbors O(1) — hexagons tile evenly\\nIndex: Map of H3CellId → List of DriverId\\n2M drivers × 64B = 128 MB — fits in RAM\\nPer-city sharding on dedicated servers"]
      RedisGeo["Redis Geo (fallback / smaller deployments)\\nGEOADD drivers:available lng lat driver_id\\nGEORADIUS 5km COUNT 20\\nO(log N + M)"]
    end

    LocationSvc --> QuadTree & RedisGeo
  end

  subgraph MATCHING["MATCHING SERVICE"]
    MatchSvc["Matching Service\\n1. Query geo-index → nearby available drivers\\n2. Filter: available · correct vehicle type\\n3. Rank: ETA + rating + acceptance rate\\n4. Send request to top driver (15s timeout)\\n5. Decline / timeout → next candidate\\n6. Accept → create trip\\nDistributed lock: SET driver:lock:{id} NX EX 30\\n(prevent double-matching)"]
  end

  subgraph PRICING["PRICING SERVICE"]
    PricingSvc["Pricing Service\\nSurge: demand/supply ratio per H3 cell\\nRecalculate every 30s · cap at 8x\\nFare = (base + per_min×time + per_mile×dist) × surge\\nETA: OSRM / Google Maps road routing"]
    SurgeCache["Redis\\nsurge:{city}:{h3_cell} → multiplier\\nTTL: 30s"]
    PricingSvc --> SurgeCache
  end

  Kafka["Kafka\\ndriver-location · trip-events · payment-events"]
  LocationSvc --> Kafka
  RideSvc --> Kafka
  Kafka --> Analytics["Analytics\\nFlink → ClickHouse\\nTrip metrics · driver earnings · surge history"]
  PaySvc["Payment Service\\nTriggered on COMPLETED\\nCharge saved card · split driver payout"]
`,

"20_Proximity_Server": `flowchart TD
  subgraph CLIENTS["CLIENTS"]
    SearchClient["Search Nearby Businesses\\n(REST — one-shot query)"]
    FriendsClient["Nearby Friends\\n(WebSocket — real-time updates)"]
  end

  SearchClient & FriendsClient --> GW["API Gateway\\nAuth · Rate limiting · Geo-routing"]

  subgraph SEARCH["PROXIMITY SEARCH SERVICE — Businesses"]
    ProxSvc["Proximity Search Service\\n1. Parse lat/lng from request\\n2. Compute GeoHash of query point\\n3. Query QuadTree or Redis GEO index\\n4. Filter results by exact radius\\n5. Enrich from Business Cache (Redis)\\n6. Return ranked results"]

    subgraph GEOINDEX["GEOSPATIAL INDEX OPTIONS"]
      QuadTree["Option A: In-Memory QuadTree\\nReplicated across servers\\nFull tree: 200M businesses × 32B = 6.4 GB/node\\nNightly rebuild from MySQL\\nIncremental updates via Kafka CDC"]
      RedisGEO["Option B: Redis GEO Index\\nGEOADD businesses:{category} lng lat biz_id\\nGEORADIUS 5km COUNT 50\\nO(N) scan within bounding box\\n+ Bloom filter for fast pre-check"]
    end

    BizCache["Redis — Business Cache\\nbiz:{id} → Hash {name, category, lat, lng, rating}\\nTTL: 3600s\\nWrite-through on MySQL update"]
    BizDB["MySQL — Business Listings\\nSource of truth for all business data\\nQuadTree rebuilt from MySQL nightly\\nIncremental updates via Kafka CDC"]

    ProxSvc --> QuadTree & RedisGEO --> BizCache --> BizDB
  end

  subgraph FRIENDS["NEARBY FRIENDS SERVICE — Real-Time"]
    FriendsSvc["Nearby Friends Service\\nWebSocket per user\\nReceive location updates every 4s\\nQuery friends' locations from Redis\\nPush nearby friends list to client\\nFriend graph from Social Graph Service"]
    UserLocRedis["Redis GEO — User Locations\\nGEOADD user_locations lng lat user_id\\nTTL per entry: 30s (expire if no update)\\nGEORADIUS for friends within 1 km"]
    FriendsSvc --> UserLocRedis
  end

  GW --> ProxSvc & FriendsSvc
`,

};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function slugFromFilename(f: string) {
  return f.replace(/\.md$/, "").replace(/_/g, "-").toLowerCase();
}

function buildMermaidFile(chart: string) {
  return THEME_INIT + chart;
}

function transformMarkdown(content: string, slug: string): string {
  let lines = content.split("\n");

  // Step 1: Replace ASCII code block with image ref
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

  // Step 2: Extract ### Component Deep Dive → ## 5.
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

// ─── Main ─────────────────────────────────────────────────────────────────────

function main() {
  mkdirSync(DIAGRAMS_DIR, { recursive: true });
  const fs = require("fs");

  const BATCH = [
    "11_Typeahead_Autocomplete.md",
    "12_Search_Engine.md",
    "13_Web_Crawler.md",
    "14_Top_K_Rankings.md",
    "15_Video_Streaming_Platform.md",
    "16_Distributed_Stream_Processing.md",
    "17_CDN.md",
    "18_Music_Streaming.md",
    "19_Ride_Hailing_Uber.md",
    "20_Proximity_Server.md",
  ];

  for (const filename of BATCH) {
    const prefix = filename.replace(/\.md$/, "");
    const slug = slugFromFilename(filename);
    const mdPath = join(PROBLEMS_DIR, filename);
    const svgPath = join(DIAGRAMS_DIR, `${slug}-hld.svg`);

    console.log(`\n▶ ${filename}`);

    if (DIAGRAMS[prefix]) {
      const tmpFile = `/tmp/${slug}.mmd`;
      fs.writeFileSync(tmpFile, buildMermaidFile(DIAGRAMS[prefix]));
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

  console.log("\n✅ Batch 11–20 done!");
}

main();
