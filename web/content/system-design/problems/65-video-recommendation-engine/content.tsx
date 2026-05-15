import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";

const capacityRows = [
  { metric: "DAU", value: "500M" },
  { metric: "Videos in catalog", value: "500M" },
  { metric: "Watches / day", value: "5B" },
  { metric: "Recommendation requests / sec", value: "200K (homepage loads, up-next)" },
  { metric: "User feature vector size", value: "256 floats = 1 KB" },
  { metric: "Video feature vector size", value: "256 floats = 1 KB" },
  { metric: "User features total", value: "1B Ã— 1 KB = 1 TB" },
  { metric: "Video features total", value: "500M Ã— 1 KB = 500 GB" },
  { metric: "Model inference latency budget", value: "< 50 ms" },
  { metric: "Pre-computed recs cache", value: "500M users Ã— 100 recs Ã— 8B = 400 GB" },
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
user_features:{user_id}  â†’ Hash {
  embedding: binary(1024),
  preferred_categories: "tech,science,education",
  avg_watch_duration: 480,
  activity_level: "high",
  country: "US",
  language: "en",
  last_updated: 1710400000
}

# User's recent watch history
user_watch_history:{user_id}  â†’ List [video_id_1, ..., video_id_50]

# Video features
video_features:{video_id}  â†’ Hash {
  embedding: binary(1024), category: "technology", channel_id: "ch-uuid",
  duration: 1200, view_count: 1200000, like_ratio: 0.95, avg_watch_pct: 0.72
}
TTL: 86400

# Pre-computed similar videos (item-item)
similar:{video_id}  â†’ List [vid_1, ..., vid_100]
TTL: 86400

# Cached recommendations per user
recs:{user_id}:{context}  â†’ List [vid_1, ..., vid_100]
TTL: 300

# Trending videos
trending:global          â†’ Sorted Set
trending:{category}      â†’ Sorted Set
TTL: 900`;

const kafkaRecTopics = `Topic: watch-events          (user watch behavior â†’ training data + real-time features)
Topic: recommendation-served  (what was shown â†’ for CTR computation)
Topic: recommendation-clicked (what was clicked â†’ for CTR computation)
Topic: video-published       (new video â†’ needs embedding generation)
Topic: model-events          (model deployed, A/B test started/ended)`;

const ftRows = [
  { concern: "Feature store (Redis) down", solution: "Serve from pre-computed cached recommendations; degrade to trending/popular" },
  { concern: "FAISS index unavailable", solution: "Fall back to pre-computed similar videos + trending; skip ANN retrieval" },
  { concern: "Ranking model error", solution: "Circuit breaker â†’ serve candidates by score from candidate generation (skip ranking)" },
  { concern: "Cold user (no history)", solution: "Trending + popular + category-based recommendations" },
  { concern: "Cold video (just uploaded)", solution: "Use content-based features (title, description, category) for initial embedding" },
  { concern: "Embedding drift", solution: "Daily retrain corrects drift; monitor embedding quality metrics" },
  { concern: "A/B test regression", solution: "Auto-rollback if treatment decreases avg watch time by > 2%" },
  { concern: "Thundering herd (homepage)", solution: "Pre-compute recommendations for active users every 5 minutes" },
];

export const content: ProblemContent = {
  slug: "65-video-recommendation-engine",
  title: "Design a Video Recommendation Engine",
  order: 65,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
        <ul>
          <li><strong>Personalized recommendations</strong>: &quot;Videos you might like&quot; feed tailored to each user&apos;s watch history, likes, and preferences</li>
          <li><strong>&quot;Up Next&quot; recommendation</strong>: After watching a video, suggest what to watch next (autoplay)</li>
          <li><strong>Homepage feed</strong>: Curated mix of trending, personalized, and fresh content</li>
          <li><strong>Similar videos</strong>: &quot;Because you watched X&quot; â€” find videos related to a specific video</li>
          <li><strong>Category/topic recommendations</strong>: &quot;Trending in Technology&quot;, &quot;Popular in Music&quot;</li>
          <li><strong>New user cold start</strong>: Recommend popular/trending content for users with no history</li>
          <li><strong>Explain recommendations</strong>: &quot;Recommended because you watched System Design Interview&quot;</li>
          <li><strong>Feedback loop</strong>: Incorporate explicit (like/dislike) and implicit (watch time, skip) signals</li>
          <li><strong>Diversity</strong>: Avoid filter bubble; include exploratory recommendations</li>
          <li><strong>Real-time updates</strong>: Recommendation changes within minutes of new user behavior</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Recommendations served in &lt; 200 ms</li>
          <li><strong>Scalability</strong>: 1B+ users, 500M+ videos, 5B+ watches/day</li>
          <li><strong>Freshness</strong>: Newly uploaded videos appear in recommendations within 1 hour</li>
          <li><strong>Quality</strong>: Increase average watch time per session (the north star metric)</li>
          <li><strong>Diversity</strong>: No more than 30% of recommendations from same creator/category</li>
          <li><strong>Fairness</strong>: New creators&apos; content gets a fair chance (exploration vs exploitation)</li>
          <li><strong>Availability</strong>: 99.99% â€” recommendations are the main UI; failure = blank homepage</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "âŠž",
      content: <ContentTable headers={["Metric", "Value"]} rows={capacityRows} />,
    },
    {
      type: "high-level-design",
      title: "High-Level Design",
      icon: "â¬¡",
      content: <AsciiDiagram diagram={architectureAscii} />,
    },
    {
      type: "component-deep-dive",
      title: "Two-Stage Architecture: Candidate Generation â†’ Ranking",
      icon: "â‡Œ",
      content: (
        <>
          <p>Stage 1 reduces 500M videos to ~1000 candidates using lightweight ANN search. Stage 2 scores candidates with a DNN and returns top 20.</p>
          <CodeBlock code={`Stage 1: Candidate Generation (500M â†’ 1000 candidates, < 10 ms)
  Sources (each produces candidates, merged):
  a. Collaborative Filtering: User embedding Ã— Video embedding â†’ ANN search top 200
  b. Content-Based: User interest vector Ã— Video topic vector â†’ ANN search top 200
  c. Recent interactions: Video X â†’ find 200 similar (item-item similarity)
  d. Trending/Popular: Top 200 trending + top 200 per category
  e. Subscriptions: Recent uploads from subscribed channels
  Merge: union â†’ ~1000 unique candidates, dedup watched

Stage 2: Ranking Model (1000 â†’ 20 videos, < 30 ms)
  Model: Deep neural network or gradient boosted trees
  Input: user features + video features + interaction features
  Output: predicted engagement (P(click), P(watch), E[watch_time], P(like))
  Combined score: w1 Ã— P(click) Ã— E[watch_time] + w2 Ã— P(like) - w3 Ã— P(dislike)`} />
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Embedding-Based Retrieval & ANN Search",
      icon: "â‡Œ",
      content: (
        <CodeBlock code={`User and video embeddings in 256-dim vector space.

Two-Tower Model training:
  User tower: user_id embedding + avg watched video embeddings + demographics
  Video tower: video_id embedding + title embedding + category + channel
  Objective: Maximize dot(user_emb, pos_video_emb) - dot(user_emb, neg_video_emb)

ANN Index (FAISS IVF-PQ):
  500M videos Ã— 256 Ã— 4 bytes = 512 GB raw â†’ compressed to 32 GB with IVF-PQ
  IVF: cluster into 4096 groups â†’ search nearest 50 groups
  PQ: compress each vector to 64 bytes (4Ã— compression)
  Query time: < 5 ms per user embedding â†’ serves 200K QPS across 10 replicas`} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Near-Real-Time Feature Updates",
      icon: "â‡Œ",
      content: (
        <CodeBlock code={`User watches a video at 3:00 PM. By 3:05 PM, recommendations reflect this.

Pipeline:
  1. User finishes video â†’ watch event to Kafka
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
  Build new FAISS index â†’ blue-green deployment swap`} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Post-Ranking Filters â€” Diversity & Quality",
      icon: "â‡Œ",
      content: (
        <CodeBlock code={`After ranking model outputs top 100 scored candidates:

1. Diversity filter: Max 3 videos per channel, 30% per category. MMR algorithm.
2. Freshness boost: < 24h old â†’ 1.2Ã—, < 7 days â†’ 1.1Ã—
3. Quality filter: Remove < 40% avg watch pct, high dislike ratio, flagged content
4. Explore vs Exploit: 90% exploitation + 10% exploration (Îµ-greedy)
5. Business rules: Inject ads, boost premium, suppress blocked creators
6. Dedup: Remove watched, too-similar (pHash), reuploads`} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Cold Start for New Users & New Videos",
      icon: "â‡Œ",
      content: (
        <CodeBlock code={`New User:
  - Onboarding: select interests â†’ initialize interest vector
  - Fallback: popular by country, language, time of day, referral source
  - Progressive: 80% popular â†’ 40% â†’ 10% as watch history accumulates

New Video:
  - Content-based embedding from title/description/tags (BERT â†’ 256-dim)
  - Channel prior: inherit channel's avg engagement metrics
  - Exploration allocation: 10% slots for < 24h old videos
  - Multi-armed bandit (Thompson Sampling): learn CTR after ~1000 impressions
  - Blend: blended_emb = Î± Ã— content_emb + (1-Î±) Ã— collab_emb (Î± decays from 1.0 to 0.2)`} />
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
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
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "â—«",
      content: (
        <>
          <h4>Redis â€” Feature Store + Cache</h4>
          <CodeBlock code={redisRecs} />
          <h4>Kafka Topics</h4>
          <CodeBlock code={kafkaRecTopics} />
        </>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "â›¨",
      content: <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />,
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "â‡†",
      content: (
        <>
          <h4>Two-Tower vs Cross-Network</h4>
          <CodeBlock code={`Two-Tower Model (candidate generation):
  âœ“ Offline computation, ANN-searchable, scales to billions
  âœ— Limited interaction modeling (no cross-features)
  
Cross-Network (ranking):
  âœ“ Models complex feature interactions
  âœ— Requires per-pair forward pass (1000 inferences/request)
  âœ— Can't do ANN search

YouTube's architecture: Two-Tower (Stage 1) + Wide & Deep (Stage 2)`} />
          <h4>Watch Time vs CTR</h4>
          <CodeBlock code={`CTR: Maximize P(click) â†’ clickbait wins, low satisfaction
Watch Time: Maximize E[watch_time] â†’ rewards engaging content
  âœ— Bias toward long videos (60 min Ã— 50% = 30 > 5 min Ã— 100% = 5)

Best: E[watch_time Ã— watch_percentage] + multi-objective
YouTube 2019+: w1Ã—E[watch_time] + w2Ã—P(like) + w3Ã—P(share) - w4Ã—P(dislike)`} />
          <h4>Batch Pre-Computation vs Real-Time Inference</h4>
          <CodeBlock code={`Hybrid approach â­ (YouTube/Netflix):
  1. Pre-compute "base" recs every 4 hours (recs_base:{user_id} â†’ top 200)
  2. Real-time personalization on request:
     - Read base from Redis
     - Fetch fresh user features (Flink-updated)
     - Re-rank 200 candidates with latest features (fast)
     - Apply post-rank filters
  3. If base stale â†’ trigger full pipeline, show cached while computing
  
  Result: < 15 ms latency with near-real-time personalization`} />
          <h4>Filter Bubble Prevention</h4>
          <CodeBlock code={`Strategies:
1. Îµ-greedy: 10% random high-quality content
2. Thompson Sampling: explore where model is uncertain
3. Contextual Bandits: learn when to explore
4. Interest expansion: suggest boundary topics
5. Diversity constraints: max 3 per channel, 30% per category, min 2 fresh`} />
        </>
      ),
    },
  ],
};

