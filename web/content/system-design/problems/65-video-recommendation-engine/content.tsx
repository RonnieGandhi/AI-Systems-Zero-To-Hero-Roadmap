import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList, Formula, FormulaList } from "@/content/components";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

const capacityRows = [
  { metric: "DAU", calculation: "Given (product assumption)", value: "500M" },
  { metric: "Videos in catalog", calculation: "Given (assumption documented in value)", value: "500M" },
  { metric: "Watches / day", calculation: "Given (assumption documented in value)", value: "5B" },
  { metric: "Recommendation requests / sec", calculation: "From Recommendation requests / day ÷ 86400 (+ peak factor in value)", value: "200K (homepage loads, up-next)" },
  { metric: "User feature vector size", calculation: "256 floats", value: "1 KB" },
  { metric: "Video feature vector size", calculation: "256 floats", value: "1 KB" },
  { metric: "User features total", calculation: "1B x 1 KB", value: "1 TB" },
  { metric: "Video features total", calculation: "500M x 1 KB", value: "500 GB" },
  { metric: "Model inference latency budget", calculation: "Given (assumption documented in value)", value: "< 50 ms" },
  { metric: "Pre-computed recs cache", calculation: "500M users x 100 recs x 8B", value: "400 GB" },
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
"user_features:{user_id}":
  type: Hash
  embedding: binary(1024)
  preferred_categories: "tech,science,education"
  avg_watch_duration: 480
  activity_level: "high"
  country: "US"
  language: "en"
  last_updated: 1710400000

# User's recent watch history
"user_watch_history:{user_id}":
  type: List
  value: "[video_id_1, ..., video_id_50]"

# Video features
"video_features:{video_id}":
  type: Hash
  embedding: binary(1024)
  duration: 1200
  view_count: 1200000
  like_ratio: 0.95
  avg_watch_pct: 0.72
  TTL: 86400

# Pre-computed similar videos (item-item)
"similar:{video_id}":
  type: List
  value: "[vid_1, ..., vid_100]"
  TTL: 86400

# Cached recommendations per user
"recs:{user_id}:{context}":
  type: List
  value: "[vid_1, ..., vid_100]"
  TTL: 300

# Trending videos
"trending:global":
  type: Sorted Set
  TTL: 900
"trending:{category}":
  type: Sorted Set
  TTL: 900`;

const kafkaRecTopics = `watch-events: user watch behavior → training data + real-time features
recommendation-served: what was shown → for CTR computation
recommendation-clicked: what was clicked → for CTR computation
video-published: new video → needs embedding generation
model-events: model deployed, A/B test started/ended`;

const ftRows = [
  { concern: "Feature store (Redis) down", solution: "Serve from pre-computed cached recommendations and degrade to trending/popular" },
  { concern: "FAISS index unavailable", solution: "Fall back to pre-computed similar videos + trending and skip ANN retrieval" },
  { concern: "Ranking model error", solution: "Open the circuit breaker, then serve candidates by score from candidate generation (skip ranking)" },
  { concern: "Cold user (no history)", solution: "Trending + popular + category-based recommendations" },
  { concern: "Cold video (just uploaded)", solution: "Use content-based features (title, description, category) for initial embedding" },
  { concern: "Embedding drift", solution: "Daily retrain corrects drift, and embedding quality metrics are monitored" },
  { concern: "A/B test regression", solution: "Auto-rollback if treatment decreases avg watch time by > 2%" },
  { concern: "Thundering herd (homepage)", solution: "Pre-compute recommendations for active users every 5 minutes" },
];

const kafkaEventDesign = `topic: watch-events
  partitions: 256
  partition_key: user_id  # preserves per-user watch sequence for feature updates
  retention: 7 days       # training data replay
  replication.factor: 3
  min.insync.replicas: 2

producer: video player SDK (idempotent producer)
  event: "{ user_id, video_id, watch_pct, duration_sec, timestamp, device }"

consumer_groups:
  realtime-features: Flink updates user_features:{user_id} and user_watch_history List (last 50)
  training-pipeline: batch to S3, followed by Spark feature engineering and weekly model retrain
  ctr-computer: join recommendation-served and recommendation-clicked for A/B metrics

related_topics:
  video-published: triggers embedding generation and ANN index update
  model-events: A/B framework automated rollback upon metric regression

sync_path: GET /recommendations reads Redis feature store and Faiss ANN in under 50ms
async_path: watch events never block playback, and near-real-time features update in under 5 minutes
dlq: watch-events-dlq, with alerts when Flink consumer lag exceeds 300s`;

export const content: ProblemContent = {
  slug: "65-video-recommendation-engine",
  quickCard: {
    kind: "hld",
    archetype: "A read-heavy funnel where scoring 500M videos per request is impossible, so cheap ANN retrieval shortlists candidates for a heavier ranker.",
    decisions: [
      { choice: "Two-tower embeddings with FAISS IVF-PQ retrieval", why: "Vectors are precomputed offline, so ANN returns about 500 candidates in under 10ms. A cross-network cannot be indexed." },
      { choice: "Cross-network ranker on the shortlist only", why: "It models user-item interactions in under 40ms but needs one forward pass per pair, so it never sees the full catalog." },
      { choice: "Precompute recs every 5 minutes for active users", why: "A hit on `recs:{user_id}:{context}` with a 300s TTL skips retrieval and ranking and blunts the homepage thundering herd." },
      { choice: "Flink updates features from Kafka watch-events", why: "Watch history and a light user embedding refresh in Redis within minutes, while two-tower retraining stays nightly." },
      { choice: "Post-rank diversity and exploration filters", why: "MMR caps 3 videos per channel and 30% per category, and epsilon-greedy adds 10% exploration, trading watch time for discovery." },
    ],
    numbers: [
      { label: "recommendation requests per second", value: "200K" },
      { label: "videos in the catalog", value: "500M" },
      { label: "model inference latency budget", value: "< 50 ms" },
      { label: "pre-computed recs cache", value: "400 GB" },
    ],
    failures: [
      { what: "Ranking model errors or latency spikes", fix: "A circuit breaker skips ranking and serves candidates in retrieval score order, so the feed is never blank." },
      { what: "FAISS index is unavailable or corrupt", fix: "Skip ANN retrieval and serve precomputed `similar:{video_id}` lists plus trending." },
      { what: "A new model quietly hurts watch time", fix: "The A/B framework auto-rolls back when treatment cuts average watch time by more than 2%." },
    ],
    followUps: [
      "How do you recommend for a brand new user or a video uploaded minutes ago?",
      "Why optimize watch time instead of click-through rate?",
      "What breaks first at 10x requests, and how do you protect the ranker?",
    ],
  },
  category: "machine-learning",
  difficulty: "hard",
  companies: ["Netflix", "Google", "ByteDance"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["20-stream-processing-basics", "12-caching-patterns-and-invalidation", "18-kafka-architecture-and-guarantees", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "65-video-recommendation-engine",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Two-stage retrieve with FAISS candidates and rank with ML, pre-computing recommendations for active users.",
      "arch50": "Real-time feature updates from Kafka watch-events, with cold start fallback to trending content.",
      "arch75": "Staff: 200K req/sec, 50ms inference budget, 400 GB pre-compute cache, diversity injection, and A/B rollback."
    },
    "preamble": {
      "prompt": "Design a video recommendation engine for a YouTube-scale platform: home feed, up-next, similar videos, driven by user watch behavior and video embeddings.",
      "clarifyingQuestions": [
        { "question": "Homepage load QPS vs catalog size?", "why": "Serving 200K recommendation requests per second across 500M videos requires two-stage retrieval rather than brute-force scoring." },
        { "question": "Latency budget for ranking?", "why": "50ms inference budget splits retrieve vs rank phases." },
        { "question": "Cold start users and new videos?", "why": "Trending + content features until embeddings exist." },
        { "question": "Real-time vs batch feature refresh?", "why": "Watch-events stream updates user embedding near-real-time." }
      ],
      "inScope": ["Candidate retrieval (ANN)", "Ranking model", "User/video embeddings", "Pre-computed rec cache", "Cold start", "Feedback loop"],
      "outOfScope": ["GPU training cluster", "Content moderation", "Ad auction ranking"],
      "assumptions": ["500M DAU, 200K rec requests/sec, 50ms inference budget, 5B watches/day"]
    },
    "probes": [
      { "question": "Two-stage retrieve + rank?", "answer": "Stage 1 uses FAISS ANN on the user embedding to retrieve top 500 candidates in under 10ms. Stage 2 runs a ranking model that scores those 500 down to the top 20 in under 40ms. Scoring 500M videos per request is impossible, so the engine pre-filters by region, language, and subscribed channels.", "level": "senior" },
      { "question": "Pre-computed recommendations?", "answer": "A Flink batch job runs every 5 minutes for active users to populate recs:{user_id}:{context} with 100 video IDs at a 300s TTL. Storing 100 entries at 8 bytes across 500M users requires roughly 400 GB, keeping only the hot DAU subset in Redis. Cache hits on the homepage bypass retrieval and ranking entirely.", "level": "senior" },
      { "question": "Real-time feature updates?", "answer": "Watch events published to Kafka feed a Flink job that updates user_features:{user_id} embeddings and the last 50 entries in user_watch_history. This near-real-time update powers up-next suggestions, while the homepage uses 5-minute batch refreshes. The Redis feature store uses 1 KB per user across 1B users, totaling 1 TB.", "level": "senior" },
      { "question": "Cold user / cold video?", "answer": "Cold users receive trending:global sorted sets and popular videos partitioned by country and language. Cold videos rely on content embeddings generated from title, description, and category until watch signals accumulate, with similar:{video_id} pre-computed nightly.", "level": "staff" },
      { "question": "Diversity injection?", "answer": "After ranking, Maximal Marginal Relevance (MMR) re-ranks candidates to avoid clustering 20 videos from the same channel, capping any single channel at 3 videos in the top 20. This trades immediate watch time for catalog discovery, evaluated via session length A/B tests.", "level": "staff" },
      { "question": "What breaks at 200K req/sec?", "answer": "At 200K requests per second, ranking model GPU pools can exhaust on cache misses, or FAISS shards may turn hot. Mitigate by increasing pre-compute cache coverage, serving trending fallbacks on timeout, and circuit-breaking the ranker to return candidate retrieval ordering.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1: Trending and Popular", "description": "Redis sorted sets by category with no personalization.", "components": ["Redis trending"], "trigger": "Product demands personalization" },
      { "phase": "Phase 2: Retrieve and Rank", "description": "FAISS + GBDT ranker with batch pre-compute for DAU.", "components": ["FAISS", "Ranker", "Flink batch"], "trigger": "200K req/sec" },
      { "phase": "Phase 3: Real-Time Features and A/B Testing", "description": "Streaming watch features, embedding refresh, auto-rollback on regression.", "components": ["Kafka watch-events", "Feature store", "A/B framework"], "trigger": "Up-next freshness and model regressions" }
    ],
    "operational": {
      "slos": [
        { "metric": "Home rec p99", "target": "< 50 ms", "rationale": "Page load budget" },
        { "metric": "Pre-compute freshness", "target": "< 5 min for active users", "rationale": "Reflect recent watches" },
        { "metric": "Availability degraded", "target": "Trending fallback < 100 ms", "rationale": "Never empty feed" }
      ],
      "incidents": [
        { "scenario": "FAISS index corrupt", "detection": "Nonsense recommendations", "mitigation": "Fallback similar lists + trending" },
        { "scenario": "Ranker latency spike", "detection": "p99 > 50ms", "mitigation": "Circuit break and use retrieval-only recommendations" },
        { "scenario": "A/B model hurts watch time", "detection": ">2% drop", "mitigation": "Auto-rollback" }
      ],
      "costDrivers": ["FAISS RAM 500 GB video embeddings", "Redis 400 GB pre-compute", "GPU ranker pool", "Flink streaming"],
      "multiRegion": "Embeddings are replicated, the ranker is regional and trending is per country."
    }
  },
  title: "Design a Video Recommendation Engine",
  order: 65,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer about the homepage latency budget and catalog size. Serving recommendations across massive catalogs requires a two-stage funnel comprising candidate retrieval followed by heavy ranking, rather than brute-force scoring. The engine works in close coordination with the <Link prefetch={false} href="/system-design/problems/60-video-transcoding-pipeline" className="content-internal-link">Video Transcoding Pipeline</Link> for content ingestion and the <Link prefetch={false} href="/system-design/problems/64-podcast-delivery-platform" className="content-internal-link">Podcast Delivery Platform</Link> for cross-media syndication patterns.</p>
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
          <p>Watch time, rather than click-through rate alone, is the north-star metric interviewers expect you to prioritize. Introduce the exploration vs exploitation tradeoff early: pure personalization risks filter bubbles, whereas catalog diversity and new-creator fairness serve as product constraints that shape ranking features.</p>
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
          <p>Scoring 500M videos per request is computationally prohibitive, which is why system capacity hinges on the candidate funnel. The calculations below demonstrate why approximate nearest neighbor (ANN) retrieval of roughly 500 candidates followed by a specialized ranking model is required instead of brute-force scoring.</p>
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
            <p className="text-sm text-muted">In the room: name the two-stage funnel before drawing. Explain that you cannot score 500M videos per homepage request, so you must use ANN retrieval to shortlist roughly 500 candidates before ranking.</p>
          </div>

          <p>In the interview, define the two-stage funnel before drawing: candidate generation using ANN retrieval (approximately 500 items in under 10ms), followed by ranking using a cross-network model (under 40ms). Supporting operations such as training, feature backfills, and A/B experiments remain asynchronous via Kafka.</p>
          <p>
            A YouTube-scale recommendation engine cannot score 500M videos per homepage load. It must funnel
            the catalog through candidate retrieval on embeddings into a ranking model that scores only
            hundreds of candidates in under 50ms.
          </p>
          <p>
            Active users receive pre-computed feeds refreshed every few minutes, while cold-start users and cache misses
            fall back to trending and content-based signals. Watch events stream through Kafka to keep user
            features fresh without blocking video playback or the primary read path.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Two-Stage Architecture: Candidate Generation to Ranking",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Two-Stage Retrieval and Ranking Funnel</h3>
            <p>
              The synchronous request path operates as a two-stage funnel: Stage 1 retrieves approximately 500 candidates from a FAISS
              ANN index in under 10ms, while Stage 2 runs a cross-network ranking model on that shortlist in under 40ms.
              All other processes, including feature updates, model training, and A/B experiments, remain off the hot path via Kafka.
            </p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              Watch behavior is the lifeblood of personalization. The player SDK emits idempotent watch events,
              and Flink consumers update the Redis feature store in near real time while a separate training pipeline
              batches historical data for nightly model retrains.
            </p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Embedding-Based Retrieval and ANN Search",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Embedding-Based Retrieval and ANN Search</h3>
            <p>
              User and video embeddings reside in a shared 256-dimensional vector space. The two-tower model trains offline so that the
              dot product of user and video embeddings correlates directly with watch probability. This mathematical alignment enables ANN search at
              500M-video scale. Without separate user and item towers, pre-computing embeddings and searching in sub-10ms would be impossible.
            </p>
            <p>User and video embeddings in 256-dim vector space.</p>
            <h4>Two-Tower Model training</h4>
            <ul>
              <li><strong>User tower</strong>: <code>user_id</code> embedding + avg watched video embeddings + demographics</li>
              <li><strong>Video tower</strong>: <code>video_id</code> embedding + title embedding + category + channel</li>
            </ul>
            <p><strong>Objective</strong>:</p>
            <Formula>{String.raw`\max\left(\mathrm{dot}(\mathrm{user\_emb}, \mathrm{pos\_video\_emb}) - \mathrm{dot}(\mathrm{user\_emb}, \mathrm{neg\_video\_emb})\right)`}</Formula>
            <h4>ANN Index (FAISS IVF-PQ)</h4>
            <Formula>{String.raw`500\mathrm{M\ videos} \times 256 \times 4\ \mathrm{bytes} = 512\ \mathrm{GB\ raw} \rightarrow 32\ \mathrm{GB\ with\ IVF\text{-}PQ}`}</Formula>
            <ul>
              <li><strong>IVF</strong>: cluster into 4096 groups, then search the nearest 50 groups</li>
              <li><strong>PQ</strong>: compress each vector to 64 bytes (16x compression)</li>
              <li><strong>Query time</strong>: &lt; 5 ms per user embedding, serving 200K QPS across 10 replicas</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Near-Real-Time Feature Updates",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Near-Real-Time Feature Updates</h3>
            <p>
              Recommendations feel fresh when user features update within minutes of a watch event. The streaming path
              updates lightweight features in Redis, while the heavy two-tower retraining job runs nightly and rebuilds the FAISS index.
            </p>
            <p>User watches a video at 3:00 PM. By 3:05 PM, recommendations reflect this.</p>
            <FlowList items={[
              { title: "Emit the watch event", children: "When the user finishes a video, send a watch event to Kafka." },
              { title: "Update recent history", children: "Flink streaming job updates user's recent watch history (last 50)." },
              { title: "Update interests", children: "Update user interest vector (exponential moving average)." },
              { title: "Refresh the embedding", children: "Lightweight user embedding update (avg of last 50 watched)." },
              { title: "Update video statistics", children: <>Update video stats (views, <code>avg_watch_pct</code>).</> },
              { title: "Serve fresh recommendations", children: "Next recommendation request (< 5 min later) uses updated features." },
            ]} />
            <h4>Full model retraining (daily)</h4>
            <FlowList items={[
              { title: "Extract training data", children: "Spark job: extract all watch events from last 30 days." },
              { title: "Train", children: "Train two-tower model on GPU cluster (4-8 hours)." },
              { title: "Generate embeddings", children: "Generate new embeddings for ALL users and videos." },
              { title: "Deploy the index", children: "Build a new FAISS index, then swap it in through a blue-green deployment." },
            ]} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Post-Ranking Filters: Diversity and Quality",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Post-Ranking Filters: Diversity and Quality</h3>
            <p>
              The ranking model optimizes engagement, while post-ranking filters enforce essential product constraints such as diversity,
              freshness, quality floors, and business rules so the feed does not devolve into a monoculture from a single channel.
            </p>
            <p>After ranking model outputs top 100 scored candidates:</p>
            <FlowList items={[
              { title: "Diversity filter", children: "Max 3 videos per channel, 30% per category. MMR algorithm." },
              { title: "Freshness boost", children: "Boost videos less than 24h old by 1.2x and videos less than 7 days old by 1.1x." },
              { title: "Quality filter", children: "Remove < 40% avg watch pct, high dislike ratio, flagged content." },
              { title: "Explore vs Exploit", children: "90% exploitation + 10% exploration (ε-greedy)." },
              { title: "Business rules", children: "Inject ads, boost premium, suppress blocked creators." },
              { title: "Dedup", children: "Remove watched, too-similar (pHash), reuploads." },
            ]} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Cold Start for New Users and New Videos",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Cold Start for New Users and New Videos</h3>
            <p>
              Cold start is where many recommendation system designs stumble in interviews. Address this with a deliberate fallback ladder
              (trending content, followed by content-based heuristics, and finally collaborative filtering) that gradually hands off to full personalization as watch history accumulates.
            </p>
            <h4>New User</h4>
            <ul>
              <li><strong>Onboarding</strong>: select interests to initialize the interest vector</li>
              <li><strong>Fallback</strong>: popular by country, language, time of day, referral source</li>
              <li><strong>Progressive</strong>: popular content falls from 80% to 40% and then 10% as watch history accumulates</li>
            </ul>
            <h4>New Video</h4>
            <ul>
              <li>Content-based embedding from title/description/tags (BERT produces 256 dimensions)</li>
              <li><strong>Channel prior</strong>: inherit channel&apos;s avg engagement metrics</li>
              <li><strong>Exploration allocation</strong>: 10% slots for &lt; 24h old videos</li>
              <li><strong>Multi-armed bandit (Thompson Sampling)</strong>: learn CTR after ~1000 impressions</li>
            </ul>
            <p><strong>Blend</strong> (α decays from 1.0 to 0.2):</p>
            <Formula>{String.raw`\mathrm{blended\_emb} = \alpha \times \mathrm{content\_emb} + (1-\alpha) \times \mathrm{collab\_emb}`}</Formula>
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
            <h3>Recommendation Endpoints</h3>
            <p>
              Home feed, up-next, similar videos, and explicit feedback each hit the same retrieval and ranking
              pipeline with different context headers. The examples below show the response shapes interviewers
              expect, including the <code>reason</code> field for explainability and <code>source</code> for debugging
              which candidate generator produced each item.
            </p>
            <h4>Get Home Feed Recommendations</h4>
            <CodeBlock language="http" code={homeRecsApi} />
            <h4>Get Up Next</h4>
            <CodeBlock language="http" code={upNextApi} />
            <h4>Get Similar Videos</h4>
            <CodeBlock language="http" code={similarApi} />
            <h4>Send Feedback</h4>
            <CodeBlock language="http" code={feedbackApi} />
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
            <h3>Redis: Feature Store and Cache</h3>
            <p>
              Redis serves double duty as a real-time feature store and a recommendation cache. User and video
              embeddings, watch history, pre-computed similar-video lists, and per-context recommendation caches
              all live here with TTLs tuned to freshness vs memory cost. Kafka topics feed the
              training loop and CTR measurement without touching the synchronous read path.
            </p>
            <CodeBlock language="yaml" code={redisRecs} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock language="yaml" code={kafkaRecTopics} />
          </section>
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
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50 and arch75 depth unless interviewing for a staff-level role.</p>
                <ul className="minute-cut-list">
                  <li>Two-stage funnel: ANN retrieval of roughly 500 candidates, ranking the top 20 (5 min)</li>
                  <li>Two-tower model for Stage 1 embeddings and FAISS vector indexing (6 min)</li>
                  <li>Cross-network ranker on shortlisted candidates using Redis feature stores (5 min)</li>
                  <li>Pre-computing recommendations every 5 minutes for active users (5 min)</li>
                  <li>Cold start handling: trending content, content features, and diversity injection (4 min)</li>
                </ul>
              </li>
              <li>Frame the architecture as a two-stage funnel: candidate generation (billions down to hundreds) followed by ranking (hundreds down to 20), never ranking the full catalog per request.</li>
              <li>Explain the two-tower model for Stage 1: offline user and video embeddings paired with ANN search (FAISS or ScaNN) for sub-10ms retrieval.</li>
              <li>Cover Stage 2 cross-network ranking on approximately 200 candidates using fresh features from a Flink-updated feature store in Redis.</li>
              <li>Discuss the hybrid pre-compute pattern: refreshing base recommendations every 4 hours and re-ranking on demand using real-time watch signals.</li>
              <li>Mention the feedback loop: weighting implicit signals (watch time, completion percentage, skips) over raw CTR to avoid clickbait, and logging all interactions for model retraining.</li>
              <li>Address filter bubbles through epsilon-greedy exploration and diversity constraints (capping at 3 videos per channel and 30% per category).</li>
              <li>Avoid the common pitfall of attempting to use a cross-network model for candidate generation, as it cannot be indexed with ANN and requires billions of forward passes per request.</li>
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
            <h3>Two-Tower vs Cross-Network</h3>
            <p>Recommendation systems trade model accuracy against inference latency, making the choice between two-tower retrieval and cross-network ranking the foundational architectural fork.</p>
            <p>
              Stage 1 and Stage 2 require fundamentally different model architectures. A two-tower model pre-computes separate user and video embeddings offline so FAISS can perform ANN searches across billions of videos, though it cannot model rich cross-features between user and item. A cross-network ranker handles that deep interaction modeling on approximately 500 candidates per request. YouTube&apos;s production stack employs both: two-tower models for candidate retrieval and Wide &amp; Deep models for final ranking.
            </p>
            <ContentTable
              headers={["Model", "Advantages", "Limitations"]}
              rows={[
                { Model: "Two-Tower Model (candidate generation)", Advantages: "Offline computation, ANN-searchable, scales to billions", Limitations: "Limited interaction modeling (no cross-features)" },
                { Model: "Cross-Network (ranking)", Advantages: "Models complex feature interactions", Limitations: "Requires a per-pair forward pass (1000 inferences/request) and can't do ANN search" },
              ]}
            />
            <p>YouTube&apos;s architecture: Two-Tower (Stage 1) + Wide &amp; Deep (Stage 2)</p>
          </section>
          <section>
            <h3>Watch Time vs CTR</h3>
            <p>
              Optimizing click-through rate alone rewards sensational clickbait where users click but abandon playback almost immediately. Watch time and watch completion percentage capture true user satisfaction more effectively, though they introduce a bias toward long-form videos. Production recommendation engines balance these tradeoffs through a multi-objective loss function weighted by likes, shares, and survey feedback.
            </p>
            <FormulaList items={[
              { label: "CTR: clickbait wins, low satisfaction", formula: String.raw`\max P(\mathrm{click})` },
              { label: "Watch Time: rewards engaging content", formula: String.raw`\max E[\mathrm{watch\_time}]`, note: "Bias toward long videos (60 min x 50% = 30 > 5 min x 100% = 5)." },
              { label: "Best: multi-objective", formula: String.raw`E[\mathrm{watch\_time} \times \mathrm{watch\_percentage}] + \mathrm{multi\text{-}objective}` },
              { label: "YouTube 2019+", formula: String.raw`w_1 \times E[\mathrm{watch\_time}] + w_2 \times P(\mathrm{like}) + w_3 \times P(\mathrm{share}) - w_4 \times P(\mathrm{dislike})` },
            ]} />
          </section>
          <section>
            <h3>Batch Pre-Computation vs Real-Time Inference</h3>
            <p>
              Executing full real-time inference at 200K requests per second quickly overwhelms GPU serving clusters. The hybrid pattern resolves this bottleneck by pre-computing a base candidate shortlist every few hours and re-ranking on demand using fresh Flink-updated features, achieving sub-15ms latencies alongside near-real-time personalization.
            </p>
            <p><strong>Hybrid approach ⭐ (YouTube/Netflix)</strong></p>
            <FlowList items={[
              { title: "Pre-compute the base", children: <>Pre-compute &quot;base&quot; recs every 4 hours, storing the top 200 under <code>recs_base:{"{user_id}"}</code>.</> },
              { title: "Read the base", children: "Real-time personalization on request starts by reading base from Redis." },
              { title: "Fetch fresh features", children: "Fetch fresh user features (Flink-updated)." },
              { title: "Re-rank", children: "Re-rank 200 candidates with latest features (fast)." },
              { title: "Filter", children: "Apply post-rank filters." },
              { title: "Handle stale data", children: "If the base is stale, trigger the full pipeline and show cached results while computing." },
            ]} />
            <p><strong>Result</strong>: &lt; 15 ms latency with near-real-time personalization.</p>
          </section>
          <section>
            <h3>Filter Bubble Prevention</h3>
            <p>
              Engagement-only ranking inevitably creates ideological and thematic filter bubbles. Epsilon-greedy exploration, Thompson Sampling on uncertain predictions, and deterministic diversity constraints (limiting channels to 3 videos and categories to 30%) deliberately sacrifice marginal watch time in exchange for catalog discovery and creator ecosystem fairness.
            </p>
            <ol>
              <li><strong>ε-greedy</strong>: 10% random high-quality content</li>
              <li><strong>Thompson Sampling</strong>: explore where model is uncertain</li>
              <li><strong>Contextual Bandits</strong>: learn when to explore</li>
              <li><strong>Interest expansion</strong>: suggest boundary topics</li>
              <li><strong>Diversity constraints</strong>: max 3 per channel, 30% per category, min 2 fresh</li>
            </ol>
          </section>
        </div>
      ),
    },
  ],
};
