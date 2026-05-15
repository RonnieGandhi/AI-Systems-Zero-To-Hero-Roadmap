import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "DAU", value: "500M" },
  { metric: "Videos watched / user / day", value: "150 (avg session 30-60 min)" },
  { metric: "Total video plays / day", value: "75B" },
  { metric: "Video uploads / day", value: "10M" },
  { metric: "Avg video size (after encoding)", value: "15 MB (multi-bitrate)" },
  { metric: "Upload storage / day", value: "10M Ã— 15 MB = 150 TB" },
  { metric: "CDN bandwidth", value: "75B plays Ã— 3 MB avg = 225 PB/day" },
  { metric: "Feed requests / sec", value: "~870K" },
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

const redisFeed = `feed:{user_id}           â†’ LIST of video_ids (pre-computed, 200 items)
watched:{user_id}        â†’ SET of video_ids (TTL 30 days)
user_features:{user_id}  â†’ Hash (embedding, interests, language)
video_features:{vid_id}  â†’ Hash (embedding, completion_rate, like_rate)`;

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
  { concern: "Transcoding failure", solution: "Retry 3Ã— with exponential backoff; dead-letter for manual review" },
  { concern: "Recommendation cache miss", solution: "Fallback: serve trending/popular videos in user's region" },
  { concern: "CDN miss", solution: "Origin pull from S3; CDN cache warm-up for predicted viral videos" },
  { concern: "Feed service down", solution: "Client caches last 50 videos locally; offline playback for downloaded" },
  { concern: "Content moderation false negative", solution: "User report â†’ human review queue; takedown within 1 hour" },
];

const twoTower = `Two-Tower (TikTok's actual approach) â­:
  Tower 1: User encoder â†’ user embedding vector (128-dim)
  Tower 2: Video encoder â†’ video embedding vector (128-dim)
  Score = dot_product(user_embedding, video_embedding)
  
  âœ“ Video embeddings can be pre-computed (offline)
  âœ“ User embedding computed once per session â†’ fast inference
  âœ“ Approximate Nearest Neighbor (ANN) search for candidate generation
  âœ— Can't capture cross-features (userÃ—video interaction features)

Single-Tower (for re-ranking):
  Input: concat(user_features, video_features, context_features)
  â†’ Deep neural network â†’ P(engagement)
  
  âœ“ Captures complex interactions
  âœ— Must run inference for EACH (user, video) pair â†’ expensive
  âœ— Can't pre-compute â†’ only used for top 500 candidates (not 10M)

TikTok's pipeline:
  Two-Tower (recall): 10M videos â†’ 10K candidates (fast, pre-computed)
  Single-Tower (rank): 10K candidates â†’ 500 ranked (precise, expensive)
  Business rules (re-rank): 500 â†’ 200 final (diversity, safety)`;

const precomputedFeed = `Pre-computed â­ (TikTok's approach):
  Background job computes feed for each active user every 30 minutes
  Stores top 200 video_ids in Redis: feed:{user_id}
  
  âœ“ Feed loads in < 50 ms (just Redis read)
  âœ“ Recommendation model has time to run complex inference
  âœ— Stale: doesn't reflect last 30 minutes of activity
  âœ— Compute cost: 500M DAU Ã— every 30 min = 1B feed generations/day
  
  Optimization: Only recompute for users who were active in last 30 min
  If user inactive for 1 hour â†’ use last cached feed â†’ still good enough
  
On-demand:
  Each feed request â†’ call recommendation service â†’ wait for inference
  
  âœ“ Always fresh
  âœ— Latency: 200-500 ms for model inference â†’ bad UX for first video
  âœ— Compute spike at peak hours
  
Best: Pre-computed feed + on-demand refresh when user exhausts cached feed
  Client pre-fetches next batch before current batch runs out.`;

const contentModeration = `Every uploaded video MUST be moderated before reaching users.

Pipeline (in transcoding workers):
  Stage 1: Automated ML classifiers (< 5 seconds)
    â€¢ Nudity/sexual content detection (image classifier on keyframes)
    â€¢ Violence/gore detection
    â€¢ Hate speech detection (text classifier on captions + OCR on video text)
    â€¢ Copyright music detection (audio fingerprint â†’ match database)
    â€¢ Spam/scam detection (metadata patterns)
    
    Result: confidence score [0, 1] per category
    
  Stage 2: Decision routing
    confidence > 0.95 â†’ AUTO-REJECT (block immediately, notify creator)
    confidence 0.7-0.95 â†’ HUMAN REVIEW QUEUE (hold, don't publish)
    confidence < 0.7 â†’ AUTO-APPROVE (publish, but monitor)
    
  Stage 3: Human review (for borderline cases)
    Queue: 10K-50K videos/day need human review
    SLA: review within 2 hours
    Reviewers: trained content moderators with escalation to policy team
    
  Stage 4: Post-publish monitoring
    Published videos continuously monitored via user reports
    If video gets > 10 reports â†’ auto-deprioritize in recommendations
    If > 50 reports â†’ remove from recommendations, flag for review
    
  Appeals: Creator can appeal removal â†’ second human review
  
  False positive rate target: < 1% (wrongly removed)
  False negative rate target: < 0.1% (harmful content reaching users)`;

