import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";

const capacityRows = [
  { metric: "DAU", calculation: "Given (product assumption)", value: "500M" },
  { metric: "Videos in catalog", calculation: "Given (assumption documented in value)", value: "500M" },
  { metric: "Watches / day", calculation: "Given (assumption documented in value)", value: "5B" },
  { metric: "Recommendation requests / sec", calculation: "From Recommendation requests / day ÷ 86400 (+ peak factor in value)", value: "200K (homepage loads, up-next)" },
  { metric: "User feature vector size", calculation: "256 floats", value: "1 KB" },
  { metric: "Video feature vector size", calculation: "256 floats", value: "1 KB" },
  { metric: "User features total", calculation: "1B × 1 KB", value: "1 TB" },
  { metric: "Video features total", calculation: "500M × 1 KB", value: "500 GB" },
  { metric: "Model inference latency budget", calculation: "Given (assumption documented in value)", value: "< 50 ms" },
  { metric: "Pre-computed recs cache", calculation: "500M users × 100 recs × 8B", value: "400 GB" },
];

const homeRecsApi = `GET /api/v1/recommendations/home?limit=20&cursor={last}
Headers: X-User-Id: user-uuid, X-Context: { "device": "mobile", "time_zone": "America/New_York" }
Response: 200 OK
{
  "recommendations": [
    {
      "video_id": "vid-uuid",
      "title": "System Design: URL Shortener",
      "channel": "TechChannel",
      "thumbnail": "https://cdn.example.com/thumb/vid-uuid.webp",
      "duration": 1200,
      "view_count": 1200000,
      "published_at": "2025-03-10",
      "score": 0.95,
      "reason": "Because you watched 'System Design Interview Guide'",
      "source": "collaborative_filtering"
    }
  ]
}`;

const upNextApi = `GET /api/v1/recommendations/up-next?current_video={video_id}&watch_time=600&total_duration=1200
Response: 200 OK
{
  "up_next": {
    "video_id": "vid-next",
    "title": "System Design: API Rate Limiter",
    "reason": "Next in series",
    "autoplay_in_seconds": 5
  },
  "related": [...]
}`;

const similarApi = `GET /api/v1/recommendations/similar/{video_id}?limit=10
Response: 200 OK
{
  "similar": [
    {"video_id": "...", "title": "...", "similarity_score": 0.89, "reason": "Similar topic"}
  ]
}`;

const feedbackApi = `POST /api/v1/recommendations/feedback
{
  "video_id": "vid-uuid",
  "action": "not_interested",
  "reason": "already_watched"
}
Response: 200 OK`;

const redisRecs = `# User features (updated in near-real-time by Flink)
user_features:{user_id}  → Hash {
  embedding: binary(1024),
  preferred_categories: "tech,science,education",
  avg_watch_duration: 480,
  activity_level: "high",
  country: "US",
  language: "en",
  last_updated: 1710400000
}

# User's recent watch history
user_watch_history:{user_id}  → List [video_id_1, ..., video_id_50]

# Video features
video_features:{video_id}  → Hash {
  embedding: binary(1024),   duration: 1200, view_count: 1200000, like_ratio: 0.95, avg_watch_pct: 0.72
}
TTL: 86400

# Pre-computed similar videos (item-item)
similar:{video_id}  → List [vid_1, ..., vid_100]
TTL: 86400

# Cached recommendations per user
recs:{user_id}:{context}  → List [vid_1, ..., vid_100]
TTL: 300

# Trending videos
trending:global          → Sorted Set
trending:{category}      → Sorted Set
TTL: 900`;

const kafkaRecTopics = `Topic: watch-events          (user watch behavior → training data + real-time features)
Topic: recommendation-served  (what was shown → for CTR computation)
Topic: recommendation-clicked (what was clicked → for CTR computation)
Topic: video-published       (new video → needs embedding generation)
Topic: model-events          (model deployed, A/B test started/ended)`;

