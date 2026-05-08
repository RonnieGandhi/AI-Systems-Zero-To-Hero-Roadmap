#!/usr/bin/env tsx
/**
 * Batch 71–80: Rich mermaid diagrams faithful to every concept in the ASCII art.
 * Run: npx tsx scripts/process-batch-71-80.ts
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

"70_Price_Comparison_Engine": `flowchart TD
  subgraph COLLECTION["DATA COLLECTION LAYER"]
    RetailerAPI["Retailer API Connector\\nDirect price APIs from retailers\\nScheduled polling per retailer SLA"]
    Scraper70["Web Scraper (Playwright)\\nHeadless browser + proxy rotation\\nBypass bot detection\\nExtract price from DOM"]
    AffiliateFeeds["Affiliate Feed Processor\\nCJ / ShareASale feed files\\nFTP/SFTP batch download + parse"]
    RSSFeeds["RSS/Atom Price Feeds\\nParse price data from feeds\\nScheduled every 15min"]
  end

  Kafka70["Kafka (raw-price-events)"]
  COLLECTION --> Kafka70

  subgraph PROCESSING["PROCESSING LAYER (Flink)"]
    FlinkPipe["Flink Pipeline\\n1. Dedup: same retailer + product within 5 min → skip\\n2. Validate: price > 0 · correct currency · < 50% change from last known\\n3. Enrich: resolve product_id via product matching engine\\n4. Normalize: convert all currencies to USD\\n5. Publish to downstream stores"]
  end

  Kafka70 --> FlinkPipe

  subgraph STORES70["STORAGE"]
    Redis70["Redis\\nBest price per product: best_price:{product_id} → {retailer, price, ts}\\nPrice list: prices:{product_id} → [{retailer, price}...]\\nTTL: 24h (stale prices auto-expire)"]
    ClickHouse70["ClickHouse\\nFull price history per product per retailer\\nPrice trend queries: last 90 days\\nAlerts: price drop > 10%"]
    PG70["PostgreSQL\\nProduct catalog: product_id · name · category · EAN/UPC\\nRetailer catalog: retailer_id · name · base URL"]
  end

  FlinkPipe --> Redis70 & ClickHouse70

  subgraph SERVING70["SERVING / ALERTS"]
    PriceAPI["Price Comparison API\\nGET /products/{id}/prices → ranked retailer list\\nGET /products/{id}/history → 90-day price chart\\nAll reads from Redis (< 5ms)"]
    PriceAlert["Price Alert Service\\nUser sets target price per product\\nFlink checks: current_price <= target_price\\nSend: push notification + email\\nKafka: price-alerts topic"]
  end

  Redis70 --> PriceAPI
  ClickHouse70 --> PriceAPI
  FlinkPipe --> PriceAlert
`,

"71_Coupon_Discount_Engine": `flowchart TD
  Client71["Client (Checkout)"] --> GW71["API Gateway"] --> CouponSvc["Coupon Service (Stateless)"]

  subgraph SERVING71["SERVING PATH — Coupon Validation"]
    RuleEngine["Rule Engine (In-Process)\\nEvaluate coupon conditions against cart JSON:\\n- min_order_value >= threshold\\n- eligible product categories\\n- valid date range (start_date <= now <= end_date)\\n- stackable? (can combine with other promos)\\n- user segment match (first-time buyer, VIP, etc.)"]
    Redis71["Redis\\nUsage counters: usage:{coupon_code} = INCR (atomic)\\nPer-user limits: user_usage:{code}:{user_id} = INCR\\nCoupon definition cache: coupon:{code} (TTL 1h)\\nBudget guard: daily_budget:{code} counter"]
    PG71["PostgreSQL\\nCoupon definitions: code · discount_type · value · rules\\nRedemption history: user_id · code · order_id · ts\\nBudget tracking: total_redeemed per coupon"]
    UserSegment71["User Segment Service\\nCheck membership tier · first-time buyer\\nBrand loyalty status · A/B test cohort"]
    CouponSvc --> RuleEngine & Redis71 & PG71 & UserSegment71
  end

  Kafka71["Kafka (coupon-events)\\ncoupon_applied · coupon_rejected · redemption_confirmed"]
  PG71 --> Kafka71

  subgraph CONSUMERS71["KAFKA CONSUMERS"]
    Analytics71["Analytics Pipeline (ClickHouse)\\nRedemption rates per coupon\\nRevenue impact · Discount cost\\nA/B test: discount value vs conversion rate"]
    FraudDetect71["Fraud Detection\\nMulti-account same IP with different coupon codes\\nVelocity: > 5 redemptions per IP/day\\nCoupon aggregator rings: systematic abuse\\nAuto-block: suspicious user accounts"]
    AutoApply71["Auto-Apply Service\\nAt page load: evaluate all active promotions\\n'Best deal automatically applied'\\nRank by: highest savings for this cart\\nPrevent stacking unless stackable=true"]
  end

  Kafka71 --> Analytics71 & FraudDetect71 & AutoApply71
`,

"72_Surge_Pricing_System": `flowchart TD
  subgraph INGESTION72["DATA INGESTION"]
    DriverApp72["Driver App\\nGPS every 4s"]
    RiderApp72["Rider App\\nRide requests"]
    LocationSvc72["Location Service\\nValidate GPS · Assign H3 zone\\nPublish to Kafka driver-locations"]
    RequestSvc72["Ride Request Service\\nValidate · Geocode · Assign H3 zone\\nPublish to Kafka ride-requests"]
    DriverApp72 --> LocationSvc72
    RiderApp72 --> RequestSvc72
  end

  Kafka72_D["Kafka: driver-locations (partitioned by zone)"]
  Kafka72_R["Kafka: ride-requests (partitioned by H3 zone prefix)"]
  LocationSvc72 --> Kafka72_D
  RequestSvc72 --> Kafka72_R

  subgraph COMPUTATION["SURGE COMPUTATION (Apache Flink)"]
    FlinkSurge["Flink Pipeline\\n1. Sliding Window (5 min, slide 1 min)\\n   - Count ride requests per H3 zone\\n   - Count available drivers per H3 zone\\n2. Compute supply/demand ratio:\\n   ratio = requests / max(drivers, 1)\\n3. Surge multiplier curve:\\n   ratio <= 1.0 → 1.0x\\n   1.0-1.5 → 1.2x\\n   1.5-2.0 → 1.5x\\n   2.0-3.0 → 2.0x\\n   > 3.0 → 3.0x (capped)\\n4. Apply surge limits (regulatory caps by city)\\n5. Smooth: exponential moving average (avoid rapid swings)\\n6. Write to Redis: surge:{zone_id} = multiplier\\n7. Publish to Kafka: surge-updates"]
  end

  Kafka72_D & Kafka72_R --> FlinkSurge

  Redis72["Redis\\nsurge:{zone_id} = multiplier (TTL 2 min)\\nzone_drivers:{zone_id} = count\\nzone_requests:{zone_id} = count"]
  FlinkSurge --> Redis72

  subgraph SERVING72["SERVING"]
    PriceEstimateAPI["Price Estimate API\\nGET /estimate?pickup=lat,lng&dest=lat,lng\\n1. H3 encode pickup → zone_id\\n2. HGET surge:{zone_id} → multiplier\\n3. base_fare * multiplier * distance_factor\\n4. Return: {price_min, price_max, surge_multiplier}\\n5. Cache result 30s per zone (avoid repeated calculation)"]
    SurgeMapAPI["Surge Heatmap API\\nReturn surge multipliers per zone for map UI\\nPre-computed GeoJSON from Redis\\nCached at CDN edge 30s"]
  end

  Redis72 --> PriceEstimateAPI & SurgeMapAPI
`,

"73_Digital_Wallet_System": `flowchart TD
  Client73["Client"] --> GW73["API Gateway (Auth + Rate Limit)"] --> WalletSvc["Wallet Service"]

  subgraph SERVICES73["WALLET SERVICES"]
    TxnOrch["Transaction Orchestrator\\nP2P transfer · bill payment · debit/credit\\nDouble-entry ledger: every txn has debit + credit\\nIdempotency key per transaction (TTL 24h)\\nSaga: reserve → debit source → credit dest → confirm"]
    BalanceSvc73["Balance Service\\nReal-time balance from Redis cache\\nFall through to PostgreSQL on miss\\nBalance = sum of ledger entries (or cached running total)"]
    HistorySvc73["History Service\\nPaginated transaction list\\nQuery from PostgreSQL ledger table\\nCursor-based pagination by timestamp"]
    TopUpSvc["Top-up / Withdrawal Service\\nTop-up: bank → wallet (ACH pull)\\nWithdrawal: wallet → bank (ACH push)\\nAsync via Kafka (bank integration takes 1-2 days)\\nPending state during processing"]
    WalletSvc --> TxnOrch & BalanceSvc73 & HistorySvc73 & TopUpSvc
  end

  subgraph STORAGE73["STORAGE"]
    PG73["PostgreSQL (Sharded by user_id)\\nwallets: wallet_id · user_id · currency · status\\nledger_entries: txn_id · wallet_id · amount · type · ts\\naccount_balances: running_balance per wallet\\ntransactions: idempotency_key UNIQUE"]
    Redis73["Redis\\nbalance_cache:{wallet_id} = {amount, currency} TTL 60s\\nidempotency:{key} = txn_id TTL 24h\\ndaily_spent:{wallet_id}:{date} = amount (rate limiting)"]
    LedgerPG["PostgreSQL (Ledger — partitioned by month)\\nImmutable ledger entries\\nDouble-entry: debits = credits always\\nAudit trail: never delete or update"]
  end

  TxnOrch --> PG73 & Redis73 & LedgerPG

  Kafka73["Kafka (txn-events)\\ntransaction_completed · topup_initiated · withdrawal_initiated"]
  TxnOrch & TopUpSvc --> Kafka73

  subgraph CONSUMERS73["KAFKA CONSUMERS"]
    Notif73["Notification Service\\nPush/SMS: transaction received · sent"]
    Fraud73["Fraud Detection\\nReal-time: velocity checks · amount anomaly\\nBlock: freeze wallet on suspicion"]
    Analytics73["Analytics (ClickHouse)\\nTransaction volume · revenue · P2P patterns"]
    Compliance73["Compliance Service\\nAML: aggregate large transfers\\nSAR filing automation\\nOFAC sanctions check (sync, pre-transaction)"]
  end

  Kafka73 --> Notif73 & Fraud73 & Analytics73 & Compliance73
`,

"74_Fraud_Detection_System": `flowchart TD
  Transaction74["Transaction"] --> GW74["API Gateway"] --> FraudScoring["Fraud Scoring Service"]

  subgraph REALTIME["REAL-TIME SCORING PATH (< 100ms)"]
    FeatureSvc["Feature Service (< 30ms)\\nCompute 200 features:\\n- velocity: txns in last 1h/24h/7d per card\\n- geo: distance from last txn location\\n- device: new device? device_id history\\n- amount: z-score vs historical avg\\n- merchant: first time at this merchant?"]
    RedisFeatures["Redis (Real-Time Features)\\nvelocity:{card}:{window} = count (ZINCRBY)\\ndevice_history:{card} = SET of device_ids\\ngeo_last:{card} = lat,lng\\nexpiry aligned to window size"]
    CHFeatures["ClickHouse (Historical Features)\\n30-day average transaction amount\\nMerchant category spending patterns\\nUsual transaction hour distribution\\nQueried on cache miss only"]
    RuleEngine74["Rule Engine (In-Memory, Configurable JSON Rules)\\nImpossible travel: last_txn_location → current_location / time_elapsed < 800km/h\\nVelocity breach: > 5 txns in 1h\\nAmount threshold: > 3x avg_amount\\nCountry mismatch: billing_country != merchant_country"]
    MLModel74["ML Model Service (In-Process XGBoost + Autoencoder)\\nXGBoost: 200 features → fraud probability\\nAutoencoder: reconstruction error → anomaly score\\nEnsemble: final = 0.5*xgb + 0.3*ae + 0.2*rules\\nThresholds: < 0.3 ALLOW · 0.3-0.7 REVIEW · > 0.7 BLOCK"]
    Aggregator74["Decision Aggregator\\nCombine rule engine + ML scores\\nApply risk appetite thresholds\\nReturn: {decision, score, reason_codes}"]
    FeatureSvc --> RedisFeatures & CHFeatures
    RuleEngine74 & MLModel74 --> Aggregator74
    FeatureSvc --> RuleEngine74 & MLModel74
  end

  FraudScoring --> FeatureSvc

  subgraph OUTCOMES["OUTCOMES"]
    Allow74["ALLOW\\nProceed with transaction\\nUpdate velocity counters"]
    Review74["REVIEW (STEP-UP AUTH)\\nRequest OTP / 3DS challenge\\nHold transaction pending verification"]
    Block74["BLOCK\\nDecline transaction\\nFreeze card if repeat"]
  end

  Aggregator74 --> Allow74 & Review74 & Block74

  subgraph OFFLINE["OFFLINE FEEDBACK LOOP"]
    Kafka74["Kafka (fraud-decisions + chargebacks)\\nTrue positive / false positive labels"]
    MLRetrain["Daily Model Retrain (Spark + PyTorch)\\nLabel: chargeback = fraud · no chargeback = legit\\nRetrain XGBoost on updated dataset\\nShadow test new model before promotion"]
    Kafka74 --> MLRetrain
  end

  Aggregator74 --> Kafka74
`,

"75_Auth_System_OAuth_SSO": `flowchart TD
  subgraph HOTPATH["TOKEN VALIDATION (HOT PATH — < 1ms)"]
    EveryAPICall["Every API Call\\nClient → API Gateway → JWT Validation (stateless)"]
    JWKSCache["JWKS Cache\\nPublic keys for RS256 signature verify\\nRefreshed every 1h from Auth Service\\nVerify: signature + exp + iss + aud"]
    RevocationCheck["Redis (Optional Revocation Check)\\nrevoked_token:{jti} = 1 (TTL = token_exp)\\nCheck on logout or password change\\nSkip for non-sensitive endpoints"]
    EveryAPICall --> JWKSCache --> RevocationCheck
  end

  subgraph AUTHSVC["AUTH SERVICE (Login/Signup)"]
    UserSvc75["User Service\\nRegister: bcrypt(password, cost=12)\\nLogin: verify hash · rate limit (5 attempts)\\nAccount lockout after N failures\\nPostgreSQL: users · credentials · MFA config"]
    TokenSvc["Token Service\\nIssue JWT: HS256 or RS256\\nAccess token: TTL 15min\\nRefresh token: TTL 30d (rotated on use)\\nStore refresh tokens in PostgreSQL"]
    MFASvc["MFA Service\\nTOTP: HMAC-based one-time password\\nSMS OTP via Twilio (backup)\\nRecovery codes (hashed in DB)\\nEnforce on login from new device/IP"]
    SocialLogin["Social Login Service\\nOAuth 2.0 / OIDC: Google · GitHub · Facebook\\nExchange auth_code for access_token\\nCreate or link local account on first login"]
    SessionMgr["Session Manager\\nFor web: HTTP-only secure cookie (session_id)\\nFor mobile: refresh token in secure storage\\nRedis: session:{session_id} TTL 30d\\nClear all sessions on password change"]
  end

  subgraph OAUTH["OAUTH 2.0 / SSO FLOW"]
    OAuthServer["Authorization Server\\nIssue authorization codes + access tokens\\nScopes: read:profile · write:posts · admin\\nPKCE: code_challenge for public clients\\nConsent screen + scope approval"]
    OIDCProvider["OIDC Provider (SSO)\\nid_token: signed JWT with user claims\\nUserInfo endpoint: GET /userinfo\\nSAML 2.0 bridge for enterprise SSO\\nSingle logout: invalidate all app sessions"]
  end

  subgraph SECURITY75["SECURITY MEASURES"]
    BruteForce["Brute Force Protection\\nRedis: failed_login:{user_id} = count TTL 15min\\nBlock after 5 failures · exponential backoff\\nCAPTCHA after 3 failures"]
    TokenRotation["Refresh Token Rotation\\nIssue new refresh token on every use\\nInvalidate old token (rotation chain)\\nDetect: old token reuse → revoke all (breach indicator)"]
  end
`,

"76_Stock_Exchange_Matching_Engine": `flowchart TD
  subgraph ORDERENTRY["ORDER ENTRY LAYER"]
    FIXGateway["FIX Gateway\\nBroker/Algo trading\\nFIX 4.2/5.0 protocol\\nLow-latency co-location"]
    RESTGateway["REST/WS Gateway\\nRetail app orders\\nRate limited: 100 orders/sec per user"]
    OrderRouter["Order Router\\nNormalize to internal format\\nValidate format + auth\\nRoute to correct symbol partition"]
    PreTradeRisk["Pre-Trade Risk Engine\\nFat-finger check: qty > 100K or price > 2x last → reject\\nPosition limits: net exposure < limit per firm\\nOrder rate throttle: < 5K orders/sec per firm\\nSelf-trade prevention: buy+sell same firm → block\\nKill switch: per-firm emergency stop"]
    FIXGateway & RESTGateway --> OrderRouter --> PreTradeRisk
  end

  subgraph MATCHING["MATCHING ENGINE (Single-Threaded per Symbol)"]
    MatchEngine["Matching Engine\\nOrder Book per symbol (in-memory, lock-free):\\nBid side: max-heap (highest price first)\\nAsk side: min-heap (lowest price first)\\nPrice-time priority: FIFO within same price level\\nOrder types: Market · Limit · Stop · IOC · GTC · FOK\\nMatching: bid >= ask → execute trade\\nPartial fills: remaining qty stays in book\\nSingle thread per symbol → no locks → deterministic"]
    OrderBook["Order Book (In-Memory)\\nRed-Black Tree sorted by price\\nLinked list per price level (FIFO)\\n< 1 microsecond matching latency\\nTick-by-tick replay from WAL for recovery"]
    MatchEngine --> OrderBook
  end

  PreTradeRisk --> MatchEngine

  subgraph OUTPUTS["OUTPUTS"]
    TradeExec["Trade Executions\\nBroadcast fills to both parties\\nFIX ExecutionReport back to brokers"]
    MktData["Market Data Feed\\nLevel 1: best bid/ask + last price\\nLevel 2: full order book depth\\nPublish via Kafka + multicast UDP"]
    Clearing["Clearing + Settlement\\nT+2 settlement via DTCC\\nNet positions per firm\\nCash + securities settlement"]
    Audit76["Audit Log (Append-Only)\\nAll orders + modifications + cancels\\nRegulatory: FINRA/SEC requirements\\nImmutable: Cassandra / S3 archive"]
  end

  MatchEngine --> TradeExec & MktData & Audit76
  TradeExec --> Clearing
`,

"77_Banking_Ledger_System": `flowchart TD
  Client77["Client"] --> GW77["API Gateway"] --> LedgerSvc77["Ledger Service (Stateless)"]

  subgraph SERVICES77["CORE SERVICES"]
    PostingEngine["Transaction Posting Engine\\n- Validate: debits = credits (sum = 0)\\n- Check idempotency key (UNIQUE txn_id)\\n- Execute in ACID transaction\\n- Debit source account · Credit destination\\n- Update running balance\\n- Generate audit entry"]
    BalanceSvc77["Balance Service\\nReal-time balance from Redis cache\\nFall through to PostgreSQL on miss\\nRunning balance: updated atomically on each post\\nHistorical balance: sum ledger entries (slower but exact)"]
    StatementSvc["Statement Service\\nDate-range query of ledger entries\\nPDF/CSV generation (async via background job)\\nUpload to S3 · Email download link to user"]
  end

  LedgerSvc77 --> PostingEngine & BalanceSvc77 & StatementSvc

  subgraph STORAGE77["STORAGE"]
    PG77["PostgreSQL (Primary ACID)\\nledger_entries: partitioned by month\\n  (txn_id, account_id, amount, type, ref_id, ts)\\naccount_balances: running_balance (updated atomically)\\ntransactions: idempotency_key UNIQUE\\naccounts: checking · savings · loan · revenue · expense"]
    PGReplica["PostgreSQL (Sync Replica)\\nStandby for failover\\nRead-only queries (statements, history)\\nZero data loss: synchronous replication"]
    Redis77["Redis\\nbalance_cache:{account_id} = {balance, updated_at} TTL 60s\\nidempotency_keys:{txn_id} = result TTL 24h"]
  end

  PostingEngine --> PG77
  BalanceSvc77 --> Redis77 & PGReplica
  PG77 -->|sync replication| PGReplica

  Kafka77["Kafka\\ntransaction-events: every posted transaction"]
  PostingEngine --> Kafka77

  subgraph CONSUMERS77["DOWNSTREAM"]
    RegReporting["Regulatory Reporting\\nFed wire · ACH · SWIFT reconciliation\\nDaily balance reports to regulators\\nSuspicious activity monitoring"]
    Analytics77["Analytics (ClickHouse)\\nTransaction volume · revenue · dormant accounts"]
    Fraud77["Fraud / AML Service\\nUnusual patterns · large cash transactions\\nSAR (Suspicious Activity Report) generation"]
    Notification77["Notification Service\\nTransaction alerts: push + SMS\\nLow balance · large debit warnings"]
  end

  Kafka77 --> RegReporting & Analytics77 & Fraud77 & Notification77
`,

"78_Multi_Currency_Payment": `flowchart TD
  Buyer78["Buyer (EUR)"] --> GW78["API Gateway"] --> PaySvc78["Payment Service"]

  subgraph SERVICES78["CORE SERVICES"]
    FXSvc["FX Service (Quote, Lock, Convert)\\n1. Quote: GET live rate EUR→USD\\n   from Reuters/Bloomberg FX feed\\n2. Lock: reserve rate for 60s window\\n   SET fx_lock:{txn_id} {rate} EX 60\\n3. Convert: apply locked rate + spread margin\\n   Spread: 0.5-2% depending on currency pair"]
    LedgerSvc78["Ledger Service (Multi-Currency Double-Entry)\\nDebit buyer in EUR · Credit seller in USD\\nRecord FX conversion entry\\nBalance per currency per account\\nImmutable entries: no updates ever"]
    PayProcessor["Payment Processor\\nCharge buyer card in local currency (EUR)\\nVia PSP: Stripe/Adyen (supports multi-currency)\\nAuthorize → Capture flow\\nHandle 3DS2 for strong auth (EU PSD2)"]
    ComplianceSvc["Compliance Service\\nOFAC sanctions check (sync, < 50ms)\\nCapital controls: some countries restrict outbound\\nCountry restrictions: embargo list\\nReporting: large FX conversions to regulators"]
  end

  PaySvc78 --> FXSvc & LedgerSvc78 & PayProcessor & ComplianceSvc

  subgraph STORAGE78["STORAGE"]
    Redis78["Redis\\nLive FX rates cache: rate:{from}:{to} TTL 30s\\nFX locks: fx_lock:{txn_id} EX 60s\\nConversion cache: avoid refetching same pair\\nRate history: sliding window for volatility check"]
    PG78["PostgreSQL\\nLedger entries per currency\\nFX conversions table: locked_rate · actual_rate · spread\\nAccount balances per (account_id, currency)\\nfx_locks (persisted for audit)"]
    PSP78["PSP Gateway\\nStripe/Adyen: multi-currency native support\\nSettlement: PSP nets positions daily\\nPayout in seller's local currency"]
  end

  FXSvc --> Redis78
  LedgerSvc78 --> PG78
  PayProcessor --> PSP78

  Kafka78["Kafka (payment-events + fx-events)"]
  PaySvc78 --> Kafka78
  Kafka78 --> Settlement78["Settlement Service\\nT+1/T+2 net settlement per currency\\nReconcile: PSP settlement vs ledger\\nPayout to merchants in local currency"] & Analytics78["Analytics (ClickHouse)\\nFX volume per currency pair · Spread revenue\\nCurrency exposure risk"]
`,

"79_AB_Testing_Platform": `flowchart TD
  subgraph ASSIGNMENT["ASSIGNMENT PATH (< 5ms)"]
    SDK79["Experiment SDK (Embedded Library)\\nIn-process hash-based assignment\\nNo network call in hot path\\nDeterministic: same user → same variant always"]
    LocalCache79["Local Cache\\nExperiment configs refreshed every 60s\\nIn-memory map: experiment_id → {variants, traffic}"]
    Redis79["Redis (Experiment Configs + Layer Assignments)\\nexperiment:{id} = {variants, traffic_split, filters}\\nForce assignments for QA: force:{user_id}:{exp_id}\\nLookup: O(1) HGET"]
    PG79["PostgreSQL (Experiment Definitions)\\nexperiments: id · name · status · start/end date\\nvariants: id · name · traffic_pct · config_patch\\nlayers: mutual exclusion groups\\nlifecycle: draft → running → paused → concluded"]
    SDK79 --> LocalCache79 --> Redis79 --> PG79
  end

  subgraph ASSIGNMENT_LOGIC["ASSIGNMENT ALGORITHM"]
    HashAssign["Deterministic Hash Assignment\\nuser_bucket = hash(user_id + experiment_id) % 10000\\nVariant A: 0-4999 (50%)\\nVariant B: 5000-9999 (50%)\\nLayering: mutual exclusion across experiments\\n(user in layer 1 exp A cannot be in layer 1 exp B)"]
  end

  subgraph METRICS["METRICS COLLECTION + ANALYSIS"]
    EventLog["Event Logging\\nSDK logs: {user_id, experiment_id, variant, timestamp, event}\\nKafka: experiment-events topic"]
    MetricsCalc["Metrics Calculator (Spark Daily)\\nCompute per variant:\\n- Primary metric: conversion rate · revenue · P99 latency\\n- Guardrail metrics: error rate · crash rate\\nStatistical test: t-test or Mann-Whitney U\\nP-value + confidence interval calculation\\nMinimum detectable effect (MDE) power analysis"]
    Results["Results Dashboard\\nConversion rate per variant + 95% CI\\nLift vs control: +3.2% (p=0.002)\\nRecommendation: ship / abort / extend\\nSegment breakdown: by country · device · cohort"]
    Kafka79["Kafka (experiment-events)"]
    EventLog --> Kafka79 --> MetricsCalc --> Results
  end

  subgraph ADMIN["ADMIN + GOVERNANCE"]
    AdminUI79["Admin UI\\nCreate/edit experiments · Allocate traffic\\nForce assignments for QA\\nPause or ramp up experiments\\nApproval workflow for production changes"]
    FeatureFlags["Feature Flag System\\nGradual rollout: 1% → 5% → 25% → 100%\\nKill switch: instant disable without deploy\\nConfig: JSON patch applied per variant"]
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
    "70_Price_Comparison_Engine.md",
    "71_Coupon_Discount_Engine.md",
    "72_Surge_Pricing_System.md",
    "73_Digital_Wallet_System.md",
    "74_Fraud_Detection_System.md",
    "75_Auth_System_OAuth_SSO.md",
    "76_Stock_Exchange_Matching_Engine.md",
    "77_Banking_Ledger_System.md",
    "78_Multi_Currency_Payment.md",
    "79_AB_Testing_Platform.md",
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

  console.log("\n✅ Batch 71–80 done!");
}

main();
