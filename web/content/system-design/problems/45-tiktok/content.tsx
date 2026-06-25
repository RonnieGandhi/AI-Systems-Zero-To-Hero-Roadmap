import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "DAU", calculation: "Given", value: "500M" },
  { metric: "Videos watched / user / day", calculation: "Avg session 30–60 min", value: "150" },
  { metric: "Total video plays / day", calculation: "500M × 150", value: "75B" },
  { metric: "Video uploads / day", calculation: "Given", value: "10M" },
  { metric: "Avg video size (encoded)", calculation: "Multi-bitrate ladder", value: "15 MB" },
  { metric: "Upload storage / day", calculation: "10M × 15 MB", value: "150 TB" },
  { metric: "CDN bandwidth / day", calculation: "75B plays × 3 MB avg", value: "225 PB" },
  { metric: "Feed requests / sec", calculation: "75B / 86400", value: "~870K" },
];

const videosTable = `CREATE TABLE videos (
    video_id        VARCHAR(36) PRIMARY KEY,
    creator_id      BIGINT NOT NULL,
    description     TEXT,
    music_id        BIGINT,
    duration_sec    SMALLINT,
    status          ENUM('processing','published','removed') DEFAULT 'processing',
    privacy         ENUM('public','private','friends') DEFAULT 'public',
    s3_key          VARCHAR(512),
    thumbnail_key   VARCHAR(512),
    view_count      BIGINT DEFAULT 0,
    like_count      BIGINT DEFAULT 0,
    comment_count   INT DEFAULT 0,
    share_count     INT DEFAULT 0,
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_creator (creator_id, created_at DESC),
    INDEX idx_status_created (status, created_at DESC)
);`;

const redisFeed = `feed:{user_id}           → LIST of video_ids (pre-computed, 200 items)
watched:{user_id}        → SET of video_ids (TTL 30 days)
user_features:{user_id}  → Hash (embedding, interests, language)
video_features:{vid_id}  → Hash (embedding, completion_rate, like_rate)`;

const engagementTables = `CREATE TABLE video_likes (
    video_id    UUID,
    user_id     UUID,
    created_at  TIMESTAMP,
    PRIMARY KEY (video_id, user_id)
);

CREATE TABLE video_comments (
    video_id    UUID,
    comment_id  TIMEUUID,
    user_id     UUID,
    text        TEXT,
    PRIMARY KEY (video_id, comment_id)
) WITH CLUSTERING ORDER BY (comment_id DESC);`;

const ftTableRows = [
  { concern: "Transcoding failure", solution: "Retry 3× with exponential backoff; dead-letter for manual review" },
  { concern: "Recommendation cache miss", solution: "Fallback: serve trending/popular videos in user's region" },
  { concern: "CDN miss", solution: "Origin pull from S3; CDN cache warm-up for predicted viral videos" },
  { concern: "Feed service down", solution: "Client caches last 50 videos locally; offline playback for downloaded" },
  { concern: "Content moderation false negative", solution: "User report → human review queue; takedown within 1 hour" },
];

const twoTower = `Two-Tower (TikTok's actual approach) ⭐:
  Tower 1: User encoder → user embedding vector (128-dim)
  Tower 2: Video encoder → video embedding vector (128-dim)
  Score = dot_product(user_embedding, video_embedding)
  
  ✓ Video embeddings can be pre-computed (offline)
  ✓ User embedding computed once per session → fast inference
  ✓ Approximate Nearest Neighbor (ANN) search for candidate generation
  ✗ Can't capture cross-features (user×video interaction features)

Single-Tower (for re-ranking):
  Input: concat(user_features, video_features, context_features)
  → Deep neural network → P(engagement)
  
  ✓ Captures complex interactions
  ✗ Must run inference for EACH (user, video) pair → expensive
  ✗ Can't pre-compute → only used for top 500 candidates (not 10M)

TikTok's pipeline:
  Two-Tower (recall): 10M videos → 10K candidates (fast, pre-computed)
  Single-Tower (rank): 10K candidates → 500 ranked (precise, expensive)
  Business rules (re-rank): 500 → 200 final (diversity, safety)`;

