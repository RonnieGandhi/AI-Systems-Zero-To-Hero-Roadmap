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



const kafkaEventDesign = `Topics:
  video-uploaded — partition key: video_id (transcoding pipeline)
  engagement-events — partition key: user_id (watch heartbeats, likes, shares)
  Partitions: 256 each; Retention: 7 days; RF=3

Producer events:
  video-uploaded: { video_id, user_id, s3_key, duration_sec, timestamp }
  engagement: { event_id, user_id, video_id, action: watch_start|heartbeat|like|skip, watch_ms }

Consumer groups:
  1. transcoding-workers — GPU transcode HLS, thumbnails, moderation, embeddings
  2. rec-feature-updater — Flink updates Redis feature store from engagement stream
  3. model-training — Spark ETL → S3 Parquet for offline DNN retrain

Sync path: upload → S3 pre-signed URL → MySQL metadata → publish video-uploaded
Feed path: engagement events feed recommendation model without blocking video playback
DLQ: engagement-events-dlq; alert when transcoding lag > 5 min`;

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
    "arch25": "Split upload/transcode/CDN pipeline from FYP recommendation. Budget FYP latency: 20ms features + 30ms ANN + 50ms rank ≈ 100ms.",
    "arch50": "Two-tower retrieval → cross-encoder re-rank. Pre-computed feed candidates in Redis. Engagement signal hierarchy (watch time > likes).",
    "arch75": "Staff: 225 PB/day CDN bandwidth, content safety at upload, cold-start exploration with ε-greedy, 870K feed requests/sec."
  },
  "preamble": {
    "prompt": "Design TikTok — a short-video platform where users upload 15s–10min videos and scroll an AI-personalized For You Page. 500M DAU watch 150 videos/day; the recommendation engine is the core product.",
    "clarifyingQuestions": [
      {
        "question": "Interest graph (FYP) or social graph (following feed) — which is primary?",
        "why": "FYP needs ML retrieval + ranking at 870K req/sec. Following feed is simpler fan-out."
      },
      {
        "question": "How fast must uploaded videos be watchable?",
        "why": "Transcode pipeline latency vs publishing before all bitrates ready. Users expect < 60s for short clips."
      },
      {
        "question": "What engagement signals drive ranking — watch time, likes, shares, or completion rate?",
        "why": "Watch time > likes prevents clickbait. Completion rate matters for 15s clips. Drives feature store design."
      },
      {
        "question": "Is content moderation blocking (reject upload) or async (deprioritize in feed)?",
        "why": "Blocking adds latency to upload path; async allows faster publish with safety net in recommendation."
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
      "Generic recommendation architecture deep dive (see #48 Recommendation System)",
      "Full ads auction and monetization stack",
      "Content moderation at scale (#81)",
      "Direct messaging (#07)"
    ],
    "assumptions": [
      "500M DAU, 75B video plays/day, 870K feed requests/sec",
      "FYP p99 < 500ms; video start < 2s via CDN pre-warm",
      "10M uploads/day, 150 TB new storage/day; 225 PB CDN egress/day"
    ]
  },
  "probes": [
    {
      "question": "How does the FYP differ from a following feed at the storage layer?",
      "answer": "FYP uses interest graph: two-tower model embeds user and video independently, ANN retrieves top-1000 candidates in 30ms. Following feed uses social graph: fan-out on write to follower timelines (or pull for celebrities). Different stores: user_features:{id} in Redis for FYP; follows table sharded by followee for social. FYP is 90% of traffic at 870K req/sec.",
      "level": "senior"
    },
    {
      "question": "Which engagement signals should drive ranking, and in what order?",
      "answer": "Signal hierarchy: watch_time (strongest) > share > comment > like > skip. Feature store serves <10ms lookup: user embedding, video stats, session context. Re-rank stage applies diversity (don't show 5 dance videos in a row), freshness boost for uploads < 1h, and fatigue penalty for repeated creators. Feedback loop: every swipe updates user embedding async via Kafka → training pipeline.",
      "level": "senior"
    },
    {
      "question": "How do new uploads get distribution before engagement data exists?",
      "answer": "New videos lack engagement data. Initial distribution: content features (hashtags, audio) + popularity prior. ε-greedy: 10% of FYP slots go to random new uploads with guardrails (content safety pass). If video gets >5% completion in first 1000 impressions, promote to wider pool. Two-tower handles cold users via demographic + onboarding topic picks.",
      "level": "senior"
    },
    {
      "question": "Walk through upload → transcode → CDN publish under 60 seconds.",
      "answer": "Upload → S3 raw → Kafka transcode job → multi-bitrate ladder (360p–1080p) → CDN distribute. Status = 'processing' until all variants ready. 10M uploads/day × 15 MB = 150 TB/day. Parallel transcode workers scale on queue depth. Client pre-fetches next 3 videos while user watches current. CDN cache hit ratio target > 95% for 225 PB/day egress.",
      "level": "staff"
    },
    {
      "question": "Where does content safety run relative to the upload ACK?",
      "answer": "Async pipeline: thumbnail + audio frame extraction → ML classifiers (NSFW, violence, copyright). Fast path: publish after basic hash check (< 5s). Deep scan runs in background; >10 reports auto-deprioritizes in FYP, >50 removes from recommendations. Block only on high-confidence classifier hit. Upload API returns 201 immediately; moderation never blocks the upload ACK.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "GPU ranking service at 8.7M feed req/sec. ANN retrieval scales horizontally, but cross-encoder re-rank is O(candidates) per request. Fix: increase pre-filter aggressiveness (top-200 not top-1000), cache ranked feeds per user for 30s, and pre-compute candidate pools offline every 5 minutes for inactive users.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — MVP (chronological + popular)",
      "description": "Upload to S3, serve chronological feed from following list. Popular tab sorted by view count in Redis. No ML ranking.",
      "components": [
        "Upload API + S3",
        "MySQL video metadata",
        "Redis view counters",
        "CDN for playback"
      ],
      "trigger": "Engagement drops; users churn because feed isn't personalized"
    },
    {
      "phase": "Phase 2 — FYP recommendation engine",
      "description": "Two-tower retrieval, GPU ranking service, feature store. Pre-computed candidate pools in Redis. Transcode pipeline with multi-bitrate.",
      "components": [
        "Two-tower ANN retrieval",
        "GPU ranking service",
        "Feature store (Redis + offline)",
        "Transcode workers (Kafka)"
      ],
      "trigger": "870K feed req/sec; on-demand ranking exceeds 500ms p99"
    },
    {
      "phase": "Phase 3 — Global scale (225 PB/day CDN)",
      "description": "Multi-region CDN, content safety pipeline, cold-start exploration, engagement-loop feedback to training. Vitess-sharded MySQL.",
      "components": [
        "Multi-region CDN with origin shield",
        "Content safety ML pipeline",
        "ε-greedy exploration",
        "Vitess-sharded metadata"
      ],
      "trigger": "CDN egress cost dominates; moderation required in new markets"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "FYP load p99 latency",
        "target": "< 500ms",
        "rationale": "20ms features + 30ms ANN + 50ms rank + 10ms re-rank + CDN URL signing"
      },
      {
        "metric": "Video playback start",
        "target": "< 2 seconds",
        "rationale": "CDN edge cache + client pre-fetch of next 3 videos"
      },
      {
        "metric": "Upload-to-watchable latency",
        "target": "< 60 seconds",
        "rationale": "Transcode pipeline for 15s clip; status polling until all bitrates ready"
      },
      {
        "metric": "Feed availability",
        "target": "99.99%",
        "rationale": "Core engagement loop; fallback to cached feed on ranking service failure"
      }
    ],
    "incidents": [
      {
        "scenario": "Ranking service GPU pool exhausted",
        "detection": "FYP p99 exceeds 500ms; GPU utilization at 100%",
        "mitigation": "Serve pre-computed feed from Redis cache; reduce re-rank candidate count; scale GPU pool"
      },
      {
        "scenario": "Viral video overwhelms CDN origin",
        "detection": "Origin bandwidth spike; cache miss ratio exceeds 10%",
        "mitigation": "CDN pre-warm on upload complete; origin shield; redirect to additional edge PoPs"
      },
      {
        "scenario": "Content safety classifier false negative",
        "detection": "Report rate exceeds 50 on video within 1 hour of publish",
        "mitigation": "Auto-remove from FYP; flag for human review; retrain classifier on confirmed violations"
      }
    ],
    "costDrivers": [
      "CDN egress: 225 PB/day dominates — cache hit ratio is the key metric",
      "GPU ranking inference: scales with 870K feed req/sec",
      "Transcode compute: 10M uploads/day × multi-bitrate ladder",
      "Storage: 150 TB/day new uploads; tier older content to cold storage"
    ],
    "multiRegion": "CDN is inherently multi-region. Metadata and ranking compute in primary region; replicate feature store to regional read replicas for < 500ms FYP in EU/APAC."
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
        <>
          <p>This is a broad product — narrow scope fast with your interviewer. You&apos;ll want video upload, feed recommendation, and engagement — confirm live streaming and creator monetization are out of band.</p>
          <div className="p-4 rounded-xl border border-line bg-panel mb-4">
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
          </div>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Feed load under 200ms and smooth video playback globally. Your interviewer will focus on recommendation latency and CDN delivery.</p>
          <ul>
          <li><strong>Low Latency Feed</strong>: FYP loads in &lt; 500 ms with pre-fetched videos</li>
          <li><strong>High Throughput</strong>: Serve 1B+ video plays/day</li>
          <li><strong>Global CDN</strong>: Videos cached at edge worldwide, &lt; 100 ms first byte</li>
          <li><strong>Recommendation Quality</strong>: FYP must be highly engaging (core product differentiator)</li>
          <li><strong>Upload Processing</strong>: Video available within 5 minutes of upload</li>
          <li><strong>Availability</strong>: 99.99%</li>
          <li><strong>Scalability</strong>: 1B+ MAU, 500M+ DAU</li>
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
          <p>DAU, videos per day, and feed requests/sec drive storage, CDN, and recommendation infra sizing.</p>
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
          <p>
            We split upload/transcode, recommendation serving, and feed API. The feed path is read-heavy: candidate generation → ranking → cache.</p>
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
          <p>Start with the feed request path — that&apos;s what interviewers care about most. Upload/transcode can be a shorter branch.</p>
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
          <p>Show feed fetch and upload initiation endpoints at minimum.</p>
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
            <h3>Related problems</h3>
            <p>
              <strong>#48 Recommendation System</strong> covers the generic retrieval→rank funnel (ANN, feature store,
              cold start). This article adds TikTok-specific constraints: watch-time objective, upload/transcode/CDN
              loop, and 225 PB/day egress — do not conflate CTR optimization with video completion ranking.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Split upload/transcode/CDN pipeline from FYP recommendation — two async paths on the whiteboard (5 min)</li>
                <li>Walk upload path: client → object storage → transcoding queue → CDN edge propagation (6 min)</li>
                <li>Budget FYP latency: ~20ms features + ~30ms ANN + ~50ms rank ≈ 100ms total (5 min)</li>
                <li>Pre-compute candidate pools in Redis refreshed every few minutes for active users (5 min)</li>
                <li>Staff only: cold-start creators, diversity constraints, and engagement feedback loop via Kafka (4 min)</li>
              </ul>
            </li>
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
          <p>On-read vs precomputed feed, two-tower vs full ranking on every request, and regional CDN strategy.</p>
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
