#!/usr/bin/env tsx
/**
 * Batch 61–70: Rich mermaid diagrams faithful to every concept in the ASCII art.
 * Run: npx tsx scripts/process-batch-61-70.ts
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

"60_Live_Streaming_Platform": `flowchart TD
  Streamer["Streamer (OBS/App)\\nRTMP / SRT ingest"] --> IngestEdge

  subgraph INGEST["INGEST EDGE SERVERS (Regional PoPs)"]
    IngestEdge["Ingest Edge\\nRTMP → Decode → Re-encode\\nAdmit stream · Validate auth\\nInternal transport: SRT/RIST to transcoding"]
  end

  subgraph TRANSCODE["TRANSCODING CLUSTER"]
    T1080["1080p 60fps\\nH.264/H.265"]
    T720["720p 30fps"]
    T480["480p 30fps"]
    TAudio["Audio only\\n(low-bandwidth fallback)"]
    HLSPkg["HLS Packager\\nGenerate .ts segments + .m3u8 playlists\\nEvery 2 seconds per quality level\\nLL-HLS: 500ms segments for lower latency"]
    T1080 & T720 & T480 & TAudio --> HLSPkg
  end

  IngestEdge -->|"SRT/RIST"| T1080 & T720 & T480 & TAudio

  OriginStorage["Origin Storage (S3 + Origin Shield)\\nHLS segments buffered here\\nOrigin Shield: single CDN pull layer\\n(prevents thundering herd on CDN misses)"]
  HLSPkg --> OriginStorage

  CDN60["CDN (CloudFront/Akamai — 200+ PoPs)\\nLL-HLS segments cached at edge\\nABR: client selects quality based on bandwidth\\nTypical latency: 3-5s (LL-HLS), 20-30s (regular HLS)"]
  OriginStorage --> CDN60

  Viewer["Viewer (Browser/App)\\nHLS / LL-HLS player\\nAdaptive bitrate selection\\nBuffer 10s ahead"] -->|stream| CDN60

  subgraph SERVICES60["AUXILIARY SERVICES"]
    ChatSvc60["Chat Service\\nWebSocket cluster\\n10M msgs/sec at scale\\nSampled broadcast (not all messages to all viewers)\\nModeration: profanity + ban list"]
    StreamMetaSvc["Stream Metadata Service (MySQL)\\nStream title · category · tags\\nViewer count · start/end time\\nSchedule upcoming streams"]
    VODSvc["VOD Service\\nArchive HLS segments post-stream\\nAuto-generate highlights (ML)\\nPlayback from S3 + CDN"]
    DVR["DVR / Catch-up\\nAllow viewer to rewind live stream\\nBuffer last 30min segments in S3"]
  end

  OriginStorage --> VODSvc
`,

"61_Image_Processing_Pipeline": `flowchart TD
  Client61["Client Upload"]
  S3_Orig["S3 /originals\\nNever modified · Cross-region replicated\\nSource of truth for all images"]
  Client61 -->|"Pre-signed S3 URL"| S3_Orig

  subgraph PIPELINE61["IMAGE PROCESSING PIPELINE\\nOrchestrated by: Temporal / SQS+Lambda / K8s Jobs"]
    Validate61["Validate + Probe\\nDecode image · Extract EXIF metadata\\nCheck dimensions · Detect format\\nReject: corrupt · too large · wrong MIME"]
    FormatConvert["Format Conversion\\nConvert to WebP (smaller + better quality)\\nAVIF for modern browsers (40% smaller than WebP)\\nPreserve ICC color profile"]
    ResizeGen["Resize — Generate Variants\\nthumb: 100x100 · sm: 320x320\\nmd: 640x640 · lg: 1200x1200\\nRespect aspect ratio · Smart crop (face-aware)"]
    ContentMod["Content Moderation\\nNSFW ML classifier (nudity · violence · gore)\\nFace detection (privacy compliance)\\nOCR for text moderation\\nFlag → manual review queue"]
    Validate61 --> FormatConvert --> ResizeGen --> ContentMod
  end

  S3_Orig -->|"S3 Event / Kafka"| Validate61
  ContentMod --> S3_Proc["S3 /processed\\nWebP variants · thumbnails\\nOrganized by image_id/{size}.webp"]
  ContentMod --> MetaDB61["MySQL + Redis\\nImage metadata: variants · moderation status\\nRedis: hot image meta cache"]
  ContentMod --> CDN61["CDN (Edge Transform on miss)\\nOn-demand transform service\\nimgproxy / Thumbor: resize at CDN edge\\nAny arbitrary size without pre-generating all variants\\nCached after first transform"]
`,

"62_Thumbnail_Generation_Service": `flowchart TD
  VideoUploadSvc["Video Upload Service"] --> Kafka62
  ImageUploadSvc["Image Upload Service"] --> Kafka62
  Kafka62["Kafka (thumbnail-requests)\\nTopic per content type\\nPartition by content_id"]

  subgraph WORKERS62["THUMBNAIL WORKERS (Auto-Scaled)"]
    VideoThumb["Video Thumbnail Worker\\nFFmpeg: extract frame at 10%/50%/90%\\nML smart frame selection (highest clarity)\\nGenerate animated preview GIF (3s loop)\\nOutput: 3 thumbnail options per video"]
    ImageThumb["Image Thumbnail Worker\\nlibvips: fast image processing\\nGenerate sizes: 100px · 300px · 600px · 1200px\\nFormat: WebP with JPEG fallback\\nPreserve EXIF orientation"]
    DocThumb["Document Thumbnail Worker\\nPDF → first page render (Poppler/Ghostscript)\\nPPTX → first slide render (LibreOffice headless)\\nOutput: 300x400px PNG thumbnail"]
  end

  Kafka62 --> VideoThumb & ImageThumb & DocThumb

  S3_Thumb["S3 /thumbnails\\n/{content_id}/{type}/{size}.webp\\nLifecycle: delete on content delete"]
  VideoThumb & ImageThumb & DocThumb --> S3_Thumb

  MetaDB62["MySQL + Redis\\nthumbnail_urls per content_id\\nGeneration status: pending/done/failed\\nRedis: URL cache per content_id TTL 1h"]
  S3_Thumb --> MetaDB62

  CDN62["CDN\\nServe thumbnails at edge\\nSigned URLs for private content\\nEdge caching by content_id + size"]
  S3_Thumb --> CDN62
`,

"63_Podcast_Delivery_Platform": `flowchart TD
  Creator["Podcast Creator Dashboard\\nUpload episodes · Manage show · View analytics"]
  ListenerApp["Listener App\\niOS · Android · Web"]

  subgraph CREATOR_PATH["CREATOR UPLOAD PATH"]
    CreatorSvc["Creator Service\\n1. Validate audio (MP3/AAC format)\\n2. Upload to S3 /originals via pre-signed URL\\n3. Create episode metadata in PostgreSQL\\n4. Trigger audio processing pipeline\\n5. Generate RSS feed update"]
    AudioProc["Audio Processing Pipeline\\nTranscode to multiple bitrates: 128kbps · 64kbps\\nChapter extraction from MP3 tags\\nTranscription (speech-to-text for search)\\nContent moderation (hate speech ML)"]
    Creator --> CreatorSvc --> AudioProc
  end

  CDN63["CDN (CloudFront/Akamai)\\nAudio served from edge (~95% hit rate)\\nRange request support for seek\\nSigned URLs with TTL for paid content"]
  S3_63["S3 /audio\\nMaster + transcoded files\\nMulti-resolution for adaptive streaming"]
  AudioProc --> S3_63 --> CDN63
  ListenerApp -->|stream audio| CDN63

  subgraph CORE["CORE SERVICES"]
    CatalogSvc["Catalog Service\\nShows · Episodes · Metadata\\nSearch indexing trigger on publish"]
    FeedSvc63["RSS Feed Service\\nGenerate valid RSS 2.0 + Atom XML\\nAuto-generated on episode publish\\nCached at CDN edge (regenerate on update)"]
    SubSvc["Subscription Service\\nUser subscriptions per show\\nNew episode notification delivery\\nPush (APNs/FCM) + Email"]
    PlaybackSync["Playback Sync Service\\nStore listen position per user per episode\\nSync across devices: iOS · Android · Web\\nResume from last position"]
    SearchSvc63["Search Service\\nElasticsearch: show name · episode title · description\\nTranscript search (if transcribed)"]
    AdInsertion["Ad Insertion Service (VAST/VMAP)\\nDynamic audio ad stitching per listener\\nTarget by: country · interests · device\\nPre-roll · mid-roll · post-roll placement"]
  end

  ListenerApp --> CatalogSvc & FeedSvc63 & SubSvc & PlaybackSync & SearchSvc63

  subgraph STORAGE63["DATA STORES"]
    PG63["PostgreSQL\\nShows · Episodes · Users · Subscriptions · Playback positions"]
    Redis63["Redis\\nPlayback state cache · Feed cache · Top charts"]
    ES63["Elasticsearch\\nSearch index"]
    CH63["ClickHouse\\nPlay counts · completion rates · geographic breakdown"]
  end

  CatalogSvc & PlaybackSync --> PG63
  FeedSvc63 & PlaybackSync --> Redis63
  SearchSvc63 --> ES63
`,

"64_Video_Recommendation_Engine": `flowchart TD
  subgraph ONLINE["ONLINE SERVING LAYER (Real-Time)"]
    CandidateGen64["Candidate Generation (Recall)\\n1000 → 100 candidates\\n~50ms budget\\nSources:\\n- ANN: user_emb → nearest video_emb (HNSW/Faiss)\\n- Collaborative filter: users-like-you watched\\n- Trending in category/region\\n- New from followed creators"]
    RankModel64["Ranking Model\\n100 → 20 results\\nTwo-tower neural network\\nFeatures: user history · video stats · context\\nP(watch > 30s | user, video) · P(like) · P(share)\\nInference: < 30ms on GPU serving"]
    PostRank["Post-Rank Filters\\nDiversity: not 5 videos from same creator\\nFreshness boost: newer content slightly boosted\\nDedup: remove already-watched\\nBusiness rules: promoted content injection"]
    FeatureStore64["Feature Store (Redis)\\nuser:{uid}: embedding_128d · interests · watch_history\\nvideo:{vid}: embedding · genre · engagement_rates\\nPre-computed: updated by offline pipeline"]
    CandidateGen64 --> RankModel64 --> PostRank
    FeatureStore64 --> CandidateGen64 & RankModel64
  end

  Client64["Client: GET /recommendations"] --> CandidateGen64

  subgraph OFFLINE["OFFLINE TRAINING PIPELINE (Nightly)"]
    WatchEvents["Watch Events\\nKafka → S3 Data Lake\\nuser_id · video_id · watch_pct · liked · shared"]
    FeatureEng["Feature Engineering (Spark)\\nCompute: user watch history embeddings\\nvideo engagement stats (CTR · completion · likes)\\nTemporal features: day-of-week · recency decay"]
    ModelTrain["Model Training (PyTorch/TensorFlow)\\nTwo-tower model: user tower + video tower\\nNegative sampling: random + hard negatives\\nLoss: softmax cross-entropy on watch probability\\nOutput: user embeddings + video embeddings"]
    ANNIndex["ANN Index Build (Faiss/Milvus)\\nBuild HNSW index on all video embeddings\\nUpload to serving layer\\nSwap index atomically (no downtime)"]
    WatchEvents --> FeatureEng --> ModelTrain --> ANNIndex --> FeatureStore64
  end

  Kafka64["Kafka\\nwatch-events · like-events · skip-events"] --> WatchEvents
`,

"65_Inventory_Management_System": `flowchart TD
  subgraph CLIENTS65["CLIENTS / CHANNELS"]
    ECommerce65["E-Commerce Website"]
    Marketplace65["Marketplace Channels\\nAmazon · eBay · Shopify"]
    POS65["POS / Store System\\nIn-store retail sales"]
  end

  GW65["API Gateway"]
  CLIENTS65 --> GW65

  subgraph SERVICES65["CORE SERVICES"]
    StockQuery["Stock Query Service (Read)\\nCheck current availability per SKU per warehouse\\nRead from Redis cache first\\nFall through to PostgreSQL on miss"]
    ReserveSvc["Reservation Service (Write)\\nReserve: SELECT...FOR UPDATE + decrement\\nConfirm: mark reserved as sold\\nRelease: return on cancel/timeout\\nTTL: reservation expires in 15min if not confirmed"]
    ChannelSync["Channel Sync Service\\nPublish inventory availability to all channels\\nFeed: available_qty per SKU per region\\nRate limited to avoid overwhelming external APIs\\nEventually consistent (sync delay: 30s-5min)"]
  end

  GW65 --> StockQuery & ReserveSvc & ChannelSync

  subgraph STORAGE65["STORAGE"]
    Redis65["Redis (Stock Cache)\\nstock:{sku_id}:{warehouse_id} = available_qty\\nUpdated on every reservation + sale\\nTTL: 5min (refresh from DB)\\nFast read: O(1) HGET"]
    PG65["PostgreSQL (Source of Truth)\\nInventory: sku_id · warehouse_id · qty_on_hand\\nReservations: user_id · sku_id · qty · expires_at\\nOptimistic locking: version column per row"]
  end

  StockQuery --> Redis65
  ReserveSvc --> PG65
  Redis65 <-->|cache invalidation| PG65

  Kafka65["Kafka (stock-change-events)\\nFire on: reservation · confirmation · release · restock"]
  PG65 --> Kafka65

  subgraph CONSUMERS65["KAFKA CONSUMERS"]
    Replenish["Replenishment Alert Service\\nDetect: stock_qty < reorder_threshold\\nTrigger: purchase order to supplier\\nIntegrate: ERP system (SAP/Oracle)"]
    AuditLog65["Audit Log Writer (ClickHouse)\\nImmutable history: every stock change\\nWho · what · when · quantity delta"]
    Analytics65["Analytics + Forecasting Service\\nDemand forecasting per SKU per region\\nML: predict stockout risk\\nDashboard: sell-through rate · days-of-supply"]
  end

  Kafka65 --> Replenish & AuditLog65 & Analytics65
`,

"66_Shopping_Cart_System": `flowchart TD
  WebClient66["Web Client"]
  MobileApp66["Mobile App"]
  GW66["API Gateway"]
  WebClient66 & MobileApp66 --> GW66

  subgraph CARTSVC["CART SERVICE"]
    CartSvc66["Cart Service\\nCRUD: add/update/remove items\\nValidation: item exists · max quantity\\nMerge: guest cart → authenticated cart on login\\nPromo: apply coupon codes\\nConflict: last-write-wins per item line"]
  end

  GW66 --> CartSvc66

  subgraph DEPS["DEPENDENCIES"]
    Redis66["Redis (Cart Store)\\ncart:{user_id} = Hash {sku_id: qty, ...}\\nTTL: 30 days (auto-expire abandoned carts)\\nGuest carts: cart:guest:{session_id}\\nAtomic HINCRBY for quantity changes\\nFast O(1) per item operation"]
    ProductCatalog["Product Catalog Service\\nFetch latest prices + product details\\nValidate item still exists + available\\nCache product prices in Redis 5-min TTL"]
    InventorySvc66["Inventory Service\\nSoft stock check (not hard reserve)\\nOnly hard reserve at checkout\\nShow: 'Only 3 left' labels"]
  end

  CartSvc66 --> Redis66 & ProductCatalog & InventorySvc66

  PG66["PostgreSQL (Durable Backup)\\nAsync backup of Redis carts\\nRecovery: restore from PG on Redis miss\\nAnalytics: abandoned cart tracking\\nFire on: cart_updated event → queue → PG write"]
  Redis66 -->|"async backup"| PG66

  subgraph CHECKOUT["CHECKOUT FLOW"]
    CheckoutTrigger["Checkout → Order Service\\n1. Validate cart items still valid\\n2. Hard reserve inventory\\n3. Create order with saga\\n4. Clear cart on success\\n   DEL cart:{user_id}"]
  end

  CartSvc66 --> CheckoutTrigger
`,

"67_Flash_Sale_System": `flowchart TD
  subgraph PRESALE["PRE-SALE (T-24h to T-0)"]
    AdminConfig["Admin Console\\nConfigure flash sale: product · qty · price · start_time"]
    FlashSaleCfg["Flash Sale Config Service\\nStore sale definition in PostgreSQL\\nSchedule pre-warm at T-1h"]
    PreWarm["Pre-Warm Service (T-1h)\\n1. Pre-render static HTML sale page\\n2. Push pre-rendered pages to CDN\\n3. Load stock into Redis:\\n   SET stock:{sale_id} {qty} XX\\n4. Pre-scale API servers (k8s HPA pre-warm)\\n5. Warm CDN edge caches globally"]
    AdminConfig --> FlashSaleCfg --> PreWarm
  end

  subgraph SALE["SALE ACTIVE (T=0 onwards)"]
    CDNPage["CDN (Sale Page + JS)\\nPre-rendered static HTML at all PoPs\\nCountdown JS: client-side, no origin call\\nBuy button revealed at T=0 by JS\\n1M page loads → zero origin traffic"]
    WAFEdge["WAF / CDN Edge (Cloudflare)\\nBot detection + CAPTCHA challenge\\nRate limit: 10 req/sec per IP\\nDDoS protection\\nVirtual queue: admit tokens at T=0"]
    VirtualQ67["Virtual Queue\\nAt T=0: issue queue tokens to waiting users\\nAdmit N users per second to purchase flow\\nRedis ZSET: queue position by arrival order\\nFair ordering: no thundering herd on API"]
    CDNPage --> WAFEdge --> VirtualQ67
  end

  subgraph PURCHASE["PURCHASE FLOW (Queue-Admitted Users Only)"]
    PurchaseAPI["Purchase API\\n1. Validate queue token (Redis SISMEMBER admitted_tokens)\\n2. Atomic stock decrement:\\n   EVAL 'if redis.call(GET stock:{sale_id}) > 0 then...\\n          DECR stock:{sale_id} return 1 else return 0'\\n3. If stock=0: return SOLD_OUT\\n4. Reserve via Saga: inventory → payment → order"]
    Redis67["Redis\\nstock:{sale_id} = remaining units\\nadmitted_tokens SET\\npurchased SET (dedup: 1 per user per sale)\\nLua script for atomic check-and-decrement"]
    Kafka67["Kafka (purchase-events)\\nAsynchronous downstream processing"]
    PurchaseAPI --> Redis67 & Kafka67
  end

  VirtualQ67 --> PurchaseAPI
  Kafka67 --> OrderSvc67["Order Service\\nCreate order + trigger payment"]
  Kafka67 --> NotifSvc67["Notification: Order confirmed"]
  Kafka67 --> Analytics67["Analytics: Sold units · Revenue · Conversion rate"]
`,

"68_Order_Management_System": `flowchart TD
  Client68["Client"] --> GW68["API Gateway"]
  GW68 --> OrderSvc68

  subgraph SAGA["ORDER PLACEMENT — SAGA ORCHESTRATION"]
    OrderSvc68["Order Service (Saga Orchestrator)\\nState machine: PLACED → CONFIRMED → PROCESSING\\n→ SHIPPED → DELIVERED | CANCELLED"]
    Step1["Step 1: Create Order\\nWrite to PostgreSQL (status=PLACED)\\nReturn order_id immediately"]
    Step2["Step 2: Inventory Service\\nReserve stock at selected warehouse\\nSELECT...FOR UPDATE atomic decrement\\nOn failure → compensate: cancel order"]
    Step3["Step 3: Payment Service\\nAuthorize + capture payment via PSP\\nIdempotency key per order\\nOn failure → compensate: release inventory + cancel order"]
    Step4["Step 4: Order Confirmed\\nUpdate status=CONFIRMED\\nTrigger fulfillment pipeline"]
    OrderSvc68 --> Step1 --> Step2 --> Step3 --> Step4
  end

  Kafka68["Kafka (order-events)\\nPartition by order_id"]
  Step4 --> Kafka68

  subgraph CONSUMERS68["DOWNSTREAM CONSUMERS"]
    FulfillSvc["Fulfillment Service\\nPick + pack at warehouse\\nPrint shipping label\\nUpdate: status=PROCESSING → SHIPPED"]
    NotifSvc68["Notification Service\\nOrder confirmed email + push\\nShipping update · Delivery confirmation"]
    AnalyticsCH68["Analytics (ClickHouse)\\nOrder volume · Revenue · Conversion\\nFulfillment SLA tracking"]
    ReturnSvc["Returns Service\\nProcess return requests\\nRefund via PSP reverse authorization\\nUpdate inventory on return receipt"]
    InvoiceSvc["Invoice Service\\nGenerate PDF invoice\\nUpload to S3 · Email to customer"]
  end

  Kafka68 --> FulfillSvc & NotifSvc68 & AnalyticsCH68 & ReturnSvc & InvoiceSvc

  subgraph STORAGE68["STORAGE"]
    PG68["PostgreSQL\\norders: order_id · user_id · status · items · total\\norder_items: product · qty · price\\nState machine with audit trail timestamps\\nOptimistic locking: version column"]
    Redis68["Redis\\nOrder status cache per order_id (TTL 1h)\\nIdempotency keys (TTL 24h)"]
  end

  OrderSvc68 --> PG68 & Redis68
`,

"69_Review_Rating_System": `flowchart TD
  Client69["Client"] --> GW69["API Gateway"] --> ReviewSvc69

  subgraph WRITE69["WRITE PATH — New Review"]
    ReviewSvc69["Review Service\\nOrchestrate review submission pipeline"]
    Validator69["Review Validator\\nRate limit: 1 review per user per product\\nText checks: min 10 chars · max 5000\\nDuplicate detection: hash of content\\nSpam classifier (ML)"]
    PurchaseVerify["Purchase Verification Service\\nCheck: did user actually buy this product?\\nOnly verified purchasers = trusted reviews\\n(Lookup from order history DB)"]
    PhotoUpload["Photo/Video Upload Service\\nS3 + CDN · Resize images\\nContent moderation (ML nudity/violence)\\nMax 8 photos per review"]
    Validator69 & PurchaseVerify & PhotoUpload
  end

  ReviewSvc69 --> Validator69 & PurchaseVerify & PhotoUpload

  PG69["PostgreSQL\\nreviews: UNIQUE(product_id, user_id) — one per user\\nproduct_ratings: pre-computed aggregates (avg · count per star)\\nreview_votes: helpful/not-helpful per review\\nseller_responses: brand reply to review"]
  PhotoUpload & Validator69 --> PG69

  Redis69["Redis\\nrating:{product_id} = {avg: 4.2, count: 1523, dist: [10,20,100,400,993]}\\nVote dedup SET: voted:{review_id} → {user_ids}\\nHot product review cache"]
  PG69 --> Redis69

  Kafka69["Kafka (review-events)"]
  PG69 --> Kafka69

  subgraph CONSUMERS69["KAFKA CONSUMERS"]
    Aggregator69["Rating Aggregator\\nRecalculate avg rating on new review\\nUpdate product_ratings in PG\\nRefresh Redis rating cache\\nWilson score lower bound for ranking\\n(fewer reviews → rank lower, more uncertainty)"]
    FraudDetect69["Fraud Detection\\nDetect: fake review rings · review bombing\\nVelocity check: many reviews same IP/device\\nAutomatic flag + manual review queue"]
    SearchIdx69["Search Index Updater\\nElasticsearch: index review text for search\\nBoost products with more positive reviews\\nFaceted filter: star rating · verified purchase"]
    Analytics69["Analytics (ClickHouse)\\nReview quality metrics · Seller performance\\nAverage rating trends over time"]
  end

  Kafka69 --> Aggregator69 & FraudDetect69 & SearchIdx69 & Analytics69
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
    "60_Live_Streaming_Platform.md",
    "61_Image_Processing_Pipeline.md",
    "62_Thumbnail_Generation_Service.md",
    "63_Podcast_Delivery_Platform.md",
    "64_Video_Recommendation_Engine.md",
    "65_Inventory_Management_System.md",
    "66_Shopping_Cart_System.md",
    "67_Flash_Sale_System.md",
    "68_Order_Management_System.md",
    "69_Review_Rating_System.md",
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

  console.log("\n✅ Batch 61–70 done!");
}

main();
