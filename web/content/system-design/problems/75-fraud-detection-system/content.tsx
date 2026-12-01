import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Transactions scored / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "50K" },
  { metric: "ML features per transaction", calculation: "Given", value: "~200" },
  { metric: "Feature computation latency", calculation: "Given", value: "< 30 ms" },
  { metric: "Model inference latency", calculation: "Given", value: "< 20 ms" },
  { metric: "Rule evaluation latency", calculation: "Given", value: "< 10 ms" },
  { metric: "Total fraud decision latency", calculation: "Given", value: "< 100 ms" },
  { metric: "Fraud rate", calculation: "Given", value: "~0.5% of transactions" },
  { metric: "Manual review queue", calculation: "Given", value: "~50K cases/day" },
];

const faultToleranceRows = [
  { concern: "Fraud service down", solution: "Fail-open for low-value txns (allow with async review); fail-close for high-value (decline)" },
  { concern: "Feature store lag", solution: "Use stale features with reduced confidence; increase review threshold" },
  { concern: "ML model error", solution: "Rule engine as safety net; circuit breaker on model; fallback to rules-only" },
  { concern: "False positive spike", solution: "Monitor auto-block rate; alert if > 2x normal; auto-switch to review mode" },
  { concern: "Feedback loop delay", solution: "Weekly model retrain; interim: update rules for new patterns within hours" },
];

const commonApiErrors = buildApiErrors([], []);

const kafkaEventDesign = `Topic: fraud-scoring-events
  Partitions: 128
  Partition key: transaction_id
  Retention: 90 days (model training + compliance)

Producer: Fraud Scoring Service after sync decision (ALLOW/REVIEW/BLOCK)
  Event: { txn_id, user_id, score, decision, features_hash, rule_hits[], model_version }

Consumer groups:
  1. case-management: REVIEW decisions to analyst dashboard queue
  2. feature-updater: Flink updates velocity and device history in Redis
  3. analytics: ClickHouse precision and recall per category
  4. feedback-pipeline: analyst decisions to labeled training data for weekly XGBoost retrain

Sync path: score + decide < 100ms (rules + XGBoost in-process)
Async path: case mgmt, feature updates, model training never block payment
DLQ: fraud-scoring-events-dlq`;