const engagementSignals = `TikTok's "secret sauce" is the engagement signal hierarchy:

  Signal 1: Watch completion rate (MOST important)
    Did the user watch the full video? 2nd loop? 3rd loop?
    Completion_rate = watch_time / video_duration
    If completion_rate > 1.0 â†’ user LOVED it (rewatched)
    This signal is 10Ã— more predictive than likes
    
  Signal 2: Share (very strong positive)
    Sharing = "I want my friends to see this"
    Strongest explicit signal of quality
    
  Signal 3: Comment (strong positive)
    Even negative comments = engagement
    Videos with high comment rate get boosted
    
  Signal 4: Like (moderate positive)
    Easy action, high frequency â†’ somewhat noisy signal
    
  Signal 5: Follow after watching (strong positive)
    "This creator's content is consistently good"
    
  Signal 6: Skip / swipe away (negative)
    Watch < 3 seconds then swipe â†’ strong negative signal
    
  Signal 7: "Not interested" (explicit negative)
    User explicitly marks â†’ downweight similar content heavily

Training data:
  Every user session generates training examples:
    (user_features, video_features) â†’ {completed, liked, shared, skipped}
  Model retrained daily with latest data â†’ adapts to trends within 24 hours`;

const cdnOptimization = `225 PB/day = 2.6 GB/sec average, peaks at 5+ GB/sec

Optimization strategies:

  1. HLS Adaptive Bitrate:
     360p (0.5 Mbps), 480p (1.5 Mbps), 720p (3 Mbps), 1080p (5 Mbps)
     Client starts at lowest â†’ upgrades based on bandwidth
     Saves bandwidth: 60% of views are on mobile â†’ 480p sufficient
     
  2. Predictive pre-warming:
     When video starts going viral (velocity > threshold):
       â†’ Push to CDN edge nodes in likely regions BEFORE requests arrive
       â†’ Avoid origin pull thundering herd
     
  3. Short video = small files = high cache hit rate:
     30-second video at 720p = ~5 MB
     CDN edge server with 1 TB cache â†’ holds 200K videos
     Top 200K videos cover 80%+ of views â†’ 80% cache hit rate
     
  4. Range requests for seek:
     HLS segments: 2-second chunks
     User scrolls to middle â†’ only fetch that segment â†’ low TTFB`;

const getFeedApi = `GET /api/v1/feed?count=10&cursor={last_video_id}
â†’ 200 OK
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
â†’ 200 OK { "upload_url": "https://s3.../presigned", "video_id": "v-uuid" }

POST /api/v1/videos/{video_id}/publish
{ "description": "Dance challenge #fyp", "music_id": "m1", "privacy": "public" }
â†’ 202 Accepted { "status": "processing" }`;

const raceConditions = `1. Video Published Before Transcoding Complete
User publishes â†’ metadata created â†’ transcoding still running â†’ 
another user searches and finds it â†’ tries to play â†’ 404!

Solution: Video status = "processing" until ALL transcode variants ready.
  Feed/search service only returns videos with status = "published".
  Client shows "Processing..." placeholder on creator's profile.

2. View Count Accuracy Under Viral Load
Same approach as Like Count:
  Redis INCR for real-time display â†’ Kafka â†’ batch write to MySQL
  View count can lag by seconds â€” invisible at "1.5M views" display level
  
  Anti-fraud: Don't count repeated views from same user within 30 seconds
  Redis: SETEX view_dedup:{video_id}:{user_id} 1 30`;

export const content: ProblemContent = {
  slug: "45-tiktok",
  title: "Design TikTok (Short Video Platform)",
  order: 45,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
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
      icon: "â—ˆ",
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
      icon: "âŠž",
      content: (
        <ContentTable
          headers={["Metric", "Value"]}
          rows={capacityRows}
        />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "â¬¡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "api-design",
      title: "APIs",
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
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "â—«",
      content: (
        <div className="stack-md">
          <section>
            <h3>MySQL (Vitess) â€” Video Metadata</h3>
            <CodeBlock language="sql" code={videosTable} />
          </section>
          <section>
            <h3>Redis â€” Feed & Features</h3>
            <CodeBlock language="text" code={redisFeed} />
          </section>
          <section>
            <h3>Cassandra â€” Engagement Data</h3>
            <CodeBlock language="sql" code={engagementTables} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "â›¨",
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
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "â‡†",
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
            <h3>Content Moderation Pipeline â€” The Trust & Safety Layer</h3>
            <CodeBlock language="text" code={contentModeration} />
          </section>

          <section>
            <h3>Engagement Signals â€” What the Algorithm REALLY Optimizes</h3>
            <CodeBlock language="text" code={engagementSignals} />
          </section>

          <section>
            <h3>CDN Optimization â€” Serving 225 PB/Day</h3>
            <CodeBlock language="text" code={cdnOptimization} />
          </section>
        </div>
      ),
    },
  ],
};