const ftRows = [
  { concern: "Feature store (Redis) down", solution: "Serve from pre-computed cached recommendations; degrade to trending/popular" },
  { concern: "FAISS index unavailable", solution: "Fall back to pre-computed similar videos + trending; skip ANN retrieval" },
  { concern: "Ranking model error", solution: "Circuit breaker → serve candidates by score from candidate generation (skip ranking)" },
  { concern: "Cold user (no history)", solution: "Trending + popular + category-based recommendations" },
  { concern: "Cold video (just uploaded)", solution: "Use content-based features (title, description, category) for initial embedding" },
  { concern: "Embedding drift", solution: "Daily retrain corrects drift; monitor embedding quality metrics" },
  { concern: "A/B test regression", solution: "Auto-rollback if treatment decreases avg watch time by > 2%" },
  { concern: "Thundering herd (homepage)", solution: "Pre-compute recommendations for active users every 5 minutes" },
];



const kafkaEventDesign = `Topic: watch-events
  Partitions: 256
  Partition key: user_id (preserves per-user watch sequence for feature updates)
  Retention: 7 days (training data replay)
  Replication factor: 3, min.insync.replicas: 2

Producer: video player SDK (idempotent producer)
  Event: { user_id, video_id, watch_pct, duration_sec, timestamp, device }

Consumer groups:
  1. realtime-features — Flink: update user_features:{user_id} + user_watch_history List (last 50)
  2. training-pipeline — batch to S3 → Spark feature engineering → weekly model retrain
  3. ctr-computer — join recommendation-served + recommendation-clicked for A/B metrics

Topic: video-published → trigger embedding generation + ANN index update
Topic: model-events → A/B framework auto-rollback on regression

Sync path: GET /recommendations reads Redis feature store + Faiss ANN < 50ms
Async path: watch events never block playback; near-real-time features < 5 min
DLQ: watch-events-dlq; alert when Flink lag > 300s`;

