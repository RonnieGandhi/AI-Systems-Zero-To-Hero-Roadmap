import type { ProblemContent } from "@/content/content-types";
import Link from "@/components/link";
import { ContentTable, CodeBlock, CapacityTable, Formula, FormulaList, FlowList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Predict calls / sec", calculation: "Assumed: half of the 100M outbound bid requests per second in the Real-Time Bidding article, since other DSPs run their own models. One call per bid request", value: "50M" },
  { metric: "Latency budget per call (p99)", calculation: "2ms feature lookup + 5ms inference + 3ms for network hop, parsing, calibration and serialization", value: "< 10ms" },
  { metric: "Features per prediction", calculation: "Given", value: "100 to 200" },
  { metric: "Stage 1 candidate scores / sec", calculation: "50M calls x 200 candidates", value: "10B" },
  { metric: "Stage 1 hosts (LightGBM, CPU)", calculation: "50M calls x ~1ms = 50,000 busy cores, divided by 64 cores x 50% target utilization", value: "~1,600" },
  { metric: "Stage 2 candidate scores / sec", calculation: "Assumed 20% of calls reach stage 2 (10M calls) x 50 candidates", value: "500M" },
  { metric: "Stage 2 GPUs (DCN)", calculation: "500M scores/s divided by an assumed 1M batched scores/s per GPU", value: "~500" },
  { metric: "Online feature store", calculation: "1B users x ~2 KB per user hash", value: "~2 TB" },
  { metric: "User feature reads / sec", calculation: "One Redis read per call (ad features come from a local cache)", value: "50M" },
  { metric: "Redis primaries", calculation: "50M reads/s divided by an assumed ~100K reads/s per primary, giving ~4 GB each, plus one replica per primary", value: "~500" },
  { metric: "Impressions / sec", calculation: "50M calls x 5% win rate (5M wins per 100M bid requests in the Real-Time Bidding article)", value: "2.5M" },
  { metric: "Impressions / day", calculation: "2.5M x 86,400 s", value: "~216B" },
  { metric: "Clicks / day", calculation: "216B x assumed 1% CTR (display is often lower)", value: "~2.16B" },
  { metric: "Training data / day", calculation: "10% hash sample = 21.6B rows x ~450 B per row with 100 to 200 features in Parquet = ~9.7 TB", value: "~10 TB" },
  { metric: "Rows after negative downsampling", calculation: "216M positives + 21.4B negatives x 1/10", value: "~2.4B" },
  { metric: "Model size", calculation: "Given", value: "100 MB to 2 GB" },
  { metric: "Training data (offline)", calculation: "~10 TB/day x ~10 days of retention", value: "~100 TB" },
];

const ftRows = [
  { concern: "Model serving failure", solution: "Fall back to the stage 1 LightGBM score, then to last-known-good, then to a logistic regression" },
  { concern: "Feature store unavailable", solution: "Use a 60s local cache, then population-median defaults. This lowers accuracy but keeps the predictor available" },
  { concern: "Stale features", solution: "Session fields older than 1 hour are ignored at read time and replaced by defaults" },
  { concern: "Training failure", solution: "Do not deploy, keep serving the current model and alert the ML team" },
  { concern: "Canary deployment", solution: "A new model serves 5% of traffic. Monitor AUC, log loss and calibration, then promote or roll back" },
  { concern: "Redis primary failure", solution: "Redis Cluster promotes the replica (cluster-node-timeout defaults to 15s), so about 0.2% of users (1 of 500 primaries) see defaults in the gap" },
];

const kafkaEventDesign = `Topic: ad-impressions
  Partitions: 256 (partition by user_id, RF=3)
  Retention: 3 days (24h conversion window plus replay slack)
  Producers: Predictor host at serve time. Compact record always (~100 B),
             full feature vector only for a 10% hash sample of impression_id
  Rate: 2.5M events/s, ~340 MB/s average (~1.3 MB/s per partition)
  Consumers: Flink real-time feature updater, training label joiner

Topic: click-events
  Partitions: 256 (partition by user_id, same key so the label join is partition-local)
  Events: click (joined within 30 min of the impression), conversion (24h window)
  Rate: ~25K clicks/s
  Consumers: Flink label joiner, online delta model trainer, PSI drift monitor

Topic: prediction-logs
  Sampling: 0.1% of predictions (~50K/s) for offline calibration checks
  Payload: {user_id, ad_id, predicted_ctr, model_version, features_hash}

Serve path: user features (Redis, < 2ms) -> LightGBM + DCN (< 5ms) -> log impression async
Feedback loop: click-events -> feature store update, daily base retrain, hourly delta update`;

