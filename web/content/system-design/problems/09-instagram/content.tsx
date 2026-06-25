import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "DAU", calculation: "Given (product assumption)", value: "500M" },
  { metric: "Photo uploads / day", calculation: "500M DAU × 0.2", value: "100M" },
  { metric: "Avg photo size (original)", calculation: "Given (typical workload assumption)", value: "3 MB" },
  { metric: "Photo storage / day", calculation: "100M × 3 MB", value: "300 TB" },
  { metric: "Photo storage / year", calculation: "Given", value: "~110 PB" },
  { metric: "Resized versions per photo", calculation: "Given (assumption documented in value)", value: "4 (thumbnail, small, medium, large)" },
  { metric: "Total storage with resizes", calculation: "300 TB × 2", value: "600 TB/day" },
  { metric: "Feed reads / day", calculation: "500M DAU × 10", value: "5B" },
  { metric: "Stories uploads / day", calculation: "500M DAU × 1", value: "500M" },
];

const uploadPostExample = `POST /api/v1/posts
{
  "media_ids": ["media-uuid-1"],
  "caption": "Beautiful sunset! #nature",
  "location": {"lat": 37.7749, "lng": -122.4194, "name": "San Francisco"},
  "tagged_users": ["user-456"],
  "filter": "clarendon"
}
Response: 201 Created`;

const presignedUrlExample = `GET /api/v1/media/upload-url?type=image&content_type=image/jpeg
Response: 200 OK
{
  "upload_url": "https://s3.amazonaws.com/instagram-media/...",
  "media_id": "media-uuid-1"
}`;

const getFeedExample = `GET /api/v1/feed?cursor={post_id}&limit=10`;

const getStoriesExample = `GET /api/v1/stories/feed
Response: 200 OK
{
  "story_trays": [
    {
      "user": {"user_id": "...", "username": "...", "avatar_url": "..."},
      "stories": [
        {"story_id": "...", "media_url": "...", "created_at": "...", "expires_at": "..."}
      ]
    }
  ]
}`;

const postStoryExample = `POST /api/v1/stories
{
  "media_id": "media-uuid",
  "stickers": [...],
  "music_id": "..."
}`;

const likeCommentExample = `POST /api/v1/posts/{post_id}/like
POST /api/v1/posts/{post_id}/comments
{ "text": "Amazing photo!" }`;

const postsSchema = `CREATE TABLE posts (
    post_id         BIGINT,         -- Snowflake ID
    user_id         UUID,
    caption         TEXT,
    media_urls      LIST<TEXT>,     -- CDN URLs for different sizes
    location        TEXT,
    hashtags        SET<TEXT>,
    tagged_users    SET<UUID>,
    like_count      COUNTER,
    comment_count   COUNTER,
    created_at      TIMESTAMP,
    PRIMARY KEY (post_id)
);

-- User's own posts (profile grid)
CREATE TABLE user_posts (
    user_id     UUID,
    post_id     BIGINT,
    media_thumb TEXT,
    created_at  TIMESTAMP,
    PRIMARY KEY (user_id, post_id)
) WITH CLUSTERING ORDER BY (post_id DESC);`;

const storiesSchema = `CREATE TABLE stories (
    user_id     UUID,
    story_id    BIGINT,
    media_url   TEXT,
    media_type  VARCHAR,          -- image, video
    created_at  TIMESTAMP,
    PRIMARY KEY (user_id, story_id)
) WITH CLUSTERING ORDER BY (story_id DESC)
  AND default_time_to_live = 86400;`;

const usersSchema = `CREATE TABLE users (
    user_id       UUID PRIMARY KEY,
    username      VARCHAR(30) UNIQUE,
    display_name  VARCHAR(64),
    bio           TEXT,
    avatar_url    TEXT,
    post_count    INT DEFAULT 0,
    follower_count INT DEFAULT 0,
    following_count INT DEFAULT 0,
    is_private    BOOLEAN DEFAULT FALSE,
    created_at    TIMESTAMP
);

CREATE TABLE follows (
    follower_id  UUID,
    followee_id  UUID,
    status       ENUM('active', 'pending'),
    created_at   TIMESTAMP,
    PRIMARY KEY (follower_id, followee_id),
    INDEX idx_followee (followee_id)
);`;