const commonApiErrors = buildApiErrors(["search"], []);
export const content: ProblemContent = {
  slug: "65-video-recommendation-engine",
  category: "machine-learning",
  difficulty: "hard",
  companies: ["Netflix", "Google", "ByteDance"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["20-stream-processing-basics", "12-caching-patterns-and-invalidation", "18-kafka-architecture-and-guarantees", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "65-video-recommendation-engine",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Two-stage retrieve (FAISS/candidates) + rank (ML). Pre-compute recs for active users.",
      "arch50": "Real-time feature updates from watch-events Kafka; cold start with trending.",
      "arch75": "Staff: 200K req/sec, 50ms inference budget, 400 GB pre-compute cache, diversity injection, A/B rollback."
    },
    "preamble": {
      "prompt": "Design a video recommendation engine for a YouTube-scale platform: home feed, up-next, similar videos, driven by user watch behavior and video embeddings.",
      "clarifyingQuestions": [
        { "question": "Homepage load QPS vs catalog size?", "why": "200K rec req/sec with 500M videos needs retrieval not brute force." },
        { "question": "Latency budget for ranking?", "why": "50ms inference budget splits retrieve vs rank phases." },
        { "question": "Cold start users and new videos?", "why": "Trending + content features until embeddings exist." },
        { "question": "Real-time vs batch feature refresh?", "why": "Watch-events stream updates user embedding near-real-time." }
      ],
      "inScope": ["Candidate retrieval (ANN)", "Ranking model", "User/video embeddings", "Pre-computed rec cache", "Cold start", "Feedback loop"],
      "outOfScope": ["GPU training cluster", "Content moderation", "Ad auction ranking"],
      "assumptions": ["500M DAU, 200K rec requests/sec, 50ms inference budget, 5B watches/day"]
    },
    "probes": [
      { "question": "Two-stage retrieve + rank?", "answer": "Stage 1: FAISS ANN on user embedding → top 500 candidates in <10ms. Stage 2: ranking model scores 500 → top 20 in <40ms. Cannot score 500M videos per request. Pre-filter by region/language subscribed.", "level": "senior" },
      { "question": "Pre-computed recommendations?", "answer": "Flink batch every 5 min for active users: write recs:{user_id}:{context} List 100 video_ids, TTL 300s. 500M users × 100 × 8B = 400 GB if all users — only DAU (~500M) hot subset in Redis. Homepage cache hit avoids retrieve+rank entirely.", "level": "senior" },
      { "question": "Real-time feature updates?", "answer": "watch-events Kafka → Flink updates user_features:{user_id} embedding and user_watch_history List (last 50). Near-real-time for up-next; home feed uses 5-min batch. Feature store Redis 1 KB per user × 1B users = 1 TB.", "level": "senior" },
      { "question": "Cold user / cold video?", "answer": "Cold user: trending:global Sorted Set + popular by country/language. Cold video: content embedding from title/description/category until watch data exists. similar:{video_id} pre-computed item-item nightly.", "level": "staff" },
      { "question": "Diversity injection?", "answer": "After ranking, MMR re-rank to avoid 20 same-channel videos. Max 3 per channel in top 20. Trade watch time for discovery — A/B measure session length.", "level": "staff" },
      { "question": "What breaks at 200K req/sec?", "answer": "Ranking model GPU pool exhausts on cache miss. FAISS shard hot. Mitigation: raise pre-compute coverage, serve trending on timeout, circuit-break ranker and return retrieval order.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1 — Trending + popular", "description": "Redis sorted sets by category; no personalization.", "components": ["Redis trending"], "trigger": "Product demands personalization" },
      { "phase": "Phase 2 — Retrieve + rank", "description": "FAISS + GBDT ranker; batch pre-compute for DAU.", "components": ["FAISS", "Ranker", "Flink batch"], "trigger": "200K req/sec" },
      { "phase": "Phase 3 — Real-time features + A/B", "description": "Streaming watch features, embedding refresh, auto-rollback on regression.", "components": ["Kafka watch-events", "Feature store", "A/B framework"], "trigger": "Up-next freshness; model regressions" }
    ],
    "operational": {
      "slos": [
        { "metric": "Home rec p99", "target": "< 50 ms", "rationale": "Page load budget" },
        { "metric": "Pre-compute freshness", "target": "< 5 min for active users", "rationale": "Reflect recent watches" },
        { "metric": "Availability degraded", "target": "Trending fallback < 100 ms", "rationale": "Never empty feed" }
      ],
      "incidents": [
        { "scenario": "FAISS index corrupt", "detection": "Nonsense recommendations", "mitigation": "Fallback similar lists + trending" },
        { "scenario": "Ranker latency spike", "detection": "p99 > 50ms", "mitigation": "Circuit break; retrieval-only" },
        { "scenario": "A/B model hurts watch time", "detection": ">2% drop", "mitigation": "Auto-rollback" }
      ],
      "costDrivers": ["FAISS RAM 500 GB video embeddings", "Redis 400 GB pre-compute", "GPU ranker pool", "Flink streaming"],
      "multiRegion": "Embeddings replicated; ranker regional; trending per country."
    }
  } as any,
  title: "Design a Video Recommendation Engine",
  order: 65,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer about the homepage latency budget and catalog size — you need the two-stage retrieve-then-rank funnel, not brute-force scoring.</p>
          <ul>
            <li><strong>Personalized recommendations</strong>: &quot;Videos you might like&quot; feed tailored to each user&apos;s watch history, likes, and preferences</li>
            <li><strong>&quot;Up Next&quot; recommendation</strong>: After watching a video, suggest what to watch next (autoplay)</li>
            <li><strong>Homepage feed</strong>: Curated mix of trending, personalized, and fresh content</li>
            <li><strong>Similar videos</strong>: &quot;Because you watched X&quot;: find videos related to a specific video</li>
            <li><strong>Category/topic recommendations</strong>: &quot;Trending in Technology&quot;, &quot;Popular in Music&quot;</li>
            <li><strong>New user cold start</strong>: Recommend popular/trending content for users with no history</li>
            <li><strong>Explain recommendations</strong>: &quot;Recommended because you watched System Design Interview&quot;</li>
            <li><strong>Feedback loop</strong>: Incorporate explicit (like/dislike) and implicit (watch time, skip) signals</li>
            <li><strong>Diversity</strong>: Avoid filter bubble; include exploratory recommendations</li>
            <li><strong>Real-time updates</strong>: Recommendation changes within minutes of new user behavior</li>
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
          <p>Watch time — not click-through rate — is the north star metric interviewers expect you to name. Call out the exploration/exploitation trade-off early: pure personalization creates filter bubbles; diversity and new-creator fairness are product constraints that shape ranking features.</p>
          <ul>
            <li><strong>Low Latency</strong>: Recommendations served in &lt; 200 ms</li>
            <li><strong>Scalability</strong>: 1B+ users, 500M+ videos, 5B+ watches/day</li>
            <li><strong>Freshness</strong>: Newly uploaded videos appear in recommendations within 1 hour</li>
            <li><strong>Quality</strong>: Increase average watch time per session (the north star metric)</li>
            <li><strong>Diversity</strong>: No more than 30% of recommendations from same creator/category</li>
            <li><strong>Fairness</strong>: New creators&apos; content gets a fair chance (exploration vs exploitation)</li>
            <li><strong>Availability</strong>: 99.99%: recommendations are the main UI; failure = blank homepage</li>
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
          <p>You cannot score 500M videos per request — size the candidate funnel instead. The numbers below justify ANN retrieval of ~500 candidates followed by a ranking model, not brute-force scoring.</p>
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
            <p className="text-sm text-muted">In the room: name the two-stage funnel before drawing — you cannot score 500M videos per homepage request; ANN retrieve then rank ~500.</p>
          </div>

          <p>In the interview, name the two-stage funnel before drawing: candidate generation (ANN, ~500 items, &lt;10ms) then ranking (cross-network model, &lt;40ms). Everything else — training, feature backfill, A/B tests — stays async via Kafka.</p>
          <p>
            A YouTube-scale recommendation engine cannot score 500M videos per homepage load — it must funnel
            the catalog through candidate retrieval (ANN on embeddings) into a ranking model that scores only
            hundreds of candidates in under 50ms.
          </p>
          <p>
            Active users get pre-computed feeds refreshed every few minutes; cold-start users and cache misses
            fall back to trending and content-based signals. Watch events stream through Kafka to keep user
            features fresh without blocking playback or the read path.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Two-Stage Architecture: Candidate Generation → Ranking",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            The synchronous request path is a two-stage funnel: Stage 1 retrieves ~500 candidates from a FAISS
            ANN index in under 10ms; Stage 2 runs a cross-network ranking model on that shortlist in under 40ms.
            Everything else — feature updates, model training, A/B experiments — stays off the hot path via Kafka.
          </p>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              Watch behavior is the lifeblood of personalization. The player SDK emits idempotent watch events;
              Flink consumers update the Redis feature store in near real time while a separate training pipeline
              batches historical data for nightly model retrains.
            </p>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Embedding-Based Retrieval & ANN Search",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            User and video embeddings live in a shared 256-dim vector space. The two-tower model trains offline so that
            dot(user_emb, video_emb) correlates with watch probability — this is what makes ANN search possible at
            500M-video scale. Without separate towers you cannot pre-compute embeddings and search in sub-10ms.
          </p>
          <CodeBlock code={`User and video embeddings in 256-dim vector space.

Two-Tower Model training:
  User tower: user_id embedding + avg watched video embeddings + demographics
  Video tower: video_id embedding + title embedding + category + channel
  Objective: Maximize dot(user_emb, pos_video_emb) - dot(user_emb, neg_video_emb)

ANN Index (FAISS IVF-PQ):
  500M videos × 256 × 4 bytes = 512 GB raw → compressed to 32 GB with IVF-PQ
  IVF: cluster into 4096 groups → search nearest 50 groups
  PQ: compress each vector to 64 bytes (16× compression)
  Query time: < 5 ms per user embedding → serves 200K QPS across 10 replicas`} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Near-Real-Time Feature Updates",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Recommendations feel fresh when user features update within minutes of a watch event. The streaming path
            below updates lightweight features in Redis; the heavy two-tower retrain runs nightly and rebuilds the FAISS index.
          </p>
          <CodeBlock code={`User watches a video at 3:00 PM. By 3:05 PM, recommendations reflect this.

Pipeline:
  1. User finishes video → watch event to Kafka
  2. Flink streaming job:
     a. Update user's recent watch history (last 50)
     b. Update user interest vector (exponential moving average)
     c. Lightweight user embedding update (avg of last 50 watched)
     d. Update video stats (views, avg_watch_pct)
  3. Next recommendation request (< 5 min later) uses updated features

Full model retraining (daily):
  Spark job: extract all watch events from last 30 days
  Train two-tower model on GPU cluster (4-8 hours)
  Generate new embeddings for ALL users and videos
  Build new FAISS index → blue-green deployment swap`} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Post-Ranking Filters — Diversity & Quality",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            The ranking model optimizes engagement; post-ranking filters enforce product constraints — diversity,
            freshness, quality floors, and business rules — so the feed does not become a monoculture of one channel.
          </p>
          <CodeBlock code={`After ranking model outputs top 100 scored candidates:

1. Diversity filter: Max 3 videos per channel, 30% per category. MMR algorithm.
2. Freshness boost: < 24h old → 1.2×, < 7 days → 1.1×
3. Quality filter: Remove < 40% avg watch pct, high dislike ratio, flagged content
4. Explore vs Exploit: 90% exploitation + 10% exploration (ε-greedy)
5. Business rules: Inject ads, boost premium, suppress blocked creators
6. Dedup: Remove watched, too-similar (pHash), reuploads`} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Cold Start for New Users & New Videos",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Cold start is where most recommendation systems fail in interviews — you need a deliberate fallback ladder
            (trending → content-based → collaborative) that hands off to personalization as watch history accumulates.
          </p>
          <CodeBlock code={`New User:
  - Onboarding: select interests → initialize interest vector
  - Fallback: popular by country, language, time of day, referral source
  - Progressive: 80% popular → 40% → 10% as watch history accumulates

New Video:
  - Content-based embedding from title/description/tags (BERT → 256-dim)
  - Channel prior: inherit channel's avg engagement metrics
  - Exploration allocation: 10% slots for < 24h old videos
  - Multi-armed bandit (Thompson Sampling): learn CTR after ~1000 impressions
  - Blend: blended_emb = α × content_emb + (1-α) × collab_emb (α decays from 1.0 to 0.2)`} />
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <p>
            Home feed, up-next, similar videos, and explicit feedback each hit the same retrieval-and-rank
            pipeline with different context headers. The examples below show the response shapes interviewers
            expect — note the <code>reason</code> field for explainability and <code>source</code> for debugging
            which candidate generator produced each item.
          </p>
          <section>
            <>
              <h4>Get Home Feed Recommendations</h4>
              <CodeBlock code={homeRecsApi} />
              <h4>Get Up Next</h4>
              <CodeBlock code={upNextApi} />
              <h4>Get Similar Videos</h4>
              <CodeBlock code={similarApi} />
              <h4>Send Feedback</h4>
              <CodeBlock code={feedbackApi} />
            </>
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
          <p>
            Redis serves double duty as a real-time feature store and a recommendation cache. User and video
            embeddings, watch history, pre-computed similar-video lists, and per-context recommendation caches
            all live here with TTLs tuned to freshness vs memory cost. Kafka topics on the right feed the
            training loop and CTR measurement without touching the synchronous read path.
          </p>
          <h4>Redis: Feature Store + Cache</h4>
          <CodeBlock code={redisRecs} />
          <h4>Kafka Topics</h4>
          <CodeBlock code={kafkaRecTopics} />
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />,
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
                  <li>Two-stage funnel: ANN retrieve ~500, rank top 20 (5 min)</li>
                  <li>Two-tower model for Stage 1 embeddings + FAISS (6 min)</li>
                  <li>Cross-network ranker on shortlist with Redis features (5 min)</li>
                  <li>Pre-compute recs every 5 min for active users (5 min)</li>
                  <li>Cold start: trending + content features; diversity injection (4 min)</li>
                </ul>
              </li>
              <li>Frame as a two-stage funnel: candidate generation (billions → hundreds) then ranking (hundreds → 20) — never rank the full catalog per request.</li>
              <li>Explain the two-tower model for Stage 1: offline user/video embeddings with ANN search (FAISS/ScaNN) for sub-10 ms retrieval.</li>
              <li>Cover Stage 2 cross-network ranking on ~200 candidates with fresh features from a Flink-updated feature store in Redis.</li>
              <li>Discuss the hybrid pre-compute pattern: refresh base recs every 4 hours, re-rank on request with real-time watch signals.</li>
              <li>Mention feedback loop: implicit signals (watch time, skip) weighted over CTR to avoid clickbait — log everything for model retraining.</li>
              <li>Address filter bubble: ε-greedy exploration and diversity constraints (max 3 per channel, 30% per category).</li>
              <li>Common pitfall: using a cross-network model for candidate generation — it cannot ANN-search and requires per-pair inference at billion scale.</li>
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
          <p>Recommendation systems trade model accuracy against inference latency — two-tower retrieval vs cross-network ranking is the core fork.</p>
          <section>
            <h3>Two-Tower vs Cross-Network</h3>
            <p>
              Stage 1 and Stage 2 require different model architectures. A two-tower model pre-computes separate
              user and video embeddings offline so FAISS can ANN-search billions of videos — but it cannot model
              rich cross-features between user and item. A cross-network ranker handles that interaction modeling
              on ~500 candidates per request. YouTube&apos;s production stack uses both: two-tower for retrieval,
              Wide &amp; Deep for ranking.
            </p>
            <CodeBlock code={`Two-Tower Model (candidate generation):
  ✓ Offline computation, ANN-searchable, scales to billions
  ✗ Limited interaction modeling (no cross-features)
  
Cross-Network (ranking):
  ✓ Models complex feature interactions
  ✗ Requires per-pair forward pass (1000 inferences/request)
  ✗ Can't do ANN search

YouTube's architecture: Two-Tower (Stage 1) + Wide & Deep (Stage 2)`} />
          </section>
          <section>
            <h3>Watch Time vs CTR</h3>
            <p>
              Optimizing click-through rate alone rewards clickbait — users click but leave immediately. Watch time
              and watch percentage better capture satisfaction but bias toward long videos. Production systems use
              a multi-objective blend weighted by likes, shares, and dislikes.
            </p>
            <CodeBlock code={`CTR: Maximize P(click) → clickbait wins, low satisfaction
Watch Time: Maximize E[watch_time] → rewards engaging content
  ✗ Bias toward long videos (60 min × 50% = 30 > 5 min × 100% = 5)

Best: E[watch_time × watch_percentage] + multi-objective
YouTube 2019+: w1×E[watch_time] + w2×P(like) + w3×P(share) - w4×P(dislike)`} />
          </section>
          <section>
            <h3>Batch Pre-Computation vs Real-Time Inference</h3>
            <p>
              Pure real-time inference at 200K req/sec exhausts GPU pools. The hybrid pattern pre-computes a base
              candidate list every few hours, then re-ranks on request with Flink-updated features — achieving
              sub-15ms latency with near-real-time personalization.
            </p>
            <CodeBlock code={`Hybrid approach ⭐ (YouTube/Netflix):
  1. Pre-compute "base" recs every 4 hours (recs_base:{user_id} → top 200)
  2. Real-time personalization on request:
     - Read base from Redis
     - Fetch fresh user features (Flink-updated)
     - Re-rank 200 candidates with latest features (fast)
     - Apply post-rank filters
  3. If base stale → trigger full pipeline, show cached while computing
  
  Result: < 15 ms latency with near-real-time personalization`} />
          </section>
          <section>
            <h3>Filter Bubble Prevention</h3>
            <p>
              Engagement-only ranking creates filter bubbles. ε-greedy exploration, Thompson Sampling on uncertain
              predictions, and hard diversity constraints (max 3 videos per channel, 30% per category) trade a
              small amount of watch time for discovery and creator fairness.
            </p>
            <CodeBlock code={`Strategies:
1. ε-greedy: 10% random high-quality content
2. Thompson Sampling: explore where model is uncertain
3. Contextual Bandits: learn when to explore
4. Interest expansion: suggest boundary topics
5. Diversity constraints: max 3 per channel, 30% per category, min 2 fresh`} />
          </section>
        </div>
      ),
    },
  ],
};