export const content: ProblemContent = {
  slug: "75-fraud-detection-system",
  quickCard: {
    kind: "hld",
    archetype: "A latency-budgeted decision on the payment path. Fast rules and an ML ensemble score live features, while graph and retraining work stays offline.",
    decisions: [
      { choice: "Rules first, ML second", why: "Rules are deterministic and deploy in hours for known patterns, while ML catches novel fraud. Either layer covers the other." },
      { choice: "Flink-updated velocity counters in Redis", why: "Real-time features read in under 5 ms, and historical aggregates are precomputed nightly so the 30 ms feature budget holds." },
      { choice: "Ensemble of XGBoost, autoencoder and graph risk", why: "Weights of 0.5, 0.3 and 0.2. The autoencoder trains on legitimate traffic only, so it flags patterns absent from labeled data." },
      { choice: "Graph rings detected offline with Louvain on Spark", why: "The sync path just does `HGET graph:risk:{user_id}` in under 1 ms, because live graph traversal would blow the budget." },
      { choice: "Hybrid fail-open and fail-close by amount", why: "Small trusted payments are allowed and large ones declined, since blocking everything costs more revenue than the fraud it stops." },
    ],
    numbers: [
      { label: "transactions scored per second", value: "50K" },
      { label: "total fraud decision latency", value: "< 100 ms" },
      { label: "features per transaction", value: "~200" },
      { label: "fraud recall target", value: "> 95%" },
    ],
    failures: [
      { what: "New ML model causes a false positive spike", fix: "Alert when auto-block rate passes 2x baseline, roll back to the previous model automatically and run rules-only meanwhile." },
      { what: "Feature store lags or Redis goes down", fix: "Add 0.15 to the score for stale velocity features or route to REVIEW, and drop to rules-only when fetches pass 30 ms." },
      { what: "Fraud ring runs undetected for 48 hours", fix: "Ship an emergency rule on the shared device or IP pattern, rerun the graph batch sooner and review the feature gap." },
    ],
    followUps: [
      "A new attack pattern appears tonight but retraining is weekly. What do you do?",
      "How does an analyst's false positive label reach the model?",
      "What breaks first at 10x traffic, and what do you change?",
    ],
  },
  category: "machine-learning",
  difficulty: "hard",
  companies: ["Stripe", "PayPal", "Coinbase", "Robinhood", "Block"],
  relatedConcepts: ["20-stream-processing-basics", "17-message-queues-fundamentals", "07-cap-theorem-and-consistency-models", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "75-fraud-detection-system",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Rules-first (< 10ms) then ML score (< 20ms) then graph enrichment async. Total budget < 100ms in payment path.",
      "arch50": "Feature store: Redis for real-time velocity, offline store for training. Ensemble: block / review / allow tiers.",
      "arch75": "False positive management, weekly retrain, graph ring detection, fail-open vs fail-close by txn value."
    },
    "preamble": {
      "prompt": "Design a fraud detection system that scores every payment transaction in under 100ms, combining rules and ML, with a human review queue for borderline cases.",
      "clarifyingQuestions": [
        {
          "question": "Fail-open or fail-close when fraud service is down?",
          "why": "Fail-open loses money; fail-close blocks revenue. Tier by txn amount: allow below $50 for accounts older than 90 days, decline above $500, and queue the band in between for async review."
        },
        {
          "question": "Precision vs recall trade-off?",
          "why": "95% fraud recall target with under 5% false positives, because blocking legitimate users costs more than small fraud losses."
        },
        {
          "question": "Real-time features vs batch features?",
          "why": "200 features per txn; velocity and device fingerprint need < 30ms from Redis; historical aggregates can be stale."
        },
        {
          "question": "Graph-based ring detection in sync path?",
          "why": "Connected-component analysis is async; sync path uses precomputed graph features from nightly batch."
        }
      ],
      "inScope": [
        "Real-time feature computation",
        "Rule engine + ML ensemble",
        "Graph-based fraud ring detection",
        "Case management and analyst feedback",
        "Model retraining pipeline"
      ],
      "outOfScope": [
        "Payment gateway design",
        "SAR regulatory filing workflow",
        "GNN training infrastructure"
      ],
      "assumptions": [
        "50K transactions scored/sec",
        "< 100ms total decision latency (30ms features + 20ms ML + 10ms rules)",
        "~0.5% fraud rate; ~50K manual review cases/day"
      ]
    },
    "probes": [
      {
        "question": "How would you design real-time feature computation?",
        "answer": "On each txn, fetch ~200 features: Redis ZSET velocity (txns in last 5 min), device fingerprint match, amount vs user historical p95, merchant category risk score. Feature store serves precomputed aggregates (30-day spend, chargeback rate) from offline store with 24h staleness flag. Budget 30ms via parallel fetch with timeout, where missing features reduce ML confidence and route to review. At 50K/sec, shard Redis by user_id.",
        "level": "senior"
      },
      {
        "question": "How would you design the rule engine + ML ensemble?",
        "answer": "Tier 1 rules (< 10ms): hard blocks on velocity, geo-impossibility, known bad BIN. Tier 2 ML (< 20ms): gradient boosted model outputs a score between 0.0 and 1.0. Thresholds: greater than 0.9 triggers auto-block, 0.5 to 0.9 routes to the review queue, and under 0.5 allows the transaction. Rules override ML on known patterns (new attack signature deployed in hours vs weekly retrain). Circuit breaker: if ML inference errors, rules-only mode.",
        "level": "senior"
      },
      {
        "question": "How would you design graph-based fraud rings?",
        "answer": "Nightly batch builds graph: edges between users sharing device_id, card fingerprint, shipping address, IP /24. Connected components with > 5 nodes and high chargeback rate flagged as rings. Precompute ring_score feature for sync path. Real-time: a new txn linking two known-fraud nodes triggers an instant block. Alternative (sync graph traversal) exceeds 100ms at 50K QPS.",
        "level": "senior"
      },
      {
        "question": "How would you design false positive management?",
        "answer": "Monitor auto-block rate and alert if it exceeds 2x the 7-day baseline. Analyst 'false positive' label feeds back as negative training example within weekly retrain. Whitelist trusted merchants and recurring subscriptions. User-facing: instant unblock flow with step-up verification. Target < 5% false positive rate; each false block ≈ lost customer LTV.",
        "level": "staff"
      },
      {
        "question": "How would you design the model retraining pipeline?",
        "answer": "Weekly batch: export labeled txns (fraud confirmed + analyst decisions) from data warehouse. Train GBDT with point-in-time correct features from offline store. Offline eval: precision/recall at thresholds. Shadow mode 3 days comparing scores. Canary 1% traffic. Auto-rollback if auto-block rate spikes. Interim: ops deploy new rules within hours for emerging patterns.",
        "level": "staff"
      },
      {
        "question": "What is the first thing that breaks as traffic grows 10x?",
        "answer": "Feature store Redis hot keys on popular merchants (every txn fetches merchant features). ML inference GPU pool saturation. Fix: replicate merchant features locally, batch inference (score 32 txns per GPU call), scale horizontally with model replicas behind load balancer.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Rules only",
        "description": "Configurable velocity and amount rules in Redis. Manual review queue in PostgreSQL. No ML.",
        "components": [
          "Rule engine",
          "Redis velocity ZSETs",
          "Analyst review UI",
          "Block/allow API"
        ],
        "trigger": "Novel fraud patterns bypass static rules weekly"
      },
      {
        "phase": "Phase 2: ML ensemble and feature store",
        "description": "GBDT model with 200 features. Online Redis + offline Parquet feature store. 50K scores/sec.",
        "components": [
          "Feature pipeline (Flink)",
          "Model serving (GPU)",
          "Weekly retrain pipeline",
          "Shadow deploy"
        ],
        "trigger": "False positive rate exceeds 5% or graph rings undetected"
      },
      {
        "phase": "Phase 3: Graph intelligence and adaptive thresholds",
        "description": "Nightly graph batch for ring detection. Per-merchant dynamic thresholds. Analyst feedback loop < 7 days to model.",
        "components": [
          "Graph batch (Neo4j/Spark)",
          "Dynamic thresholds",
          "Multi-channel scoring (login, promo)",
          "Fail-open/fail-close policy engine"
        ],
        "trigger": "Coordinated ring attack causes > $1M loss in 24h"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Fraud decision p99",
          "target": "< 100ms",
          "rationale": "In payment critical path; 50K txns/sec"
        },
        {
          "metric": "Fraud recall",
          "target": "> 95%",
          "rationale": "~0.5% fraud rate; missed fraud is direct loss"
        },
        {
          "metric": "False positive rate",
          "target": "< 5%",
          "rationale": "Blocked legit users churn; balance against recall"
        },
        {
          "metric": "Review queue SLA",
          "target": "< 4 hours for medium-risk",
          "rationale": "50K cases/day; backlog blocks legitimate high-value txns"
        }
      ],
      "incidents": [
        {
          "scenario": "ML model causes false positive spike",
          "detection": "Auto-block rate > 2x baseline within 1 hour of deploy",
          "mitigation": "Automatic rollback to previous model; switch to rules-only; analyst war room for unblock queue"
        },
        {
          "scenario": "Feature store Redis down",
          "detection": "Feature fetch timeout > 30ms; elevated review queue volume",
          "mitigation": "Degrade to rules-only with reduced confidence; increase review threshold; fail-open below $50 for accounts older than 90 days"
        },
        {
          "scenario": "New fraud ring undetected for 48h",
          "detection": "Chargeback rate spike on merchant cluster",
          "mitigation": "Emergency rule block on shared device/IP pattern; accelerate graph recompute; post-mortem on feature gap"
        }
      ],
      "costDrivers": [
        "GPU inference fleet at 50K scores/sec",
        "Feature store Redis memory (velocity ZSETs per active user)",
        "Analyst headcount for 50K review cases/day",
        "Offline training compute (weekly full retrain)"
      ],
      "multiRegion": "Score locally in payment region for latency. Feature store replicated per region; graph batch centralized with daily export. Model versions are pinned globally and deployed via canary per region."
    }
  },
  title: "Design a Fraud Detection System",
  order: 75,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer which fraud channels are in scope: payments only, or also account creation, login, and promo abuse. Confirm whether ML scoring or rule-based velocity checks are expected for this round.</p>
          <ul>
            <li><strong>Real-time scoring</strong>: Score every transaction/event for fraud risk in &lt; 100 ms</li>
            <li><strong>Rule engine</strong>: Configurable rules (velocity checks, amount limits, geo-anomalies)</li>
            <li><strong>ML models</strong>: Machine learning models for pattern detection (supervised + unsupervised)</li>
            <li><strong>Case management</strong>: Queue suspicious events for human analyst review</li>
            <li><strong>Block/allow decisions</strong>: Auto-block high-risk, auto-allow low-risk, manual review for medium</li>
            <li><strong>Feature store</strong>: Real-time and historical features (user behavior, device fingerprint, transaction patterns)</li>
            <li><strong>Feedback loop</strong>: Analyst decisions feed back into ML model training</li>
            <li><strong>Multi-channel</strong>: Detect fraud across payments, account creation, login, promo abuse</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will care most about the recall vs precision tradeoff on the payment critical path. Call out the 100 ms budget and what happens when the fraud service is down, where choosing fail-open or fail-closed is a key product decision.</p>
          <ul>
            <li><strong>Low Latency</strong>: Fraud decision in &lt; 100 ms (in transaction critical path)</li>
            <li><strong>High Recall</strong>: Catch &gt; 95% of fraud (false negatives are costly)</li>
            <li><strong>Acceptable Precision</strong>: False positive rate &lt; 5% (blocking legitimate users is costly too)</li>
            <li><strong>Scale</strong>: 50K+ transactions/sec scoring</li>
            <li><strong>Availability</strong>: 99.99%: fraud system down means either blocking all or allowing all</li>
            <li><strong>Adaptability</strong>: New fraud patterns detected and rules deployed within hours</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>Run this math before you size the feature store. Transactions per second and features per score tell you Redis and ClickHouse pressure; analyst queue depth drives case-management staffing.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: draw sync scoring (&lt;50ms on auth path) separately from nightly batch graph analysis, because mule rings need both lanes.</p>
          </div>

          <p>
            Walk your interviewer through the synchronous scoring path first. Fraud scoring sits on the payment authorization path: every transaction gets 200 features assembled from Redis (real-time velocity) and ClickHouse (historical behavior) before an ensemble model returns approve, review, or decline in under 50ms. Batch graph analysis runs nightly to catch mule rings the real-time tier cannot see; I draw these as two separate lanes. This fraud pipeline protects balance transactions like those designed in <Link prefetch={false} href="/system-design/problems/74-digital-wallet-system" className="content-internal-link">Digital Wallet System</Link> and platform ratings in <Link prefetch={false} href="/system-design/problems/70-review-rating-system" className="content-internal-link">Review and Rating System</Link>, utilizing real-time event aggregation from <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing Basics</Link>.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Feature Computation: Real-Time and Historical</h3>
            <p>Starting with feature computation, approximately 200 features must assemble in under 30 ms before any model executes.</p>
            <p>Split real-time velocity features (Redis) from historical behavior (ClickHouse cache), because interviewers will ask where each lives and why.</p>
            <p>200 features per transaction, computed in &lt; 30 ms:</p>
            <ul>
              <li><strong>Real-time features</strong> (Redis, &lt; 5 ms): transaction_count_last_1h, transaction_amount_last_24h, unique_merchants_last_7d, device_fingerprint_seen_before, ip_address_country</li>
              <li><strong>Historical features</strong> (pre-computed in ClickHouse and cached in Redis): avg_transaction_amount_30d, typical_transaction_hour, account_age_days</li>
              <li><strong>Derived features</strong> (computed at scoring time): amount_deviation, geo_velocity (distance_from_last_txn / time_since_last_txn), is_new_device, is_new_merchant</li>
            </ul>
            <p><strong>Feature store architecture</strong>: Flink consumes transaction events and updates real-time features in Redis. Spark (nightly) computes historical features. At scoring time, the Feature Service reads from Redis and constructs a 200-dim feature vector.</p>
          </section>

          <section>
            <h3>ML Model Architecture: Ensemble</h3>
            <CodeBlock language="text" code={`1. XGBoost (primary, supervised):
   Trained on labeled data with all 200 features
   Output: P(fraud) 0.0-1.0, fast inference (< 5 ms)

2. Autoencoder (anomaly detection, unsupervised):
   Trained on legitimate transactions only
   High reconstruction error = anomaly = potential fraud
   Catches NEW fraud patterns not in labeled training data

3. Graph Neural Network (network analysis):
   Detect fraud rings: cluster of accounts sharing devices/IPs
   Run offline, flag suspicious clusters for enhanced scrutiny

Scoring:
  final_score = 0.5 * xgboost_score + 0.3 * autoencoder_anomaly + 0.2 * graph_risk
  score < 0.3: ALLOW,  score 0.3-0.7: REVIEW,  score > 0.7: BLOCK`} />
          </section>

          <section>
            <h3>Rule Engine: Fast, Configurable</h3>
            <CodeBlock language="json" code={`{
  "rule_id": "R001", "name": "high_amount_new_account",
  "condition": "transaction.amount > 500 AND user.account_age_days < 7",
  "action": "review", "priority": 10
},
{
  "rule_id": "R002", "name": "impossible_travel",
  "condition": "geo_velocity_kmh > 1000",
  "action": "block", "priority": 1
},
{
  "rule_id": "R003", "name": "velocity_breach",
  "condition": "transaction_count_last_1h > 20",
  "action": "block", "priority": 2
}`} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Score Transaction API</h3>
            <p>Synchronous scoring endpoint evaluated by payment authorization services within the 100 ms latency budget.</p>
            <CodeBlock language="http" code={`POST /api/v1/fraud/score
{
  "event_type": "payment",
  "transaction_id": "txn-uuid",
  "user_id": "user-uuid",
  "amount": 599.99,
  "merchant_id": "m-uuid",
  "device_fingerprint": "fp-abc",
  "ip_address": "203.0.113.42",
  "timestamp": "2026-03-14T11:00:00Z"
}
Response: 200 OK (< 100 ms)
{
  "decision": "allow",
  "score": 0.15,
  "risk_factors": ["new_device"],
  "rule_triggers": []
}`} />
          </section>

          <section>
            <h3>Analyst Feedback API</h3>
            <p>Endpoint used by fraud investigation teams to confirm fraudulent behavior or mark false positives for retraining.</p>
            <CodeBlock language="http" code={`POST /api/v1/fraud/feedback
{ "case_id": "case-uuid", "decision": "fraud_confirmed", "analyst_id": "..." }`} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>Redis: Real-Time Features</h3>
            <CodeBlock language="text" code={`txn_count_1h:{user_id}          -> INT, TTL 3600
txn_amount_24h:{user_id}        -> Sorted Set, TTL 86400
device_history:{user_id}        -> SET of fingerprints
last_location:{user_id}         -> Hash { lat, lng, timestamp }
ip_reputation:{ip}              -> FLOAT (risk score)`} />
          </section>

          <section>
            <h3>PostgreSQL: Rules and Cases</h3>
            <CodeBlock language="sql" code={`CREATE TABLE fraud_rules (
    rule_id VARCHAR(20) PRIMARY KEY, name VARCHAR(100),
    condition TEXT NOT NULL, action ENUM('allow','review','block'),
    priority INT, active BOOLEAN DEFAULT TRUE
);

CREATE TABLE fraud_cases (
    case_id UUID PRIMARY KEY, transaction_id UUID,
    user_id UUID, score DECIMAL(4,3),
    decision ENUM('pending','fraud_confirmed','legitimate','escalated'),
    auto_decision VARCHAR(10), analyst_id UUID,
    created_at TIMESTAMPTZ DEFAULT NOW()
);`} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Concern", "Solution"]} rows={faultToleranceRows} />

          <section>
            <h3>Fail-Open vs Fail-Close</h3>
            <CodeBlock language="text" code={`Hybrid (recommended):
  if transaction.amount < 50 AND user.account_age > 90 days:
    allow (low risk, fail-open)
  elif transaction.amount > 500:
    decline (high risk, fail-close)
  else:
    allow + queue for async review (medium risk)`} />
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Latency budget: scoring must complete in &lt;50 ms (5 min)</li>
                  <li>Tiered pipeline: rules first, ML second (6 min)</li>
                  <li>Flink-updated velocity counters in Redis feature store (5 min)</li>
                  <li>Hybrid fail-open/fail-close by transaction amount (5 min)</li>
                  <li>Offline GNN batch pipeline for fraud rings (4 min)</li>
                </ul>
              </li>
              <li>Frame as a latency-budget problem: scoring must complete in &lt;50 ms, prioritizing rules first (deterministic, explainable) and ML second (novel patterns).</li>
              <li>Walk through the tiered pipeline: the rule engine blocks known patterns instantly, then a feature store lookup feeds the ML model score, which produces the decision (allow/review/decline).</li>
              <li>Explain feature freshness: Flink-updated velocity counters in Redis with staleness detection that biases toward REVIEW when features lag.</li>
              <li>Cover hybrid fail-open/fail-close: auto-allow low-amount trusted users, auto-decline high-amount when scorer is down, queue medium for async review.</li>
              <li>Mention offline GNN batch pipeline for fraud rings, where nightly community detection writes cluster risk scores back to Redis for O(1) lookup at scoring time.</li>
              <li>Discuss champion/challenger model deployment with shadow scoring logged to ClickHouse before promoting a new model version.</li>
              <li>Common pitfall: pure fail-close when the ML service hiccups, because blocking every transaction costs more revenue than the fraud it prevents.</li>
            </ul>
          </section>
          <section>
            <h3>Why Both Rules AND ML</h3>
            <CodeBlock language="text" code={`Rules: deterministic, explainable, instant deployment for known patterns.
  "Block all transactions from sanctioned countries" -> rule, not ML.

ML: catches novel patterns, handles complex feature interactions.
  "User's spending pattern changed subtly over 3 weeks" -> ML, not rules.

Together: Rules catch known fraud immediately. ML catches new fraud patterns.
  Defense in depth: if ML misses it, rules may catch it (and vice versa).`} />
          </section>

          <section>
            <h3>Feature Freshness & Staleness Handling</h3>
            <CodeBlock language="text" code={`Detection: Every feature hash includes _updated_at timestamp
  At scoring time: feature_age = now() - features._updated_at
  
Strategy 1: Conservative bias
  If velocity features are stale → add 0.15 to fraud score
  Rationale: "I can't see recent activity → assume higher risk"
  
Strategy 2: Default substitution
  Replace stale feature with population median
  
Strategy 3: Feature importance gating
  If top-5 most important features are stale → route to REVIEW (skip ML)`} />
          </section>

          <section>
            <h3>Weekly vs Daily Model Retraining</h3>
            <CodeBlock language="text" code={`Hybrid approach (recommended):
  Base model: retrained weekly (stable foundation)
  Rule engine: updated within HOURS for known new patterns
  → Analyst spots new pattern → creates rule → deployed in 30 min
  → Rule catches new fraud immediately while model takes a week to learn`} />
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Model Version Management During Canary Deploys</h3>
            <p>Fraud systems balance false positives against false negatives, weighing auto-decline precision against manual review queue capacity.</p>
            <CodeBlock language="text" code={`Two models always loaded in memory:
  Champion: current production model (v12)
  Challenger: candidate model (v13)

Dual scoring: every transaction scored by BOTH models
  Only champion's decision is enforced
  Both scores logged to ClickHouse for offline comparison

Canary deployment stages:
  Week 1: Shadow mode (100% champion enforced, challenger logged only)
  Week 2: 5% canary (challenger enforced on 5% traffic)
  Week 3: 50% split
  Week 4: 100% promotion

Rollback: Config flag in Redis, flip from "v13" to "v12" → 1 second`} />
          </section>

          <section>
            <h3>Graph Neural Network (GNN): Production Architecture</h3>
            <CodeBlock language="text" code={`GNN runs as OFFLINE batch pipeline (not in real-time scoring path):

Nightly pipeline (Spark):
  1. Build transaction graph: 500M nodes, 2B edges
  2. Community detection (Louvain algorithm): detect fraud rings
  3. Score clusters: if cluster_fraud_rate > 10% → all members HIGH risk
  4. Write to Redis: HSET graph:risk:{user_id} score 0.85

At scoring time: graph_risk = HGET graph:risk:{user_id} → <1ms lookup
  Cost: ~4 hours nightly compute (Spark cluster)
  Value: catches fraud rings that individual-transaction models miss`} />
          </section>

          <section>
            <h3>Fail-Open vs Fail-Close: Threshold-Based Decision</h3>
            <CodeBlock language="text" code={`Revenue impact analysis (5 min downtime):
  Average fraud service downtime: 5 min/month
  During 5 min downtime with threshold-based failover:
    ~1,500 transactions processed
    ~750 low-risk auto-allowed → 0 expected fraud
    ~250 high-risk auto-declined → $12,500 lost revenue
    ~500 medium-risk auto-allowed → ~$250 fraud loss
    
  Compare: fail-close (block all) → $75,000 lost revenue
  Compare: fail-open (allow all) → $3,750 fraud loss
  Threshold-based: best of both worlds`} />
          </section>
        </div>
      ),
    },
  ],
};
