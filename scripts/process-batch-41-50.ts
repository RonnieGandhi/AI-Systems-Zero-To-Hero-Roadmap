#!/usr/bin/env tsx
/**
 * Batch 41–50: Rich mermaid diagrams faithful to every concept in the ASCII art.
 * Run: npx tsx scripts/process-batch-41-50.ts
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

"40_Log_Aggregation_Search": `flowchart TD
  subgraph SOURCES40["LOG SOURCES"]
    AppLogs["Application Logs\\nstdout / log files\\nJSON / plain text"]
    Infra["Infrastructure Logs\\nsyslog · kernel · systemd"]
    Cloud40["Cloud Native\\nK8s pods · Lambda · CloudWatch"]
  end

  subgraph AGENT["LOG AGENT (per-host sidecar)\\nVector / Filebeat / Fluentd"]
    AgentPipeline["Agent Pipeline\\n1. Tail log files / capture stdout\\n2. Multiline aggregation (stack traces → 1 entry)\\n3. Parse: JSON auto-detect · grok regex · custom parsers\\n4. Enrich: add hostname · service_name · env · cluster\\n5. Rate limit: max 1000 lines/sec per source\\n6. Buffer: in-memory 1000 events + disk spillover 1 GB\\n7. Compress: snappy/lz4 before sending\\n8. Send to Kafka with retry + backoff"]
  end

  AppLogs & Infra & Cloud40 --> AgentPipeline

  Kafka40["Kafka\\nTopic: logs-raw (RF=3, partitioned by service_name hash)\\nRetention: 48 hours (buffer for reprocessing)"]
  AgentPipeline -->|"gRPC / HTTP compressed batches"| Kafka40

  subgraph CONSUMERS40["KAFKA CONSUMERS"]
    LogProc["Log Processor (Vector/Logstash)\\n1. Deep parse: extract log level · trace_id · user_id\\n2. Normalize schema (all logs → standard fields)\\n3. PII redaction (mask emails · SSNs · card numbers)\\n4. Enrich: tag with deployment version · region\\n5. Route: errors → ES hot tier; debug → cold"]
    AlertEval40["Alert Evaluator\\nPattern match in real-time:\\nOOM killed · panic · 5xx spike\\nFire to PagerDuty / Alertmanager"]
    LiveTail["Live Tail Service\\nKafka consumer per session\\nFilter by service + level\\nStream to browser via SSE\\n(Debug: tail -f in browser)"]
    Archive40["S3 Archiver\\nParquet format · daily partitions\\nGlue/Athena for ad-hoc SQL\\nRetention: 90 days → Glacier"]
  end

  Kafka40 --> LogProc & AlertEval40 & LiveTail & Archive40

  subgraph INDEXING["SEARCH INDEXING"]
    ES40["Elasticsearch\\nHot tier: SSD — last 7 days\\nWarm tier: HDD — 7-30 days\\nCold tier: S3 — 30-90 days\\nILM (Index Lifecycle Management) auto-tier"]
    LogProc --> ES40
  end

  subgraph QUERY40["QUERY LAYER"]
    Kibana["Kibana / Grafana Explore\\nFull-text search: KQL / Lucene\\nlog_level:ERROR AND service:payment\\nTime-series chart of error rate\\nTrace ID click-through to Jaeger"]
    ES40 --> Kibana
  end
`,

"41_Like_Count_High_Profile": `flowchart TD
  Client41["Client\\nUser taps like → optimistic UI update (instant) → send to server"]
  GW41["API Gateway\\nRate limit: 10 likes/sec per user"]
  Client41 --> GW41

  subgraph LIKESVC["LIKE SERVICE (Stateless, Horizontally Scaled)"]
    LS["Like Service\\nPOST /like:\\n1. Validate: user exists · post exists\\n2. Dedup check: Redis SISMEMBER liked:{post_id} {user_id}\\n   → Already liked: return current count (idempotent)\\n3. NORMAL posts (< 10K likes):\\n   → Direct DB write + Redis INCR like_count:{post_id}\\n4. HOT posts (celebrity · trending):\\n   → Buffer in Redis only → async batch write to DB\\n   → Detect hot: SISMEMBER hot_posts {post_id}\\n5. Publish event: Kafka like-events {user_id, post_id, action}\\n6. Return updated count"]
  end

  GW41 --> LS

  RedisL["Redis Cluster\\nlike_count:{post_id} = integer (current count)\\nliked:{post_id} = SET of user_ids (or Bloom filter for scale)\\nhot_posts = SET of currently viral post_ids\\nTTL on dedup SET for memory management"]
  Kafka41["Kafka\\nTopic: like-events\\nPartition by post_id"]
  LS --> RedisL & Kafka41

  subgraph CONSUMERS41["KAFKA CONSUMERS"]
    DBWriter["Consumer 1: DB Writer\\nBatch INSERT into Cassandra every 5s\\nuser_likes: {user_id, post_id, timestamp}\\npost_like_count: {post_id, count} (reconcile)"]
    CountSyncer["Consumer 2: Count Syncer\\nPeriodic reconcile: Redis count vs Cassandra count\\nFix drift caused by hot-post buffering\\nRun every 60s for viral posts"]
    NotifConsumer["Consumer 3: Notification\\nBatch: 'Alice and 1523 others liked your post'\\nGroup by post + author + time window\\nSend via push / in-app"]
    Analytics41["Consumer 4: Analytics\\nClickHouse: like timeseries\\nViral detection: posts crossing like velocity thresholds"]
  end

  Kafka41 --> DBWriter & CountSyncer & NotifConsumer & Analytics41

  CassandraL["Cassandra\\nuser_likes table (user as partition key)\\npost_like_count table\\nStrong eventual consistency"]
  DBWriter --> CassandraL
`,

"42_Trending_Topics": `flowchart TD
  subgraph SOURCES42["EVENT SOURCES"]
    Tweets42["Tweets\\nText + hashtags"]
    Searches42["Search queries"]
    Posts42["Social posts"]
    News42["News articles\\nRSS / webhooks"]
  end

  Kafka42["Kafka\\nraw-events partitioned by region"]
  SOURCES42 --> Kafka42

  subgraph FLINK42["STREAM PROCESSING (Flink)"]
    TopicExtract["Topic Extractor\\n1. Extract hashtags\\n2. NER/NLP entity recognition\\n3. Extract keywords\\n4. Normalize: lowercase + lemmatize"]
    SpamFilter["Spam/Bot Filter\\nAccount age check\\nBot score ML model\\nContent similarity SimHash\\nVelocity anomaly detection"]
    TrendEngine["Trend Detection Engine\\nPer (topic, region) keyed stream:\\n1. Count in sliding 5-min window (slide=1 min)\\n   V_current = count(topic, region, last 5 min)\\n2. Load baseline from Flink state:\\n   V_baseline = avg(same hour, same day-of-week, past 4 weeks)\\n3. Compute velocity score:\\n   velocity = (V_current - V_baseline) / max(V_baseline, 10)\\n   Threshold: velocity > 2.0 → TRENDING\\n4. Rank by velocity (NOT absolute volume)\\n   → avoids always showing large accounts\\n5. Deduplicate similar topics (SimHash clustering)"]
    TopicExtract & SpamFilter --> TrendEngine
  end

  Kafka42 --> TopicExtract
  Kafka42 --> SpamFilter

  subgraph STORAGE42["STORAGE + SERVING"]
    RedisZSET["Redis Sorted Sets\\ntopk:1h:{region} — score=velocity, member=topic\\ntopk:24h:global\\nZRANGE topk:1h:US 0 9 REV WITHSCORES → top 10"]
    ClickHouse42["ClickHouse\\nHistorical trend data\\nAd-hoc trend analysis + backfill"]
    TrendEngine --> RedisZSET & ClickHouse42
  end

  subgraph API42["SERVING"]
    TrendAPI["Trending Topics API\\nZREVRANGE topk:1h:{user_region} 0 9\\nPersonalized: blend global + regional + interest-based\\nCache in CDN: 1-min TTL"]
    RedisZSET --> TrendAPI
  end

  Kafka42 --> Archive42["S3 — raw event archive for replay"]
`,

"43_Top_K_Shared_Articles": `flowchart TD
  subgraph SHARE_SOURCES["SHARE EVENT SOURCES"]
    SocShare["Social Share"]
    MsgShare["Messaging Share"]
    EmailShare["Email Share"]
    CopyLink["Copy-Link (in-app)"]
  end

  Kafka43["Kafka\\nTopic: share-events\\nKey: article_id\\nValue: {user_id, platform, region, timestamp}"]
  SHARE_SOURCES --> Kafka43

  subgraph FLINK43["FLINK STREAM PROCESSING"]
    WindowCounter["Window Counter\\nPer (article, region, category):\\ncount_1h — sliding 1-hour window\\ncount_24h — sliding 24-hour window\\ncount_7d — 7-day tumbling window\\nUsing sliding windows with panes\\n(pane = 1min, emit on each pane)"]
    TopKAgg["Top-K Aggregator\\nSpace-Saving algorithm:\\nmaintain top 1000 per window per region\\nError bound < 0.1% for true top-K\\nOutputs to Redis every 60 seconds"]
    PersistWriter["Persistence Writer\\nBatch write to ClickHouse every 10s\\nFor ad-hoc queries + backfill"]
    WindowCounter & TopKAgg & PersistWriter
  end

  Kafka43 --> WindowCounter & TopKAgg & PersistWriter

  subgraph STORAGE43["STORAGE"]
    Redis43["Redis Sorted Sets\\ntopk:1h:US — score=count, member=article_id\\ntopk:24h:global\\ntopk:7d:sports\\nZREVRANGE topk:24h:global 0 99 → top 100"]
    ClickHouse43["ClickHouse\\nShare events for ad-hoc queries\\nBackfill pre-computed rankings"]
  end

  TopKAgg --> Redis43
  PersistWriter --> ClickHouse43

  subgraph API43["TOP-K API"]
    TopKAPI["Top-K API\\nZREVRANGE topk:1h:{region} 0 K-1\\nSupports: timeframe (1h/24h/7d) · region · category\\nCached at CDN: 1-min TTL\\nArticle metadata hydration from separate service"]
  end

  Redis43 --> TopKAPI
`,

"44_TikTok": `flowchart TD
  subgraph CLIENT44["CLIENT (Mobile App)"]
    FeedPlayer["Feed Player\\nPre-buffer next 3 videos\\nAdaptive bitrate HLS\\nSwipe UX"]
    Upload44["Upload + Creation Tools\\nRecord · Edit/Trim · Effects · Music"]
    Social44["Social\\nLike · Comment · Follow · Share"]
  end

  GW44["API Gateway / L7 LB\\nRate limiting · Auth JWT · Geo-routing"]
  CLIENT44 --> GW44

  GW44 --> FeedSvc44 & UploadSvc44 & SocialSvc44

  subgraph UPLOAD_PIPE["VIDEO UPLOAD + PROCESSING PIPELINE"]
    UploadSvc44["Upload Service\\n1. Client uploads raw video → S3 via pre-signed URL\\n2. Create metadata in MySQL (status=processing)\\n3. Publish Kafka event: video-uploaded"]
    TranscodePipe["Transcoding Pipeline (GPU Workers)\\n4. Transcode to HLS: 360p · 480p · 720p · 1080p\\n5. Generate thumbnails (3 per video)\\n6. Extract audio fingerprint (music ID matching)\\n7. Content moderation: nudity + violence ML model\\n8. Compute video embeddings (128-d for rec system)\\n9. Output → S3 HLS segments + CDN warm-up\\n10. Update metadata: status=published\\n11. Feed to recommendation pipeline"]
    UploadSvc44 --> TranscodePipe
  end

  subgraph REC44["RECOMMENDATION SYSTEM (ML Pipeline)"]
    CandidateGen["Candidate Generation (Recall — 50ms)\\nANN search: user embedding → nearest video embeddings\\nHNSW index (Faiss/Milvus)\\nSources: collaborative filter · trending · following · new"]
    Ranker["Ranking Model (NN — 100ms)\\nFeatures: video completion rate · like rate · share rate\\nuser history · time of day · device type\\nTwo-tower model: score each candidate\\nFilter: seen videos · muted creators · blocked"]
    FinalMix["Final Mix + Diversify\\nInsert sponsored posts\\nEnsure category diversity\\nCache result in Redis (TTL 5min per user)"]
    CandidateGen --> Ranker --> FinalMix
  end

  FeedSvc44["Feed Service\\nServe pre-computed feed from Redis\\nOr trigger real-time rec pipeline on miss"] --> REC44

  CDN44["CDN (Akamai/CloudFront)\\nHLS video segments at edge\\nSigned URLs · Geo-restriction\\nEdge caching for viral videos"]
  TranscodePipe --> CDN44
  FeedPlayer -->|stream HLS| CDN44

  Kafka44["Kafka\\nvideo-uploaded · view-events · like-events"]
  TranscodePipe & SocialSvc44 --> Kafka44
  Kafka44 --> Analytics44["Analytics\\nClickHouse: completion rates · engagement\\nFeed for ML model retraining"]
`,

"45_Tinder": `flowchart TD
  subgraph CLIENT45["CLIENT (Mobile App)"]
    SwipeDeck["Swipe Deck\\nPre-fetch next 20 profiles\\nCards UI"]
    MatchAnim["Match Animation\\nIt's a Match!"]
    Chat45["Chat\\nWebSocket"]
    ProfileEd["Profile Editor"]
  end

  GW45["API Gateway"] --> DiscoverySvc & MatchSvc & ChatSvc45

  CLIENT45 --> GW45

  subgraph DISCOVERY["DISCOVERY SERVICE (The Core)"]
    DiscoverySvc["Discovery Service\\nInput: User A requests next 20 profiles\\nPipeline:\\n1. GEO QUERY: Geohash/H3 index → users within distance pref\\n2. AGE/GENDER FILTER: Redis ZSET or candidate pool\\n3. ELO SCORE FILTER: match similar attractiveness tier\\n4. ALREADY SEEN: Redis SISMEMBER seen:{A} {B}\\n5. LIKED/DISLIKED FILTER: skip already acted\\n6. SORT by: distance · activity · boost (paid feature)\\n7. Return 20 profiles → cache in Redis deck:{A}"]
    GeoIndex["Geospatial Index\\nGeohash cells: users indexed by location\\nUpdate: on GPS change > 100m\\nQuery: expand geohash rings until 20 candidates found"]
    ELOScore["ELO Rating System\\nUpdated on every swipe right/left\\nBalances exposure: high-ELO users get quality matches\\nPrevents always showing same top profiles"]
    DiscoverySvc --> GeoIndex & ELOScore
  end

  subgraph MATCH["MATCH DETECTION ENGINE"]
    MatchSvc["Match Service\\nOn swipe-right from User A on User B:\\n1. Record: SADD swiped_right:{A} {B}\\n2. Check: SISMEMBER swiped_right:{B} {A}\\n   → If B already swiped right on A: MATCH!\\n   → Insert into matches table (PostgreSQL)\\n   → Notify both A + B via WebSocket\\n   → Enable chat between A and B\\n   → If no: pending (wait for B's swipe)\\nAtomicity: Redis MULTI/EXEC or Lua script\\n(prevent race condition on simultaneous swipes)"]
  end

  subgraph CHAT45["CHAT SERVICE"]
    ChatSvc45["Chat Service\\nWebSocket connections (like chat system design)\\nMessages stored in Cassandra\\nOnly allowed between matched users"]
  end

  Redis45["Redis\\nswiped_right:{user_id} = SET of swiped user_ids\\nseen:{user_id} = Bloom filter or SET\\ndeck:{user_id} = pre-fetched profile deck\\nboost_active:{user_id} = TTL (paid boost)"]
  DiscoverySvc & MatchSvc --> Redis45

  PG45["PostgreSQL\\nUsers · Profiles · Matches\\nSubscriptions · Boost credits"]
  MatchSvc --> PG45
`,

"46_Quora": `flowchart TD
  subgraph CLIENTS46["CLIENTS"]
    Web46["Web Browser\\nSSR for SEO"]
    Mobile46["Mobile App"]
    Crawler46["Google Crawler\\nSSR HTML for search indexing"]
  end

  GW46["API Gateway + CDN (Cloudflare/CloudFront)\\nCache question/answer pages at edge (TTL: 5 min)\\nSSR: pre-render full HTML for crawlers\\nRate limiting"]
  CLIENTS46 --> GW46

  GW46 --> QASvc46 & FeedSvc46 & SearchSvc46

  subgraph QA["QUESTION AND ANSWER SERVICE"]
    QASvc46["Q+A Service\\nCreate question · Add answer · Edit answer\\nVote up/down · Add comment\\nFollow question"]
    MySQL46["MySQL (Vitess sharded)\\nQuestions · Answers · Users\\nVotes · Comments · Follows"]
    QASvc46 --> MySQL46
  end

  subgraph RANKING["ANSWER RANKING SERVICE"]
    RankSvc["Answer Ranking Service\\nScore formula:\\n  w1 x upvotes\\n  - w2 x downvotes\\n  + w3 x author_credibility_score\\n  + w4 x answer_length_score\\n  + w5 x recency_decay\\n  + w6 x has_references\\n  - w7 x spam_probability\\nWilson Score Interval for confidence:\\n  few votes → rank lower (uncertain)\\n  many votes → rank matches true quality\\nPeriodically recompute for top questions\\nCache ranked order in Redis"]
    MySQL46 --> RankSvc
  end

  subgraph FEED46["FEED SERVICE"]
    FeedSvc46["Feed Service\\nHome feed: answers from followed topics + people\\nNotifications: new answer to your question\\nRanked: engagement score + recency + relevance"]
    Redis46["Redis\\nFeed cache per user (push/pull hybrid)\\nVote counts (INCR/DECR for speed)\\nRanked answer order cache"]
    FeedSvc46 --> Redis46
  end

  subgraph SEARCH46["SEARCH SERVICE"]
    SearchSvc46["Search Service\\nQuestion/Answer full-text search\\nTopic tagging + faceted filters"]
    ES46["Elasticsearch\\nQ+A search index\\nAuto-suggest (edge n-gram)\\nPersonalized re-ranking"]
    SearchSvc46 --> ES46
  end

  Kafka46["Kafka\\nVote events · New answers · View events"]
  QASvc46 --> Kafka46
  Kafka46 --> RankSvc & Analytics46["ClickHouse Analytics\\nView counts · Answer quality metrics"]
`,

"47_Recommendation_System": `flowchart TD
  Client47["Client: GET /recommendations"] --> RecAPI["Recommendation API Service\\n(Orchestrates pipeline · Caches results)"]

  subgraph FEATURES["FEATURE STORE (Redis)"]
    UserFeatures["user:{uid}:profile\\n= {embedding_128d, interests, country,\\n   age_group, language,\\n   last_50_watched, last_10_liked}"]
    ItemFeatures["item:{iid}:features\\n= {embedding_128d, genre, tags,\\n   avg_completion_rate, like_rate,\\n   recency_score, popularity}"]
  end

  RecAPI --> UserFeatures & ItemFeatures

  subgraph RECALL["CANDIDATE GENERATION — Recall Stage (~50ms)"]
    CollabFilter["Source 1: Collaborative Filtering\\nANN search: user_emb → nearest item embeddings\\nHNSW index (Faiss/Milvus/Pinecone)\\ndot_product(user_emb, item_emb)\\n→ 3K items in ~10ms"]
    ContentBased["Source 2: Content-Based\\nFor each of last 5 watched items\\nFind 200 similar items via ANN search\\n→ ~1K items"]
    Trending47["Source 3: Trending in Region\\nPre-computed daily → cached in Redis\\n→ 500 items"]
    NewReleases["Source 4: New releases in your genres\\n→ 500 items"]
    Exploration["Source 5: Random Exploration\\n5% of candidates → serendipity\\nPrevents filter bubble"]
    CollabFilter & ContentBased & Trending47 & NewReleases & Exploration
  end

  RecAPI --> RECALL

  subgraph RANKING47["RANKING — Re-Rank Stage (~100ms)"]
    RankModel["Ranking Model (Two-Tower NN)\\nInput features:\\n  user: age · country · device · time_of_day\\n       watch_history_embedding · liked_genres\\n  item: genre · duration · like_rate · completion_rate\\n        embedding · freshness\\nOutput: P(user engages | item)\\nFilter: already watched · muted creators · blocked\\nTop-K from ~5K candidates → 200"]
  end

  RECALL --> RankModel

  subgraph DIVERSITY["FINAL DIVERSIFICATION + BUSINESS RULES"]
    Diversity["Diversify\\nEnsure genre/creator diversity (not 10 action films)\\nInsert sponsored items at positions 3, 7, 15\\nBoost: new creators · underrepresented content\\nReturn final 50 items"]
  end

  RankModel --> Diversity

  subgraph OFFLINE["OFFLINE ML PIPELINE"]
    Training["Model Training (Spark/PyTorch)\\nDaily retrain on interaction logs\\nData: watch · like · skip · share events\\nUpdate embeddings → push to Feature Store\\nA/B test new model before promoting"]
  end

  RecAPI --> Cache47["Redis — Result Cache\\nCache final 50 recs per user\\nTTL: 15 min (stale-while-revalidate)"]
  Diversity --> Cache47
`,

"48_Ephemeral_Stories": `flowchart TD
  subgraph CLIENT48["CLIENT (Mobile App)"]
    StoryTray["Story Tray\\nHorizontal scroll at top of feed\\nUnviewed ring indicator · All-viewed indicator\\nPre-fetch next 3 stories while viewing current"]
    Camera48["Camera / Upload\\nCapture → Edit → Set Audience → Publish"]
    StoryViewer["Story Viewer\\nFull-screen auto-advance\\nProgress bar per story segment"]
  end

  GW48["API Gateway"] --> StoryTraySvc & UploadSvc48 & ViewTrackSvc

  CLIENT48 --> GW48

  subgraph UPLOAD48["STORY UPLOAD PIPELINE"]
    UploadSvc48["Upload Service\\n1. Client uploads media → S3 via pre-signed URL\\n2. Create metadata in Cassandra (status=processing)\\n3. Kafka event → Media Processing Workers:\\n   - Resize to multiple resolutions\\n   - Generate thumbnail\\n   - Content moderation (nudity/violence ML)\\n4. Upload processed media → S3 + CDN warm-up\\n5. Update Cassandra: status=active\\n6. Set TTL: auto-delete at posted_at + 24h\\n7. Fan-out: push story_id to followers' story trays (Redis)"]
  end

  subgraph TRAY["STORY TRAY GENERATION"]
    StoryTraySvc["Story Tray Service\\nQuery: which stories should I show this user?\\n1. Get followed users from social graph\\n2. For each: check Redis story_tray:{user_id} for active stories\\n3. Filter: expired stories (past 24h TTL)\\n4. Sort: friends with unwatched stories first\\n5. Annotate: viewed_by me (check viewed:{story_id} SISMEMBER)"]
    Redis48["Redis\\nstory_tray:{user_id} = list of active story_ids\\nviewed:{story_id} = SET of viewer_ids\\nstory_meta:{story_id} = {author, expires_at, media_url}\\nTTL: aligned to 24h story expiry"]
    Cassandra48["Cassandra\\nstories: story_id · author_id · media_url\\n  created_at · expires_at · audience\\nstory_views: story_id + viewer_id + viewed_at\\nPartition by story_id"]
    StoryTraySvc --> Redis48 & Cassandra48
  end

  ViewTrackSvc["View Tracking Service\\nRecord who viewed what story\\nRedis SADD viewed:{story_id} viewer_id\\nAsync persist to Cassandra\\nReturn: viewer list to author (within 24h only)"]

  subgraph EXPIRY48["EXPIRY PIPELINE"]
    Expiry["TTL-based Expiry Worker\\nCassandra TTL auto-deletes rows at 24h\\nRedis TTL auto-expires story_tray entries\\nS3 lifecycle rule: delete media at 24h\\nCDN: cache-control max-age=86400"]
  end

  S3_48["S3 + CDN\\nMedia storage · Signed URLs\\nEdge cache: served globally within TTL"]
  UploadSvc48 --> S3_48

  Kafka48["Kafka\\nstory-uploaded · view-events"]
  UploadSvc48 --> Kafka48
  Kafka48 --> Analytics48["Analytics\\nStory completion rate · View velocity\\nTop stories by engagement"]
`,

"49_User_Presence_System": `flowchart TD
  subgraph CLIENT49["CLIENT (Mobile/Desktop/Web)"]
    HeartbeatLogic["Heartbeat Logic:\\nApp open → send status=online\\nEvery 30s (desktop) / 60s (mobile) → ping heartbeat frame\\nApp background → send status=away\\nApp close → send status=offline\\nForce kill → no event → server TTL handles it 60-120s\\n5 min idle (no touch/scroll) → client auto-sends away"]
    ReceiveLogic["Receive Presence Updates:\\nSubscribe only for friends visible on screen\\n(chat list · conversation header · friend list)\\nNavigate to chat with Bob → subscribe Bob's presence\\nNavigate away → unsubscribe from Bob\\nUpdates via existing WebSocket connection"]
  end

  subgraph WSGW49["WEBSOCKET GATEWAY CLUSTER"]
    WS49_1["WS Server 1\\n100K connections\\nLocal map: user_id → WS conn ref\\nOn connect: SET ws_location:{user_id} server-1 EX 90\\nOn disconnect: DEL ws_location:{user_id}"]
    WS49_N["WS Server N\\n100K connections\\nSame pattern"]
  end

  CLIENT49 -->|WebSocket persistent| WS49_1 & WS49_N

  subgraph PRESENCE["PRESENCE SERVICE (Stateless)"]
    PresSvc["Presence Service\\nOn heartbeat received:\\n1. Update Redis: SET presence:{user_id} online EX 90\\n   (TTL = heartbeat interval * 2 + buffer)\\n2. Check if status changed from last known\\n3. If changed: publish to Kafka presence-events\\n\\nOn status event received (away/offline):\\n1. SET presence:{user_id} {status} EX TTL\\n2. Publish change to Kafka presence-events"]
  end

  WS49_1 & WS49_N --> PresSvc

  subgraph FANOUT49["FAN-OUT SERVICE"]
    FanOut["Fan-Out Service\\nConsume presence-events from Kafka\\nFor user X changed status:\\n1. Look up X's friends who are online\\n2. For each friend F who subscribes to X's presence:\\n   a. Look up ws_location:{F} → server-ID\\n   b. HTTP call to that WS server → push update to F\\nBatching: group updates per WS server (reduce calls)"]
  end

  Kafka49["Kafka\\nTopic: presence-events\\n{user_id, status, timestamp}\\nPartition by user_id"]
  PresSvc --> Kafka49
  Kafka49 --> FanOut

  RedisP["Redis\\npresence:{user_id} = online/away/offline (TTL = 90s)\\nws_location:{user_id} = ws-server-ID (TTL = 90s)\\nSocial graph cache: friends:{user_id} = SET\\nSubscription: who-is-watching:{user_id} = SET of subscribers"]
  PresSvc --> RedisP
  FanOut --> WS49_1 & WS49_N

  PG49["PostgreSQL\\nLast seen timestamp (persist across sessions)\\nPresence preferences (share presence y/n)"]
  Kafka49 --> PG49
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
    "40_Log_Aggregation_Search.md",
    "41_Like_Count_High_Profile.md",
    "42_Trending_Topics.md",
    "43_Top_K_Shared_Articles.md",
    "44_TikTok.md",
    "45_Tinder.md",
    "46_Quora.md",
    "47_Recommendation_System.md",
    "48_Ephemeral_Stories.md",
    "49_User_Presence_System.md",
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

  console.log("\n✅ Batch 41–50 done!");
}

main();
