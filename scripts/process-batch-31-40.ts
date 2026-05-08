#!/usr/bin/env tsx
/**
 * Batch 31–40: Rich mermaid diagrams faithful to every concept in the ASCII art.
 * Run: npx tsx scripts/process-batch-31-40.ts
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

"31_1_Distributed_Worker_Queue": `flowchart TD
  subgraph PRODUCERS["PRODUCER POOL"]
    P1["Producer P1\\nAMQP / HTTPS / gRPC"]
    P2["Producer P2"]
    P3["Producer P3"]
    PN["Producer P_N"]
  end

  subgraph EXCHANGE["EXCHANGE / ROUTER LAYER"]
    Direct["Direct Exchange\\nRouting key exact match\\nM → specific queue"]
    Fanout["Fanout Exchange\\nCopy to ALL bound queues\\n(broadcast pattern)"]
    Topic["Topic Exchange\\nPattern matching routing keys\\ne.g. *.order.# matches any.order.new"]
    Headers["Headers Exchange\\nRoute by message headers\\ne.g. x-type=pdf"]
  end

  P1 & P2 & P3 & PN --> Direct & Fanout & Topic & Headers

  subgraph QUEUES["QUEUE STORE (Broker Cluster)"]
    subgraph QOrders["Queue: orders"]
      OR["Ready Messages: M1 M2 M5"]
      OU["Unacked in-flight: M4 → W1"]
      OD["Delayed Timer queue"]
    end
    subgraph QEmails["Queue: emails"]
      ER["Ready: M3 M7"]
      EU["Unacked: M6 → W2, M8 → W3"]
      EDLQ["DLQ: M_fail (failed after max retries)"]
    end
    subgraph QImages["Queue: images"]
      IR["Ready: M4 M8"]
      IU["Unacked: M9 → W5"]
      IH["Priority Heap (by priority field)"]
    end
  end

  Direct & Fanout & Topic & Headers --> QOrders & QEmails & QImages

  subgraph WORKERS["WORKER POOL"]
    W1["Worker W1\\nConsume from orders queue\\nAck on success"]
    W2["Worker W2\\nConsume from emails queue\\nAck on success"]
    W3["Worker W3\\nPrefetch = N messages\\nProcess concurrently"]
    WN["Worker W_N"]
  end

  QOrders --> W1
  QEmails --> W2 & W3
  QImages --> WN

  subgraph FEATURES["KEY FEATURES"]
    Ack["Acknowledgement Modes\\nAuto-ack: fast, at-most-once\\nManual ack: reliable, at-least-once\\nNack + requeue: retry failed"]
    DLX["Dead Letter Exchange\\nAfter max retries → DLQ\\nPoisoned messages isolated\\nOps team can inspect + reprocess"]
    Persist["Durability\\nDurable queue: survives broker restart\\nPersistent messages: disk-backed\\nLazy queues: store on disk immediately"]
    Priority["Priority Queue\\nMax priority levels (0-255)\\nHigher priority consumed first\\nPriority heap per queue"]
  end
`,

"31_2_Distributed_Message_Broker": `flowchart TD
  subgraph PRODUCERS["PRODUCER LAYER"]
    PA["Producer A\\nPartitioner + Serializer\\nBatch buffer + Compressor"]
    PB["Producer B\\nPartitioner + Serializer\\nBatch buffer + Compressor"]
    PC["Producer C"]
    PN["Producer N"]
    Note["Direct to partition leader\\nNo proxy / gateway"]
  end

  subgraph KAFKA["KAFKA CLUSTER"]
    subgraph CONTROLLER["CONTROLLER — KRaft Quorum"]
      ActiveCtrl["Active Controller\\nLeader of __cluster_metadata\\nMetadata: Topic→partition list\\nPartition→{leader, ISR, replicas, epoch}\\nBroker→{host, port, rack, status}\\nConsumer group→{members, assignments}\\nResponsibilities: leader election\\nPartition reassignment\\nISR updates · Topic CRUD\\nQuota enforcement"]
    end

    subgraph BROKER1["Broker 1"]
      B1P0["Partition 0 (Leader)\\nSegment files on disk\\nActive segment (write)\\nIndex: offset → position"]
      B1P1["Partition 1 (Follower)\\nReplicate from leader\\nIn ISR if caught up"]
    end
    subgraph BROKER2["Broker 2"]
      B2P0["Partition 0 (Follower)\\nFetch from leader"]
      B2P1["Partition 1 (Leader)\\nActive write segment"]
    end
    subgraph BROKER3["Broker 3"]
      B3P0["Partition 0 (Follower)"]
      B3P1["Partition 1 (Follower)"]
    end

    B1P0 -->|async replicate| B2P0 & B3P0
    B2P1 -->|async replicate| B1P1 & B3P1
  end

  PA & PB --> B1P0
  PC & PN --> B2P1
  ActiveCtrl --> B1P0 & B2P1 & B3P0

  subgraph CONSUMERS["CONSUMER LAYER"]
    CG1["Consumer Group 1\\nEach partition assigned to one consumer\\nOffsets committed to __consumer_offsets\\nRebalance on member join/leave\\nCoordinator: elected broker"]
    CG2["Consumer Group 2\\nIndependent offset tracking\\nSame topic, different lag"]
    DLQ2["Dead Letter Queue Consumer\\nHandle messages after max retries"]
  end

  B1P0 & B2P1 --> CG1 & CG2

  subgraph STORAGE["STORAGE ENGINE"]
    Seg["Segment Files\\n.log: messages\\n.index: offset → byte pos\\n.timeindex: ts → offset\\nRetention by time or size\\nCompaction: keep latest per key"]
  end
`,

"32_Distributed_Tracing": `flowchart TD
  subgraph SERVICES["INSTRUMENTED SERVICES — Data Plane"]
    SvcA["Service A (API Gateway)\\nOTel SDK\\nCreate root span\\nInject context into headers\\nExport spans to local agent"]
    SvcB["Service B (User Service)\\nOTel SDK\\nExtract trace context from headers\\nCreate child span\\nAdd tags (user_id, method)\\nExport to agent"]
    SvcC["Service C (DB Proxy)\\nOTel SDK\\nExtract trace context\\nCreate child span\\nAdd DB tags (query, table, rows)\\nExport to agent"]
    SvcA -->|"HTTP traceparent header"| SvcB
    SvcB -->|"gRPC metadata"| SvcC
  end

  subgraph AGENTS["AGENT LAYER (per-host sidecar)"]
    AgentH1["OTel Agent Host 1\\nBatch spans (5s / 500 spans)\\nHead-based sampling\\nCompress (gzip)\\nRetry queue on collector unavailable"]
    AgentH2["OTel Agent Host 2\\nSame config"]
    AgentH3["OTel Agent Host 3\\nSame config"]
  end

  SvcA -->|"UDP/gRPC"| AgentH1
  SvcB -->|"UDP/gRPC"| AgentH2
  SvcC -->|"UDP/gRPC"| AgentH3

  subgraph COLLECTORS["COLLECTOR TIER (Auto-scaled)"]
    Col["OTel Collector Cluster\\nReceive OTLP from agents\\nTail-based sampling: group spans by trace_id\\nDecide: keep if error OR latency > 1s OR sampled\\nBatch + compress\\nExport to storage backends\\nAlso: metrics + logs pipeline"]
  end

  AgentH1 & AgentH2 & AgentH3 -->|"gRPC OTLP"| Col

  subgraph STORAGE["TRACE STORAGE + QUERY"]
    Jaeger["Jaeger / Tempo\\nTrace storage backend\\nSpan model: traceId + spanId + parentSpanId\\nBaggage: key-value across services\\nSearch by: service · operation · tag · error"]
    ES2["Elasticsearch (Jaeger) OR\\nParquet on S3 (Tempo)"]
    Col --> Jaeger
    Jaeger --> ES2
  end

  subgraph QUERY["TRACE QUERY + ALERTS"]
    UI["Jaeger UI / Grafana\\nGantt chart: spans on timeline\\nService graph (dependency map)\\nRed metrics: Rate · Errors · Duration\\nTrace → log correlation"]
    Alerts["Anomaly Alerts\\nP99 latency spike → alert\\nError rate > threshold → alert\\nDependency on SLOs"]
    Jaeger --> UI & Alerts
  end
`,

"33_Event_Sourcing_System": `flowchart TD
  subgraph WRITE["WRITE PATH — Commands"]
    Client33["Client\\nPOST /orders/{id}/ship"]
    Validator["Command Validator (API Layer)\\nSchema validation + auth check"]
    Aggregate["Aggregate Root (Domain Logic)\\n1. Load current state:\\n   a) Load snapshot at v100 (if exists)\\n   b) Replay events v101-v105 from event store\\n   c) Current state = v105\\n2. Validate business rules:\\n   'Can this order be shipped?'\\n   assert(status == paid)\\n3. Generate new event:\\n   OrderShipped{tracking: X, version: 106}"]
    EventStore["Event Store (PostgreSQL)\\nINSERT INTO events\\n(stream_id, version, type, data)\\nVALUES ('order-123', 106, 'OrderShipped', ...)\\nOptimistic concurrency:\\nUNIQUE(stream_id, version)\\nVersion conflict → retry: re-load + re-validate\\nAppend-only — never UPDATE or DELETE"]
    Snapshot["Snapshot Store\\nPeriodic snapshot every N events\\nCut replay time: load snap + replay delta\\nStore: PostgreSQL JSONB or Redis"]
    Client33 --> Validator --> Aggregate --> EventStore
    Aggregate -.->|load snapshot| Snapshot
    EventStore -.->|write snapshot every N events| Snapshot
  end

  Kafka33["Kafka Event Bus\\nCDC from event store OR Outbox pattern\\nTopics: order-events · inventory-events\\nAt-least-once delivery to projections"]
  EventStore -->|"CDC / Outbox → publish"| Kafka33

  subgraph PROJECTIONS["READ PATH — Projections / Query Models"]
    OrderView["Order View Projector\\nConsume events → build read model\\nMaterialize current order state\\nPostgreSQL: orders_view table\\nOptimized for GET /orders/{id}"]
    AnalyticView["Analytics Projector\\nClickHouse OLAP table\\nAggregate revenue · order counts\\nReconstruct from events for any time range"]
    SearchView["Search Index Projector\\nElasticsearch\\nOrder search by customer · status · date"]
    Kafka33 --> OrderView & AnalyticView & SearchView
  end

  subgraph REPLAY["EVENT REPLAY + RECOVERY"]
    Replay["Replay Tool\\nRebuild any projection from scratch:\\n1. Truncate projection table\\n2. Read all events in order from event store\\n3. Apply each event to rebuilder\\n4. Swap read alias when done\\nUsed for: bug fixes, schema migrations, new projections"]
  end
`,

"34_Live_Likes_Reactions": `flowchart TD
  subgraph CLIENTS34["CLIENT LAYER"]
    V1["Viewer 1\\nWebSocket conn"]
    V2["Viewer 2\\nWebSocket conn"]
    V3["Viewer 3\\nHTTP POST reaction"]
    VN["Viewer N\\nWebSocket conn"]
  end

  GW34["API Gateway / L7 LB\\nRate limit: 5 reactions/sec per user (sliding window)\\nJWT validation\\nRoute: POST → Reaction Service\\nRoute: WS → WebSocket Gateway"]

  V1 & V2 & VN -->|WebSocket| GW34
  V3 -->|"HTTP POST /react"| GW34

  subgraph REACTION["REACTION SERVICE (Stateless)"]
    RS["Reaction Service\\n1. Validate request\\n2. Dedup check: Redis SISMEMBER dedup:{cid} user_id\\n3. Increment count: Redis HINCRBY reactions:{cid} like 1\\n4. Publish to Kafka reactions topic\\n5. Return ACK 200"]
  end

  GW34 --> RS & WSGW

  subgraph WSGW["WEBSOCKET GATEWAY (Stateful)"]
    WSG["WebSocket Gateway\\n100K connections per server\\nSubscribe to Redis Pub/Sub channel per content_id\\nPush batched deltas to clients every 500ms\\nConnection registry: user_id → server"]
  end

  RS --> RedisC["Redis Cluster\\nHash: reactions:{cid} → {like: N, heart: M, ...}\\nSet: dedup:{cid} → {user_ids} (prevent double-like)"]
  RS --> Kafka34["Kafka\\nTopic: reactions\\nPartition by content_id"]

  Kafka34 --> Aggregator["Reaction Aggregator (Flink / Custom Worker)\\n500ms tumbling windows\\nAggregate deltas per content_id\\nCompute: total count + delta since last broadcast\\nPublish batched update to Redis Pub/Sub"]

  Aggregator --> RedisPubSub["Redis Pub/Sub\\nChannel per content: reactions:{cid}\\nPublish batched delta every 500ms"]
  RedisPubSub --> WSGW

  Kafka34 --> DB34["PostgreSQL\\nPersistent reaction counts + user reaction history\\nwrite-behind: batch flush from aggregator"]
  Kafka34 --> Analytics34["Analytics Pipeline\\nClickHouse: reaction timeseries\\nContent engagement metrics"]
`,

"35_Live_Comments_System": `flowchart TD
  subgraph VIEWERS35["VIEWERS (10M concurrent on one stream)"]
    V135["V1 WS"]
    V235["V2 WS"]
    VN35["V_10M WS"]
  end

  subgraph WSGW35["WEBSOCKET GATEWAY CLUSTER"]
    WS135["WS Server 1\\n100K connections\\nSubscribes: Redis Pub/Sub\\nchannel: stream:{stream_id}\\nLocal fan-out to its 100K conns"]
    WS235["WS Server 2\\n100K connections\\nSame pattern"]
    WS335["WS Server 3"]
    WS10035["WS Server 100\\n100K connections"]
  end

  V135 & V235 & VN35 -->|WebSocket| WS135 & WS235 & WS335 & WS10035

  subgraph PIPELINE["COMMENT PROCESSING PIPELINE"]
    CommentSvc["Comment Service\\nAssign unique ID (snowflake)\\nValidate: length + rate limit\\nCheck ban list (Redis SISMEMBER)\\nPersist to Cassandra\\nPublish to Kafka"]
    ModSvc["Moderation Service\\nProfanity dictionary filter\\nML spam classifier\\nUser shadow-ban check (Redis)\\nAsync: hold for manual review if flagged"]
    Sampler["Comment Sampler + Broadcaster\\nAggregate 500ms window\\nSample top 50 comments/sec (by engagement)\\nDo NOT send all 10M viewers every comment\\nPublish batch to Redis Pub/Sub: stream:{stream_id}"]
    CommentSvc --> ModSvc --> Sampler
  end

  WS135 & WS235 & WS10035 -->|"HTTP POST /comment"| CommentSvc
  Sampler --> RedisPub35["Redis Pub/Sub\\nChannel: stream:{stream_id}\\nAll WS servers subscribe"]
  RedisPub35 --> WS135 & WS235 & WS335 & WS10035

  CommentSvc --> Cassandra35["Cassandra\\nPK: stream_id + timestamp\\nStore all comments for replay\\nQuery: last N comments on join"]
  CommentSvc --> Kafka35["Kafka\\nComment events\\nPartition by stream_id"]
  Kafka35 --> Analytics35["Analytics\\nComment volume · engagement\\nTop commenters"]
`,

"36_OnCall_Escalation_System": `flowchart TD
  subgraph SOURCES["ALERT SOURCES"]
    Prom["Prometheus AlertManager"]
    Datadog["Datadog Monitors"]
    CW["CloudWatch Alarms"]
    Custom["Custom Webhooks\\nHTTP POST"]
  end

  subgraph INGESTION["ALERT INGESTION SERVICE (Stateless, Auto-scaled)"]
    Ingest["Alert Ingestion\\n1. Authenticate source (API key per integration)\\n2. Normalize to internal schema\\n   (Prometheus labels → internal format)\\n3. Dedup: SETNX alert:dedup:{dedup_key} Redis TTL=24h\\n   If exists → merge: increment occurrence count\\n4. Persist to PostgreSQL (status=triggered)\\n5. Publish to Kafka: alert-events"]
  end

  Prom & Datadog & CW & Custom -->|webhook| Ingest
  Ingest --> Kafka36["Kafka\\nTopic: alert-events"]

  subgraph CONSUMERS36["KAFKA CONSUMERS"]
    Grouper["Alert Grouper + Correlator\\nGroup by: alert_name + labels + 5-min window\\nIf grouped → merge into one incident\\nReduce noise: 100 alerts → 1 incident"]
    Router["Alert Router\\n1. Lookup team by service routing rules\\n2. Lookup on-call schedule\\n3. Find who to page right now\\n4. Create incident + assign primary on-call"]
    Analytics36["Analytics Consumer\\nClickHouse: MTTA · MTTR · alert volume · escalation rate"]
  end

  Kafka36 --> Grouper & Router & Analytics36

  subgraph ESCALATION["ESCALATION ENGINE"]
    EscEngine["Escalation Engine\\nOn alert created → start escalation timer\\nStep 1: Page primary on-call (call + SMS + push) → wait 5min\\nStep 2: If no ACK → escalate to secondary → wait 5min\\nStep 3: Escalate to team lead\\nStep 4: Escalate to manager\\nEach step: Redis SETNX ack:{incident_id}:{step} NX EX 300\\nWorker checks every 30s: if no ACK within TTL → fire next step"]
    Schedule["On-Call Schedule Service\\nCalendar: rotations (weekly, follow-the-sun)\\nOverrides: vacation, swap\\nReturns: who is on-call right now"]
    AckSvc["Acknowledgement Service\\nSMS reply · App button · Slack /ack command\\nCancels escalation timer\\nUpdates incident status → acknowledged"]
    EscEngine --> Schedule
    Router --> EscEngine
    AckSvc --> EscEngine
  end

  subgraph NOTIFY36["NOTIFICATION CHANNELS"]
    Phone["Phone Call\\nTwilio (retry 3x)"]
    SMS36["SMS\\nTwilio"]
    Push36["Push Notification\\nAPNs / FCM"]
    Slack36["Slack\\nBot message + action buttons"]
    Email36["Email"]
  end

  EscEngine --> Phone & SMS36 & Push36 & Slack36 & Email36

  PG36["PostgreSQL\\nIncidents · Alerts · On-call schedules\\nEscalation logs · ACK history"]
  Ingest --> PG36
`,

"37_User_Analytics_Pipeline": `flowchart TD
  subgraph SDK["CLIENT INSTRUMENTATION LAYER"]
    WebSDK["Web SDK (JavaScript)\\nAuto-capture: page views · clicks · scroll\\nBatching: buffer 5s or 20 events\\nsendBeacon() on page unload (survives nav)\\nlocalStorage fallback queue for offline"]
    MobileSDK["Mobile SDK (iOS/Android)\\nLifecycle events · Screen views\\nOffline queue (SQLite)\\nFlush on app backgrounding"]
  end

  subgraph EDGE["EDGE COLLECTOR CLUSTER (Multi-Region)"]
    EastCol["Collector us-east\\n1. Validate schema\\n2. GeoIP lookup (MaxMind in-mem)\\n3. User-Agent parse\\n4. Bot filter\\n5. PII scrub (mask emails/IPs)\\n6. Publish to Kafka"]
    EuCol["Collector eu-west\\nSame pipeline\\nGDPR data residency"]
    ApCol["Collector ap-south\\nSame pipeline"]
  end

  WebSDK & MobileSDK -->|"HTTPS POST /collect"| EastCol & EuCol & ApCol

  Kafka37["Kafka\\nraw-events: all validated events\\nPartition by user_id"]

  EastCol & EuCol & ApCol --> Kafka37

  subgraph STREAM["STREAM PROCESSING (Flink)"]
    SessionFlink["Session Stitcher\\nGroup events by user + session_id\\nGap timeout: 30min inactivity → new session\\nCompute: session duration · pages · actions"]
    FunnelFlink["Funnel Analyzer\\nTrack multi-step conversion funnels\\ne.g. view → add_to_cart → purchase\\nOrdered within 24h window"]
    RealTime["Real-time Aggregator\\nCount active users per 1-min window\\nCompute: DAU · MAU · retention cohorts\\nPublish to Redis for live dashboard"]
  end

  Kafka37 --> SessionFlink & FunnelFlink & RealTime

  subgraph BATCH["BATCH PROCESSING (Spark)"]
    ETL["ETL Jobs (daily)\\nJoin events with user profiles\\nEnrich with demographic data\\nCompute: LTV · cohort analysis · attribution"]
    MLFeatures["ML Feature Engineering\\nCompute features for recommendation model\\nWrite to Feature Store (Redis / Feast)"]
  end

  Kafka37 --> S3Raw["S3 Data Lake (raw events)"]
  S3Raw --> ETL & MLFeatures

  subgraph SERVING["QUERY LAYER"]
    ClickHouse37["ClickHouse\\nOLAP queries: funnel · cohort · retention\\nSub-second on billions of events"]
    Redis37["Redis\\nLive counters: active users · event rates\\nTTL: 1h rolling windows"]
    PG37["PostgreSQL\\nUser profile enrichment\\nDashboard saved reports"]
  end

  SessionFlink & FunnelFlink --> ClickHouse37
  RealTime --> Redis37
  ETL --> ClickHouse37 & PG37
`,

"38_Distributed_Metrics_Aggregation": `flowchart TD
  subgraph SOURCES38["METRIC SOURCES (500K Hosts)"]
    StatsD["Host Agent\\nStatsD / OTel collector\\nPush metrics every 10s"]
    PromExp["Host Agent\\nPrometheus Exporter\\nPull-based: scrape by Distributor"]
    K8sOTel["K8s Pods\\nOTel sidecar\\nPush via OTLP"]
    CloudSvc["Cloud Services\\nCloudWatch / GCP Monitoring\\nPull-based API"]
  end

  subgraph DISTRIB["DISTRIBUTOR / INGESTION GATEWAY (Stateless, Horizontally Scaled)"]
    Dist["Distributor\\n1. Validate: reject malformed metrics, enforce label limits (max 30 labels)\\n2. Rate limit: per-tenant quota (max series + samples/sec)\\n3. Hash: consistent_hash(metric_labels) → select target Ingester\\n4. Replicate: write to N=3 ingesters (RF=3) for durability\\n5. HA dedup: if two distributors write same sample → dedup at query time"]
  end

  StatsD & K8sOTel -->|Push| Dist
  PromExp & CloudSvc -->|Pull scrape / API| Dist

  subgraph INGESTERS["INGESTERS (Stateful, In-Memory)"]
    Ing1["Ingester 1\\nIn-memory:\\nActive Series Map (hash → time-series)\\nWAL (Write-Ahead Log for durability)\\n2-hour chunks (in-mem)\\nFlush every 2h → object storage\\nCompact chunks on flush"]
    Ing2["Ingester 2\\nSame structure\\nReceives replicated writes"]
    IngN["Ingester N\\nSame structure"]
  end

  Dist --> Ing1 & Ing2 & IngN

  ObjStore["Object Storage (S3/GCS)\\nParquet / Thanos blocks\\nImmutable: one block per 2h window\\nLong-term retention (13 months)\\nGlobal compaction by Compactor"]

  Ing1 & Ing2 & IngN -->|"flush 2h chunks"| ObjStore

  subgraph QUERIERS["QUERY LAYER (Thanos / Cortex / Mimir)"]
    Querier["Querier (Fan-out)\\nFan out PromQL to: Ingesters (recent) + Store Gateways (historical)\\nMerge + dedup results\\nDownsampling for long ranges"]
    StoreGW["Store Gateway\\nMounts S3 blocks\\nAnswers queries for historical data\\nIndex cache in Redis/Memcached"]
    Ruler["Ruler\\nEvaluate recording rules (downsample)\\nEvaluate alerting rules → fire to Alertmanager"]
    Querier --> Ing1 & Ing2 & StoreGW
    Querier --> Ruler
  end

  ObjStore --> StoreGW
  Querier --> Grafana38["Grafana\\nDashboards + Alerts"]
`,

"39_Realtime_Dashboard_Metrics": `flowchart TD
  subgraph FRONTEND["DASHBOARD FRONTEND (SPA)"]
    P1["Panel 1\\nTime-series Chart\\nAuto-refresh every 15s"]
    P2["Panel 2\\nStat / Gauge\\nAuto-refresh every 15s"]
    P3["Panel 3\\nTable\\nAuto-refresh every 60s"]
    PN["Panel N\\nHeatmap\\nAuto-refresh every 15s"]
  end

  subgraph APISVR["DASHBOARD API SERVER (Stateless)"]
    QueryProxy["Query Proxy\\nPipeline per request:\\n1. Auth: JWT → user → org → permissions\\n2. Template variable substitution\\n   ($service → api-gateway)\\n3. Query hash = SHA256(datasource+query+time_range)\\n4. Cache check (Redis) → HIT: return cached result\\n5. Singleflight: if same query in-flight → wait for result\\n6. Execute against data source\\n7. Transform: math expressions · unit conversion · renaming\\n8. Cache result (TTL = panel refresh interval)\\n9. Return JSON response"]
    DashCRUD["Dashboard CRUD\\nSave / load dashboard JSON\\nVersioning + diff"]
    AlertEval["Alert Evaluation Engine\\nEvaluate rules on schedule\\nFire alerts to Alertmanager"]
    QueryProxy & DashCRUD & AlertEval
  end

  P1 & P2 & P3 & PN -->|"independent queries"| QueryProxy

  subgraph ROUTING["DATA SOURCE ROUTING"]
    Prometheus39["Prometheus\\nReal-time metrics\\nRate · histogram · gauge"]
    Loki39["Loki\\nLog queries (LogQL)\\nCorrelated with metrics"]
    ClickHouse39["ClickHouse\\nOLAP: business metrics\\nUser analytics queries"]
    ES39["Elasticsearch\\nLog search + aggregation"]
    Influx39["InfluxDB\\nTime-series specialised"]
  end

  QueryProxy --> Prometheus39 & Loki39 & ClickHouse39 & ES39 & Influx39

  RedisCache39["Redis Cache\\nQuery result cache\\nKey: SHA256(datasource+query+timeRange)\\nTTL: aligned to panel refresh interval\\nDeduplication via singleflight"]
  QueryProxy --> RedisCache39

  subgraph LIVE["LIVE STREAMING (Sub-second updates)"]
    LiveStream["WebSocket / SSE / HTTP Streaming\\nFor panels that need < 1s updates\\ne.g. request rate dashboard\\nPush-based: server streams data\\nNo client polling overhead"]
  end

  Prometheus39 --> LiveStream --> P1 & P2
  DashDB["PostgreSQL\\nDashboard definitions · Alert rules\\nUser preferences · Teams · Folders"]
  DashCRUD --> DashDB
`,

};

// ─── Helpers (identical to previous batches) ──────────────────────────────────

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
    "31_1_Distributed_Worker_Queue.md",
    "31_2_Distributed_Message_Broker.md",
    "32_Distributed_Tracing.md",
    "33_Event_Sourcing_System.md",
    "34_Live_Likes_Reactions.md",
    "35_Live_Comments_System.md",
    "36_OnCall_Escalation_System.md",
    "37_User_Analytics_Pipeline.md",
    "38_Distributed_Metrics_Aggregation.md",
    "39_Realtime_Dashboard_Metrics.md",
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

  console.log("\n✅ Batch 31–40 done!");
}

main();
