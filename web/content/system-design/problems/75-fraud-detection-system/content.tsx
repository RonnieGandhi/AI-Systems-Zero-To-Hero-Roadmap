import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";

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



const commonApiErrors = buildApiErrorsForProblem("75-fraud-detection-system");
export const content: ProblemContent = {
  slug: "75-fraud-detection-system",
  title: "Design a Fraud Detection System",
  order: 75,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Fraud decision in &lt; 100 ms (in transaction critical path)</li>
          <li><strong>High Recall</strong>: Catch &gt; 95% of fraud (false negatives are costly)</li>
          <li><strong>Acceptable Precision</strong>: False positive rate &lt; 5% (blocking legitimate users is costly too)</li>
          <li><strong>Scale</strong>: 50K+ transactions/sec scoring</li>
          <li><strong>Availability</strong>: 99.99%: fraud system down means either blocking all or allowing all</li>
          <li><strong>Adaptability</strong>: New fraud patterns detected and rules deployed within hours</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Feature Computation: Real-Time + Historical</h3>
            <p>200 features per transaction, computed in &lt; 30 ms:</p>
            <ul>
              <li><strong>Real-time features</strong> (Redis, &lt; 5 ms): transaction_count_last_1h, transaction_amount_last_24h, unique_merchants_last_7d, device_fingerprint_seen_before, ip_address_country</li>
              <li><strong>Historical features</strong> (pre-computed, ClickHouse → Redis cache): avg_transaction_amount_30d, typical_transaction_hour, account_age_days</li>
              <li><strong>Derived features</strong> (computed at scoring time): amount_deviation, geo_velocity (distance_from_last_txn / time_since_last_txn), is_new_device, is_new_merchant</li>
            </ul>
            <p><strong>Feature store architecture</strong>: Flink consumes transaction events → updates real-time features in Redis. Spark (nightly) computes historical features. At scoring time: Feature Service reads from Redis → constructs 200-dim feature vector.</p>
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
            <h3>Score Transaction</h3>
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
            <h3>Analyst Feedback</h3>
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
            <h3>PostgreSQL: Rules & Cases</h3>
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
              <li>Frame as a latency-budget problem: scoring must complete in &lt;50 ms — rules first (deterministic, explainable), ML second (novel patterns).</li>
              <li>Walk through the tiered pipeline: rule engine blocks known patterns instantly → feature store lookup → ML model score → decision (allow/review/decline).</li>
              <li>Explain feature freshness: Flink-updated velocity counters in Redis with staleness detection that biases toward REVIEW when features lag.</li>
              <li>Cover hybrid fail-open/fail-close: auto-allow low-amount trusted users, auto-decline high-amount when scorer is down, queue medium for async review.</li>
              <li>Mention offline GNN batch pipeline for fraud rings — nightly community detection writes cluster risk scores back to Redis for O(1) lookup at scoring time.</li>
              <li>Discuss champion/challenger model deployment with shadow scoring logged to ClickHouse before promoting a new model version.</li>
              <li>Common pitfall: pure fail-close when the ML service hiccups — blocking every transaction costs more revenue than the fraud it prevents.</li>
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