export const content: ProblemContent = {
  slug: "98-ad-click-prediction",
  quickCard: {
    kind: "hld",
    archetype: "A 10ms predict path inside a DSP bidder in an RTB auction, fed by an async click loop, where calibrated probabilities matter more than ranking quality.",
    decisions: [
      { choice: "Two-stage model, LightGBM then DCN on the top 50", why: "LightGBM scores 200 candidates in about 1ms and the slower DCN re-ranks only 50 in about 4ms, so inference fits 5ms." },
      { choice: "One Redis read per call, ad features cached in process", why: "One user hash read fits the 2ms budget at 50M reads per second over about 500 primaries. Computing 200 features live would not." },
      { choice: "Negative downsampling plus isotonic calibration, monitored by ECE", why: "Predicting 0.05 when the true rate is 0.03 overbids by 67%, so good offline ranking alone still loses money under first-price auctions." },
      { choice: "Train with position as a feature, serve with position set to 1", why: "The model absorbs slot bias in training, then predicts click if shown in slot 1. IPW weighting by 1/P(position) is the alternative." },
    ],
    numbers: [
      { label: "predict calls per second", value: "50M" },
      { label: "predictor latency budget", value: "< 10ms" },
      { label: "online feature store size", value: "~2 TB" },
      { label: "training data per day", value: "~10 TB" },
    ],
    failures: [
      { what: "Model AUC drops after a nightly retrain", fix: "An offline AUC gate and PSI above 0.2 trigger rollback. Champion and challenger stay warm, so the config flip takes under 60 seconds." },
      { what: "Redis feature store fails over or goes down", fix: "Serve population-median defaults, trading accuracy for availability, while a 60s local cache rides out the gap." },
      { what: "Calibration drifts after a traffic shift", fix: "ECE above 0.0005 triggers recalibration on recent clicks and a temporary bid adjustment while the new traffic source is investigated." },
    ],
    followUps: [
      "Traffic grows 10x and feature store reads become the bottleneck. What do you add?",
      "How do you score a new ad that has no click history?",
      "Two Flink workers update the same user's features at once. How do you avoid the race?",
    ],
  },
  category: "machine-learning",
  difficulty: "hard",
  companies: ["Google", "Meta", "TradeDesk", "ByteDance"],
  relatedConcepts: ["20-stream-processing-basics", "01-back-of-the-envelope-estimation", "18-kafka-architecture-and-guarantees", "31-system-design-interview-patterns", "13-redis-patterns-for-interview-systems", "37-backpressure-and-load-shedding"],
  seniorDepth: {
    slug: "98-ad-click-prediction",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "Open with the 10ms predict budget: 2ms for one Redis user read, 5ms for inference and 3ms for everything else. Explain why features are precomputed, why LightGBM runs first and a DCN re-ranks only the top 50, and why the output must be a calibrated probability.",
      arch50:
        "Add the scale story: 50M predict calls per second, about 500 Redis primaries holding 2 TB, about 1,600 CPU hosts for stage 1, the 10% sampled feature log of about 10 TB per day, and the champion and challenger models kept warm for a 60 second rollback.",
      arch75:
        "For staff level, cover calibration after negative downsampling, position bias with the position-1 trick, delayed labels with a 30 minute click window, the hourly delta model, cold-start ads, and what breaks first at 10x.",
    },
    preamble: {
      prompt:
        "Design the click-through-rate (CTR) prediction service used by DSP bidders in a real-time ad auction. It handles 50M predict calls per second, each scoring about 200 candidate ads with 100 to 200 features, within a 10ms p99 budget, and it must return calibrated probabilities that feed the bid price.",
      clarifyingQuestions: [
        {
          question: "How much of the auction deadline does the predictor get, and who calls it?",
          why: "In the Real-Time Bidding system a DSP has a 30ms window and its bid price prediction step is allotted 10ms. That sets the predictor at 10ms p99 and fixes the split of 2ms features, 5ms inference and 3ms for everything else.",
        },
        {
          question: "Must the output be a calibrated probability, or is a ranking score enough?",
          why: "The bid is derived from predicted CTR times the value of a click, and first-price auctions charge the bid itself. A score that ranks well but is 67% too high loses money on every win, so calibration (isotonic regression plus monitoring) is part of the design.",
        },
        {
          question: "Are features precomputed, or computed at serving time?",
          why: "With 200 candidates per call and 10B candidate scores per second, any per-request aggregation over history is impossible in 2ms. Long-term features come from a daily batch and session features from a streaming job, both written to Redis.",
        },
        {
          question: "Daily batch retraining, online learning, or both?",
          why: "A daily base model is stable but up to a day behind. An hourly delta model adapts to trends but risks forgetting, so the hybrid keeps the base as the safe fallback and blends the delta with a capped weight.",
        },
      ],
      inScope: [
        "Predict path inside the 10ms budget: feature lookup, two-stage inference, calibration",
        "Online feature store in Redis and the batch plus streaming writers that fill it",
        "Training pipeline with negative downsampling, calibration correction and release gates",
        "Position bias, cold-start ads and the click feedback loop with delayed labels",
        "Computing a bid input from calibrated CTR (the formula, not the auction)",
      ],
      outOfScope: [
        "Auction mechanics, DSP fan-out and budget pacing, which belong to the Real-Time Bidding System article",
        "GPU cluster training internals and hyperparameter tuning",
        "Conversion (CVR) models beyond using a 24h conversion label window",
        "Content moderation and brand-safety classification of ads",
      ],
      assumptions: [
        "50M predict calls per second, which is half of the 100M outbound bid requests per second in the Real-Time Bidding System article",
        "About 200 candidate ads per call and 100 to 200 features, with 1B users and about 2 KB of features per user",
        "A 5% win rate on bid requests, giving 2.5M impressions per second and about 216B per day, with an assumed CTR of about 1%",
        "Feature vectors logged for a 10% hash sample of impressions, about 450 B per row, giving about 10 TB per day",
        "Managed building blocks are acceptable: Kafka, Flink, Spark, Redis Cluster, and object storage with Parquet",
      ],
    },
    probes: [
      {
        question: "Walk me through the latency budget of one predict call. Where does each millisecond go?",
        answer:
          "The predictor is the bid price prediction step of the DSP bidder, which the Real-Time Bidding System article allots 10ms inside a 30ms DSP window. We spend 2ms on feature lookup, 5ms on inference (about 1ms for LightGBM on 200 candidates and about 4ms for the DCN on the top 50) and 3ms on the in-datacenter network hop, parsing, calibration and serialization. Each stage has a timer. If the user read has not returned in 2ms we use population-median defaults, and if more than 3ms are already spent when stage 2 would start (2ms features plus 1ms stage 1 is the plan, and 4ms of DCN plus 3ms of other work must still fit) we skip it and return calibrated stage 1 scores. The trade-off is slightly lower ranking quality on slow calls. If we ignored the deadline the DSP would miss its 30ms window and the exchange would treat it as no-bid, losing the whole auction.",
        level: "senior",
      },
      {
        question: "Why precompute features in Redis, and how is the store sized at 50M calls per second?",
        answer:
          "Each call scores about 200 candidates, which is 10B candidate scores per second, so any aggregation over click history at request time cannot fit 2ms. Instead Spark writes long-term fields daily (key TTL 48h so a missed batch does not empty the store) and Flink writes session fields from Kafka. A call does one HGETALL on the user hash and reads ad features from an in-process cache refreshed every minute, since ad features change slowly and the active ad set is far smaller than the user set. That makes 50M Redis reads per second. With 1B users at about 2 KB the store is about 2 TB, and assuming about 100K reads per second per primary we need about 500 primaries of about 4 GB each, each with a replica. The risk is stale or missing features. Session fields carry an updated-at timestamp and are ignored after 1 hour, and a failed primary leaves about 0.2% of users on defaults until the replica is promoted.",
        level: "senior",
      },
      {
        question: "How do you prevent training-serving skew?",
        answer:
          "Skew means the model trains on feature values that differ from what it sees live. We log the exact feature vector the predictor used for a 10% hash sample of impression ids, so training reads what serving saw instead of recomputing history. Hashing the impression id keeps the sample unbiased, so clicks are not over or under represented. Feature definitions and transforms live in one versioned registry used by both the batch jobs and the serving path, so there is no second implementation to drift. A daily job compares each feature's distribution in the serving log against training using PSI and alerts above 0.2. The cost is about 10 TB per day of logs and the loss of the other 90% of impressions for training, which is acceptable at 216B impressions per day.",
        level: "senior",
      },
      {
        question: "Why does calibration matter, and how do you keep probabilities honest after negative downsampling?",
        answer:
          "The bid is about 1000 x pCTR x value per click, so a model that says 0.05 where the truth is 0.03 overbids by 67%. At 10 cents per click the impression is worth 3 dollars per thousand and we would bid 5, and under first-price auctions we pay our bid. Because 99% of rows are negatives we keep all positives and 1 in 10 negatives, which inflates scores. The correction is p = w x p_model / (w x p_model + 1 - p_model) with w = 0.1, so a raw 0.1 becomes about 0.011. Isotonic regression is then fit on a recent held-out slice that is not downsampled, to fix the remaining distortion. We monitor expected calibration error (ECE) with a target of about 0.0005, which is about 5% of a 1% base rate, and check predicted over actual per score decile. A threshold of 0.01 would be useless here because it exceeds the whole base rate.",
        level: "senior",
      },
      {
        question: "Why two stages, and what does the fleet cost?",
        answer:
          "LightGBM scores 200 candidates in about 1ms on a CPU core, while a Deep and Cross Network (DCN) learns feature crosses automatically and gains about 0.01 AUC (illustrative), but costs about 4ms on a GPU. Running it on all 200 candidates would blow the 5ms inference budget, so stage 2 re-ranks only the top 50. Stage 1 needs 50M x 1ms = 50,000 busy cores, which is about 1,600 hosts of 64 cores at 50% utilization. Stage 2 is cheaper per call but dearer per score. If 20% of calls reach it, that is 500M scores per second and about 500 GPUs at an assumed 1M batched scores per second each. Shedding load means dropping stage 2 first, because stage 1 alone still returns a usable calibrated score.",
        level: "senior",
      },
      {
        question: "How do you handle position bias?",
        answer:
          "Ads in slot 1 get clicked more regardless of relevance, so raw click logs teach the model that slot 1 ads are good. We include position as a training feature so the model absorbs the effect, then at serving time set position to 1 for every candidate, so scores mean click probability if shown in slot 1 and stay comparable. The alternative is inverse propensity weighting, which weights each row by 1/P(position), but it needs reliable propensities and has high variance at small P. The failure mode is the model leaning on position too much, so we validate on a small slice with randomized positions and compare predicted against observed CTR per slot.",
        level: "staff",
      },
      {
        question: "Labels arrive late. How do you build the feedback loop and keep the model fresh?",
        answer:
          "Flink joins click-events to ad-impressions by user_id within 30 minutes of the impression, and a later conversion label uses a 24h window. Because both topics share the user_id key and 256 partitions, the join is partition-local. A daily base model trains on the previous day's sampled data (about 2.4B rows after downsampling, or about 5 hours for LightGBM at about 2 hours per billion rows) and is deployed within about 8 hours of the cutoff. An hourly delta model captures trends and the final score is 0.7 x base + 0.3 x delta, with the weight shrunk to 0 whenever the delta's log loss on the last hour is worse than the base. The risk is catastrophic forgetting and feedback loops, so the delta is merged into the base weekly and never trusted alone.",
        level: "staff",
      },
      {
        question: "How do you score a brand-new ad with no click history?",
        answer:
          "An empty history gives a CTR of 0 or noise. We smooth ad and advertiser CTR toward the category prior with pseudo-counts, so CTR = (clicks + k x prior) / (impressions + k), where k is a tunable (for example 1,000). The model also uses content features such as category and creative size that transfer across ads. To learn faster we reserve about 1% of traffic for exploration with Thompson sampling, which samples a CTR from each ad's posterior so uncertain ads get shown more often. The cost is a small revenue loss from exploring, and the benefit is that ads with a true high CTR are found within hours instead of never.",
        level: "staff",
      },
      {
        question: "Traffic grows 10x. What breaks first?",
        answer:
          "User feature reads break first. 500M reads per second would need about 5,000 primaries and replicas at an assumed 100K reads per second each, which is too much cluster to operate. The first fix is routing calls by user_id hash to a fixed inference host, so that host's 60s local user cache sees a high hit rate and Redis reads fall. Second is shrinking the hash by moving rarely used fields out and compressing values. The GPU stage is next, so we shed stage 2 under pressure and return stage 1 scores. Alert when feature lookup p99 exceeds 2ms or the cache hit rate drops.",
        level: "staff",
      },
      {
        question: "A nightly retrain ships a worse model. How do you catch it and how fast do you recover?",
        answer:
          "Three gates stand in the way. Offline, the candidate must not lose more than a small margin of AUC and log loss against the champion on a held-out day, and its ECE must stay at or below 0.0005. Next it runs in shadow, scoring a 1% sample of requests while only the champion bids. Then it serves a 5% canary where we compare CTR calibration and revenue per thousand impressions, and PSI above 0.2 on the score distribution blocks promotion. Champion and challenger models stay warm in memory on every host, so rollback is a config flip in under 60 seconds. The remaining risk is a regression that only shows after the full rollout, so we alert when online AUC falls more than 0.01 against the trailing 7 days.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Logistic regression",
        description:
          "A logistic regression on batch features from PostgreSQL with a daily retrain. Calibration comes almost for free from the log-loss objective.",
        components: ["Logistic regression", "PostgreSQL features", "Daily batch training"],
        trigger: "AUC plateaus and feature interactions are needed, or per-request database reads exceed the latency budget.",
      },
      {
        phase: "Phase 2: GBDT and online feature store",
        description:
          "LightGBM with a Redis feature store, negative downsampling and isotonic calibration, with Kafka feeding clicks back into features and training.",
        components: ["LightGBM serving", "Redis feature store (2 TB)", "Calibration pipeline", "Kafka click feedback"],
        trigger: "Feature lookup exceeds 2ms, the model is older than a day, or CTR gains from interactions justify a deeper model.",
      },
      {
        phase: "Phase 3: Two-stage ranking and online updates",
        description:
          "LightGBM recall plus DCN precision on the top 50, an hourly delta model, position bias correction and a canary and shadow framework.",
        components: ["Two-stage model serving", "Hourly delta model", "Position bias correction", "Shadow and canary framework"],
        trigger: "A 0.1% CTR improvement is worth millions in revenue at 50M predictions per second.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Predict latency p99",
          target: "< 10ms (2ms features + 5ms inference + 3ms other)",
          rationale: "It must fit inside the 10ms bid price prediction slot of the DSP's 30ms window, so a late answer becomes a no-bid.",
        },
        {
          metric: "Calibration error (ECE)",
          target: "< 0.0005 and predicted/actual within 5% per decile",
          rationale: "Bid price scales linearly with predicted CTR, and a base rate of about 1% makes a 0.01 ECE meaningless.",
        },
        {
          metric: "Model freshness",
          target: "Base deployed within 8 hours of the daily cutoff, delta model less than 2 hours old",
          rationale: "Trends move within a day, and the hourly delta covers the gap before the next base model.",
        },
        {
          metric: "Feature store availability",
          target: "99.99% of reads served from Redis or the local cache",
          rationale: "Missing features fall back to defaults and degraded predictions, so availability is protected but accuracy is not.",
        },
      ],
      incidents: [
        {
          scenario: "Model AUC drops after a retrain",
          detection: "The offline AUC gate fails, or online CTR drift (PSI above 0.2) appears during shadow or canary.",
          mitigation: "Roll back to the warm champion with a config flip in under 60 seconds, then inspect the training data for label or feature bugs.",
        },
        {
          scenario: "Feature store outage or Redis failover",
          detection: "Redis cluster failover events, or feature lookup errors and p99 above 2ms.",
          mitigation: "Serve from the 60s local cache and then population-median defaults, and alert without halting predictions.",
        },
        {
          scenario: "Calibration drift after a traffic shift",
          detection: "ECE rises above 0.0005, or predicted CTR is systematically above or below actual in a decile.",
          mitigation: "Refit isotonic calibration on recent clicks, investigate the new traffic source, and apply a temporary bid adjustment factor.",
        },
        {
          scenario: "Flink feature updater lags or stops",
          detection: "Session field age exceeds 1 hour for a large share of users, or Kafka consumer lag on click-events keeps growing.",
          mitigation: "Session fields older than 1 hour are ignored so defaults take over, then scale or restart the job and replay from Kafka.",
        },
      ],
      costDrivers: [
        "Redis feature store of about 2 TB with replicas across about 500 primaries.",
        "About 1,600 CPU hosts for stage 1 and about 500 GPUs for stage 2 inference.",
        "About 10 TB per day of sampled feature logs plus daily training compute.",
        "Kafka click and impression pipelines at about 340 MB per second.",
      ],
      multiRegion:
        "The feature store is replicated per region and the model is served from a regional inference fleet to protect the 10ms budget. Training is centralized on globally aggregated click data, and model artifacts are pushed to every region, so a region can fall back to its last good model if a deployment fails.",
    },
  },
  title: "Design an Ad Click Prediction System",
  order: 98,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking the interviewer how much of the auction deadline the predictor gets. In the <Link prefetch={false} href="/system-design/problems/90-realtime-bidding-system" className="content-internal-link">Real-Time Bidding System</Link> the bid price prediction step of a DSP has a 10ms slot. Then clarify the peak prediction rate, whether calibrated probabilities are required for bidding, and whether you own the feature store or consume an existing one such as an <Link prefetch={false} href="/system-design/problems/99-ml-feature-store" className="content-internal-link">ML Feature Store</Link>.</p>
          <ul>
            <li>Predict the probability that a user clicks each candidate ad (CTR prediction) in under 10ms</li>
            <li>Build features from the user profile, ad creative and context (page, time, device)</li>
            <li>Train a model daily on the latest click data</li>
            <li>Adapt to recent patterns within hours through an online delta model</li>
            <li>Compare model versions on live traffic with shadow and canary deployments (see also <Link prefetch={false} href="/system-design/problems/80-ab-testing-platform" className="content-internal-link">A/B Testing and Experimentation Platform</Link>)</li>
            <li>Keep features consistent between training and serving</li>
            <li>Return calibrated probabilities that match actual click rates</li>
            <li>Score new ads that have no click history</li>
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
          <p>Your interviewer will stress-test the latency split of 2ms for feature lookup, 5ms for inference and 3ms for everything else. They will also ask whether miscalibrated probabilities cause overbidding, how training-serving skew is prevented, and how click feedback closes the loop.</p>
          <ul>
            <li><strong>Ultra-low latency</strong>: under 10ms p99 per predict call, which fits the 10ms bid price prediction slot inside a DSP&apos;s 30ms window</li>
            <li><strong>High throughput</strong>: 50M predict calls per second, each scoring about 200 candidates</li>
            <li><strong>Freshness</strong>: a daily base model deployed within about 8 hours of the cutoff, plus an hourly delta model</li>
            <li><strong>Accuracy and calibration</strong>: a 0.1% CTR improvement is worth millions in revenue, and predicted CTR must match actual CTR</li>
            <li><strong>Availability</strong>: a missing feature or model must degrade accuracy and never block the bid</li>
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
          <p>At 50M calls per second, Redis reads, the CPU fleet and the GPU fleet dominate cost, and the daily training log is the main offline cost. The 50M figure is half of the 100M outbound bid requests per second in the <Link prefetch={false} href="/system-design/problems/90-realtime-bidding-system" className="content-internal-link">Real-Time Bidding System</Link>, and the 5% win rate comes from the same article (5M wins per 100M requests). The method is covered in <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">Back-of-the-Envelope Estimation</Link>.</p>
          <CapacityTable rows={capacityRows} />
          <p className="mt-3">Several rows are planning assumptions, not measurements: the 20% share of calls that reach stage 2, the 1M scores per second per GPU, the 100K reads per second per Redis primary, the 1% CTR and the 450 B per training row. Resize them from a load test before trusting the host counts. Daily totals also hold the rate flat for 24 hours, so they are an upper bound.</p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>Draw two paths on the whiteboard, a synchronous predict path and an asynchronous feedback path. The predict path must finish in under 10ms because the DSP will miss its 30ms window otherwise, and a missed window is a no-bid in the exchange.</p>
          <p>Everything else is eventually consistent. Impressions and clicks flow through Kafka, Flink updates session features, and a daily batch retrains the base model while an hourly job updates the delta model. A new model goes through shadow, a 5% canary and then full rollout, with automatic rollback on AUC or ECE regression.</p>
          <p>At 50M calls per second the user feature read is the bottleneck before GPU inference. Ad features come from a local in-process cache, so each call costs one Redis read, and a 60s local user cache absorbs repeat users.</p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Ask whether you need calibrated probabilities for bidding. If yes, plan for isotonic regression and ECE monitoring from the start, not as an afterthought.</p>
          </div>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Key Design Decisions & Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Staff-level depth here is calibration and position bias, because models that rank well offline but overbid in production fail silently. Walk model choice first, then calibration, then bias correction, then the event bus.</p>
          <section>
            <h3>Model Choice: Fast Trees vs Deep Architectures</h3>
            <p>Model selection sets the hard latency ceiling. Comparing LightGBM and Deep &amp; Cross Networks shows why a two-stage funnel is standard practice at auction scale.</p>
            <ContentTable
              headers={["Model", "Advantages", "Limitations"]}
              rows={[
                { Model: "LightGBM (gradient boosted trees)", Advantages: "Fast inference (~1ms for 200 candidates on one CPU core), handles sparse features", Limitations: "Cannot learn complex interactions automatically" },
                { Model: "Deep & Cross Network (DCN)", Advantages: "Learns feature interactions automatically (crossing layers)", Limitations: "Slower (~4ms for 50 candidates, batched), needs a GPU for serving" },
              ]}
            />
            <p>In practice, use two stages inside the 5ms inference budget:</p>
            <FlowList items={[
              { title: "Stage 1: LightGBM.", children: "Scores all 200 candidates (~1ms, high recall)." },
              { title: "Stage 2: DCN.", children: "Re-ranks only the top 50 (~4ms, higher accuracy)." },
            ]} />
            <p>If stage 2 would start after more than 3ms are spent (10ms minus 3ms other minus 4ms DCN), skip it and return stage 1.</p>
          </section>
          <section>
            <h3>Probability Calibration for Bidding</h3>
            <p>Calibration matters because the bid is proportional to predicted CTR. A model that ranks candidates well offline but overestimates CTR by 67% will systematically overbid and burn advertiser budgets.</p>
            <p>The model says <Formula inline>{String.raw`P(\mathrm{click}) = 0.05`}</Formula> but the actual CTR is 0.03, so the bid is 67% too high.</p>
            <FormulaList items={[
              { label: "Bid per 1000 impressions", formula: String.raw`1000 \times \mathrm{pCTR} \times \mathrm{value\_per\_click}`, note: "Divide by target ROAS if used." },
              { label: "At $0.10 per click", formula: String.raw`\mathrm{true\ value} = 1000 \times 0.03 \times 0.10 = \$3.00,\qquad \mathrm{bid} = \$5.00` },
            ]} />
            <p>Under first-price auctions we pay our bid, so every win loses about $2.00 per 1000.</p>
            <p>Isotonic regression (or Platt scaling) maps raw scores to calibrated probabilities. Fit it on a recent held-out slice that was <strong>not</strong> negatively downsampled.</p>
            <p>Monitor expected calibration error (ECE) below 0.0005, about 5% of a 1% base CTR. Bucket predictions into deciles, then compare predicted and actual CTR per bucket. An ECE target of 0.01 would be larger than the base rate itself.</p>
          </section>
          <section>
            <h3>Position Bias Correction</h3>
            <p>Position bias is a confounder in click logs. Ads shown in slot 1 get clicks regardless of relevance, so the model must learn the slot effect without carrying it into serving.</p>
            <p>Ads in position 1 get clicked more regardless of relevance. Train with position as a feature, then serve with it fixed:</p>
            <FlowList items={[
              { title: "Training.", children: "Include position as a feature, so the model learns the position effect." },
              { title: "Serving.", children: <>Set position = 1 for all candidates, so scores mean &quot;click if shown in slot 1&quot;.</> },
              { title: "Check.", children: "Validate on a small slice with randomized positions." },
            ]} />
            <p>The alternative is IPW (inverse propensity weighting): weight each sample by <Formula inline>{String.raw`1/P(\mathrm{position})`}</Formula>, which needs reliable propensities and has high variance.</p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Kafka closes the loop between serving and learning. Impression events record the model&apos;s prediction and a sample of the exact features, while click events provide the labels. The partitioning and replication model is explained in <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link>, and the Flink jobs follow <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing Basics</Link>.</p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
            <h3>Predict Endpoint</h3>
            <p>The predictor sits inside the DSP bidder, so one call scores many candidate ads to amortize the user feature read, and click feedback stays fully asynchronous. The server sets position to 1 internally, and the response lists only the top 50 candidates. Late stage 2 results degrade to stage 1 scores, which the response marks.</p>
            <CodeBlock language="http" code={`POST /v1/predict
Content-Type: application/json

{
  "request_id": "req_91f3",
  "user_id": "u_abc123",
  "ad_candidates": ["ad_001", "ad_002", "ad_003"],
  "context": { "page_url": "https://example.com/a", "device": "mobile", "geo": "US" },
  "deadline_ms": 10
}

200 OK
{
  "model_version": "v47",
  "degraded": false,
  "predictions": [
    { "ad_id": "ad_001", "p_click": 0.032, "stage": 2 },
    { "ad_id": "ad_002", "p_click": 0.018, "stage": 2 }
  ],
  "latency_ms": 8
}`} />
          </section>
          <section>
            <h3>Model Management</h3>
            <p>These internal endpoints deploy a candidate, report the active version with its metrics, and roll back.</p>
            <CodeBlock language="http" code={`POST /v1/models/deploy     (body: model_version, traffic_percent for canary)
GET  /v1/models/active     (current version, AUC, ECE, PSI)
POST /v1/models/rollback   (revert to the warm previous model)`} />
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
            <h3>Redis (Online Feature Store)</h3>
            <p>One hash per user holds the long-term fields written by the daily batch and the session fields written by Flink. Ad features live in a separate hash that inference hosts copy into a local cache every minute.</p>
            <CodeBlock language="redis" code={`HSET user:features:{u_abc123}
  avg_ctr_7d "0.032"
  click_count_30d "145"
  top_category "electronics"
  session_depth "3"
  last_click_hours "2.5"
  _updated_at "2026-03-14T10:05:00Z"
EXPIRE user:features:{u_abc123} 172800

HSET ad:features:{ad_001}
  historical_ctr "0.025"
  category "travel"
  creative_size "300x250"`} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <p>The impression record is always written, and the full feature vector is added only for a 10% hash sample of the impression id. The label join then waits 30 minutes for a click and uses a 24h window for conversions.</p>
            <CodeBlock language="json" code={`// ad-impressions (partition by user_id, RF=3)
{ "impression_id": "imp_77", "user_id": "u_abc", "ad_id": "ad_001", "position": 2,
  "p_click": 0.032, "model_version": "v47", "features": null }

// click-events (partition by user_id, RF=3)
{ "impression_id": "imp_77", "user_id": "u_abc", "ad_id": "ad_001", "click_timestamp": "2026-03-14T10:05:41Z" }`} />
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
          <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />
          <section>
            <h3>Model Redundancy</h3>
            <p>Two models stay warm in memory on every serving host, so a rollback never waits for a model to load.</p>
            <ul>
              <li><strong>Champion</strong>: current production model (v47)</li>
              <li><strong>Challenger</strong>: candidate model (v48), or last-known-good (v46) after a rollback</li>
            </ul>
            <p>A config flag selects the active model for routing:</p>
            <ContentTable headers={["Mode", "Routing"]} rows={[
              { Mode: "Normal", Routing: "Champion serves 100%" },
              { Mode: "Shadow", Routing: "Challenger scores 1% of requests, logged but never used" },
              { Mode: "Canary", Routing: "Champion 95%, challenger 5%" },
              { Mode: "Rollback", Routing: "Config flip makes the other model active, under 60 seconds" },
            ]} />
            <p>Scoring every request with both models would double the CPU cost, so only the shadow sample is dual scored.</p>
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
            <h3>Redis Cluster Architecture</h3>
            <p>The store holds 2 TB, but reads decide the size. At an assumed 100K reads per second per primary, 50M reads per second need about 500 primaries, so the shard count is driven by throughput, not memory. The key is hashed with a hash tag so only the user id decides the slot.</p>
            <FormulaList items={[
              { label: "Scale", formula: String.raw`1\mathrm{B\ users} \times 2\ \mathrm{KB} = 2\ \mathrm{TB\ online\ feature\ store}` },
              { label: "Redis Cluster", formula: String.raw`\sim 500\ \mathrm{primaries}\ (\sim 4\ \mathrm{GB\ each}) + 1\ \mathrm{replica\ each} = \sim 1{,}000\ \mathrm{nodes}` },
              { label: "Sharding", formula: String.raw`\mathrm{CRC16}(\texttt{u\_abc123})\ \bmod\ 16384 \rightarrow \mathrm{slot} \rightarrow \mathrm{shard}`, note: "Hash tag in braces." },
            ]} />
            <p>The read path for each call is:</p>
            <FlowList items={[
              { title: "Read user features (~0.5ms).", children: <><code>HGETALL user:features:{"{user_id}"}</code>, one Redis read.</> },
              { title: "Read ad features (~0.1ms).", children: "Use the in-process cache." },
              { title: "Compute context features (~0.1ms).", children: "Compute them in process." },
              { title: "Assemble the vector (~0.2ms).", children: "Assemble the 100 to 200 feature vector." },
            ]} />
            <p>The total fits the &lt; 2ms budget, with headroom for Redis p99.</p>
            <p>For hot users (bots or shared devices with huge traffic), the 60s local cache absorbs repeat reads. Rate-limit feature updates per user: if <code>user_id</code> is seen &gt; 100 times in a minute, skip the update.</p>
          </section>
          <section>
            <h3>Race Conditions in Online Feature Updates</h3>
            <p>Two races matter, a read racing a write and two writers racing each other.</p>
            <h4>Race 1: Flink writes while a prediction reads</h4>
            <p>Redis runs commands one at a time, so <code>HSET</code> and <code>HGETALL</code> never interleave. For several fields that must change together, use <code>MULTI/EXEC</code>.</p>
            <h4>Race 2: Two Flink workers update the same user</h4>
            <p>Partition Kafka by <code>user_id</code>. All events for one user go to one partition, one Flink subtask, a single writer.</p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip the bias and cold-start depth unless the interviewer pushes for staff level.</p>
                <ul className="minute-cut-list">
                  <li>State the 10ms budget and split it into 2ms features, 5ms inference and 3ms other (4 min)</li>
                  <li>Redis feature store with one user read, and training-serving consistency (6 min)</li>
                  <li>LightGBM then DCN on the top 50, and why calibration matters for bids (6 min)</li>
                  <li>Click feedback loop, negative downsampling and the delta model (5 min)</li>
                  <li>Canary, shadow and rollback for model versions (4 min)</li>
                </ul>
              </li>
              <li>Separate the online predict path (under 10ms) from offline training (batch on historical logs).</li>
              <li>Explain the feature store as the fix for training-serving skew, because skew silently degrades model quality.</li>
              <li>Start from a logistic regression or GBDT baseline before a deep model, which shows pragmatic engineering.</li>
              <li>Discuss exploration for new ads with no click history, for example Thompson sampling on about 1% of traffic.</li>
              <li>Mention model versioning, shadow deployment and canary before promoting a new model.</li>
              <li>Scope boundary: CTR prediction and calibration for the bid input are in scope, and full auction mechanics are in <Link prefetch={false} href="/system-design/problems/90-realtime-bidding-system" className="content-internal-link">Real-Time Bidding System</Link>. Under load, shedding follows <Link prefetch={false} href="/system-design/core-concepts/37-backpressure-and-load-shedding" className="content-internal-link">Backpressure and Load Shedding</Link>.</li>
              <li>Common pitfall: training on click labels without correcting for position bias, where top slots get clicks regardless of relevance.</li>
            </ul>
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
            <h3>LightGBM vs Deep Neural Network</h3>
            <p>The gain from a deep model is small per request but large in revenue, and it costs far more compute. All figures below are illustrative and should be measured on your own data.</p>
            <ContentTable
              headers={["Consideration", "LightGBM", "Deep & Cross Network (DCN-v2)"]}
              rows={[
                { Consideration: "Inference", LightGBM: "~1ms for 200 candidates (single CPU core)", "Deep & Cross Network (DCN-v2)": "~4ms for 50 candidates (GPU, batched)" },
                { Consideration: "Training", LightGBM: "~2 hours per 1B rows, so ~5 hours for a day of ~2.4B rows", "Deep & Cross Network (DCN-v2)": "~12 hours per 1B rows on 8 GPUs from scratch, so fine-tune daily from yesterday's checkpoint and rebuild weekly" },
                { Consideration: "AUC", LightGBM: "~0.785 (illustrative)", "Deep & Cross Network (DCN-v2)": "~0.795 (illustrative, +0.01 AUC is worth millions in revenue)" },
                { Consideration: "Best for", LightGBM: "Candidate scoring (fast, high recall)", "Deep & Cross Network (DCN-v2)": "Final ranking (accurate, only the top 50)" },
              ]}
            />
            <p>Two stages: LightGBM scores 200 candidates (~1ms) and DCN re-ranks the top 50 (~4ms) = ~5ms inference.</p>
          </section>
          <section>
            <h3>Negative Downsampling</h3>
            <p>With a CTR near 1%, most rows are negatives, which wastes compute and slows learning. Downsampling fixes this but shifts the predicted probabilities, so the correction below is required.</p>
            <p>CTR ~1% means ~99% negative rows (~99 negatives per positive). Keep <strong>all</strong> positives and 1 in 10 negatives (<Formula inline>{String.raw`w = 0.1`}</Formula>).</p>
            <FormulaList items={[
              { label: "Rows per day", formula: String.raw`216\mathrm{M\ positives} + 21.4\mathrm{B\ negatives} \times 0.1 \approx 2.4\mathrm{B\ rows}` },
              { label: "Correction", formula: String.raw`p_{\mathrm{calibrated}} = \frac{w \times p_{\mathrm{model}}}{w \times p_{\mathrm{model}} + 1 - p_{\mathrm{model}}}` },
              { label: "Example", formula: String.raw`p_{\mathrm{model}} = 0.1 \Rightarrow \frac{0.01}{0.01 + 0.9} \approx 0.011` },
            ]} />
            <p>Then fit isotonic regression on a held-out, non-downsampled slice. Typical ratios range from 1:10 to 1:20 for negatives kept.</p>
          </section>
          <section>
            <h3>Online Learning vs Daily Batch Retraining</h3>
            <p>Daily batch retraining is stable but up to a day behind, while online learning adapts within hours but risks catastrophic forgetting, so we combine them.</p>
            <p>The recommended hybrid uses a <strong>base model</strong> with a daily batch retrain (stable foundation) and a <strong>delta model</strong> with hourly online updates (captures recent trends).</p>
            <Formula>{String.raw`\mathrm{final\ score} = 0.7 \times \mathrm{base\_score} + 0.3 \times \mathrm{delta\_score}`}</Formula>
            <p>Then calibrate. Weekly, merge the delta into the base and start a fresh delta. If the delta&apos;s log loss on the last hour is worse than the base, shrink its weight toward 0, which falls back to the base model.</p>
          </section>
        </div>
      ),
    },
  ],
};
