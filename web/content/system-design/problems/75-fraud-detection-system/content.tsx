import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, Formula, FormulaList, FlowList } from "@/content/components";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Transactions scored / sec (peak)", calculation: "Assumed 20K/s average x 2.5 peak factor (a planning assumption, not a measurement)", value: "50K" },
  { metric: "Transactions / day", calculation: "20K/s x 86,400", value: "~1.73B" },
  { metric: "Fraud rate", calculation: "Given, 0.5% x 1.73B", value: "~8.6M fraud transactions/day" },
  { metric: "ML features per transaction", calculation: "Given, read from about 6 Redis keys (user, velocity, device, merchant, IP, graph risk) in one parallel round trip", value: "~200" },
  { metric: "Redis operations / sec", calculation: "50K x 6 reads, plus 50K inline velocity writes", value: "~350K" },
  { metric: "Latency budget", calculation: "Features 30 ms + rules 10 ms + ML 20 ms = 60 ms in sequence, plus 40 ms for network, serialization and tail", value: "< 100 ms p99" },
  { metric: "Scoring compute", calculation: "50K/s x (5 ms XGBoost + 10 ms autoencoder) = 750 core-seconds per second, on CPU in-process", value: "~750 busy cores" },
  { metric: "Redis memory", calculation: "Velocity: 1.73B entries x ~100 bytes (a ZSET entry with a UUID member costs about twice its raw ~50 bytes) = ~173 GB. User features: 200M users x ~0.5 KB = ~100 GB", value: "~270 GB before replicas" },
  { metric: "Manual review queue", calculation: "Given, which is 0.003% of transactions and about 0.6 cases/s", value: "~50K cases/day" },
  { metric: "Analyst headcount", calculation: "50K cases/day ÷ an assumed 100 cases per analyst per day", value: "~500 analysts" },
  { metric: "Scoring events stored", calculation: "1.73B/day x ~300 bytes = ~520 GB/day. Kafka keeps 7 days (~3.6 TB), ClickHouse keeps 90 (~47 TB), both before replication and compression", value: "~3.6 TB Kafka, ~47 TB ClickHouse" },
];

const faultToleranceRows = [
  { concern: "Fraud service unreachable or over 100 ms", solution: "The payment caller applies the hybrid policy itself: allow below $50 for accounts older than 90 days, decline above $500, and queue the band in between for async review" },
  { concern: "Feature pipeline lag", solution: "Detected from a pipeline watermark key. Add 0.15 to the score when velocity features are stale, and route to review when the top 5 features are stale" },
  { concern: "ML model error or slow", solution: "A circuit breaker opens on the model, and the rule engine runs alone (rules-only mode) while the breaker is open" },
  { concern: "False positive spike", solution: "Alert when the auto-block rate passes 2x the 7-day baseline, roll back to the previous model and run rules-only meanwhile" },
  { concern: "New attack before the next retrain", solution: "Ops deploy a rule within hours, and the weekly retrain learns it later" },
  { concern: "Redis hot key on a popular merchant", solution: "Cache merchant features in the scoring process for about 60 seconds, so those reads never reach Redis" },
];

const kafkaEventDesign = `Topic: fraud-scoring-events
  Partitions: 128
  Partition key: transaction_id (even spread, Flink re-keys by user_id for per-user state)
  Retention: 7 days (a sink consumer lands 90 days in ClickHouse and Parquet for training and compliance)

Producer: Fraud Scoring Service after the sync decision (ALLOW/REVIEW/BLOCK)
  Event: { txn_id, user_id, score, decision, features_hash, rule_hits[], model_version }

Consumer groups:
  1. case-management: REVIEW decisions to the analyst dashboard queue
  2. feature-updater: Flink updates device history, merchant stats and last location in Redis
  3. analytics: ClickHouse precision and recall per category
  4. feedback-pipeline: analyst decisions to labeled training data for the weekly XGBoost retrain

Sync path: score and decide under 100ms (rules + XGBoost + autoencoder in-process)
Async path: case management, feature updates and model training never block the payment
DLQ: fraud-scoring-events-dlq`;