const precomputedFeed = `Pre-computed ⭐ (TikTok's approach):
  Background job computes feed for each active user every 30 minutes
  Stores top 200 video_ids in Redis: feed:{user_id}
  
  ✓ Feed loads in < 50 ms (just Redis read)
  ✓ Recommendation model has time to run complex inference
  ✗ Stale: doesn't reflect last 30 minutes of activity
  ✗ Compute cost: 500M DAU × every 30 min = 1B feed generations/day
  
  Optimization: Only recompute for users who were active in last 30 min
  If user inactive for 1 hour → use last cached feed → still good enough
  
On-demand:
  Each feed request → call recommendation service → wait for inference
  
  ✓ Always fresh
  ✗ Latency: 200-500 ms for model inference → bad UX for first video
  ✗ Compute spike at peak hours
  
Best: Pre-computed feed + on-demand refresh when user exhausts cached feed
  Client pre-fetches next batch before current batch runs out.`;

const contentModeration = `Every uploaded video MUST be moderated before reaching users.

Pipeline (in transcoding workers):
  Stage 1: Automated ML classifiers (< 5 seconds)
    • Nudity/sexual content detection (image classifier on keyframes)
    • Violence/gore detection
    • Hate speech detection (text classifier on captions + OCR on video text)
    • Copyright music detection (audio fingerprint → match database)
    • Spam/scam detection (metadata patterns)
    
    Result: confidence score [0, 1] per category
    
  Stage 2: Decision routing
    confidence > 0.95 → AUTO-REJECT (block immediately, notify creator)
    confidence 0.7-0.95 → HUMAN REVIEW QUEUE (hold, don't publish)
    confidence < 0.7 → AUTO-APPROVE (publish, but monitor)
    
  Stage 3: Human review (for borderline cases)
    Queue: 10K-50K videos/day need human review
    SLA: review within 2 hours
    Reviewers: trained content moderators with escalation to policy team
    
  Stage 4: Post-publish monitoring
    Published videos continuously monitored via user reports
    If video gets > 10 reports → auto-deprioritize in recommendations
    If > 50 reports → remove from recommendations, flag for review
    
  Appeals: Creator can appeal removal → second human review
  
  False positive rate target: < 1% (wrongly removed)
  False negative rate target: < 0.1% (harmful content reaching users)`;

const engagementSignals = `TikTok's "secret sauce" is the engagement signal hierarchy:

  Signal 1: Watch completion rate (MOST important)
    Did the user watch the full video? 2nd loop? 3rd loop?
    Completion_rate = watch_time / video_duration
    If completion_rate > 1.0 → user LOVED it (rewatched)
    This signal is 10× more predictive than likes
    
  Signal 2: Share (very strong positive)
    Sharing = "I want my friends to see this"
    Strongest explicit signal of quality
    
  Signal 3: Comment (strong positive)
    Even negative comments = engagement
    Videos with high comment rate get boosted
    
  Signal 4: Like (moderate positive)
    Easy action, high frequency → somewhat noisy signal
    
  Signal 5: Follow after watching (strong positive)
    "This creator's content is consistently good"
    
  Signal 6: Skip / swipe away (negative)
    Watch < 3 seconds then swipe → strong negative signal
    
  Signal 7: "Not interested" (explicit negative)
    User explicitly marks → downweight similar content heavily

Training data:
  Every user session generates training examples:
    (user_features, video_features) → {completed, liked, shared, skipped}
  Model retrained daily with latest data → adapts to trends within 24 hours`;

const cdnOptimization = `225 PB/day = 2.6 TB/sec average, peaks at 5+ TB/sec

Optimization strategies:

  1. HLS Adaptive Bitrate:
     360p (0.5 Mbps), 480p (1.5 Mbps), 720p (3 Mbps), 1080p (5 Mbps)
     Client starts at lowest → upgrades based on bandwidth
     Saves bandwidth: 60% of views are on mobile → 480p sufficient
     
  2. Predictive pre-warming:
     When video starts going viral (velocity > threshold):
       → Push to CDN edge nodes in likely regions BEFORE requests arrive
       → Avoid origin pull thundering herd
     
  3. Short video = small files = high cache hit rate:
     30-second video at 720p = ~5 MB
     CDN edge server with 1 TB cache → holds 200K videos
     Top 200K videos cover 80%+ of views → 80% cache hit rate
     
  4. Range requests for seek:
     HLS segments: 2-second chunks
     User scrolls to middle → only fetch that segment → low TTFB`;

