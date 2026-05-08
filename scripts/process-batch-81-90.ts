#!/usr/bin/env tsx
/**
 * Batch 81–90: Rich mermaid diagrams faithful to every concept in the ASCII art.
 * Run: npx tsx scripts/process-batch-81-90.ts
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

"80_Content_Moderation_System": `flowchart TD
  Content80["User Content Upload\\nPost / Comment / Story / Message"]
  PreProc80["Content Pre-Processor\\nExtract text · Resolve media URLs\\nFetch user trust score (Redis)\\nCompute content hash (dedup)"]
  Content80 --> PreProc80

  Kafka80["Kafka (moderation-requests)\\nPartitioned by content_type: text/image/video/audio"]
  PreProc80 --> Kafka80

  Router80["Router Service\\nRoute to appropriate pipeline by content_type"]
  Kafka80 --> Router80

  subgraph TEXT["TEXT PIPELINE"]
    KwFilter["Keyword / Bloom Filter\\n< 1ms — catch obvious violations\\nHigh-confidence blocked list"]
    TextML["ML Classifier\\nTransformer: hate speech · harassment · spam\\nFine-tuned BERT / RoBERTa\\n< 50ms inference"]
    KwFilter --> TextML
  end

  subgraph IMAGE["IMAGE PIPELINE"]
    PhotoDNA["PhotoDNA / pHash Match\\nCSAM detection hash database\\n< 10ms — industry shared hashes\\nPerceptual hash for near-duplicates"]
    ImageML["Image ML Classifier\\nNSFW: nudity · violence · gore\\nGoogle Vision API or in-house CNN\\nOCR for text in images"]
    PhotoDNA --> ImageML
  end

  subgraph VIDEO80["VIDEO PIPELINE"]
    KeyFrame["Key Frame Extraction\\nEvery 2s + scene change detection\\nFFmpeg sampling"]
    VideoML["Apply image pipeline per frame\\nAudio track: speech-to-text → text pipeline\\nParallel per segment"]
    KeyFrame --> VideoML
  end

  Router80 --> KwFilter & PhotoDNA & KeyFrame

  subgraph DECISION["DECISION ENGINE"]
    Decider80["Decision Aggregator\\nCombine signals from all classifiers\\nScore thresholds:\\n< 0.3: APPROVE (auto-pass)\\n0.3-0.7: SEND TO HUMAN REVIEW\\n> 0.7: AUTO-REJECT\\nHigh-trust user: raise threshold\\nNew/banned-before user: lower threshold"]
  end

  TextML & ImageML & VideoML --> Decider80

  subgraph OUTCOMES80["OUTCOMES"]
    Approve80["APPROVE\\nPublish content\\nUpdate user trust score"]
    HumanReview["HUMAN REVIEW QUEUE\\nPriority queue: sorted by severity score\\nReviewers label: approve/reject/escalate\\nAppeal path for creators"]
    AutoReject["AUTO-REJECT\\nShadow ban or hard remove\\nNotify user · Log for audit\\nRepeat violators → account action"]
  end

  Decider80 --> Approve80 & HumanReview & AutoReject

  Kafka80b["Kafka (moderation-outcomes)"]
  Decider80 --> Kafka80b
  Kafka80b --> Analytics80["Analytics (ClickHouse)\\nFalse positive rates · Reviewer accuracy\\nModel drift detection"]
`,

"81_Google_Docs_Collaborative_Editing": `flowchart TD
  subgraph CLIENTS81["CLIENTS (Browser/Mobile/Desktop)"]
    ClientModel["Local Document Model (CRDT / OT Buffer)\\nApply local edits instantly (no latency for user)\\nQueue ops for server transmission\\nApply remote ops from server\\nOffline queue: IndexedDB / SQLite (sync on reconnect)"]
  end

  subgraph EDGE81["EDGE / GATEWAY LAYER"]
    WSGW81["WebSocket Gateway\\nSticky sessions per document (same doc → same collab server)\\nAuth validation · Connection management\\nHeartbeat/ping · Route to correct collaboration server"]
  end

  ClientModel -->|"WebSocket persistent"| WSGW81

  subgraph COLLAB["COLLABORATION LAYER"]
    CollabSvr["Collaboration Server (One logical server per document)\\nOT Engine / CRDT:\\nReceive op from client (with revision number)\\nTransform op against concurrent ops (if OT)\\nOR merge (if CRDT — no transformation needed)\\nApply to authoritative document state\\nBroadcast transformed op to all other connected clients\\nPersist op to operation log\\nSnapshot document periodically"]
    OTEngine["OT/CRDT Details:\\nOperational Transform: transform(op_a, op_b) → op_a'\\n  s.t. applying op_a then op_b' = applying op_b then op_a'\\nCRDT: conflict-free replicated data type\\n  Operations commutative + idempotent → no conflicts ever\\n  Used by: Figma (CRDT) · Google Docs (OT)"]
    CollabSvr --> OTEngine
  end

  WSGW81 --> CollabSvr

  subgraph STORAGE81["STORAGE"]
    Redis81["Redis (Document State Cache)\\nFull document snapshot per doc_id\\nConnected clients list per doc\\nPresence: user_id → cursor position + color\\nFlushed to PostgreSQL on all clients disconnect"]
    PG81["PostgreSQL\\nDocument metadata: doc_id · owner · title · created_at\\nOperation log: all ops with revision numbers (for replay)\\nPermissions: sharing + access control"]
    S3_81["S3 (Document Snapshots)\\nPeriodic snapshots compressed (gzip)\\nFast load: load snapshot + replay recent ops\\nVersion history: restore any past version"]
    CollabSvr --> Redis81 & PG81 & S3_81
  end

  subgraph FEATURES81["COLLABORATION FEATURES"]
    Presence81["Presence Service\\nShow who is editing right now\\nColor-coded cursors + names\\nCursor positions broadcast via WebSocket\\nIdle: fade cursor after 30s inactivity"]
    Comments81["Comments / Suggestions\\nAnchored to document ranges\\nResolve/reject suggestions\\nNotifications on mention @user"]
  end
`,

"82_Video_Conferencing_Zoom": `flowchart TD
  subgraph CLIENTS82["CLIENTS (Desktop/Browser WebRTC/Mobile/PSTN)"]
    MediaEngine["Media Engine (per client)\\nCamera/mic capture\\nVP8/VP9/H.264/AV1 video encode\\nOpus audio encode\\nJitter buffer · FEC · NACK error correction\\nAdaptive bitrate (sender-side congestion control)\\nEcho cancellation · Noise suppression\\nVirtual background (local ML)"]
  end

  subgraph SIGNALING["SIGNALING LAYER"]
    SignalSvr["Signaling Server (Stateless)\\nSDP exchange (offer/answer)\\nICE candidate exchange (STUN/TURN)\\nRoom management\\nParticipant join/leave events\\nChat relay · Meeting controls (mute, kick, record)\\nWebSocket · Redis Pub/Sub for cross-server events"]
  end

  MediaEngine -->|"WebSocket (signaling)"| SignalSvr

  subgraph MEDIAROUTING["MEDIA ROUTING — SFU"]
    SFU["SFU — Selective Forwarding Unit\\nReceive each participant's encoded stream\\nForward to other participants (no decode/re-encode)\\nSimulcast: publisher sends 3 quality layers\\nSFU selects layer per subscriber based on bandwidth\\nCPU: 1 SFU handles 100-200 participants\\nScale: multiple SFUs per large meeting"]
    Mediasoup["Media Server (mediasoup/Janus/LiveKit)\\nWebRTC server implementation\\nUDP packet forwarding at line speed\\nBWE: Bandwidth estimation per receiver\\nPacket loss: NACK retransmit + FEC"]
    SFU --> Mediasoup
  end

  MediaEngine -->|"SRTP/DTLS encrypted media"| SFU

  subgraph SERVICES82["AUXILIARY SERVICES"]
    RecordSvc["Recording Service\\nCapture all streams → S3\\nMix to single file (background job)\\nTranscode to MP4 · Transcribe (AI)"]
    BreakoutSvc["Breakout Room Service\\nDynamic room creation\\nMove participants between rooms\\nSeparate SFU allocation per breakout"]
    NoiseSuppression["AI Noise Suppression (cloud)\\nSend audio to GPU server\\nReturn clean audio stream\\n< 50ms latency budget"]
    SignalSvr --> RecordSvc & BreakoutSvc & NoiseSuppression
  end

  subgraph INFRA82["INFRASTRUCTURE"]
    Redis82["Redis\\nRoom state · Participant list\\nMeeting settings · Pub/Sub for events"]
    PG82["PostgreSQL\\nMeeting schedule · User accounts · Recordings metadata"]
    STUN["STUN/TURN Servers\\nICE connectivity for NAT traversal\\nTURN relay for restricted networks"]
  end

  SignalSvr --> Redis82 & PG82
  MediaEngine -->|"ICE/STUN/TURN"| STUN
`,

"83_Distributed_Consensus_Raft_Paxos": `flowchart TD
  subgraph CLIENT83["CLIENT"]
    ClientLib83["Client Library\\nFind leader (via any node or service discovery)\\nSend write to leader\\nRetry on leader change (election in progress)\\nRead from leader (linearizable) or follower (stale/lease-based)"]
  end

  subgraph CLUSTER["RAFT CLUSTER (5 nodes for fault tolerance — can lose 2)"]
    subgraph LEADER["NODE 1 — LEADER"]
      ConsensusModule["Consensus Module\\nCurrent term: 42 · State: LEADER\\nVoted for: self\\nMatch index per follower (highest replicated)\\nNext index per follower (next to send)"]
      LeaderLog["Append-Only Log\\n[1: set x=1 | term 40] — committed\\n[2: set y=2 | term 40] — committed\\n[3: del x | term 41] — committed\\n[4: set z=3 | term 42] — NOT YET committed\\ncommit_index = 3 (majority acked)"]
      LeaderHB["Leader Heartbeat\\nAppendEntries RPC every 150ms\\nEmpty = heartbeat · Non-empty = replicate\\nReset follower election timeout"]
    end

    subgraph FOLLOWERS["NODES 2-5 — FOLLOWERS"]
      Follower1["Node 2 (Follower)\\nReceive AppendEntries from leader\\nApply to local log\\nRespond: success + match_index\\nElection timeout: 300-600ms random\\nIf no heartbeat → start election"]
      Follower2["Node 3 (Follower)\\nSame as Node 2"]
    end

    subgraph ELECTION["LEADER ELECTION"]
      ElectionProcess["Election Process:\\n1. Follower times out → increment term\\n2. Send RequestVote RPC to all nodes\\n3. Vote granted if:\\n   - term >= candidate term\\n   - candidate log >= voter log\\n4. Majority votes → become LEADER\\n5. Send heartbeats to suppress other elections\\nSplit vote: random backoff → retry"]
    end
  end

  ClientLib83 -->|"write → leader"| ConsensusModule
  LeaderHB --> Follower1 & Follower2
  Follower1 & Follower2 -->|"ack"| LeaderLog

  subgraph SAFETY["RAFT SAFETY GUARANTEES"]
    Safety83["Leader Completeness: leader has all committed entries\\nLog Matching: same index + term → identical logs\\nState Machine Safety: all nodes apply same ops in same order\\nElection Safety: at most 1 leader per term"]
  end

  subgraph SNAPSHOTS["LOG COMPACTION (Snapshots)"]
    Snapshot83["Snapshot\\nPeriodically snapshot state machine\\nTruncate log up to snapshot index\\nSend snapshot to lagging followers\\nPrevents unbounded log growth"]
  end
`,

"84_Circuit_Breaker": `flowchart TD
  subgraph CALLER["SERVICE A (Caller)"]
    AppCode["Application Code\\ncircuitBreaker.execute(\\n  () -> httpClient.call(serviceB, endpoint),\\n  fallback: () -> cache.get(last_known_data)\\n)"]
  end

  subgraph CB["CIRCUIT BREAKER (In-Process State Machine)"]
    Closed["CLOSED STATE\\nNormal operation\\nAll requests pass through\\nTrack: success + failure counts in sliding window\\nIf failure_rate > threshold (e.g. 50%) → OPEN"]
    Open["OPEN STATE\\nBlock all requests immediately\\nReturn fallback without calling remote\\nWait for timeout (e.g. 60s) → HALF-OPEN\\nCount blocked requests (metrics)"]
    HalfOpen["HALF-OPEN STATE\\nAllow N probe requests through\\nIf probe succeeds → CLOSED\\nIf probe fails → OPEN (reset timer)\\nN = config (e.g. 5 probes)"]
    Window["Sliding Window (count or time-based)\\n[ok ok fail ok fail fail ok fail fail fail]\\n         ↑─────────────── 10 slots ────────────┘\\nFailure rate = 6/10 = 60% → OPEN\\nRing buffer: O(1) per event"]
    Metrics84["Metrics Exposed\\nstate · failure_rate · total_calls\\nblocked_calls · fallback_calls\\nLatency percentiles per state"]
    Closed -->|"failure_rate > 50%"| Open
    Open -->|"timeout elapsed"| HalfOpen
    HalfOpen -->|"probe success"| Closed
    HalfOpen -->|"probe fail"| Open
    Window --> Closed
  end

  AppCode --> CB
  CB --> ServiceB["Service B (Dependency)"]
  CB -->|fallback| FallbackCache["Fallback\\nCache · Default value · Degraded response\\nGraceful degradation — no cascading failure"]

  subgraph BULKHEAD["BULKHEAD PATTERN (Companion Pattern)"]
    Bulkhead84["Thread Pool / Semaphore Isolation\\nDedicated thread pool per dependency\\nIf pool exhausted → fast fail (no blocking main threads)\\nPrevents: one slow dependency blocking all threads"]
  end

  subgraph RETRY["RETRY WITH BACKOFF"]
    Retry84["Retry Policy\\nMax retries: 3\\nExponential backoff: 100ms → 200ms → 400ms\\nJitter: ±20% to prevent thundering herd\\nDo NOT retry if circuit OPEN (waste of time)"]
  end
`,

"85_Time_Series_Database": `flowchart TD
  subgraph SOURCES85["DATA SOURCES"]
    PrometheusAgents["Prometheus Agents · Telegraf · StatsD · IoT Devices · App Metrics"]
    Protocols["Write Protocols:\\nHTTP · gRPC · UDP (StatsD) · Prometheus remote_write"]
  end

  subgraph INGESTION85["INGESTION LAYER"]
    WriteGW["Write Gateway (Stateless, horizontally scalable)\\nParse incoming data points (metric_name, tags, value, timestamp)\\nValidate: metric names · tag cardinality limits\\nAssign to partition: consistent_hash(metric+tags) → storage node\\nWrite to local WAL (crash safety)\\nBatch + forward to storage nodes"]
    Kafka85["Kafka (Optional Buffer)\\nTopic: metrics-raw (partitioned by metric hash)\\nDecouple ingestion from storage\\nReplay capability for reprocessing\\nRetention: 24h"]
    WriteGW --> Kafka85
  end

  SOURCES85 --> WriteGW

  subgraph STORAGE85["STORAGE ENGINE LAYER"]
    Ingester85["Ingester/Storage Node (Stateful, owns a shard)\\nIn-memory WAL: append incoming samples\\nActive chunks: open time windows (2h each)\\nSeries map: {metric+labels} → {series_id, chunks}\\nFlush every 2h: compress chunks → object storage\\nCompact: merge small files → larger block files"]
    LSMStructure["Storage Structure (Prometheus/Thanos model):\\nHead (2h in-memory) → Flushed blocks → Compacted blocks\\nBlock format: {series, chunks, index, tombstones}\\nChunk: delta-of-delta + XOR encoding (10x compression)\\nIndex: inverted index of labels → series IDs\\nQuery: load only relevant series from index"]
    Ingester85 --> LSMStructure
  end

  Kafka85 --> Ingester85

  subgraph QUERY85["QUERY LAYER"]
    Querier85["Querier (Fan-Out)\\nReceive PromQL query\\nFan-out to: ingesters (recent) + store gateway (historical)\\nMerge + deduplicate results (timestamps)\\nDownsample long-range queries (5m/1h resolution)"]
    StoreGW85["Store Gateway\\nMount historical S3 blocks\\nIndex cache (Memcached/Redis)\\nAnswer queries without re-downloading blocks"]
    ObjStore85["S3 / GCS Object Storage\\nImmutable blocks (2h → 2h+compacted → 2w+compacted)\\nRetention: 13 months\\nShared across regions (single source of truth)"]
    Querier85 --> Ingester85 & StoreGW85
    StoreGW85 --> ObjStore85
    Ingester85 -->|flush| ObjStore85
  end

  Querier85 --> Grafana85["Grafana\\nDashboards · Alerting rules\\nPromQL editor"]
`,

"86_Blob_Storage_S3": `flowchart TD
  subgraph CLIENTS86["CLIENTS"]
    SDK86["SDKs (boto3, Java, Go) · CLI · Console · REST API"]
  end

  GW86["API Gateway / Load Balancer\\nTLS termination · Auth (IAM Signature V4)\\nRate limiting per account\\nRouting by bucket name · Chunked transfer encoding"]
  SDK86 -->|HTTPS| GW86

  subgraph APISVR["API SERVICE LAYER"]
    ObjectSvc["Object Service\\nPUT / GET / DELETE / HEAD object\\nMultipart upload (parallel chunks)\\nRange requests for partial reads\\nServer-side encryption (AES-256 or KMS)\\nETags for integrity verification"]
    BucketSvc["Bucket Service\\nCreate bucket · List buckets\\nBucket policies + ACLs\\nVersioning configuration\\nLifecycle rules (TTL → Glacier)\\nCORS configuration"]
    IAMSvc["IAM / Auth Service\\nIAM policy evaluation (JSON)\\nACL check per object\\nPre-signed URL generation (TTL-limited)\\nCross-account access via bucket policy\\nSTS assume-role for temporary credentials"]
  end

  GW86 --> ObjectSvc & BucketSvc & IAMSvc

  subgraph METADATA86["METADATA LAYER"]
    MetaStore["Metadata Store (Sharded DB / Distributed KV)\\nBucket: bucket_name · region · owner · policy · versioning\\nObject: bucket · key · version_id · size · ETag · storage_class\\nACL per object · user metadata headers\\nSharded by bucket+key hash for even distribution"]
  end

  ObjectSvc --> MetaStore

  subgraph STORAGE86["STORAGE LAYER"]
    StorageNodes["Storage Nodes (Erasure Coded)\\nErasure coding: 6+3 (6 data shards + 3 parity)\\nCan lose any 3 nodes and still reconstruct\\nChunk size: 64MB\\nReplica across availability zones\\nReed-Solomon encoding/decoding"]
    StorageClasses["Storage Classes:\\nStandard: 3 AZ replication · SLA 99.999999999%\\nInfrequent Access: lower cost · retrieval fee\\nGlacier: cold archival · minutes-hours retrieval\\nOne-Zone IA: single AZ · 20% cheaper"]
    StorageNodes --> StorageClasses
  end

  ObjectSvc --> StorageNodes

  subgraph FEATURES86["KEY FEATURES"]
    Versioning86["Versioning\\nKeep all versions of every object\\nDelete marker (soft delete)\\nRestore old version by version_id"]
    Replication86["Cross-Region Replication (CRR)\\nAsync replication to target region\\nUsed for: DR · compliance · latency"]
  end
`,

"87_Service_Discovery": `flowchart TD
  subgraph INSTANCES["SERVICE INSTANCES"]
    PaySvc1["payment-svc instance-1\\nOn startup: register with SD\\nHeartbeat every 10s"]
    PaySvc2["payment-svc instance-2\\nSame lifecycle"]
    OrderSvc87["order-svc instance-1"]
    UserSvc87["user-svc instance-1"]
  end

  subgraph REGISTRY["SERVICE DISCOVERY CLUSTER"]
    SDRegistry["Service Registry\\n(Consul / etcd / ZooKeeper / Eureka)\\nConsensus Layer: Raft / ZAB\\n- 3 or 5 nodes for HA\\n- Leader handles: register/deregister/updates\\n- All nodes handle: reads\\n- Data replicated to all nodes\\nData: {service_name → [{host, port, health, metadata}]}"]
    HealthChecker["Health Checker (Active)\\nHTTP GET /health → 200 = healthy\\nTCP connect probe\\nGRPC liveness check\\nInterval: 10s · Timeout: 5s · Fail threshold: 3\\nAuto-deregister unhealthy instances\\nPassive: track heartbeat TTL"]
    SDRegistry --> HealthChecker
  end

  INSTANCES -->|"register + heartbeat"| SDRegistry

  subgraph CLIENT87["CLIENT-SIDE DISCOVERY"]
    ClientDiscovery["Client Library (embedded)\\nPeriodically pull instance list (every 30s)\\nCache locally: service_name → [instances]\\nClient-side load balancing: round-robin/random/weighted\\nWatch for changes: long poll or gRPC stream\\nCircuit breaker per instance"]
    ServiceMesh["Service Mesh Alternative (Envoy/Istio)\\nSidecar proxy per service\\nAutomatic service discovery via xDS API\\nObservability: traces · metrics · logs\\nTraffic policies: retries · timeouts · canary"]
  end

  SDRegistry --> ClientDiscovery
  SDRegistry --> ServiceMesh

  subgraph DNS87["DNS-BASED DISCOVERY"]
    DNSD["DNS Service Discovery\\nSRV records: _payment._tcp.svc.cluster.local\\nReturns: [host:port] list per service\\nUsed by: K8s CoreDNS · Consul DNS interface\\nTTL: 5-30s for fast updates\\nSimple but less feature-rich than registry"]
  end

  SDRegistry --> DNSD
`,

"88_Feature_Flag_System": `flowchart TD
  subgraph MANAGEMENT["MANAGEMENT PLANE"]
    AdminUI88["Admin Dashboard (React)\\nCreate/edit/delete flags\\nConfigure targeting rules + percentage rollout\\nView flag status across environments (dev/staging/prod)\\nAudit log viewer (who changed what when)\\nKill switch: one click → globally off immediately"]
    FlagMgmtAPI["Flag Management API (Stateless, behind LB)\\nCRUD for flags and targeting rules\\nValidate rules (no circular dependencies)\\nWrite to PostgreSQL (source of truth)\\nInvalidate Redis cache\\nPublish change event to Kafka\\nWrite audit log entry"]
    AdminUI88 --> FlagMgmtAPI
  end

  subgraph STORAGE88["STORAGE"]
    PG88["PostgreSQL (Source of Truth)\\nFlag definitions · Environments · Targeting rules\\nAudit log: {user, flag, old_value, new_value, ts}\\nVariant configs: JSON diff per variant"]
    Redis88["Redis (Cache, full flag snapshot)\\nAll flag definitions preloaded\\nTTL: 5 min (auto-refresh)\\nInvalidated on change event\\nO(1) flag lookup per evaluation"]
    Kafka88["Kafka (flag-changes topic)\\nConsumed by SDK Relay Service\\nPush updates to all SDKs via SSE/WebSocket\\nLow-latency propagation (< 5s)"]
    FlagMgmtAPI --> PG88 & Redis88 & Kafka88
  end

  subgraph SERVING88["SERVING PLANE"]
    RelayServer["SDK Relay Server (SSE/WebSocket)\\nMaintain persistent connection with SDK agents\\nConsume flag-changes from Kafka\\nPush delta updates to all connected SDKs\\nReduces polling load: push vs pull"]
    EmbeddedSDK["Embedded SDK (in every service)\\nLocal in-memory flag cache\\nRefresh every 60s (polling fallback)\\nReceive push updates from Relay Server\\nEvaluation: O(1) hash map lookup\\nNo network call on hot path: < 1ms"]
  end

  Kafka88 --> RelayServer --> EmbeddedSDK

  subgraph EVALUATION["FLAG EVALUATION LOGIC"]
    EvalLogic["Targeting Rule Evaluation Order:\\n1. Force override (QA/debug): user in force_list?\\n2. Kill switch: flag_enabled = false → return off\\n3. Target rules: country=US AND user_tier=premium?\\n4. Percentage rollout: hash(user_id+flag_id) % 100 < pct?\\n5. Default value\\nDeterministic: same user → same result always"]
  end

  EmbeddedSDK --> EvalLogic
`,

"89_Realtime_Bidding_System": `flowchart TD
  subgraph PUBLISHER["PUBLISHER SIDE"]
    AdTag["User loads webpage → Ad tag (JS) fires\\nSends ad request to SSP/Ad Exchange\\nContains: user_id/cookie · page_url · ad_slot_size · geo · device"]
  end

  subgraph SSP["SSP / AD EXCHANGE (Our System)"]
    AdHandler["Ad Request Handler (Edge Server, Stateless)\\nBudget: 100ms total\\n1. Parse ad request · Extract user signals\\n2. Cookie sync: map publisher cookie → internal user_id\\n3. Enrich with user profile (Redis, < 2ms)\\n4. Check floor price for publisher (min acceptable bid)\\n5. Select eligible DSPs (targeting match · budget check)\\n6. Fan-out bid requests to DSPs (parallel HTTP/2, 50ms timeout)\\n7. Collect responses · Run auction\\n8. Return winning ad creative to publisher"]
    UserDataSvc["User Data Service (Redis Cluster)\\nUser segments · Interest profile\\nFrequency caps (prevent overexposure)\\nCookie map (publisher ↔ internal ID)\\nLookup: < 2ms"]
    BidFanOut["Bid Fan-Out Engine\\nParallel HTTP/2 to all eligible DSPs\\nTimeout: 50ms hard cutoff\\nOnly responses within 50ms counted\\nIn practice: 3-10 DSPs per request"]
    Auction["Auction Engine\\nSecond-Price Auction (Vickrey):\\nWinner = highest bidder\\nPrice paid = second highest bid + $0.01\\nFloor price check\\nApply: frequency cap · brand safety filters\\nReturn: winning creative URL + price"]
    AdHandler --> UserDataSvc & BidFanOut
    BidFanOut --> Auction
  end

  AdTag --> AdHandler

  subgraph DSPs["DSPs (Demand-Side Platforms)"]
    DSP1["DSP 1 (Advertiser A)\\n$2.50 CPM bid"]
    DSP2["DSP 2 (Advertiser B)\\n$3.10 CPM bid — WINNER"]
    DSP3["DSP 3 (Advertiser C)\\n$1.80 CPM bid"]
  end

  BidFanOut --> DSP1 & DSP2 & DSP3

  subgraph LOGGING["IMPRESSION LOGGING + BILLING"]
    Kafka89["Kafka (impression-events · bid-events · click-events)"]
    Flink89["Flink Pipeline\\nMatch: impression → click → conversion\\nAggregate: spend per advertiser · revenue per publisher\\nFrequency: increment cap counter per user per campaign"]
    ClickHouse89["ClickHouse\\nBid win rates · CPM trends · Publisher yield\\nAdvertiser ROAS (return on ad spend)\\nUser segment performance"]
    Billing89["Billing Service\\nCharge DSPs for won impressions\\nPay publishers their share\\nReconcile daily settlement"]
    Auction --> Kafka89
    Kafka89 --> Flink89 & ClickHouse89 & Billing89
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
    "80_Content_Moderation_System.md",
    "81_Google_Docs_Collaborative_Editing.md",
    "82_Video_Conferencing_Zoom.md",
    "83_Distributed_Consensus_Raft_Paxos.md",
    "84_Circuit_Breaker.md",
    "85_Time_Series_Database.md",
    "86_Blob_Storage_S3.md",
    "87_Service_Discovery.md",
    "88_Feature_Flag_System.md",
    "89_Realtime_Bidding_System.md",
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

  console.log("\n✅ Batch 81–90 done!");
}

main();