export const content: ProblemContent = {
  slug: "75-fraud-detection-system",
  quickCard: {
    kind: "hld",
    archetype: "A latency-budgeted decision on the payment path. Fast rules and an ML ensemble score live features, while graph and retraining work stays offline.",
    decisions: [
      { choice: "Rules first, ML second", why: "Rules deploy in hours for known patterns, while ML catches novel fraud." },
      { choice: "Inline Redis velocity counters", why: "A burst sees itself because the write shares the read call. Historical aggregates are precomputed nightly." },
      { choice: "Ensemble of XGBoost, autoencoder and graph risk", why: "Weights of 0.5, 0.3 and 0.2. The autoencoder trains on legitimate traffic only, so it flags patterns absent from labeled data." },
      { choice: "Graph rings detected offline with Louvain on Spark", why: "The sync path does `HGET graph:risk:{user_id}` in under 1 ms, since live traversal would blow the budget." },
      { choice: "Hybrid fail-open and fail-close by amount", why: "If the scorer is down, allow below $50 for accounts over 90 days old, decline above $500, queue the rest for async review." },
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
      { what: "Fraud ring runs undetected for 48 hours", fix: "Ship an emergency rule on the shared device or IP pattern and rerun the graph batch sooner." },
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
    slug: "75-fraud-detection-system",
    targetLevel: "staff",
    sheetGuidance: {
      arch25: "Frame it as a 100 ms latency budget on the payment path. Features in 30 ms, rules in 10 ms and the ML ensemble in 20 ms, with rules first, an allow, review or block decision, and a hybrid fail-open policy by amount.",
      arch50: "Add the feature store and the numbers. About 6 Redis reads per transaction at 50K scores per second, velocity ZSETs written inline, nightly Spark aggregates, an ensemble of 0.5 XGBoost, 0.3 autoencoder and 0.2 graph risk, and thresholds sized to a 50K per day review queue.",
      arch75: "Go to staff depth with the stale-feature handling, label delay and censored labels in the weekly retrain, shadow then canary rollout with auto-rollback, hub-aware ring detection, emergency rules, and what breaks first at 10x.",
    },
    preamble: {
      prompt:
        "Design a fraud detection system that scores every payment transaction in under 100 ms, combining rules and ML. It handles about 50K transactions per second at peak, sends borderline cases to a human review queue of about 50K cases per day, and must keep working when parts of it fail.",
      clarifyingQuestions: [
        {
          question: "What happens to a payment when the fraud service is down or too slow?",
          why: "Failing open loses money and failing closed blocks revenue, so the answer is tiered by amount. Allow below $50 for accounts older than 90 days, decline above $500, and queue the band in between for async review. The payment caller applies this policy, because the fraud service cannot.",
        },
        {
          question: "How do we weigh recall against false positives?",
          why: "The target is above 95% recall with under 5% of blocks later overturned, which is about 0.025% of legitimate transactions. Blocking good customers costs lifetime value, so we accept some missed small fraud.",
        },
        {
          question: "Which features must be real time and which can be a day old?",
          why: "Velocity, device history and geo need fresh values, so they live in Redis and are read in under 5 ms. Aggregates like 30-day average spend can be a day old, so Spark computes them nightly and loads them into Redis. The 30 ms feature budget does not allow a warehouse query.",
        },
        {
          question: "Does graph analysis run on the payment path?",
          why: "No. Community detection over hundreds of millions of accounts takes hours, so it runs nightly in Spark. The payment path does one Redis HGET for the precomputed graph risk, which takes under 1 ms.",
        },
      ],
      inScope: [
        "Real-time feature computation with a Redis feature store",
        "A rule engine plus an ML ensemble that returns allow, review or block",
        "Fail-open and fail-close policy by amount and account age",
        "Offline graph-based fraud ring detection",
        "Case management and the analyst feedback loop",
        "The weekly retraining pipeline with shadow and canary rollout",
      ],
      outOfScope: [
        "Payment gateway design",
        "SAR regulatory filing workflow",
        "GNN training infrastructure",
        "Chargeback dispute handling with card networks",
      ],
      assumptions: [
        "50K transactions scored per second at peak, from about 20K per second on average and 1.73B per day",
        "A fraud rate of about 0.5% and about 50K manual review cases per day",
        "A 100 ms p99 budget with 30 ms for features, 10 ms for rules and 20 ms for models in sequence, leaving 40 ms for network and tail",
        "XGBoost and the autoencoder run on CPU inside the scoring process, which needs about 750 busy cores at peak",
      ],
    },
    probes: [
      {
        question: "Walk me through the 100 ms budget. How are about 200 features ready in 30 ms?",
        answer:
          "The 200 features come from about 6 Redis keys (user history, velocity, device, merchant, IP and graph risk), fetched in one pipelined parallel round trip, so Redis sees about 300K reads per second at 50K transactions per second. Real-time features read in under 5 ms. The nightly aggregates sit in a Redis hash and never touch the warehouse. The budget is features 30 ms, rules 10 ms and models 20 ms in sequence, which is 60 ms, and the other 40 ms covers network, serialization and the tail. Each fetch has a timeout, and a missing feature lowers confidence and pushes the decision toward review. Velocity counters are written inline in the same Redis call as the read, using ZADD then ZCOUNT, so a burst of 20 transactions in one second counts itself. If Flink wrote them after the decision, the burst would see stale counts and slip past a velocity rule.",
        level: "senior",
      },
      {
        question: "How do the rules and the ML models combine, and where are the thresholds?",
        answer:
          "Rules run first because they are deterministic and fast. A hard rule such as impossible travel (over 1000 km/h) or more than 20 transactions in an hour blocks immediately and skips the 20 ms model stage. Otherwise the final score is 0.5 x XGBoost + 0.3 x autoencoder + 0.2 x graph risk. A score under 0.3 allows, 0.3 to 0.7 goes to review, and over 0.7 blocks, and a rule that asks for review can only make the outcome stricter, never looser. The review band is not chosen for statistical reasons. It is sized so the queue lands near 50K cases per day, which is about 0.003% of transactions. Analysts can handle roughly 100 cases a day each, so that is about 500 people. A circuit breaker opens when model inference errors, and the system then runs rules-only. That is weaker but never stops scoring.",
        level: "senior",
      },
      {
        question: "How do you catch fraud rings without breaking the 100 ms budget?",
        answer:
          "A nightly Spark job builds a graph of about 500M nodes and 2B edges, with edges for shared device, card fingerprint, shipping address and IP. It runs Louvain community detection and flags a community when it has at least 5 accounts and a confirmed fraud rate above 10%. Only members of flagged communities are written to Redis as graph:risk:{user_id}, and a missing key means a risk of 0, so the write is a few million keys instead of 500M. Two guards matter. Shared IPs and similar hub nodes, such as a carrier NAT with thousands of accounts, are down-weighted or excluded, or else the whole graph collapses into one giant community. And a new transaction that links two known fraud nodes can block instantly, because that check is a Redis lookup. The job takes about 4 hours as a budget, so a new ring can run for up to a day, which is the cost of keeping live graph traversal off the payment path.",
        level: "senior",
      },
      {
        question: "The fraud service is down. What happens to the payment?",
        answer:
          "There are three degradation levels, and only the last one uses the amount policy. If features are stale, the score gets +0.15 or goes to review. If the ML model fails, the circuit breaker switches to rules-only. If the whole fraud service is unreachable or takes over 100 ms, the payment caller applies the hybrid policy itself, because the service that would decide is the one that is down. That policy allows a payment below $50 from an account older than 90 days, declines anything above $500, and queues everything in between, which includes new accounts under $50, for async review while the authorization goes ahead and capture is held. As an illustration with assumed numbers, take 1M transactions: 700K small trusted ones at $25 average, 280K in the middle band at $150, and 20K above $500 at $800, with assumed fraud rates of 0.05%, 1.5% and 2.5% in those bands. Failing closed declines all $75.5M of volume. Failing open lets through about $1.04M of fraud. The hybrid policy cuts exposure to about $0.64M while declining about $16M, or 21% of volume.",
        level: "senior",
      },
      {
        question: "How do you keep false positives under control?",
        answer:
          "We define the rate as the share of blocks later overturned by an analyst or by a customer step-up challenge, with a target under 5%. At 95% recall on about 8.6M fraud transactions a day, that is about 430K legitimate transactions blocked, or 0.025% of legitimate traffic. We alert when the auto-block rate exceeds 2x its 7-day baseline, and a new model that does this within an hour of deploy is rolled back automatically while the system runs rules-only. Trusted merchants and recurring subscriptions are allow-listed, and a blocked customer gets an instant step-up verification. The cost of the 2x alert is that a genuine fraud wave also doubles the block rate, so the on-call checks the fraud labels before dismissing it.",
        level: "senior",
      },
      {
        question: "What breaks first at 10x traffic?",
        answer:
          "Two things break together. Compute for models grows from about 750 busy cores to about 7,500, so we batch inference, for example 32 transactions per call, and move the autoencoder to GPU if CPU cost becomes the bill. And Redis grows to about 3.5M operations per second, where hot keys appear. Every transaction at a popular merchant reads the same merchant_risk key, so one shard sees thousands of reads per second. The fix is to cache merchant features inside the scoring process for about 60 seconds, since merchant risk changes slowly, and to shard everything else by user_id. Velocity entries also grow about 10x, from about 173 GB toward 1.7 TB, so the 24 hour history is capped per user.",
        level: "senior",
      },
      {
        question: "How do you train and ship a new model every week without hurting the live system?",
        answer:
          "The weekly job exports labeled transactions and trains XGBoost with point-in-time correct features from the offline store, so a feature is never computed with data from after the transaction. Labels are the hard part, because chargebacks can arrive weeks to months after the sale. The latest weeks are therefore only partly labeled, so the training window ends some days back and the recent weeks come from analyst decisions. Offline evaluation checks precision and recall at the production thresholds. The model then runs in shadow mode for 3 days, scored beside the champion and logged to ClickHouse without being enforced. Next comes a 1% canary, then 10%, 50% and 100% over the following days, so a model reaches full traffic in about a week. The rollout stops and reverts if the auto-block rate passes 2x baseline. Rollback is a config flag flip, and both models stay loaded in memory so it takes seconds. At most one challenger is in flight at a time.",
        level: "staff",
      },
      {
        question: "How do you detect stale features, and what does the scorer do about it?",
        answer:
          "A timestamp on each key cannot tell a lagging pipeline from a user who simply has not transacted lately, so staleness is measured at the pipeline. The Flink feature updater writes a watermark key every second, and the scorer treats features as stale when that key is more than 30 seconds old. The response is graded. Stale velocity features add 0.15 to the score, on the logic that missing recent activity should look riskier. If the top 5 most important features are stale, the transaction is routed to review and skips ML, because the model would be guessing. Replacing a stale value with the population median is the weakest option and is used only for minor features. The inline velocity write reduces the problem, because the most time-sensitive counters do not depend on Flink at all.",
        level: "staff",
      },
      {
        question: "A new attack pattern shows up tonight, and the model only retrains weekly. What do you do?",
        answer:
          "Rules are the fast lever. An analyst finds the shared signal, such as one device cluster or a BIN and merchant pattern, and writes a rule that deploys in about 30 minutes. Before it goes live, the rule is dry-run against the last hour of logged traffic to see its block rate, and it gets a hard cap on its own block rate and an expiry date so a bad rule cannot become permanent. In parallel, the graph job is rerun ahead of its schedule to flag the ring, and the transactions from the incident are labeled so the next weekly retrain learns the pattern. The cost is that every rule is hand-written technical debt, so rules that stop firing are retired.",
        level: "staff",
      },
      {
        question: "How does analyst feedback reach the model, and what is wrong with that data?",
        answer:
          "Analyst decisions land in the feedback pipeline as labeled training rows, with false positives as negative examples, and join with chargebacks as ground truth. The data is biased in two ways. Blocked transactions never complete, so they never produce a chargeback and we never learn whether they were fraud, which means the next model is trained mostly on what the old model allowed or reviewed. And analysts only see the review band, not the clear allows. The standard fix is a small exploration holdout, for example letting a tiny random share of low-value blocks through to observe their outcome, which costs a bounded amount of fraud per day and must be approved by risk owners. I would also track analyst agreement rates, because noisy labels cap the model quality.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Rules only",
        description:
          "Configurable velocity and amount rules evaluated against Redis counters, with a manual review queue in PostgreSQL. There is no ML yet, which proves the 100 ms path, the allow, review and block contract, and the analyst workflow.",
        components: ["Rule engine", "Redis velocity ZSETs", "Analyst review UI", "Block/allow API", "Caller-side fail-open policy"],
        trigger: "Novel fraud patterns bypass the static rules every week, or the analysts cannot keep up with the queue.",
      },
      {
        phase: "Phase 2: ML ensemble and feature store",
        description:
          "Add the XGBoost and autoencoder ensemble on about 200 features, with the Flink feature updater, nightly Spark aggregates in Redis and an offline Parquet store for point-in-time training. Add the weekly retrain, shadow mode and canary rollout.",
        components: ["Feature pipeline (Flink)", "In-process XGBoost and autoencoder", "Nightly Spark aggregates", "Weekly retrain pipeline", "Shadow and canary deploy"],
        trigger: "More than 5% of blocks are overturned, or fraud rings keep slipping through the per-transaction model.",
      },
      {
        phase: "Phase 3: Graph intelligence and adaptive thresholds",
        description:
          "Add the nightly Louvain ring detection with hub handling, per-merchant dynamic thresholds, a labeled exploration holdout, and scoring for other channels such as login and promo abuse.",
        components: ["Graph batch (Spark)", "Dynamic thresholds", "Exploration holdout", "Multi-channel scoring", "Fail-open and fail-close policy engine"],
        trigger: "A coordinated ring attack causes more than $1M in losses within 24 hours.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Fraud decision latency p99",
          target: "< 100 ms",
          rationale: "The decision is on the payment critical path at 50K transactions per second, and the 60 ms of sequential work leaves 40 ms for network and tail.",
        },
        {
          metric: "Fraud recall",
          target: "> 95%",
          rationale: "At a 0.5% fraud rate, missed fraud is direct loss. It is measured on a matured cohort, because chargeback labels arrive weeks later.",
        },
        {
          metric: "Blocks overturned",
          target: "< 5% of blocks",
          rationale: "This is about 0.025% of legitimate transactions, and each wrong block risks a lost customer.",
        },
        {
          metric: "Review queue SLA",
          target: "< 4 hours for medium-risk cases",
          rationale: "At 50K cases per day, a backlog holds up legitimate payments with captures on hold.",
        },
        {
          metric: "Feature pipeline watermark age",
          target: "< 30 s",
          rationale: "Beyond 30 s the scorer treats velocity features as stale and starts adding risk, which raises the review volume.",
        },
      ],
      incidents: [
        {
          scenario: "A new ML model causes a false positive spike",
          detection: "The auto-block rate exceeds 2x its baseline within 1 hour of a deploy or canary step.",
          mitigation: "Roll back to the previous model automatically, run rules-only meanwhile and open a war room to clear the unblock queue.",
        },
        {
          scenario: "Feature store Redis is down or slow",
          detection: "Feature fetches exceed 30 ms and review volume climbs.",
          mitigation: "Drop to rules-only on cached merchant data and add the stale-feature risk. If scoring exceeds 100 ms, the caller applies the hybrid policy, which allows below $50 for accounts older than 90 days, declines above $500 and queues the rest for async review.",
        },
        {
          scenario: "A fraud ring runs undetected for 48 hours",
          detection: "A chargeback rate spike on a merchant cluster.",
          mitigation: "Ship an emergency rule on the shared device or IP pattern, rerun the graph batch ahead of schedule, and write a post-mortem on the feature gap.",
        },
        {
          scenario: "The Flink feature updater stalls",
          detection: "The watermark key is more than 30 s old while consumer lag grows.",
          mitigation: "The scorer adds the stale-feature risk and routes to review when the top features are stale. Scale or restart Flink, and rely on the inline velocity writes meanwhile.",
        },
      ],
      costDrivers: [
        "About 750 busy CPU cores for in-process XGBoost and autoencoder inference at 50K scores per second.",
        "Redis memory of about 270 GB before replicas, for velocity ZSETs and per-user features.",
        "Analyst headcount of about 500 for 50K review cases per day.",
        "ClickHouse and Parquet storage of about 47 TB for 90 days of scoring events, plus Kafka retention of 7 days.",
        "Weekly retrain compute and the nightly Spark graph job.",
      ],
      multiRegion:
        "Score locally in the payment region so the 100 ms budget is not spent on cross-region hops. Each region has its own Redis feature store, loaded by the same nightly Spark output and fed by regional Flink jobs. The graph batch runs centrally and exports its flagged communities daily. Model versions are pinned globally and rolled out by canary region by region, and the fail-open policy runs in the caller within each region.",
    },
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
          <p>Start by asking your interviewer which fraud channels are in scope: payments only, or also account creation, login and promo abuse. Confirm whether ML scoring or rule-based velocity checks are expected for this round.</p>
          <ul>
            <li><strong>Real-time scoring</strong>: Score every transaction or event for fraud risk in &lt; 100 ms</li>
            <li><strong>Rule engine</strong>: Configurable rules for velocity checks, amount limits and geo-anomalies</li>
            <li><strong>ML models</strong>: Supervised and unsupervised models for pattern detection</li>
            <li><strong>Case management</strong>: Queue suspicious events for human analyst review</li>
            <li><strong>Allow, review, block decisions</strong>: Auto-block high-risk, auto-allow low-risk, manual review for the band in between</li>
            <li><strong>Feature store</strong>: Real-time and historical features such as user behavior, device fingerprint and transaction patterns</li>
            <li><strong>Feedback loop</strong>: Analyst decisions feed back into model training</li>
            <li><strong>Multi-channel</strong>: Detect fraud across payments, account creation, login and promo abuse</li>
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
          <p>Your interviewer will care most about the recall vs precision trade-off on the payment critical path. Call out the 100 ms budget and what happens when the fraud service is down, because choosing fail-open or fail-closed is a key product decision.</p>
          <ul>
            <li><strong>Low latency</strong>: Fraud decision in &lt; 100 ms at p99, in the transaction critical path</li>
            <li><strong>High recall</strong>: Catch &gt; 95% of fraud, because false negatives are costly</li>
            <li><strong>Acceptable precision</strong>: Fewer than 5% of blocks later overturned, because blocking legitimate users is costly too</li>
            <li><strong>Scale</strong>: 50K transactions per second at peak</li>
            <li><strong>Availability</strong>: 99.99%, and when the service is down the caller falls back to a hybrid policy instead of blocking or allowing everything</li>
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
          <p>Run this math before you size the feature store. Transactions per second and the number of Redis reads per score drive Redis and compute, while the review queue drives analyst staffing.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            Two rows shape the design more than the rest. The 100 ms budget is spent as 60 ms of sequential work and 40 ms of reserve, so nothing in the scoring path can afford a warehouse query. The review queue is only about 0.003% of traffic, which means the thresholds are set by what analysts can handle and not by a statistical optimum. The 50K peak is a planning assumption derived from an assumed 20K per second average.
          </p>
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
            <p className="text-sm text-muted">In the room: draw the synchronous scoring path (under 100 ms) separately from nightly batch graph analysis, because mule rings need both lanes.</p>
          </div>

          <p>
            Walk your interviewer through the synchronous scoring path first. Fraud scoring sits on the payment authorization path. The Scoring Service reads about 200 features from Redis in one parallel round trip, runs the rules, and if no hard rule fires, runs the XGBoost and autoencoder models in-process. The decision aggregator then returns allow, review or block in under 100 ms. Batch graph analysis runs nightly to catch mule rings that the real-time tier cannot see, so I draw these as two separate lanes. This pipeline protects balance transactions like those designed in <Link prefetch={false} href="/system-design/problems/74-digital-wallet-system" className="content-internal-link">Digital Wallet System</Link> and relies on the real-time event aggregation from <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing Basics</Link>. Fraudulent reviews are a related abuse problem, covered in <Link prefetch={false} href="/system-design/problems/70-review-rating-system" className="content-internal-link">Review and Rating System</Link>.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <p>
            Historical features reach Redis from the nightly Spark job, so the scoring path never queries ClickHouse. ClickHouse receives the decisions asynchronously through Kafka for analytics and model comparison. If the whole scoring service is unreachable, the payment caller applies the amount-based fallback policy on its own side.
          </p>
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
            <p>About 200 features must assemble in under 30 ms before any model executes. Split real-time velocity features in Redis from historical behavior precomputed overnight, because interviewers will ask where each lives and why.</p>
            <p>The 200 features per transaction come from three groups.</p>
            <ul>
              <li><strong>Real-time features</strong> (Redis, &lt; 5 ms): transaction_count_last_1h, transaction_amount_last_24h, unique_merchants_last_7d, device_fingerprint_seen_before, ip_address_country</li>
              <li><strong>Historical features</strong> (computed nightly in Spark and loaded into a Redis hash per user): avg_transaction_amount_30d, typical_transaction_hour, account_age_days, chargeback_rate_30d</li>
              <li><strong>Derived features</strong> (computed at scoring time): amount_deviation, geo_velocity (distance_from_last_txn / time_since_last_txn), is_new_device, is_new_merchant</li>
            </ul>
            <p>The Scoring Service writes the velocity counters inline. In one pipelined Redis call it does ZADD of the current transaction into the user&apos;s velocity sorted set and then ZCOUNT over the window, so a burst of transactions counts itself. Writing from a Flink job after the decision would arrive seconds late and miss the burst. Flink consumes the scoring events from Kafka and updates the slower features, which are device history, merchant statistics and last location. At scoring time the Feature Service assembles the 200-dimension vector from about 6 keys.</p>
          </section>

          <section>
            <h3>ML Model Architecture: Ensemble</h3>
            <p>Three signals combine into one score, and only the first two run on the payment path.</p>
            <ContentTable
              headers={["Signal", "Training or computation", "Scoring behavior"]}
              rows={[
                { Signal: "XGBoost (primary, supervised)", "Training or computation": "Trained on labeled data with all 200 features", "Scoring behavior": "Output: P(fraud) 0.0-1.0, budgeted at 5 ms in-process on CPU" },
                { Signal: "Autoencoder (anomaly detection, unsupervised)", "Training or computation": "Trained on legitimate transactions only. High reconstruction error = anomaly = potential fraud", "Scoring behavior": "Catches NEW fraud patterns not in labeled training data. Budgeted at 10 ms in-process on CPU" },
                { Signal: "Graph risk (network analysis, precomputed nightly)", "Training or computation": "Louvain communities over shared devices, cards, addresses and IPs. Spark has no built-in Louvain, so this is a custom or library job. GraphFrames label propagation is a simpler option", "Scoring behavior": "HGET graph:risk:{user_id}, under 1 ms. A missing key means 0" },
              ]}
            />
            <Formula>{String.raw`\mathrm{final\_score} = 0.5 \times \mathrm{xgboost\_score} + 0.3 \times \mathrm{autoencoder\_anomaly} + 0.2 \times \mathrm{graph\_risk}`}</Formula>
            <ul>
              <li><code>score &lt; 0.3</code>: ALLOW</li>
              <li><code>score 0.3-0.7</code>: REVIEW</li>
              <li><code>score &gt; 0.7</code>: BLOCK</li>
            </ul>
            <p>A rule that asks for review or block can make the outcome stricter, never looser.</p>
          </section>

          <section>
            <h3>Rule Engine: Fast, Configurable</h3>
            <p>Rules are kept in memory in each scoring instance and evaluated in priority order, where a lower number runs first.</p>
            <CodeBlock language="json" code={`[
  {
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
  }
]`} />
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
            <p>The synchronous scoring endpoint is called by payment authorization within the 100 ms budget. Repeating a call with the same transaction_id returns the stored decision, so a retry cannot change the outcome or double count velocity, because the velocity member is the transaction id.</p>
            <CodeBlock language="http" code={`POST /api/v1/fraud/score
{
  "event_type": "payment",
  "transaction_id": "txn-uuid",
  "user_id": "user-uuid",
  "amount": 89.99,
  "merchant_id": "m-uuid",
  "device_fingerprint": "fp-abc",
  "ip_address": "203.0.113.42",
  "timestamp": "2026-03-14T11:00:00Z"
}
Response: 200 OK (< 100 ms)
{
  "decision": "allow",
  "score": 0.15,
  "model_version": "v12",
  "risk_factors": ["new_device"],
  "rule_triggers": []
}`} />
          </section>

          <section>
            <h3>Analyst Feedback API</h3>
            <p>Fraud investigators use this endpoint to confirm fraudulent behavior or mark false positives, and the labels feed the weekly retrain.</p>
            <CodeBlock language="http" code={`POST /api/v1/fraud/feedback
{ "case_id": "case-uuid", "decision": "fraud_confirmed", "analyst_id": "..." }`} />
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
            <p>Sliding windows need sorted sets, because a counter with a TTL resets an hour after it was created instead of sliding. All keys are sharded by user_id except the IP and merchant keys.</p>
            <CodeBlock language="text" code={`velocity:{user_id}              -> ZSET, score = unix ms, member = "txn_id|amount"
                                   trimmed to 24h with ZREMRANGEBYSCORE, TTL 86400
                                   count_1h = ZCOUNT, amount_24h = sum over the last 24h range
device_history:{user_id}        -> SET of fingerprints
last_location:{user_id}         -> Hash { lat, lng, timestamp }
user_hist:{user_id}             -> Hash from nightly Spark (avg_amount_30d, typical_hour,
                                   account_age_days, chargeback_rate_30d)
ip_reputation:{ip}              -> FLOAT (risk score)
merchant_risk:{merchant_id}     -> Hash, also cached in-process for about 60 s
graph:risk:{user_id}            -> Hash { score, community_id }, only for flagged communities
feature_pipeline:watermark      -> unix ms, written by Flink every second (stale if older than 30 s)`} />
          </section>

          <section>
            <h3>PostgreSQL: Rules and Cases</h3>
            <p>Rules and cases are small and relational, so PostgreSQL holds them, and scoring instances load the active rules into memory.</p>
            <CodeBlock language="sql" code={`CREATE TABLE fraud_rules (
    rule_id VARCHAR(20) PRIMARY KEY, name VARCHAR(100),
    condition TEXT NOT NULL,
    action VARCHAR(10) NOT NULL CHECK (action IN ('allow','review','block')),
    priority INT, active BOOLEAN DEFAULT TRUE, expires_at TIMESTAMPTZ
);

CREATE TABLE fraud_cases (
    case_id UUID PRIMARY KEY, transaction_id UUID,
    user_id UUID, score DECIMAL(4,3),
    decision VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (decision IN ('pending','fraud_confirmed','legitimate','escalated')),
    auto_decision VARCHAR(10), analyst_id UUID,
    created_at TIMESTAMPTZ DEFAULT NOW()
);`} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Every decision becomes an event, and four consumer groups use it without touching the payment path.</p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
            <p>When the whole scoring service is unreachable or slower than 100 ms, the payment caller applies this policy by amount and account age. It applies only at this last degradation level, because a stale feature or a failed model degrades the score first.</p>
            <CodeBlock language="python" code={`# Hybrid (recommended)
if transaction.amount < 50 and user.account_age_days > 90:
    allow()  # low risk, fail-open
elif transaction.amount > 500:
    decline()  # high risk, fail-close
else:
    authorize_and_queue_for_async_review()
    # medium risk, capture held until reviewed`} />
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
                  <li>Latency budget: scoring must complete in &lt;100 ms (5 min)</li>
                  <li>Tiered pipeline: rules first, ML second (6 min)</li>
                  <li>Redis feature store with inline velocity counters (5 min)</li>
                  <li>Hybrid fail-open/fail-close by transaction amount (5 min)</li>
                  <li>Offline graph batch pipeline for fraud rings (4 min)</li>
                </ul>
              </li>
              <li>Frame as a latency-budget problem: scoring must complete in &lt;100 ms, prioritizing rules first (deterministic, explainable) and ML second (novel patterns).</li>
              <li>Walk through the tiered pipeline: the rule engine blocks known patterns instantly, then a feature store lookup feeds the ML ensemble, which produces the decision (allow, review or block).</li>
              <li>Explain feature freshness: velocity counters written inline in Redis, with staleness detected from a pipeline watermark that biases toward review when features lag.</li>
              <li>Cover hybrid fail-open/fail-close: allow below $50 for accounts older than 90 days, decline above $500, and queue the band in between for async review.</li>
              <li>Mention the offline graph batch pipeline for fraud rings, where nightly Louvain community detection writes risk scores back to Redis for an O(1) lookup at scoring time.</li>
              <li>Discuss champion/challenger model deployment with shadow scoring logged to ClickHouse before promoting a new model version.</li>
              <li>Common pitfall: pure fail-close when the ML service hiccups, because blocking every transaction costs more revenue than the fraud it prevents.</li>
            </ul>
          </section>
          <section>
            <h3>Why Both Rules AND ML</h3>
            <p>The two layers cover different failure modes, so each is a safety net for the other.</p>
            <ContentTable headers={["Layer", "Strength", "Example"]} rows={[
              { Layer: "Rules", Strength: "Deterministic, explainable, instant deployment for known patterns.", Example: "\"Block all transactions from sanctioned countries\" -> rule, not ML." },
              { Layer: "ML", Strength: "Catches novel patterns, handles complex feature interactions.", Example: "\"User's spending pattern changed subtly over 3 weeks\" -> ML, not rules." },
            ]} />
            <p>Together, rules catch known fraud immediately and ML catches new fraud patterns. This is defense in depth: if ML misses it, rules may catch it (and vice versa).</p>
          </section>

          <section>
            <h3>Feature Freshness & Staleness Handling</h3>
            <p>A per-key timestamp cannot tell a lagging pipeline from an idle user, so staleness is detected at the pipeline and the response is graded.</p>
            <p>Flink writes <code>feature_pipeline:watermark</code> every second. At scoring time:</p>
            <Formula>{String.raw`\mathrm{stale} = \mathrm{now}() - \mathrm{watermark} > 30\ \mathrm{s}`}</Formula>
            <FlowList ordered={false} items={[
              { title: "Conservative bias.", children: "If velocity features are stale, add 0.15 to the fraud score. Rationale: \"I can't see recent activity, so assume higher risk.\"" },
              { title: "Default substitution.", children: "Replace a minor stale feature with the population median." },
              { title: "Feature importance gating.", children: "If the top-5 most important features are stale, route to REVIEW and skip ML." },
            ]} />
          </section>

          <section>
            <h3>Weekly vs Daily Model Retraining</h3>
            <p>The base model retrains weekly while rules react within hours, so a new pattern is covered long before the model learns it.</p>
            <p>The recommended hybrid retrains the <strong>base model</strong> weekly as a stable foundation and updates the <strong>rule engine</strong> within <strong>hours</strong> for known new patterns.</p>
            <p>An analyst spots a new pattern, creates a rule, dry-runs it on logged traffic and deploys in ~30 min. The rule catches new fraud immediately while the model takes a week to learn.</p>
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
            <p>Fraud systems balance false positives against false negatives, so every model change goes through shadow scoring and a staged rollout. The whole cycle takes about a week, which matches the weekly retrain.</p>
            <p>Two models always stay loaded in memory: the <strong>champion</strong>, current production model (v12), and the <strong>challenger</strong>, candidate model (v13).</p>
            <p>Dual scoring scores every transaction with <strong>both</strong> models. Only the champion&apos;s decision is enforced during shadow mode, and both scores are logged to ClickHouse for offline comparison.</p>
            <ContentTable headers={["Rollout stage (one challenger in flight at a time)", "Traffic and behavior"]} rows={[
              { "Rollout stage (one challenger in flight at a time)": "Days 1-3", "Traffic and behavior": "Shadow mode (champion enforced, challenger logged only)" },
              { "Rollout stage (one challenger in flight at a time)": "Day 4", "Traffic and behavior": "1% canary (challenger enforced on 1% of traffic)" },
              { "Rollout stage (one challenger in flight at a time)": "Day 5", "Traffic and behavior": "10%" },
              { "Rollout stage (one challenger in flight at a time)": "Day 6", "Traffic and behavior": "50%" },
              { "Rollout stage (one challenger in flight at a time)": "Day 7", "Traffic and behavior": "100% promotion, and the next weekly retrain starts" },
            ]} />
            <p>An auto-block rate above 2x baseline automatically reverts to the champion. The rollback mechanism flips the config flag in Redis from &quot;v13&quot; to &quot;v12&quot;, effective in seconds.</p>
          </section>

          <section>
            <h3>Graph Risk: Nightly Ring Detection</h3>
            <p>Ring detection runs as an offline batch pipeline, outside the real-time scoring path. A graph neural network is a possible later step, but this design uses classic community detection.</p>
            <p>The nightly Spark pipeline is budgeted at about 4 hours:</p>
            <FlowList items={[
              { title: "Build the transaction graph.", children: "Use ~500M nodes and ~2B edges (shared device, card fingerprint, shipping address, IP). Down-weight or drop hub nodes such as a carrier NAT with thousands of accounts, or one giant community forms." },
              { title: "Detect communities.", children: "Use Louvain community detection to detect fraud rings." },
              { title: "Score communities.", children: "For at least 5 accounts and a confirmed-fraud rate above 10%, mark all members HIGH risk." },
              { title: "Write only flagged members.", children: <>Write to Redis with <code>HSET graph:risk:{"{user_id}"} score 0.85</code>.</> },
            ]} />
            <p>At scoring time, <code>graph_risk = HGET graph:risk:{"{user_id}"}</code> is an under 1 ms lookup. A missing key means <code>graph_risk = 0</code>.</p>
            <p>The cost is the Spark cluster for about 4 hours a night. The value is catching fraud rings that individual-transaction models miss.</p>
          </section>

          <section>
            <h3>Fail-Open vs Fail-Close: Threshold-Based Decision</h3>
            <p>This illustration compares three policies on 1,000,000 transactions during an outage. Every input is an assumption chosen for the example.</p>
            <ContentTable headers={["Assumed mix per 1,000,000 transactions", "Count and average amount", "Fraud rate"]} rows={[
              { "Assumed mix per 1,000,000 transactions": "Small trusted (under $50, account older than 90 days)", "Count and average amount": "700,000 at $25 average", "Fraud rate": "0.05%" },
              { "Assumed mix per 1,000,000 transactions": "Middle band ($50 to $500, or newer accounts)", "Count and average amount": "280,000 at $150 average", "Fraud rate": "1.5%" },
              { "Assumed mix per 1,000,000 transactions": "Large (above $500)", "Count and average amount": "20,000 at $800 average", "Fraud rate": "2.5%" },
            ]} />
            <FormulaList items={[
              { label: "Total volume", formula: String.raw`\$17.5\mathrm{M} + \$42\mathrm{M} + \$16\mathrm{M} = \$75.5\mathrm{M}`, note: "About 5,000 fraud payments (0.5%)." },
              { label: "Fail-open fraud loss", formula: String.raw`350 \times \$25 + 4{,}200 \times \$150 + 500 \times \$800 = \$8{,}750 + \$630{,}000 + \$400{,}000 \approx \$1.04\mathrm{M}` },
              { label: "Hybrid fraud exposure", formula: String.raw`\$8{,}750 + \$630{,}000 \approx \$0.64\mathrm{M}`, note: "Before async review recovers any." },
            ]} />
            <p><strong>Fail-close</strong> declines all $75.5M of volume, with fraud loss $0. <strong>Fail-open</strong> declines nothing and incurs the fraud loss above.</p>
            <p>The <strong>hybrid</strong> allows small transactions, authorizes and reviews the middle band, and declines large ones. It declines $16M, which is 21% of volume, and avoids $400K of fraud. The result is 38% less fraud exposure than fail-open for about a fifth of the declines of fail-close, which is why it is the recommended compromise.</p>
          </section>
        </div>
      ),
    },
  ],
};
