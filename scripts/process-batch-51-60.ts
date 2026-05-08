#!/usr/bin/env tsx
/**
 * Batch 51–60: Rich mermaid diagrams faithful to every concept in the ASCII art.
 * Run: npx tsx scripts/process-batch-51-60.ts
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

"50_Social_Graph_Store": `flowchart TD
  subgraph API50["API LAYER"]
    Endpoints50["POST /follow · DELETE /unfollow\\nGET /followers · GET /following\\nGET /mutual-friends · GET /friend-suggestions"]
  end

  SocialSvc50["Social Graph Service"]
  Endpoints50 --> SocialSvc50

  subgraph STORES["STORAGE LAYER"]
    Primary50["Primary Store\\nMySQL (Vitess sharded) OR Cassandra\\nSource of truth for edges\\nfollowing table: PK=(user_id, follows)\\nfollowers table: PK=(user_id, followed_by)"]
    GraphIndex50["Graph Index\\nTAO (Facebook) / Neo4j / Custom adjacency list\\nOptimized for graph traversals:\\nmutual friends · 2-hop suggestions\\nBFS / DFS traversal at scale"]
    Cache50["Cache Layer (Redis)\\nfollowers:{uid} = Sorted Set (score=follow_timestamp)\\nfollowing:{uid} = Sorted Set\\nHot users (celebrities): always in Redis\\nCold users: load from Cassandra on demand"]
  end

  SocialSvc50 --> Primary50 & GraphIndex50 & Cache50

  subgraph OPERATIONS["KEY OPERATIONS"]
    Follow50["Follow Operation\\n1. Write edge to Cassandra: both tables\\n2. ZADD following:{A} ts B\\n3. ZADD followers:{B} ts A\\n4. INCR follower_count:{B}\\n5. INCR following_count:{A}\\n6. Publish to Kafka follow-events"]
    ReadFollowers["Read Followers\\nHot user: ZRANGE followers:{uid} 0 49 (Redis)\\nCold user: SELECT from Cassandra\\nPaginated cursor-based\\nCeleb (>1M): pre-sharded across Redis slots"]
    MutualFriends["Mutual Friends Query\\nA.following INTERSECT B.following\\nRedis: SINTERSTORE or Lua script\\nFor large sets: offline pre-compute\\nCache result: mutual:{A}:{B} TTL 1h"]
    Suggestions50["Friend Suggestions\\nGraph walk: friends-of-friends minus already-following\\nRank by: mutual count · shared interests\\nPre-computed offline by Spark job\\nCache in Redis: suggestions:{uid}"]
  end

  Kafka50["Kafka\\nfollow-events\\nConsumers: Feed Fan-Out · Notification · Graph ML · Analytics"]
  SocialSvc50 --> Kafka50
`,

"51_Follower_Following_System": `flowchart TD
  API51["API Layer\\nPOST /follow · DELETE /unfollow\\nGET /followers · GET /following\\nGET /mutual-friends · GET /suggestions"]
  FollowSvc["Follow Service (Stateless)"]
  API51 --> FollowSvc

  subgraph WRITE51["WRITE PATH"]
    WritePath["1. Validate: both users exist\\n2. Write to Cassandra: following + followers tables\\n   following PK: (user_id, follows) → target_id + ts\\n   followers PK: (user_id, followed_by) → source_id + ts\\n3. Update Redis ZADD following:{uid} ts target\\n4. INCR/DECR follower/following counts\\n5. Publish Kafka event: follow-events"]
  end

  subgraph READ51["READ PATH"]
    ReadPath["Hot users: Redis cache (Sorted Set ZRANGE)\\nCold users: Cassandra direct read\\nPagination: cursor-based (score = timestamp)\\nCelebrity override: pre-sharded Redis"]
  end

  subgraph COUNT51["COUNT SERVICE"]
    CountSvc["Count Service\\nRedis INCR/DECR atomic on follow/unfollow\\nHourly reconcile with DB to fix drift\\nMySQL: user_counts table (follower_count, following_count)\\nSource of truth in MySQL"]
  end

  FollowSvc --> WritePath & ReadPath & CountSvc

  Kafka51["Kafka (follow-events)\\nConsumer 1: Feed Fan-Out — deliver new posts to followers\\nConsumer 2: Notification — Alice followed you\\nConsumer 3: Follow Suggestion — update mutual friend graphs\\nConsumer 4: Analytics — follow/unfollow trends"]
  WritePath --> Kafka51

  subgraph STORAGE51["STORAGE"]
    Cassandra51["Cassandra\\nfollowing table: PK=(user_id, follows)\\nfollowers table: PK=(user_id, followed_by)\\nWrite-optimized · no single-row hotspots"]
    Redis51["Redis\\nfollowing:{uid} = Sorted Set (hot users only)\\nfollowers:{uid} = Sorted Set\\nExpire cold user caches"]
    MySQL51["MySQL (Counts)\\nuser_counts: follower_count · following_count\\nSource of truth for counts"]
  end

  FollowSvc --> Cassandra51 & Redis51 & MySQL51
`,

"52_Mentions_Tagging_System": `flowchart TD
  subgraph CREATION["CONTENT CREATION FLOW"]
    UserType["User types: 'Great photo with @alice and @bob #sunset'\\nClient-side:\\n1. Detect '@' character → trigger autocomplete\\n2. Show dropdown: alice_smith · alice_wonder · alice_in_chains\\n3. User selects 'alice_smith' → store mention metadata\\n4. On post submit: send content + mention list to server"]
  end

  PostSvc["Post/Comment Service"]
  CREATION --> PostSvc

  subgraph SERVICES52["SERVICES"]
    ContentStore["Content Store (MySQL)\\nposts · comments with rendered mention links\\n@alice rendered as hyperlink to /u/alice_smith"]
    MentionSvc["Mention Service\\n1. Validate mentioned users exist\\n2. Check permissions (public/private accounts)\\n3. Store mention records: mentions table\\n   (mentioner_id, mentioned_id, post_id, timestamp)\\n4. Publish to Kafka: mentions topic"]
    AutocompleteSvc["Autocomplete Service\\nTrie index for username prefix search\\nOR Elasticsearch edge n-gram tokenizer\\nQuery: prefix 'ali' → [alice_smith, alicia_k, ...]\\nCache top results in Redis\\nUpdate on username change / new signup"]
  end

  PostSvc --> ContentStore & MentionSvc & AutocompleteSvc

  Kafka52["Kafka (mentions topic)\\n{mentioner_id, mentioned_id, post_id, timestamp}"]
  MentionSvc --> Kafka52

  subgraph CONSUMERS52["KAFKA CONSUMERS"]
    NotifConsumer52["Notification Service\\nPush/email to mentioned users\\n'Alice tagged you in a post'\\nRate limit: batch multiple mentions in 1 notification"]
    FeedBuilder52["Mention Feed Builder\\nBuild 'tagged in' feed per user\\nQuery: SELECT * FROM mentions WHERE mentioned_id=? ORDER BY ts\\nMaterialized in Redis for fast reads"]
    Analytics52["Analytics Consumer\\nMention frequency · influencer tracking"]
  end

  Kafka52 --> NotifConsumer52 & FeedBuilder52 & Analytics52
`,

"53_Map_Rendering_Navigation": `flowchart TD
  subgraph CLIENT53["CLIENT (Mobile/Web)"]
    MapRenderer["Map Renderer (WebGL/OpenGL)\\nVector tile rendering + style sheets\\nTraffic overlay · Label collision detection"]
    Navigation53["Navigation (Turn-by-Turn)\\nRoute polyline render\\nVoice prompts · Re-route on deviation"]
    SearchBar53["Search Bar\\nAutocomplete + Geocode"]
  end

  CDN53["CDN (Edge Cache)\\nCache: vector tiles\\nHit rate: ~95% (tiles rarely change)"]
  MapRenderer -->|"/{z}/{x}/{y}.mvt"| CDN53

  GW53["API Gateway"]
  CDN53 -->|miss| GW53
  Navigation53 & SearchBar53 --> GW53

  subgraph SERVICES53["BACKEND SERVICES"]
    TileSvc["Tile Service\\nPre-rendered tiles z0-z14 from S3\\nOn-demand render z15+ for sparse areas\\nTraffic overlay tiles regenerated every 60s\\nFormat: MVT (Mapbox Vector Tiles, protobuf)"]
    RouteSvc["Routing Service\\nContraction Hierarchies: < 1ms continental routes\\nK-shortest paths (alternative routes)\\nReal-time traffic overlay on edge weights\\nTurn restrictions + penalties\\nOSRM / Valhalla engine"]
    SearchSvc53["Search / POI Service\\nElasticsearch:\\nPOI name · category · address\\nAutocomplete prefix match (edge n-gram)\\nGeocode: address → lat/lng\\nReverse geocode: lat/lng → address"]
  end

  GW53 --> TileSvc & RouteSvc & SearchSvc53

  subgraph MAPDATA["MAP DATA PIPELINE"]
    OSM["OpenStreetMap Data\\n+ HERE / TomTom licensed data"]
    MapBuilder["Map Builder Pipeline (Spark/PostGIS)\\nParse OSM data → road graph\\nBuild CH graph (offline, nightly)\\nGenerate vector tiles per zoom level\\nUpload to S3"]
    TrafficPipe["Traffic Pipeline (Flink)\\nGPS probe data from mobile apps\\nAggregate speed per road segment every 60s\\nPublish to Redis: seg:{id}→{speed_kmh, ts}"]
    OSM --> MapBuilder --> S3_53["S3 — Pre-rendered tiles + CH graph"]
    TrafficPipe --> Redis53["Redis — Live traffic per segment\\nseg:{segment_id} = speed_kmh + timestamp"]
  end

  TileSvc --> S3_53
  RouteSvc --> Redis53 & S3_53
`,

"54_Geofencing_Service": `flowchart TD
  subgraph SOURCES54["LOCATION SOURCES"]
    MobileApp54["Mobile App (SDK)\\nGeofencing SDK: monitor regions\\nOS-level geofence monitoring\\n(iOS CLLocationManager, Android API)"]
    IoT54["IoT Devices / GPS Trackers\\nMQTT push location updates"]
    Fleet54["Fleet GPS Trackers\\nFrequent GPS pings every 4-10s"]
  end

  GW54["API Gateway / LB"]
  SOURCES54 --> GW54

  subgraph SERVICES54["SERVICES"]
    LocationIngest["Location Ingestion Service\\nValidate + normalize coordinates\\nPublish to Kafka: location-updates\\nPartition by device_id"]
    GeofenceMgmt["Geofence Management Service (CRUD)\\nCreate/update/delete geofences\\nStore in PostgreSQL: shape + metadata\\nSync to in-memory spatial index"]
    GeofenceQuery["Geofence Query Service\\nPoint-in-polygon queries\\nBatch: which geofences contain this point?\\nUsed by mobile SDK for offline check"]
  end

  GW54 --> LocationIngest & GeofenceMgmt & GeofenceQuery

  Kafka54["Kafka (location-updates)\\nPartition by device_id"]
  LocationIngest --> Kafka54

  subgraph SPATIAL["GEOFENCE SPATIAL INDEX (In-Memory)"]
    SpatialIdx["Spatial Index\\nR-tree: efficient rectangle queries\\nOR QuadTree: recursive spatial subdivision\\nLoaded from PostgreSQL on startup\\nUpdated on geofence CRUD\\nQuery: point → candidate geofences in O(log n)"]
  end

  GeofenceMgmt --> SpatialIdx

  subgraph ENGINE["GEOFENCE EVALUATION ENGINE (Flink/Workers)"]
    EvalEngine["Evaluation Engine\\nConsume location-updates from Kafka\\nFor each update:\\n1. Query spatial index → candidate geofences\\n2. Point-in-polygon check (ray casting)\\n3. Detect transitions: enter / exit / dwell\\n4. Debounce: require N consecutive points inside to fire\\n5. Publish trigger event to Kafka: geofence-triggers"]
  end

  Kafka54 --> EvalEngine
  EvalEngine --> SpatialIdx

  Kafka54_T["Kafka (geofence-triggers)"]
  EvalEngine --> Kafka54_T

  subgraph DELIVERY54["TRIGGER DELIVERY"]
    TriggerSvc["Trigger Delivery Service\\nWebhooks: POST to merchant endpoint\\nPush notifications: APNs/FCM\\nSMS via Twilio\\nRetry with exponential backoff"]
    EventStore54["Event Store (ClickHouse)\\nAll trigger events for audit + analytics\\nGeofence effectiveness reports"]
  end

  Kafka54_T --> TriggerSvc & EventStore54
`,

"55_Foursquare_Checkins": `flowchart TD
  MobileApp55["Mobile App"]
  GW55["API Gateway"]
  MobileApp55 --> GW55

  GW55 --> CheckinSvc & VenueSvc & SearchSvc55 & RecoSvc55

  subgraph CHECKIN["CHECK-IN SERVICE"]
    CheckinSvc["Check-In Service\\n1. Validate user + venue\\n2. Write to PostgreSQL: check-ins table\\n3. INCR venue checkin count (Redis)\\n4. Update mayorship counter (Redis ZADD)\\n5. Publish to Kafka: checkin-events"]
    PG55["PostgreSQL + PostGIS\\nVenues · Users · Check-ins\\nSpatial queries on venue locations"]
    CheckinSvc --> PG55
  end

  subgraph VENUE["VENUE SERVICE"]
    VenueSvc["Venue Service (CRUD)\\nCreate/update venues\\nVenue metadata: name · category · hours · photos\\nTip/review aggregation"]
  end

  VenueSvc --> PG55

  subgraph SEARCH55["SEARCH SERVICE"]
    SearchSvc55["Search Service\\nNearby venue search:\\n1. Geohash query → candidate venues\\n2. Re-rank by: distance + category + popularity\\nFull-text search: venue name + category\\nElasticsearch: geo_distance query + full-text"]
    ES55["Elasticsearch\\nVenue index: name · category · location · rating\\nGeo-distance queries + full-text"]
    SearchSvc55 --> ES55
  end

  subgraph RECO["RECOMMENDATION SERVICE"]
    RecoSvc55["Recommendation Service\\nPersonalized venue discovery\\nML model: user history + social graph\\nFeatures from ML Feature Pipeline (Spark → Redis)"]
  end

  Kafka55["Kafka\\ncheckin-events · venue-updates"]
  CheckinSvc --> Kafka55

  subgraph CONSUMERS55["KAFKA CONSUMERS"]
    FeedSvc55["Feed Service\\nFriend check-ins feed\\nFan-out to followers\\nCached in Redis per user"]
    MayorSvc["Mayorship Service\\nTrack check-in counts per venue per user\\nMayor = user with most check-ins last 60 days\\nRedis ZSET: mayor:{venue_id} → {user_id: count}\\nBadge awarded on threshold"]
    MLPipeline55["ML Feature Pipeline (Spark)\\nCompute user-venue affinity\\nTrain recommendation model\\nPush features to Redis for real-time serving"]
    Analytics55["Analytics\\nClickHouse: check-in trends · venue popularity · peak hours"]
  end

  Kafka55 --> FeedSvc55 & MayorSvc & MLPipeline55 & Analytics55

  Redis55["Redis\\nFeed cache per user · Mayor scores\\nTrending venues · Venue checkin counts"]
  FeedSvc55 & MayorSvc --> Redis55
`,

"56_ETA_Calculation_Service": `flowchart TD
  subgraph CLIENTS56["CLIENTS"]
    RiderApp56["Rider App\\nETA to pickup + destination"]
    MatchingSvc56["Matching Service\\nETA driver → rider (dispatching)"]
    DeliverySvc56["Delivery Service\\nETA package → destination"]
  end

  ETASvc["ETA Service (API Layer)\\nUnified API: POST /eta {origin, destination, mode}\\nOrchestrates route + traffic + ML correction"]
  CLIENTS56 --> ETASvc

  subgraph COMPONENTS["ETA PIPELINE COMPONENTS"]
    RouteEngine["Route Engine (OSRM / Valhalla)\\nContraction Hierarchies graph in-memory\\nCompute base travel time (no traffic)\\nTurn restrictions · road type weights\\nBidirectional Dijkstra on CH = < 1ms"]
    TrafficSvc56["Traffic Service\\nLive segment speeds from Redis\\nseg:{segment_id} → {speed_kmh, updated_at}\\nOverlay live speeds onto CH edge weights\\nAffects: ETA by up to 3x in congestion"]
    MLModel["ML ETA Prediction Model\\nCorrection layer on top of routing ETA\\nFeatures: time_of_day · day_of_week · weather\\n  driver_speed_history · route_type · event_nearby\\nModel type: LightGBM or NN regression\\nOutput: final_eta = route_eta * correction_factor\\nUpdated: daily retrain on historical GPS traces"]
  end

  ETASvc --> RouteEngine & TrafficSvc56 & MLModel

  subgraph DATASTORES56["DATA STORES"]
    CHGraph["Road Graph (In-Memory CH)\\nLoaded at startup from S3\\nCity-level sharding per ETA service instance\\nNightly rebuild from OSM + probe data"]
    Redis56["Redis\\nLive traffic per segment: seg:{id}→speed\\nTTL: 2min (stale traffic data purged)"]
    FeatureStore56["Feature Store (Redis/ClickHouse)\\nDriver speed history · Route history\\nML model input features"]
  end

  RouteEngine --> CHGraph
  TrafficSvc56 --> Redis56
  MLModel --> FeatureStore56

  Kafka56["Kafka\\nGPS traces from vehicles\\nPartitioned by vehicle_id"]
  Flink56["Traffic Aggregation (Flink)\\nConsume GPS traces\\nCompute: avg speed per segment per 1-min window\\nPublish to Redis: live traffic segments\\nDetect: congestion events · accidents (speed drop)"]
  Kafka56 --> Flink56
  Flink56 --> Redis56
`,

"57_Realtime_Vehicle_Tracking": `flowchart TD
  subgraph SOURCES57["GPS SOURCES"]
    VehicleGPS["Vehicle GPS Tracker\\nMQTT / TCP push"]
    OBD["OBD-II Device\\nMQTT: speed + diagnostics"]
    DriverApp57["Mobile Driver App\\nWebSocket: GPS + status"]
  end

  subgraph GATEWAY57["CONNECTION GATEWAY"]
    ConnGW["MQTT Broker / WS Server Cluster\\nProtocol translation (MQTT → internal)\\nDevice auth + registry\\nRoute to Kafka by vehicle_id"]
  end

  SOURCES57 --> ConnGW
  ConnGW --> Kafka57["Kafka\\nTopic: location-updates\\nPartitioned by vehicle_id\\nRetention: 24h"]

  subgraph PROCESSORS["STREAM PROCESSORS (Flink)"]
    LocProcessor["Location Processor\\nConsume location-updates\\nFilter: validate GPS coordinates\\nSmooth: Kalman filter for jitter\\nWrite latest position to Redis\\nvehicle:{id}→{lat, lng, speed, heading, ts}"]
    AlertEngine57["Alert Engine\\nDetect: speed violations > limit\\nGeofence crossing events\\nIdle > 5min detection\\nPublish: alert-events to Kafka"]
    TrailWriter["Trail Writer (Location History)\\nBatch write GPS traces to TimescaleDB / Cassandra\\nCompact: store 1 point per 10s (not every update)\\nQuery: GET /vehicles/{id}/trail?from=ts&to=ts"]
  end

  Kafka57 --> LocProcessor & AlertEngine57 & TrailWriter

  Redis57["Redis\\nvehicle:{id} = latest position (TTL 90s)\\nfleet:{org_id} = SET of active vehicle IDs"]
  LocProcessor --> Redis57

  TimescaleDB57["TimescaleDB / Cassandra\\nLocation history: (vehicle_id, timestamp, lat, lng)\\nPartitioned by time + vehicle\\nQuery: track replay · mileage · idle time"]
  TrailWriter --> TimescaleDB57

  subgraph DASHBOARD["DASHBOARD / CLIENT PUSH"]
    DashWS["Dashboard WebSocket Server\\nConsume from Redis: poll latest positions every 2s\\nOR subscribe to Redis Pub/Sub: location-changed\\nPush to connected browser clients\\n(Fleet manager dashboard, customer tracking UI)"]
  end

  Redis57 --> DashWS
  AlertEngine57 --> NotifSvc57["Notification Service\\nPush / Webhook on alerts\\nSMS on critical events"]
`,

"58_Bike_Sharing_System": `flowchart TD
  subgraph CLIENTS58["CLIENTS"]
    MobileApp58["Mobile App (User)\\nFind nearby bikes · Reserve · Unlock · Pay"]
    Kiosk58["Station Kiosk\\nRFID card tap · Print receipt"]
    RFIDCard58["RFID Card Tap\\nDirect dock authentication"]
  end

  GW58["API Gateway"]
  CLIENTS58 --> GW58

  GW58 --> TripSvc & StationSvc & UserSvc58

  subgraph TRIP["TRIP SERVICE"]
    TripSvc["Trip Service (Rent · Return · Pricing)\\nRent: validate user · lock bike (Redis SETNX) · unlock dock\\nReturn: record end station · compute duration · calculate fare\\nPricing: base_fare + per_min_rate + surge_multiplier\\nIdemptency key per trip to prevent double-charge"]
  end

  subgraph STATION["STATION SERVICE"]
    StationSvc["Station Service (Availability + Status)\\nAvailability: bikes_available · docks_available per station\\nStatus: cached in Redis (update on every dock event)\\nGeoquery: find stations within 500m\\nGeohash index: station:{geohash}→[station_ids]"]
    DockCtrl["Dock Controller Service\\nCommunication with physical dock hardware\\nUnlock command: POST /dock/{id}/unlock\\nSensor events: bike_docked · bike_removed · battery_level\\nProtocol: MQTT or proprietary"]
    StationSvc --> DockCtrl
  end

  subgraph BIKE["BIKE SERVICE"]
    BikeSvc["Bike Service (Lock/Unlock · GPS · E-bike)\\nGPS location per bike (IoT tracker)\\nLock/unlock command via cellular\\nBattery level for e-bikes\\nMaintenance status tracking"]
  end

  TripSvc & StationSvc --> BikeSvc

  Kafka58["Kafka\\ntrip-events · station-changes · dock-events"]
  TripSvc & StationSvc --> Kafka58

  subgraph CONSUMERS58["KAFKA CONSUMERS"]
    RebalanceSvc["Rebalance Service (Fleet Operations)\\nDetect imbalanced stations (too full / too empty)\\nGenerate rebalancing tasks for operations team\\nPrioritize high-demand stations (rush hour prediction)"]
    BillingSvc58["Billing Service\\nCharge user on trip end\\nStripe / Stripe ACH · monthly membership billing\\nRefund on failed unlock"]
    Analytics58["Analytics (ClickHouse)\\nDemand forecasting per station by hour\\nBike utilization · trip durations\\nStation heat maps for new station placement"]
  end

  Kafka58 --> RebalanceSvc & BillingSvc58 & Analytics58

  subgraph STORAGE58["DATA STORES"]
    PG58["PostgreSQL\\nTrips · Users · Bikes · Stations\\nMembership plans · Payment records"]
    Redis58["Redis\\nStation availability · Bike locks (SETNX)\\nReservations (TTL 15min) · Pricing surge cache"]
    ClickHouse58["ClickHouse\\nAnalytics · Demand forecasting"]
  end

  TripSvc --> PG58
  StationSvc --> Redis58
  Analytics58 --> ClickHouse58
`,

"59_Video_Transcoding_Pipeline": `flowchart TD
  UploadClient["Upload Client\\nPre-signed S3 URL upload\\nResumable multipart for large files"]
  S3_Raw["S3 /originals\\nOriginal files — NEVER deleted\\nAll source formats: MP4 · MOV · AVI · MKV"]
  UploadClient -->|"pre-signed S3 PUT"| S3_Raw

  subgraph ORCHESTRATOR["PIPELINE ORCHESTRATOR\\nStep Functions / Temporal / Airflow"]
    PreProcess["Pre-Process\\nProbe: resolution · codec · duration · bitrate\\nSplit: chunk into 2-min GOP-aligned segments\\nValidate: reject corrupt files"]
    Transcode["Transcode (Parallel per resolution)\\nH.264: 360p · 480p · 720p · 1080p (CPU — EC2 c6i)\\nH.265 / AV1: 4K · HDR (GPU — EC2 g5/p4d)\\nEach resolution transcoded in parallel\\nJobQueue: Kafka or SQS priority queue"]
    Package["Package (HLS / DASH)\\nHLS: .m3u8 playlist + .ts segments\\nDASH: .mpd manifest + .mp4 segments\\nMulti-bitrate adaptive streaming manifest\\nDRM: Widevine + FairPlay key encryption"]
    PostProcess["Post-Process\\nGenerate thumbnails (3 per video, at 10%/50%/90%)\\nExtract audio waveform for editor\\nContent moderation (ML: nudity · violence)\\nCompute perceptual hash (duplicate detection)\\nPublish metadata: status=published"]
    PreProcess --> Transcode --> Package --> PostProcess
  end

  S3_Raw -->|"S3 Event Notification"| ORCHESTRATOR

  subgraph WORKERS["WORKER POOL (Auto-Scaling)"]
    CPUWorkers["CPU Workers (EC2 c6i compute-optimized)\\nH.264 transcoding · Audio processing\\nThumbnail generation\\nAuto-scale: SQS queue depth"]
    GPUWorkers["GPU Workers (EC2 g5/p4d)\\nH.265 / AV1 encoding (4K/HDR)\\nML content moderation\\nPerceptual hash computation"]
  end

  Transcode --> CPUWorkers & GPUWorkers

  subgraph OUTPUT["OUTPUTS"]
    S3_Output["S3 /transcoded\\nHLS + DASH segments + manifests\\nOrganized: /{video_id}/{resolution}/{segment}"]
    MetadataDB["MySQL — Metadata DB\\nvideo_id · status · resolutions · duration\\nthumbnail_urls · content_flags · created_at"]
    CDNOrigin["CDN Origin Pull\\nServe HLS/DASH from S3\\nSigned URLs with TTL\\nEdge cache: popular videos close to users"]
  end

  PostProcess --> S3_Output & MetadataDB & CDNOrigin
  CPUWorkers & GPUWorkers --> S3_Output

  subgraph MONITORING["MONITORING + RETRY"]
    Monitor["Job Monitor\\nTrack: segment progress · worker health\\nRetry failed segments (max 3 attempts)\\nDead-letter queue for stuck jobs\\nAlert on: > 30min transcoding for any job"]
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
    "50_Social_Graph_Store.md",
    "51_Follower_Following_System.md",
    "52_Mentions_Tagging_System.md",
    "53_Map_Rendering_Navigation.md",
    "54_Geofencing_Service.md",
    "55_Foursquare_Checkins.md",
    "56_ETA_Calculation_Service.md",
    "57_Realtime_Vehicle_Tracking.md",
    "58_Bike_Sharing_System.md",
    "59_Video_Transcoding_Pipeline.md",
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

  console.log("\n✅ Batch 51–60 done!");
}

main();