const s3Structure = `Bucket: instagram-media
Path:   /{user_id}/{year}/{month}/{media_id}/
Files:  original.jpg
        thumb_150.jpg
        small_320.jpg
        medium_640.jpg
        large_1080.jpg
        blurhash.txt`;

const moderationPipeline = `Upload → NSFW Detection (ML) → Hate Speech (NLP) ?
  → Score > threshold → Auto-reject + notify user
  → Score borderline → Queue for human review
  → Score OK → Publish`;



const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "09-instagram",
      stars: 3,
  category: "social",
  difficulty: "easy",
  companies: ["Meta","Pinterest","Snap","Amazon"],
  relatedConcepts: ["16-cdn-and-edge-delivery","21-storage-types-block-file-object","12-caching-patterns-and-invalidation","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "09-instagram",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design Design Instagram (Photo Sharing + Social Features).",
    "clarifyingQuestions": [
      {
        "question": "Fan-out on write vs read vs hybrid? Any celebrity users?",
        "why": "The defining trade-off for social feed architecture."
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
      "Photo upload pipeline",
      "CDN + S3 storage",
      "Explore/discovery feed",
      "Story rendering",
      "Hashtag search",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Full ML ranking model training pipeline",
      "Direct messaging / chat (#07)",
      "Ad insertion and monetization"
    ],
    "assumptions": [
      "Millions of DAU with heavy fan-out — clarify celebrity/hot-key cases early",
      "Eventual consistency acceptable for non-critical side effects (counts, notifications)",
      "WebSocket or push infrastructure available at the edge"
    ]
  },
  "probes": [
    {
      "question": "How would you design Photo upload pipeline?",
      "answer": "Photo upload pipeline: pre-signed S3 multipart upload for large files. Async worker generates thumbnails + CDN purge. Metadata in SQL; serve via CDN. Moderation async before public visibility. Return 202 + poll or push when ready.",
      "level": "senior"
    },
    {
      "question": "How would you design CDN + S3 storage?",
      "answer": "CDN + S3 storage: When designing cdn + s3 storage in instagram, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare cdn + s3 storage to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design explore/discovery feed?",
      "answer": "explore/discovery feed: mix ranked content from follow graph + interest model + trending. Two-stage: candidate generation (1000s) → rank (50). Cache page in Redis; cursor pagination. Exploration slots for new creators.",
      "level": "senior"
    },
    {
      "question": "How would you design story rendering?",
      "answer": "story rendering: append-only per user with 24h TTL. Fan-out to followers on publish; CDN edge cache. View counts batch via Kafka. Story tray ranked by recency + affinity.",
      "level": "staff"
    },
    {
      "question": "How would you design hashtag search?",
      "answer": "hashtag search: inverted index on normalized hashtag → post_ids. Trending = velocity (z-score), not raw count. Hot tags get dedicated cache. Async indexer on publish event.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "Fan-out write amplification for celebrities — one post becomes millions of timeline writes. Fix: hybrid fan-out (write for normal, read merge for celebrities), async workers with backpressure, and rate limits on publish.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core instagram flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design Instagram (Photo Sharing + Social Features)",
  order: 9,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Upload photos/videos</strong> with captions, tags, location, filters</li>
          <li><strong>News feed</strong>: Personalized feed of posts from followed users</li>
          <li><strong>Stories</strong>: Ephemeral content that disappears after 24 hours</li>
          <li><strong>Follow / Unfollow</strong> users</li>
          <li><strong>Like, Comment, Save</strong> posts</li>
          <li><strong>Explore page</strong>: Discover new content based on interests</li>
          <li><strong>Direct Messaging</strong> (DMs)</li>
          <li><strong>User profiles</strong> with grid of posts, follower/following counts</li>
          <li><strong>Hashtags</strong> and location-based discovery</li>
          <li><strong>Notifications</strong> for likes, comments, follows, mentions</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Low Latency</strong>: Feed loads in &lt; 200 ms, image renders in &lt; 500 ms</li>
          <li><strong>Scalability</strong>: 2B+ registered users, 500M+ DAU</li>
          <li><strong>Durability</strong>: Uploaded photos/videos must never be lost</li>
          <li><strong>Read-Heavy</strong>: 100:1 read to write ratio</li>
          <li><strong>Eventual Consistency</strong>: OK for feed, likes count, follower count</li>
          <li><strong>Global</strong>: CDN for media delivery worldwide</li>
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
            <h3>Post Service</h3>
            <ul>
              <li>Handles photo/video upload and post creation</li>
              <li><strong>Upload Flow</strong>:
                <ol>
                  <li>Client requests a pre-signed S3 URL from Post Service</li>
                  <li>Client uploads media directly to S3 (avoids routing through our servers)</li>
                  <li>Client sends post metadata (caption, tags, location) to Post Service</li>
                  <li>Post Service writes to Posts DB</li>
                  <li>Publishes <code>post-created</code> event to Kafka</li>
                </ol>
              </li>
            </ul>
          </section>

          <section>
            <h3>Media Processing Pipeline</h3>
            <ul>
              <li><strong>Triggered by</strong>: S3 event notification or Kafka event</li>
              <li><strong>Processing steps</strong>:
                <ol>
                  <li><strong>Resize</strong>: Generate 4 versions (150×150 thumbnail, 320×320, 640×640, 1080×1080)</li>
                  <li><strong>Apply filters</strong>: If user selected a filter, apply server-side (or client-side pre-upload)</li>
                  <li><strong>Generate blurhash</strong>: Low-res placeholder for progressive loading</li>
                  <li><strong>Extract EXIF</strong>: GPS coordinates, camera info (strip sensitive data)</li>
                  <li><strong>Content moderation</strong>: NSFW detection, violence detection (ML model)</li>
                  <li><strong>Video processing</strong>: Transcode to multiple resolutions (360p, 720p, 1080p), generate thumbnails</li>
                </ol>
              </li>
              <li><strong>Technology</strong>: AWS Lambda for image processing, FFmpeg for video, GPU instances for ML</li>
              <li><strong>Output</strong>: Multiple resized images stored back in S3, CDN URLs generated</li>
            </ul>
          </section>

          <section>
            <h3>Feed Service (Hybrid Fan-Out)</h3>
            <ul>
              <li>Same hybrid approach as Twitter/Facebook (see News Feed design)</li>
              <li>Normal users: fan-out on write to Redis</li>
              <li>Celebrities: fan-out on read</li>
              <li><strong>Feed ranking</strong>: ML model considers:
                <ul>
                  <li>Relationship strength (how often you interact with the poster)</li>
                  <li>Post recency</li>
                  <li>Engagement velocity (how fast it's getting likes)</li>
                  <li>Content type (photos vs. videos vs. carousels)</li>
                  <li>User's historical preferences</li>
                </ul>
              </li>
            </ul>
          </section>

          <section>
            <h3>Story Service</h3>
            <ul>
              <li><strong>24-hour ephemeral content</strong></li>
              <li><strong>Storage</strong>: S3 with TTL (lifecycle policy deletes after 24 hours)</li>
              <li><strong>Serving</strong>: Stories for users you follow are pre-fetched</li>
              <li><strong>Data model</strong>: Cassandra with TTL = 86400 seconds</li>
              <li><strong>Viewing</strong>: Stories are displayed in a horizontal carousel, ordered by recency and relationship strength</li>
              <li><strong>Story tray</strong>: Pre-computed list of users who have active stories → stored in Redis</li>
            </ul>
          </section>

          <section>
            <h3>Explore Service</h3>
            <ul>
              <li><strong>Purpose</strong>: Surface interesting content from users you don't follow</li>
              <li><strong>How</strong>:
                <ol>
                  <li>Collaborative filtering: "Users similar to you liked these posts"</li>
                  <li>Content-based: Posts with hashtags/locations matching your interests</li>
                  <li>Engagement signals: High like velocity posts</li>
                </ol>
              </li>
              <li><strong>Implementation</strong>:
                <ul>
                  <li>Offline: Spark job computes candidate posts per interest cluster</li>
                  <li>Online: ML ranking model scores candidates for each user</li>
                  <li>Cached in Redis with TTL</li>
                </ul>
              </li>
            </ul>
          </section>

          <section>
            <h3>Social Service (Follow, Like, Comment)</h3>
            <ul>
              <li><strong>Follow</strong>: Write to MySQL (source of truth for social graph) + update Redis follower sets + publish <code>follow-event</code> to Kafka</li>
              <li><strong>Like</strong>: Atomic check-and-set in Redis (<code>SADD liked:{'\u007b'}post_id{'\u007d'} {'{'}user_id{'}'}</code>) + increment counter (<code>INCR like_count:{'\u007b'}post_id{'\u007d'}</code>) + Kafka event for async DB write + notification</li>
              <li><strong>Comment</strong>: Write to Cassandra (partition key = post_id, clustering = comment_id for time ordering) + Kafka event → Notification Service</li>
              <li><strong>Dedup</strong>: Redis SET for <code>liked:{'\u007b'}post_id{'\u007d'}</code> prevents double-likes; idempotent on retry</li>
              <li><strong>Anti-spam</strong>: Rate limit comments (max 20/min per user), ML-based spam classifier on comment text</li>
            </ul>
          </section>

          <section>
            <h3>Notification Service</h3>
            <ul>
              <li>Consumes events from Kafka (<code>like-events</code>, <code>follow-events</code>, <code>comment-events</code>, <code>mention-events</code>)</li>
              <li><strong>Channels</strong>: APNs (iOS push), FCM (Android push), in-app notification feed</li>
              <li><strong>Batching</strong>: Multiple likes on the same post → collapse into "Alice and 42 others liked your photo" (not 43 separate pushes)</li>
              <li><strong>Notification feed</strong>: Stored in Cassandra (partition key = user_id, ordered by timestamp): the "Activity" tab</li>
              <li><strong>Rate limiting</strong>: Max 1 push per post per 5-minute window for the same event type</li>
            </ul>
          </section>

          <section>
            <h3>Search Service (Elasticsearch)</h3>
            <ul>
              <li><strong>Indexed entities</strong>: Users (username, full name, bio), Hashtags (#sunset → post count, trending score), Locations (place name, coordinates)</li>
              <li><strong>Features</strong>: Prefix autocomplete on usernames, fuzzy matching, trending hashtags</li>
              <li><strong>Ranking</strong>: For user search: verified badge boost + follower count + mutual followers. For hashtag search: post count + trending velocity</li>
              <li><strong>Sync</strong>: User profile changes → Kafka CDC → Elasticsearch consumer updates index</li>
              <li><strong>Note</strong>: Post content (captions) are NOT full-text searchable (Instagram design choice: discovery is via hashtags and Explore, not text search)</li>
            </ul>
          </section>

          <section>
            <h3>Analytics Pipeline</h3>
            <ul>
              <li>Consumes all Kafka event streams → Flink aggregation → ClickHouse</li>
              <li><strong>Metrics</strong>: Post engagement rates, story completion rates, follower growth, creator analytics dashboard</li>
              <li><strong>Used by</strong>: Explore ranking model training, content moderation signal enrichment, ad targeting</li>
            </ul>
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
            <h3>Upload Photo</h3>
            <CodeBlock language="http" code={uploadPostExample} />
          </section>
          <section>
            <h3>Get Pre-signed Upload URL</h3>
            <CodeBlock language="http" code={presignedUrlExample} />
          </section>
          <section>
            <h3>Get Feed</h3>
            <CodeBlock language="http" code={getFeedExample} />
          </section>
          <section>
            <h3>Get Stories</h3>
            <CodeBlock language="http" code={getStoriesExample} />
          </section>
          <section>
            <h3>Post Story</h3>
            <CodeBlock language="http" code={postStoryExample} />
          </section>
          <section>
            <h3>Like / Comment</h3>
            <CodeBlock language="http" code={likeCommentExample} />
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
            <h3>Cassandra: Posts</h3>
            <CodeBlock language="sql" code={postsSchema} />
          </section>
          <section>
            <h3>Cassandra: Stories (with TTL)</h3>
            <CodeBlock language="sql" code={storiesSchema} />
          </section>
          <section>
            <h3>Redis: Feed Cache</h3>
            <CodeBlock language="text" code={`Key:    feed:{user_id}
Type:   Sorted Set
Members: post_id
Scores:  ranking_score (not just timestamp — ML-ranked)
Max:     500 entries`} />
          </section>
          <section>
            <h3>Redis: Story Tray</h3>
            <CodeBlock language="text" code={`Key:    story_tray:{user_id}
Type:   Sorted Set
Members: poster_user_id
Scores:  latest_story_timestamp
TTL:     3600 (refresh hourly)`} />
          </section>
          <section>
            <h3>MySQL: Users &amp; Social Graph</h3>
            <CodeBlock language="sql" code={usersSchema} />
          </section>
          <section>
            <h3>S3: Media Storage Structure</h3>
            <CodeBlock language="text" code={s3Structure} />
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
          <h3>General</h3>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={[
              { concern: "Media loss", solution: "S3 with 11 nines durability, cross-region replication" },
              { concern: "Upload failure", solution: "Client retries with idempotent media_id; S3 multipart upload for large files" },
              { concern: "Feed cache loss", solution: "Rebuild from DB; degrade to reverse-chronological (no ranking)" },
              { concern: "Story expiration accuracy", solution: "Cassandra TTL handles deletion; client also checks expires_at" },
              { concern: "CDN cache invalidation", solution: "On post delete, purge CDN cache by URL pattern" },
              { concern: "Media processing failure", solution: "DLQ for failed processing jobs; retry with different worker" },
            ]}
          />

          <h3>Specific: Handling Image Upload Failures</h3>
          <ol>
            <li>Client uploads to S3 using multipart upload (resumable)</li>
            <li>If upload fails mid-way, client retries from last successful part</li>
            <li>If post metadata is saved but media processing fails → post is in "processing" state</li>
            <li>Background retry processes failed media</li>
            <li>After 3 failures → notify user to re-upload</li>
          </ol>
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
            <h3>Progressive Image Loading</h3>
            <ol>
              <li>First: Show blurhash placeholder (tiny hash → instant blur preview)</li>
              <li>Then: Load thumbnail (150px)</li>
              <li>Then: Load appropriate resolution based on device/viewport</li>
              <li>Uses <code>srcset</code> and <code>sizes</code> attributes for responsive images</li>
            </ol>
          </section>

          <section>
            <h3>Content Moderation Pipeline</h3>
            <CodeBlock language="text" code={moderationPipeline} />
          </section>

          <section>
            <h3>Hashtag and Location Pages</h3>
            <ul>
              <li>Hashtag page: Elasticsearch query for posts with specific hashtag</li>
              <li>Location page: Geospatial query (PostGIS or Elasticsearch geo_point)</li>
              <li>Both sorted by recency or "top" (engagement-based)</li>
            </ul>
          </section>

          <section>
            <h3>Private Accounts</h3>
            <ul>
              <li>Follow requires approval (status = 'pending')</li>
              <li>Posts only visible to approved followers</li>
              <li>Feed fan-out only to approved followers</li>
              <li>Explore page excludes private account posts</li>
            </ul>
          </section>

          <section>
            <h3>Instagram Reels (Video Feed)</h3>
            <ul>
              <li>Separate vertical video feed (like TikTok)</li>
              <li>Video transcoded to HLS/DASH adaptive streaming</li>
              <li>Recommendation engine: engagement-based + content understanding (video embeddings)</li>
              <li>Pre-fetch next 3 reels for smooth scrolling experience</li>
            </ul>
          </section>

          <section>
            <h3>Feed Ranking Model: ML Deep Dive</h3>
            <CodeBlock language="text" code={`Instagram's feed is NOT chronological. It's ranked by predicted engagement.

Features fed to the ranking model:
  User-author affinity:
    - interaction_score: how often user likes/comments author's posts (decay over time)
    - profile_visit_count: how often user visits author's profile
    - DM frequency: users who DM each other see each other's posts first

  Post features:
    - age_minutes: exponential decay (post from 1 hr ago >> post from 24 hrs ago)
    - content_type: photo / video / carousel (video gets ~1.3x implicit boost)
    - engagement_velocity: likes_in_first_30_min / impressions_in_first_30_min
    - caption_length, hashtag_count, has_location

  Context features:
    - time_of_day (user's local time), day_of_week
    - session_number_today: 1st open = best content; 5th open = deeper inventory
    - network_quality: on slow network, deprioritize video

Model: Multi-task learning — predict P(like), P(comment), P(save), P(share), P(dwell_time > 3s)
  Final score = w1*P(like) + w2*P(comment) + w3*P(save) + w4*P(share) + w5*P(dwell)
  Weights: save and share are weighted highest (stronger engagement signals than likes)

Serving: candidate generation (500 posts from fan-out cache) → ML ranking → top 50 served
Latency budget: < 100 ms for scoring 500 candidates (batched inference, ONNX on CPU)
Diversity injection: after ranking, ensure no 3 consecutive posts from same author`} />
          </section>

          <section>
            <h3>Race Condition: Post Visible Before Media Processed</h3>
            <CodeBlock language="text" code={`Problem: User creates post → metadata saved to DB → fan-out starts → followers see post
  But media is still processing (resize, filter, moderation). Followers see broken image.

Solution: Two-phase publishing
  Phase 1: Upload media + process (resize, moderate). Post status = "processing"
  Phase 2: Only after ALL media variants ready → set status = "published" → start fan-out

  Client shows spinner until post is "published" (typically 3-8 seconds).
  Fan-out never triggers for "processing" posts → followers never see broken images.`} />
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Separate media upload (async, multi-resolution transcoding) from feed fan-out — never fan-out until all variants are ready.</li>
              <li>Use object storage (S3) for originals and CDN for delivery; discuss thumbnail, feed, and full-resolution pipelines.</li>
              <li>Apply the same hybrid fan-out strategy as Twitter: push for normal accounts, pull-merge for celebrity/influencer posts.</li>
              <li>Store the social graph in a graph DB or adjacency lists sharded by user_id; feed generation reads follower lists from cache.</li>
              <li>Cover Stories separately: ephemeral TTL in Redis, separate CDN paths, no fan-out to main feed.</li>
              <li>Quantify storage with Back-of-the-Envelope Estimation: 100M photos/day × 2 MB average = 200 TB/day ingest before compression tiers.</li>
              <li>Common pitfall: triggering fan-out before transcoding completes, showing broken or single-resolution images to millions of followers.</li>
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
            <h3>Fan-Out on Write vs Fan-Out on Read for Feed Generation</h3>
            <CodeBlock language="text" code={`Instagram's core design decision: how to deliver posts to followers' feeds?

Fan-Out on Write (push model):
  When Alice posts → immediately write Alice's post_id to every follower's feed cache

  ✓ Feed reads are O(1): just read pre-populated feed list
  ✓ Consistent feed across devices (pre-computed, same order)
  ✗ Write amplification: Alice has 100M followers → 100M Redis writes per post
  ✗ Celebrities cause thundering herd on write path
  ✗ Wasted work: most followers won't see the post in their next session

Fan-Out on Read (pull model):
  When Bob opens his feed → fetch latest posts from all 500 users he follows

  ✓ No write amplification
  ✓ Always fresh (no stale cached feed)
  ✗ Read fan-out: 500 followees × DB query per = 500 queries per feed load
  ✗ Latency: N queries serialized or N parallel with fan-out overhead

Instagram's Hybrid Approach ⭐:
  Regular users (< 50K followers): Fan-out on WRITE
    Post → async worker → write post_id to Redis feed:{follower_id} for each follower
    Each follower's feed is a sorted set of post_ids
    Cost: manageable for typical users (200-1000 followers)

  Celebrities (> 50K followers): Fan-out on READ
    Don't pre-compute their posts in follower feeds
    On feed request: fetch 500 posts from each followed celebrity (pull)

  Feed assembly on read:
    pre_computed_feed = Redis: feed:{user_id} (from regular users)
    celebrity_posts = merge(query latest 50 posts from each followed celeb)
    final_feed = merge_sorted(pre_computed_feed, celebrity_posts)
              → ML rank → return top 50

  This is called the "Hybrid Fan-out" and is used by Instagram, Twitter, and Facebook.`} />
          </section>

          <section>
            <h3>Photo Storage Optimization: CDN Tiering and Image Compression</h3>
            <CodeBlock language="text" code={`Instagram serves 100B+ photos/day across multiple resolutions.
Storage and CDN bandwidth are the largest cost drivers.

Resolution variants stored per photo:
  thumbnail: 150×150 (for feed grid, 2-3 KB)
  low_res: 480×480 (feed display on mobile, 20-40 KB)
  standard: 1080×1080 (full view, 100-200 KB)
  original: as uploaded (up to 10 MB, never served directly)

Storage tiers:
  Hot (CDN edge): thumbnails + low_res for recent posts (last 30 days)
    → ~80% of serves come from recent content
    Cost: higher per GB but zero origin load

  Warm (S3 Standard): standard + all sizes for 30-180 day old posts
    → Served via CDN on demand, cached on first access

  Cold (S3 Glacier): original files + all sizes for > 180 days old
    → Retrieved on-demand with 1-12 hour delay (acceptable for old content)
    → 70% cheaper than S3 Standard per GB

Compression strategy:
  JPEG → WebP: 30-40% smaller at same visual quality
  Lossy compression: quality=85 for thumbnails, quality=92 for standard
  Progressive JPEG: browser shows low-quality preview while downloading
  Result: 40% reduction in CDN egress cost

CDN cache hit rate: ~95% for thumbnails, ~80% for standard resolution
  (recently uploaded photos by celebrities get >1B serves from CDN, zero S3 cost)`} />
          </section>

          <section>
            <h3>Explore Page: Content Discovery via Graph Signals</h3>
            <CodeBlock language="text" code={`Instagram Explore shows content from people you DON'T follow.
Goal: maximize engagement while introducing users to new creators.

Signal types:

  1. Interest graph (most important):
     Cluster users by engagement patterns
     "Users like Alice (who likes dog photos) also engage with these accounts"
     Graph-based clustering → interest communities

  2. Content understanding:
     Computer vision: classify photo content (food, fashion, travel, etc.)
     Match user's historically engaged categories

  3. Social graph proximity:
     Posts liked by people I follow → second-degree signal
     "12 people you follow saved this post" → strong interest signal

  4. Trending:
     Posts with unusually high engagement velocity in past 1 hour
     ZADD trending:explore post_id {velocity_score}

Candidate generation → ranking pipeline:
  1. Retrieve ~10K candidates from interest graph + social graph + trending
  2. ML ranking model (same as feed): predict P(like), P(save), P(follow)
  3. Diversity enforcement: max 1 post per creator in top 50
  4. Safety filter: verified brand-safe content only for non-personalized positions
  5. Novelty boost: content user hasn't seen before gets a slight rank boost

Key difference from Feed:
  Feed: optimize for engagement with KNOWN creators (satisfaction)
  Explore: optimize for engagement + creator DISCOVERY (growth)
  Explore uses slightly higher novelty weight to surface new creators`} />
          </section>
        </div>
      ),
    },
  ],
};