const getFeedApi = `GET /api/v1/feed?count=10&cursor={last_video_id}
→ 200 OK
{
  "videos": [
    {
      "video_id": "v-uuid", "creator": {"id": "u1", "name": "Alice", "avatar": "..."},
      "description": "Dance challenge #fyp", "music": {"id": "m1", "title": "..."},
      "stats": {"plays": 1523000, "likes": 89200, "comments": 3400, "shares": 12300},
      "hls_url": "https://cdn.tiktok.com/v-uuid/playlist.m3u8",
      "thumbnail_url": "https://cdn.tiktok.com/v-uuid/thumb.jpg",
      "duration_sec": 45, "created_at": "2026-03-14T08:00:00Z"
    }, ...
  ],
  "cursor": "v-uuid-10"
}`;

const uploadVideoApi = `POST /api/v1/videos/upload-url
→ 200 OK { "upload_url": "https://s3.../presigned", "video_id": "v-uuid" }

POST /api/v1/videos/{video_id}/publish
{ "description": "Dance challenge #fyp", "music_id": "m1", "privacy": "public" }
→ 202 Accepted { "status": "processing" }`;

const raceConditions = `1. Video Published Before Transcoding Complete
User publishes → metadata created → transcoding still running → 
another user searches and finds it → tries to play → 404!

Solution: Video status = "processing" until ALL transcode variants ready.
  Feed/search service only returns videos with status = "published".
  Client shows "Processing..." placeholder on creator's profile.

2. View Count Accuracy Under Viral Load
Same approach as Like Count:
  Redis INCR for real-time display → Kafka → batch write to MySQL
  View count can lag by seconds — invisible at "1.5M views" display level
  
  Anti-fraud: Don't count repeated views from same user within 30 seconds
  Redis: SETEX view_dedup:{video_id}:{user_id} 1 30`;



