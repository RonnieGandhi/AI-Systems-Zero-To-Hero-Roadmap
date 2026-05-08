#!/usr/bin/env tsx
/**
 * Batch 91–102 (final): Rich mermaid diagrams faithful to every concept in the ASCII art.
 * Run: npx tsx scripts/process-batch-91-102.ts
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

"90_Multiplayer_Game_Backend": `flowchart TD
  subgraph CLIENTS90["GAME CLIENTS (PC/Console/Mobile)"]
    GameEngine["Client Game Engine\\nRender game world · Capture player input\\nClient-side prediction (show result before server confirms)\\nInterpolation for remote players (smooth movement)\\nSend inputs via UDP · Receive world state via UDP"]
  end

  subgraph PLATFORM["PLATFORM SERVICES"]
    GW90["Gateway/Router\\nJWT auth · Request routing · DDoS protection"]
    Matchmaker["Matchmaking Service\\nGlicko-2 skill rating per player\\nQueue players by skill bracket\\nWiden search over time (prevent long waits)\\nMatch found → allocate game server → notify lobby"]
    LobbySvc["Lobby Service\\nRoom CRUD · Ready-up flow\\nInvite friends · Group formation\\nTransfer to game server on match start"]
    ProfileSvc["Profile and Inventory Service\\nPlayer stats · Achievements · Cosmetics\\nPostgreSQL player DB · Redis session cache"]
    LeaderboardSvc["Leaderboard Service\\nRedis Sorted Sets per season/mode\\nZREVRANK for player rank (O(log N))\\nPer-season leaderboards archived to PostgreSQL"]
    GW90 --> Matchmaker & LobbySvc & ProfileSvc & LeaderboardSvc
  end

  GameEngine -->|"UDP game + TCP/WS meta"| GW90

  subgraph GAMESERVER["GAME SERVER LAYER"]
    GameSvr["Dedicated Game Server (per match)\\nSimulation loop: 60 ticks/sec (16.7ms per tick)\\nReceive inputs from all players\\nSimulate authoritative game state\\nSend state snapshots to all players\\nServer-side rollback and reconciliation\\nAnti-cheat: validate inputs server-side (ignore impossible moves)"]
    GameAlloc["Game Server Allocator (Agones/K8s)\\nOn match found: spawn game server pod\\nAssign: IP + port to players\\nMonitor: health + player count\\nReclaim: terminate pod after match ends"]
    GameSvr --> GameAlloc
  end

  Matchmaker -->|"allocate game server"| GameAlloc
  GameEngine -->|"UDP game data"| GameSvr

  subgraph STORAGE90["STORAGE + EVENTS"]
    Redis90["Redis\\nMatchmaking queues · Session data\\nLeaderboard sorted sets · Player presence"]
    PG90["PostgreSQL\\nPlayer profiles · Match history · Inventory\\nSeason data · Achievements"]
    Kafka90["Kafka (game-events)\\nMatch result · Score updates · Level ups\\nConsumed by: leaderboard updater · analytics · rewards"]
    GameSvr --> Kafka90
    Kafka90 --> LeaderboardSvc & Analytics90["Analytics (ClickHouse)\\nEngagement · Churn prediction · Balance tuning"]
  end
`,

"91_P2P_File_Transfer_BitTorrent": `flowchart TD
  subgraph PEERDISCOVERY["PEER DISCOVERY LAYER"]
    Tracker91["Tracker (Optional — Centralized)\\nMaintains peer list per torrent (by info_hash)\\nPeer announces: 'I have this torrent, here is my IP:port'\\nOn request: returns random subset of peers (50-200)\\nDoes NOT transfer file data — rendezvous point only\\nCan be replaced by DHT in trackerless mode"]
    DHT91["DHT Network (Kademlia — Distributed Hash Table)\\nEvery peer is a DHT node (stores subset of peer lists)\\nKey: info_hash → Value: list of peers with that torrent\\nLookup: O(log N) hops to find responsible node\\nannounce_peer: 'I have torrent X' → stored in DHT\\nget_peers: 'Who has torrent X?' → returns peer list\\nNo central server — fully decentralized\\nNode ID: 160-bit random (same space as SHA-1 info_hash)\\nDistance: XOR metric — d(A,B) = A XOR B\\nRouting: K-buckets (k=8 peers per distance range)"]
    PEX91["PEX — Peer Exchange\\nPeers share their known peer lists with each other\\nReduces tracker/DHT load\\nFast peer discovery once connected to any peer"]
  end

  subgraph PEER91["PEER (BitTorrent Client)"]
    TorrentFile91["Torrent / Magnet Link\\ninfo_hash: SHA-1 of info dict (20 bytes)\\nPiece hashes: SHA-1 per piece (integrity verification)\\nPiece size: typically 256KB–1MB\\nTracker URLs (optional in magnet)"]
    PieceManager91["Piece Manager\\nBitfield: which pieces this peer has\\nRarest-first selection: download rarest pieces first\\n(maximizes availability across swarm)\\nVerify SHA-1 hash on piece completion\\nReject piece if hash mismatch"]
    Choking91["Choking Algorithm (Bandwidth Fairness)\\nUnchoke top 4 peers by upload speed to this peer\\nOptimistic unchoke: 1 random peer per 30s\\nTit-for-tat: upload to peers who upload to you\\nSeeders: choke peers who are slowest to seed to swarm"]
    Wire91["BitTorrent Wire Protocol (TCP)\\nHandshake: info_hash + peer_id\\nMessages: have · bitfield · request · piece · cancel\\nPipelining: queue 5 requests per peer\\nMax download: TCP congestion control limits rate"]
    TorrentFile91 --> PieceManager91
    PieceManager91 --> Choking91
    Choking91 --> Wire91
  end

  PEERDISCOVERY --> PieceManager91

  subgraph PEERB["PEER B / SWARM"]
    Swarm91["Swarm: all peers sharing same torrent\\nLeecher: has partial file (downloading)\\nSeeder: has complete file (uploading only)\\nPeer A uploads to Peer B → Peer B unchokes A\\nSwarm health: seeder ratio (> 1.0 = healthy)"]
  end

  Wire91 <-->|"TCP direct connections"| Swarm91
`,

"92_Email_Service_Gmail": `flowchart TD
  subgraph INBOUND["INBOUND PATH"]
    ExtMTA["External MTA (Sender's Mail Server)"]
    MXGateway["MX Gateway (SMTP Receiver)\\nTLS / STARTTLS encryption\\nSPF check: sender IP authorized for domain?\\nDKIM check: cryptographic signature valid?\\nDMARC check: alignment policy enforced?\\nRate limiting per sending IP\\nConnection-level spam filtering (IP reputation)"]
    SpamFilter["Spam and Phishing Filter\\nLayer 1 — Rules: IP/domain blocklists · SPF/DKIM fail · Known patterns\\nLayer 2 — ML: Naive Bayes + Neural (content features)\\nLayer 3 — User signals: user marked as spam → train model\\nPhishing: URL extraction · lookalike domain detection\\nOutcome: ACCEPT · QUARANTINE (spam folder) · REJECT"]
    ExtMTA -->|SMTP| MXGateway --> SpamFilter
  end

  subgraph STORAGE92["MAILBOX STORAGE"]
    MailboxStore["Mailbox Store (Sharded by user_id)\\nCustom distributed storage (like Bigtable)\\nRow key: user_id + folder + timestamp (reverse)\\nColumns: raw email bytes (RFC 5322) · metadata\\nShard: consistent_hash(user_id) → storage node\\nReplication: 3 replicas per shard\\nCompression: gzip per email · Dedup attachments by hash"]
    AttachStore["Attachment Store (Blob Storage / S3)\\nLarge attachments stored separately (> 100KB)\\nContent-addressed: hash → dedup across users\\nVirusScan before storage\\nThumbnail generation for images/PDFs"]
    MailboxStore --> AttachStore
  end

  SpamFilter --> MailboxStore

  subgraph SEARCH92["SEARCH AND INDEXING"]
    Indexer92["Indexer (Async)\\nParse email: subject · from · body · attachments\\nExtract tokens: stem · lowercase · stop words\\nWrite to inverted index per user\\nCatchup index: re-index on schema change"]
    SearchIdx["Search Index (Elasticsearch per user shard)\\nInverted index: term → [email_id, position]\\nQuery: full-text search + filters (date · from · has attachment)\\nAll queries scoped to user_id (security boundary)"]
    Indexer92 --> SearchIdx
  end

  MailboxStore --> Indexer92

  subgraph OUTBOUND["OUTBOUND PATH"]
    ComposeAPI["Compose API\\nSMTP Service · Draft storage · Send validation"]
    SendQueue["Send Queue (Kafka)\\nEnqueue sent email\\nRetry logic: exponential backoff for temp failures\\nBounce handling: hard bounce → disable address"]
    DeliveryPipeline["Delivery Pipeline\\nDKIM sign · SPF alignment · DMARC policy\\nMX lookup for recipient domain\\nDeliver via SMTP to recipient MTA\\nHandle: 550=hard bounce · 421=retry · 250=delivered"]
    ComposeAPI --> SendQueue --> DeliveryPipeline
  end

  subgraph PUSHNOTIF["PUSH NOTIFICATIONS"]
    PushSvc92["Push Notification Service\\nNew email arrives → push to mobile/web\\nApple APNS · Google FCM · Web Push (VAPID)\\nBatch if multiple arrive rapidly (debounce 5s)"]
  end

  MailboxStore --> PushSvc92
`,

"93_Cryptocurrency_Exchange": `flowchart TD
  Client93["Client (Web/Mobile/API)"]
  GW93["API Gateway\\nRate limiting · JWT auth · IP whitelisting for API keys\\nRequest validation · HMAC signature verification"]
  Client93 -->|"REST + WebSocket"| GW93

  subgraph TRADING93["TRADING LAYER"]
    OrderSvc93["Order Service\\nPre-trade balance check: Redis available_balance\\nReserve funds atomically: Redis DECR\\nRoute to correct matching engine shard by trading pair\\nOrder types: market · limit · stop · IOC · GTC · FOK"]
    MatchEngine93["Matching Engine (one per trading pair, single-threaded)\\nPrice-time priority order book (same as stock exchange design)\\nIn-memory sorted: TreeMap bids (desc) + asks (asc)\\nWAL for durability: persist before ACK to client\\nProduces: trades · order updates · book snapshots"]
    PostTrade["Post-Trade Processing\\nSettlement: update balances (PostgreSQL + Redis)\\nFee calculation: maker/taker fee, tier-based (0.1%-0.5%)\\nTrade events → Kafka → WebSocket real-time feed"]
    GW93 --> OrderSvc93 --> MatchEngine93 --> PostTrade
  end

  subgraph MKTDATA["MARKET DATA"]
    MktDataSvc93["Market Data Service\\nLevel 1: best bid/ask + last price (WebSocket, < 50ms)\\nLevel 2: full order book depth (WebSocket)\\nKline/OHLCV: candle data per interval (1m/5m/1h/1d)\\nTrade feed: every fill broadcast to subscribers\\nStored in ClickHouse for historical charts"]
  end

  MatchEngine93 --> MktDataSvc93

  subgraph STORAGE93["STORAGE"]
    Redis93["Redis\\navailable_balance:{user}:{currency} = amount\\nreserved_balance:{user}:{currency} = amount\\nOrder book snapshot cache (for fast restores)\\nSession + auth token cache"]
    PG93["PostgreSQL\\nUsers · KYC verification status\\nOrders: all order history with status\\nTrades: execution records\\nLedger: double-entry per trade\\nWallets: internal + external deposit addresses"]
    ClickHouse93["ClickHouse\\nOHLCV candles per trading pair · Trade history\\nUser activity analytics · Fee revenue"]
  end

  PostTrade --> Redis93 & PG93

  subgraph WALLET93["BLOCKCHAIN WALLET"]
    WalletSvc93["Wallet Service\\nDeposit: monitor blockchain for incoming txns\\nWithdrawal: sign txn with HSM (Hardware Security Module)\\nCold storage: 95% funds offline (multi-sig)\\nHot wallet: 5% for immediate withdrawals\\nAnti-money-laundering: Chainalysis screening on withdrawals"]
  end

  PG93 --> WalletSvc93
`,

"94_Leaderboard_System": `flowchart TD
  Client94["Game Client / Web Dashboard / Mobile App"]
  GW94["API Gateway\\nRate limiting · Auth · Request routing"]
  Client94 --> GW94

  subgraph LBSVC["LEADERBOARD SERVICE"]
    ScoreWriter["Score Writer\\nValidate score (anti-cheat: delta sanity check)\\nUpdate Redis sorted set: ZADD + ZINCRBY\\nPublish score event to Kafka"]
    RankReader["Rank Reader\\nTop K: ZREVRANGE lb:{scope} 0 K-1 WITHSCORES\\nUser rank: ZREVRANK lb:{scope} user_id\\nAround user: ZREVRANGE centered on user rank\\nFriends leaderboard: ZREVRANGE filtered to friend set"]
    HistorySvc94["History Service\\nSnapshot daily top-10K → PostgreSQL\\nSeason archives (end-of-season permanent record)\\nPlayer personal best history"]
    GW94 --> ScoreWriter & RankReader & HistorySvc94
  end

  subgraph REDIS94["REDIS CLUSTER (Primary Store)"]
    RedisSorted["Sorted Set per leaderboard scope:\\nZADD lb:global:all-time score user_id\\nZADD lb:weekly:game1 score user_id\\nZADD lb:daily:region:us score user_id\\nZADD lb:season:s42 score user_id\\nZREVRANK → O(log N) rank lookup\\nZREVRANGE 0 99 → O(log N + K) top-100\\nZINcrby → atomic score increment\\n\\nMemory: ~1.5 GB per 10M entries\\n1000 LBs × 1.5 GB = 1.5 TB total (Redis Cluster)"]
  end

  ScoreWriter --> RedisSorted
  RankReader --> RedisSorted

  Kafka94["Kafka (score-events)\\nfan-out: leaderboard update · rewards · notifications"]
  ScoreWriter --> Kafka94
  Kafka94 --> HistorySvc94 & RewardSvc94["Rewards Service\\nFirst place this week: award badge\\nTop 10%: award cosmetic item"]

  subgraph PG94["POSTGRESQL (Historical)"]
    PGHist["Daily snapshots of top 10K\\nSeason archives (permanent)\\nPlayer score history per season\\nCursor-based pagination for season history"]
  end

  HistorySvc94 --> PGHist

  subgraph SCALE94["SCALING NOTES"]
    Scale94["10M players, 1000 leaderboard types:\\nRedis Cluster: shard by leaderboard_id\\nRead replicas per shard for rank queries\\nAggregation: merge-sort from shards for global top-K\\nFriend leaderboard: compute on read (filter global set)"]
  end
`,

"95_Hotel_Booking_System": `flowchart TD
  Client95["Web / Mobile / OTA Partners (Booking.com, Expedia APIs)"]
  GW95["API Gateway\\nRate limiting · JWT auth · Partner API key validation"]
  Client95 --> GW95

  subgraph SERVICES95["MICROSERVICES"]
    SearchSvc95["Search Service\\nGeo + date queries\\nFilters: amenities · star rating · price range\\nSort/rank: price · relevance · guest rating\\nAvailability check (pre-filter)\\nFan-out: Elasticsearch (hotel info) + PostgreSQL (availability)"]
    BookingSvc95["Booking Service\\nReserve room-night (inventory lock)\\nPayment integration (authorize-then-capture)\\nConfirm: deduct inventory · send confirmation\\nCancel: release inventory · trigger refund policy\\nRace condition prevention: SELECT FOR UPDATE on room_inventory"]
    PricingSvc95["Pricing Service\\nDynamic pricing: demand × seasonality × occupancy rate\\nRate parity enforcement: check OTA vs direct price\\nYield management: raise price as occupancy approaches 100%\\nLast-minute discounts: < 24h until stay"]
    NotifSvc95["Notification Service\\nConfirmation emails · Cancel alerts\\nReminders: 24h before check-in\\nPush to mobile app"]
    GW95 --> SearchSvc95 & BookingSvc95 & PricingSvc95 & NotifSvc95
  end

  subgraph STORAGE95["STORAGE"]
    ES95["Elasticsearch\\nHotel profiles: name · location · amenities · photos\\nGeo index: bounding box + radius search\\nReviews and ratings: facets + full text\\nUpdated async from PostgreSQL via Kafka connector"]
    PG95["PostgreSQL (Primary)\\nroom_inventory: (hotel_id, room_type_id, date) → {total, available}\\nreservations: booking_id · user_id · hotel_id · dates · status\\nhotels and room_types: master catalog\\ncancellation_policies: refund rules per booking\\nSELECT ... FOR UPDATE for atomic reservation"]
    Redis95["Redis\\nAvailability cache: room_avail:{hotel}:{date} TTL 5 min\\nSession + auth tokens\\nIdempotency keys for booking requests"]
    Kafka95["Kafka\\nbooking-events: confirmed/cancelled/modified\\nES index sync · Notification trigger · Analytics feed"]
  end

  SearchSvc95 --> ES95 & PG95 & Redis95
  BookingSvc95 --> PG95 & Redis95 & Kafka95
  PricingSvc95 --> Redis95
  Kafka95 --> NotifSvc95 & AnalyticsSvc95["Analytics (ClickHouse)\\nOccupancy rates · Revenue per property · Booking funnel"]
`,

"96_Backup_Disaster_Recovery": `flowchart TD
  subgraph PRIMARY["PRIMARY REGION (us-east-1)"]
    PGPrimary["PostgreSQL Cluster"]
    CassandraPrimary["Cassandra Cluster"]
    RedisPrimary["Redis Cluster"]
    S3Primary["S3 (Blobs)"]

    BackupAgent["Backup Agent (per data source)\\nPostgreSQL: pg_basebackup (full) + WAL archiving (enables PITR)\\nCassandra: sstable snapshot + incremental backup\\nRedis: RDB snapshot + AOF streaming\\nS3: Cross-region replication (built-in CRR)\\nCompression: LZ4 (fast, hot data) · ZSTD (high ratio, cold data)\\nDeduplication: block-level dedup (same block stored once)\\nEncryption: AES-256-GCM with per-backup key from KMS"]

    HotStorage["Primary Backup Storage (S3 Standard)\\nLast 7 days (hot tier — fast restore)\\nLifecycle rule: auto-transition to IA after 7 days\\nLifecycle rule: transition to Glacier after 30 days"]

    PGPrimary & CassandraPrimary & RedisPrimary & S3Primary --> BackupAgent
    BackupAgent --> HotStorage
  end

  subgraph DR["DR REGION (us-west-2)"]
    DRStorage["DR Backup Storage (S3, replicated)\\nMirror of all backup tiers\\nCross-region replication: < 1 hour lag\\nGlacier Deep Archive: > 90 days (compliance retention)"]

    DRStandby["DR Standby Systems (Warm/Hot)\\nWarm DR: infrastructure pre-provisioned, data restored on failover\\nRTO: 1-4 hours · RPO: < 1 hour (WAL streaming)\\nHot DR: active-active, both regions serving traffic\\nRTO: < 5 min · RPO: seconds (sync replication)"]

    DRValidation["Backup Validation (Weekly Automated)\\nRestore to isolated DR environment\\nRun data consistency checks:\\n- Row counts match source\\n- Checksums of sampled rows\\n- Application smoke tests\\nAlert if restore fails or data mismatch"]
    HotStorage -->|"cross-region replication"| DRStorage
    DRStorage --> DRStandby & DRValidation
  end

  subgraph ORCHESTRATION["ORCHESTRATION"]
    BackupOrch["Backup Orchestrator\\nSchedule: hourly incremental · daily full\\nMonitor: backup completion + duration\\nAlert: backup lag > SLO · restore test failure\\nDashboard: RPO achieved per system · RTO estimates"]
    FailoverRunbook["Failover Runbook (Automated)\\nDetect: primary region health checks fail\\nNotify: PagerDuty → on-call team\\nExecute: DNS failover to DR region (TTL: 60s)\\nRestore: latest backup to DR systems if not warm"]
  end

  BackupAgent --> BackupOrch
  BackupOrch --> FailoverRunbook
`,

"97_Ad_Click_Prediction": `flowchart TD
  subgraph SERVING97["REAL-TIME SERVING (< 10ms total budget)"]
    AdRequest97["Ad Request (from RTB system)\\nContains: user_id · ad_id · page_url · device · geo"]
    FeatureRetrieval97["Feature Retrieval (< 2ms)\\nRedis lookup: user features + ad features\\nAssemble ~100 features:\\n- User: age · gender · interests · past CTR · session depth\\n- Ad: category · advertiser · creative size · historical CTR\\n- Context: page category · time of day · device · geo\\n- Cross: user_interest × ad_category interaction features"]
    ModelInference97["Model Inference (< 5ms)\\nModel: LightGBM (Gradient Boosted Trees) or Deep and Cross Network\\nONNX/TensorRT runtime for fast CPU/GPU inference\\nReturn: P(click) probability score\\nRanking: sort ads by expected revenue = P(click) × bid_price"]
    AdRequest97 --> FeatureRetrieval97 --> ModelInference97
  end

  subgraph FEATURESTORE97["FEATURE STORE"]
    OfflineFeatures97["Offline (Batch) Features — Spark/Hive Daily\\nUser-level: 30-day CTR · category affinity · spend history\\nAd-level: historical CTR per creative · ad fatigue rate\\nWrite to Redis (warm) + DynamoDB (fallback)"]
    OnlineFeatures97["Online (Real-time) Features — Flink Streaming\\nSession: clicks in last 1h · pages visited\\nRecency: time since last ad click\\nWrite to Redis (TTL 1h)\\nSame feature pipeline code → no training-serving skew"]
  end

  FeatureRetrieval97 --> OfflineFeatures97 & OnlineFeatures97

  subgraph TRAINING97["TRAINING PIPELINE (Daily)"]
    ClickLogs97["Click Logs\\nKafka → S3 (raw events)\\nLabel: clicked=1 · not_clicked=0\\nAttribution window: 30 min click-through"]
    TrainPipeline97["Training Pipeline (Spark)\\nJoin: impression → click logs\\nFeature generation (same code as online)\\nTrain LightGBM on labeled examples\\nEvaluation: AUC-ROC · Log-loss · Calibration\\nA/B shadow test before promoting new model"]
    ModelRegistry97["Model Registry\\nVersioned model artifacts\\nCanary: 5% traffic → new model\\nFull rollout if AUC improves"]
    ClickLogs97 --> TrainPipeline97 --> ModelRegistry97 --> ModelInference97
  end

  subgraph EVAL97["EVALUATION AND FEEDBACK"]
    Feedback97["Online Evaluation\\nSplit: 90% current model · 10% new model\\nMetrics: CTR · RPM (revenue per mille) · Calibration\\nAuto-promote if improvement significant (p < 0.05)\\nAuto-rollback if CTR drops > 5%"]
    ModelInference97 --> Feedback97
  end
`,

"98_ML_Feature_Store": `flowchart TD
  subgraph SOURCES98["DATA SOURCES"]
    BatchSrc98["Batch: Data Warehouse (Hive/BigQuery/Snowflake) → Spark jobs (daily)"]
    StreamSrc98["Streaming: Kafka topics → Flink/Spark Streaming (real-time)"]
    RequestSrc98["Request-time: Computed on-the-fly during inference (e.g. time of day)"]
  end

  subgraph TRANSFORM98["TRANSFORMATION LAYER (Key: Same Code for Batch + Streaming)"]
    FeatureEngine98["Feature Transformation Engine\\nSAME CODE runs for batch and streaming:\\n(This eliminates training-serving skew)\\n\\n@feature(entity='user', name='user_avg_purchase_30d')\\ndef avg_purchase_30d(transactions):\\n    return transactions\\n        .filter(last_30_days)\\n        .agg(avg('amount'))\\n\\nBatch mode: Spark processes full history daily\\nStreaming mode: Flink maintains sliding window\\nBoth produce IDENTICAL results for same input"]
    FeatureRegistry98["Feature Registry (Metadata Catalog)\\nFeature definitions: name · type · entity · owner\\nLineage: which pipeline produces this feature\\nStatistics: mean · stddev · null rate (data quality)\\nVersion history: feature schema evolution\\nSearch: find features by entity or keyword"]
    FeatureEngine98 --> FeatureRegistry98
  end

  SOURCES98 --> FeatureEngine98

  subgraph STORAGE98["STORAGE LAYER"]
    OnlineStore98["Online Store (Redis/DynamoDB — Low Latency)\\nKey: entity_id (user_id / item_id / session_id)\\nValue: {feature_name: value, ...}\\nLatency: < 5ms point lookup\\nUsed by: serving systems at inference time\\nTTL: aligned to feature freshness SLA"]
    OfflineStore98["Offline Store (S3 + Hive/Spark — High Throughput)\\nPartitioned by entity + date\\nUsed by: model training · batch inference\\nJoin: point-in-time correct joins (no leakage)\\nFormat: Parquet for efficiency"]
  end

  FeatureEngine98 --> OnlineStore98 & OfflineStore98

  subgraph SERVING98["SERVING (Model Inference)"]
    ServingLayer98["Feature Serving API\\nLookup by entity_id → return feature vector\\nFan-out: merge online + request-time features\\nBatch fetch: get features for list of entities\\nCache miss: fetch from offline store (slower)"]
    ModelInfer98["ML Model\\nReceive: assembled feature vector\\nInfer: prediction · score · recommendation\\nLog: features used → training data for next cycle"]
    OnlineStore98 --> ServingLayer98 --> ModelInfer98
  end

  subgraph MONITORING98["MONITORING + DATA QUALITY"]
    Monitor98["Feature Monitoring\\nData drift: compare current distribution vs training distribution\\nNull rate: alert if null% exceeds threshold\\nFreshness: alert if feature not updated within SLA\\nTraining-serving skew: compare online vs offline values"]
  end

  FeatureEngine98 --> Monitor98
`,

"99_Shared_Calendar_System": `flowchart TD
  Client99["Web / Mobile / Desktop / External CalDAV Clients (Outlook, Apple)"]
  GW99["API Gateway\\nOAuth auth · Rate limiting · CalDAV protocol translation"]
  Client99 -->|"REST + WebSocket + CalDAV"| GW99

  subgraph SERVICES99["SERVICES"]
    EventSvc99["Event Service\\nCRUD for calendar events\\nRRULE expansion: recurring event generation\\nExample: RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR\\nGenerate occurrences on-demand (don't store all)\\nAttendee management: invite · accept · decline\\nTimezone and DST handling (store in UTC, display in local)\\nException dates for modified occurrences"]
    FreeBusySvc99["Free/Busy Service\\nAggregate across all calendars for user\\nBitmask per user per day: 15-min slots → 96 bits/day\\nSlot suggestion: find common free slots for N attendees\\nQuery: O(1) per user day (bitwise AND for group scheduling)"]
    NotifSvc99["Notification Service\\nReminders: 15m / 1h / 1d before event start\\nInvite RSVP: notify organizer of response\\nPush notifications + email\\niCal attachment in invite emails"]
    RoomSvc99["Room Booking Service\\nAvailable room query: filter by capacity + date\\nCapacity check: attendee count vs room capacity\\nConflict prevention: SELECT FOR UPDATE on room slot\\nDirectory integration: LDAP/AD for room catalog"]
    GW99 --> EventSvc99 & FreeBusySvc99 & NotifSvc99 & RoomSvc99
  end

  subgraph STORAGE99["STORAGE"]
    PG99["PostgreSQL\\nevents: event_id · calendar_id · title · start · end · rrule · timezone\\nattendees: event_id · user_id · status (accepted/declined/tentative)\\nrecurrence_exceptions: event_id · exception_date · modified_event\\ncalendars: calendar_id · owner · sharing_permissions\\nrooms: room_id · name · capacity · location"]
    Redis99["Redis\\nFree/busy bitmask per user per day (TTL: 7 days)\\nRoom availability cache (TTL: 5 min)\\nNotification scheduling: ZADD with score = trigger_timestamp\\nSession and auth token cache"]
    Kafka99["Kafka\\nevent-changes: create/update/delete events\\nConsumed by: notification scheduler · CalDAV sync · analytics\\nCalDAV push: NOTIFY to subscribed clients on change"]
  end

  EventSvc99 & FreeBusySvc99 & RoomSvc99 --> PG99 & Redis99
  EventSvc99 --> Kafka99
  Kafka99 --> NotifSvc99 & CalDAVSync99["CalDAV Sync Service\\nPush changes to Outlook/Apple Calendar\\nSubscription-based push (WebDAV SUBSCRIBE)\\nFallback: polling every 15 min"]
`,

"101_CDC_Pipeline": `flowchart TD
  subgraph SOURCES101["SOURCE DATABASES"]
    PG101["PostgreSQL (Primary)\\nWAL — Write Ahead Log\\nLogical Replication Slot"]
    MySQL101["MySQL (Primary)\\nBinlog (row-based)\\nBinlog position"]
    Mongo101["MongoDB (Primary)\\nOplog — operation log\\nChange stream resume token"]
    SQLSvr101["SQL Server (Primary)\\nChange Tracking / CDC Tables\\nLSN — Log Sequence Number"]
  end

  subgraph CAPTURE["CAPTURE LAYER (Debezium + Kafka Connect)"]
    KCConnect["Kafka Connect Cluster (Distributed Mode)\\nWorker 1: Debezium PostgreSQL Connector\\n  - Read WAL via logical replication slot\\n  - Emit: INSERT/UPDATE/DELETE events\\nWorker 2: Debezium MySQL Connector\\n  - Read binlog (row-based mode)\\nWorker 3: Debezium MongoDB Connector\\n  - Read oplog entries\\nOffset storage: Kafka (committed offsets for resume)\\nFault tolerance: tasks redistributed on worker failure"]
    DebeziumEvent["Debezium Change Event Structure:\\n{\\n  op: 'c' (create) | 'u' (update) | 'd' (delete)\\n  source: {table, ts_ms, txnId, lsn}\\n  before: {old row values} (null for INSERT)\\n  after: {new row values} (null for DELETE)\\n  ts_ms: event timestamp\\n}"]
    KCConnect --> DebeziumEvent
  end

  SOURCES101 --> KCConnect

  subgraph KAFKA101["KAFKA (Change Event Bus)"]
    KafkaTopics101["Topics per source table:\\ndbserver.public.users\\ndbserver.public.orders\\ndbserver.inventory.products\\nPartitioned by primary key → ordered per row\\nRetention: 7 days (replay capability)\\nCompacted topics: keep latest per key (stateful sinks)"]
  end

  KCConnect --> KafkaTopics101

  subgraph CONSUMERS101["DOWNSTREAM CONSUMERS"]
    ESSync["Elasticsearch Sync\\nConsume → upsert/delete documents\\nNear real-time search index (< 1s lag)"]
    DataWarehouse101["Data Warehouse (Snowflake/BigQuery)\\nConsume → merge into fact tables\\nMaintain full history of all changes"]
    RedisSync101["Redis Cache Invalidation\\nConsume → DELETE or SET affected keys\\nPrevent stale cache reads"]
    Analytics101["Flink Stream Processing\\nAggregate: revenue per minute\\nAlert: order_status changed to failed"]
    AuditLog101["Audit Log\\nAppend-only store: who changed what and when\\nCompliance: SOC2 / GDPR / HIPAA requirements"]
  end

  KafkaTopics101 --> ESSync & DataWarehouse101 & RedisSync101 & Analytics101 & AuditLog101
`,

"102_Workflow_Orchestration_Temporal": `flowchart TD
  subgraph CLIENTS102["CLIENT APPLICATIONS"]
    OrderSvc102["Order Service\\nStart: ProcessOrder(orderId, items, addr)"]
    PaymentSvc102["Payment Service\\nStart: ChargePayment(paymentId, amount, card)"]
    OnboardingSvc102["Onboarding Service\\nStart: UserOnboarding(userId, email)"]
  end

  CLIENTS102 -->|"gRPC / Temporal SDK"| FrontendSvc

  subgraph TEMPORAL["TEMPORAL SERVER"]
    FrontendSvc["Frontend Service\\ngRPC API gateway (all client requests)\\nRequest validation · Auth · Rate limiting\\nRoute to correct History Service shard by workflow_id\\nStateless — horizontally scalable"]

    HistorySvc102["History Service (Sharded by workflow_id)\\nSource of truth for all workflow state\\nMaintain event history: every state transition persisted\\nApply commands from Matching Service\\nSchedule: activity tasks + timer tasks\\nPublish decisions to Matching Service"]

    MatchingSvc["Matching Service (Task Queues)\\nMatch: workflow tasks → available workers\\nBuffer tasks when workers busy\\nHandle sticky execution: prefer same worker for workflow\\nTask queue per workflow type"]

    WorkerSvc102["Worker Service (Your Code, External Process)\\nPoll Matching Service for tasks\\nExecute workflow code deterministically\\nExecute activities (actual work: HTTP calls, DB writes)\\nReport: task completion or failure back to Temporal\\nRetry: automatic with configurable retry policy"]

    FrontendSvc --> HistorySvc102 --> MatchingSvc --> WorkerSvc102
    WorkerSvc102 -->|"task completion"| HistorySvc102
  end

  subgraph STORAGE102["PERSISTENCE (Temporal DB)"]
    TempDB["PostgreSQL / Cassandra\\nWorkflow execution state (event sourced)\\nAll events: WorkflowStarted · ActivityScheduled · ActivityCompleted · TimerFired\\nVisibility: searchable attributes for workflow lookup\\nSharded by workflow_id for scale\\nEvent history: immutable append-only log"]
  end

  HistorySvc102 --> TempDB

  subgraph WORKFLOW_FEATURES["KEY FEATURES"]
    Durability102["Durability + Reliability:\\nDurable timers: sleep(days=30) survives server restart\\nAutomatic retry: activity retries with backoff policy\\nSaga pattern: compensating transactions on failure\\nVersioning: safe code deploys without breaking running workflows"]
    DeterminismRule["Determinism Rule:\\nWorkflow code MUST be deterministic\\nNo random · No system clock · No direct I/O\\nAll side effects via Activities (idempotent, retryable)\\nReplaying history must produce same decisions"]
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
    "90_Multiplayer_Game_Backend.md",
    "91_P2P_File_Transfer_BitTorrent.md",
    "92_Email_Service_Gmail.md",
    "93_Cryptocurrency_Exchange.md",
    "94_Leaderboard_System.md",
    "95_Hotel_Booking_System.md",
    "96_Backup_Disaster_Recovery.md",
    "97_Ad_Click_Prediction.md",
    "98_ML_Feature_Store.md",
    "99_Shared_Calendar_System.md",
    "101_CDC_Pipeline.md",
    "102_Workflow_Orchestration_Temporal.md",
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

    if (!fs.existsSync(mdPath)) { console.log(`  ⚠ MD file not found: ${mdPath}`); continue; }
    const content = fs.readFileSync(mdPath, "utf8");
    const transformed = transformMarkdown(content, slug);
    if (transformed !== content) {
      fs.writeFileSync(mdPath, transformed, "utf8");
      console.log(`  ✓ Markdown transformed`);
    } else {
      console.log(`  — Markdown unchanged`);
    }
  }

  console.log("\n✅ Batch 91–102 done! All files complete.");
}

main();