const kafkaEventDesign = `Topic: tiktok-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "tiktok-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: tiktok-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design TikTok (Short Video Platform): async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "45-tiktok",
  category: "social",
  difficulty: "hard",
  companies: ["ByteDance","Snap","Meta","Google"],
  relatedConcepts: ["16-cdn-and-edge-delivery","09-sharding-and-partitioning","31-system-design-interview-patterns","20-stream-processing-basics"],
  seniorDepth: {
  "slug": "45-tiktok",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design Design TikTok (Short Video Platform).",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Interest graph vs social graph, Engagement-loop optimization, Cold-start exploration?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
      }
    ],
    "inScope": [
      "Interest graph vs social graph",
      "Engagement-loop optimization",
      "Cold-start exploration",
      "Short-video pipeline",
      "Content safety at upload",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Full ads auction and monetization stack",
      "Content moderation at scale (#81)",
      "Direct messaging (#07)"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for tiktok in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Interest graph vs social graph?",
      "answer": "Interest graph vs social graph: adjacency list sharded by followee (fan-out) or follower (timeline). Cache counts with reconciliation. Asymmetric follow vs mutual friend.",
      "level": "senior"
    },
    {
      "question": "How would you design engagement-loop optimization?",
      "answer": "engagement-loop optimization: When designing engagement-loop optimization in tiktok, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare engagement-loop optimization to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design cold-start exploration?",
      "answer": "cold-start exploration: retrieve top-1K with ANN (embeddings), rank top-50 with heavy model. Two-tower for scalable retrieval; cross-encoder for precision on shortlist. Cold start: popularity + content features. ε-greedy exploration with guardrails. Feature store separates offline training from online serving (<10ms feature lookup).",
      "level": "senior"
    },
    {
      "question": "How would you design short-video pipeline?",
      "answer": "short-video pipeline: When designing short-video pipeline in tiktok, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare short-video pipeline to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design content safety at upload?",
      "answer": "content safety at upload: When designing content safety at upload in tiktok, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare content safety at upload to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core tiktok flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
  }
} as any,
  title: "Design TikTok (Short Video Platform)",
  order: 45,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Upload short videos</strong>: 15s to 10min videos with music, effects, filters</li>
          <li><strong>For You Page (FYP)</strong>: AI-driven personalized infinite-scroll video feed</li>
          <li><strong>Social features</strong>: Like, comment, share, follow, duet, stitch</li>
          <li><strong>Video creation tools</strong>: In-app recording, editing, effects, music overlay</li>
          <li><strong>Search & Discover</strong>: Search by hashtags, sounds, users, trending content</li>
          <li><strong>Notifications</strong>: Likes, comments, new followers, trending</li>
          <li><strong>Creator analytics</strong>: Views, likes, shares, audience demographics</li>
          <li><strong>Live streaming</strong>: Real-time broadcast with gifts/donations</li>
          <li><strong>Monetization</strong>: Creator fund, brand partnerships, in-app purchases</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency Feed</strong>: FYP loads in &lt; 500 ms with pre-fetched videos</li>
          <li><strong>High Throughput</strong>: Serve 1B+ video plays/day</li>
          <li><strong>Global CDN</strong>: Videos cached at edge worldwide, &lt; 100 ms first byte</li>
          <li><strong>Recommendation Quality</strong>: FYP must be highly engaging (core product differentiator)</li>
          <li><strong>Upload Processing</strong>: Video available within 5 minutes of upload</li>
          <li><strong>Availability</strong>: 99.99%</li>
          <li><strong>Scalability</strong>: 1B+ MAU, 500M+ DAU</li>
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
            <h3>FYP Recommendation Pipeline (Two-Tower → Rank → Re-rank)</h3>
            <CodeBlock language="text" code={twoTower} />
          </section>
          <section>
            <h3>Pre-Computed vs On-Demand Feed</h3>
            <CodeBlock language="text" code={precomputedFeed} />
          </section>
          <section>
            <h3>Engagement Signal Hierarchy</h3>
            <CodeBlock language="text" code={engagementSignals} />
          </section>
          <section>
            <h3>Upload → Transcode → Moderate → Publish</h3>
            <CodeBlock language="text" code={contentModeration} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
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
            <h3>Get Feed (For You Page)</h3>
            <CodeBlock language="http" code={getFeedApi} />
          </section>
          <section>
            <h3>Upload Video</h3>
            <CodeBlock language="http" code={uploadVideoApi} />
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
            <h3>MySQL (Vitess): Video Metadata</h3>
            <CodeBlock language="sql" code={videosTable} />
          </section>
          <section>
            <h3>Redis: Feed & Features</h3>
            <CodeBlock language="text" code={redisFeed} />
          </section>
          <section>
            <h3>Cassandra: Engagement Data</h3>
            <CodeBlock language="sql" code={engagementTables} />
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
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftTableRows}
          />
          <section>
            <h3>Race Conditions</h3>
            <CodeBlock language="text" code={raceConditions} />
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
              <li>Split the problem into two pipelines: upload/transcode/CDN for video delivery, and a separate recommendation engine for the For You Page.</li>
              <li>Describe the upload path: client → object storage → transcoding queue (multiple bitrates) → CDN edge propagation within 5 minutes.</li>
              <li>Propose a two-tower model: user tower + video tower embeddings, ANN search retrieves top-500 candidates in ~30ms.</li>
              <li>Pre-compute candidate pools in Redis (refreshed every 30 min); re-rank per request with real-time features (last watched, session history).</li>
              <li>Weight engagement signals by intent: watch completion &gt; rewatch &gt; share &gt; like — passive scroll-past is a negative signal.</li>
              <li>Serve video bytes from CDN with &lt;100ms first byte; keep metadata and feed logic in application servers, not the CDN.</li>
              <li>Budget total FYP latency: feature fetch (20ms) + ANN (30ms) + GPU rank (50ms) + re-rank (10ms) ≈ 110ms.</li>
              <li>Common pitfall: scoring the entire video catalog on every scroll — without ANN retrieval and pre-computed candidates, the 500ms SLA is unreachable.</li>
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
            <h3>Recommendation: Two-Tower vs Single-Tower Model</h3>
            <CodeBlock language="text" code={twoTower} />
          </section>

          <section>
            <h3>Pre-Computed vs On-Demand Feed Generation</h3>
            <CodeBlock language="text" code={precomputedFeed} />
          </section>

          <section>
            <h3>Content Moderation Pipeline: The Trust & Safety Layer</h3>
            <CodeBlock language="text" code={contentModeration} />
          </section>

          <section>
            <h3>Engagement Signals: What the Algorithm REALLY Optimizes</h3>
            <CodeBlock language="text" code={engagementSignals} />
          </section>

          <section>
            <h3>CDN Optimization: Serving 225 PB/Day</h3>
            <CodeBlock language="text" code={cdnOptimization} />
          </section>
        </div>
      ),
    },
  ],
};
