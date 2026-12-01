import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "DAU", calculation: "Given (product assumption)", value: "500M" },
  { metric: "Photo uploads / day", calculation: "500M DAU x 0.2", value: "100M" },
  { metric: "Avg photo size (original)", calculation: "Typical camera payload assumption", value: "3 MB" },
  { metric: "Original photo storage / day", calculation: "100M x 3 MB", value: "300 TB/day" },
  { metric: "Original photo storage / year", calculation: "300 TB/day x 365", value: "~110 PB/year" },
  { metric: "Resized versions per photo", calculation: "4 variants (thumbnail, small, medium, large)", value: "3 MB total resizes" },
  { metric: "Total media storage / day", calculation: "300 TB originals + 300 TB resizes", value: "600 TB/day" },
  { metric: "Total media ingest / year", calculation: "600 TB/day x 365 (raw annual ingest)", value: "~220 PB/year" },
  { metric: "Feed reads / day", calculation: "500M DAU x 10 (read-heavy, ~58K reads/sec)", value: "5B" },
  { metric: "Stories uploads / day", calculation: "500M DAU x 1 (24-hour ephemeral lifecycle)", value: "500M" },
];

const instagramApiInterface = `export type MediaFilter = "normal" | "clarendon" | "gingham" | "juno" | "lark";
export type MediaType = "image" | "video";

export interface PresignedUploadRequest {
  mediaType: MediaType;
  contentType: string;
  byteSize: number;
}

export interface PresignedUploadResponse {
  uploadUrl: string;
  mediaId: string;
  expiresInSeconds: number;
}

export interface GeoLocation {
  latitude: number;
  longitude: number;
  name: string;
}

export interface CreatePostRequest {
  mediaIds: string[];
  caption: string;
  location?: GeoLocation;
  taggedUserIds?: string[];
  filter?: MediaFilter;
}

export interface PostResponse {
  postId: string;
  authorId: string;
  status: "processing" | "published";
  createdAt: string;
}

export interface FeedPost {
  postId: string;
  author: {
    userId: string;
    username: string;
    avatarUrl: string;
    isVerified: boolean;
  };
  caption: string;
  mediaUrls: {
    thumbnail: string;
    small: string;
    medium: string;
    large: string;
  };
  blurhash: string;
  likeCount: number;
  commentCount: number;
  hasLiked: boolean;
  createdAt: string;
}

export interface GetFeedResponse {
  posts: FeedPost[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface StoryItem {
  storyId: string;
  mediaUrl: string;
  mediaType: MediaType;
  createdAt: string;
  expiresAt: string;
}

export interface StoryTrayItem {
  user: {
    userId: string;
    username: string;
    avatarUrl: string;
  };
  stories: StoryItem[];
  allSeen: boolean;
}

export interface InstagramClient {
  getUploadUrl(request: PresignedUploadRequest): Promise<PresignedUploadResponse>;
  createPost(request: CreatePostRequest): Promise<PostResponse>;
  getFeed(limit?: number, cursor?: string): Promise<GetFeedResponse>;
  getStoriesTray(): Promise<{ storyTrays: StoryTrayItem[] }>;
  createStory(mediaId: string, stickers?: string[]): Promise<{ storyId: string; expiresAt: string }>;
  likePost(postId: string): Promise<{ success: boolean; likeCount: number }>;
  addComment(postId: string, text: string): Promise<{ commentId: string; createdAt: string }>;
}`;

const uploadPostExample = `POST /api/v1/posts HTTP/1.1
Host: api.instagram.com
Authorization: Bearer <user_token>
Content-Type: application/json

{
  "media_ids": ["media-uuid-1"],
  "caption": "Beautiful sunset! #nature",
  "location": { "lat": 37.7749, "lng": -122.4194, "name": "San Francisco" },
  "tagged_users": ["user-456"],
  "filter": "clarendon"
}

HTTP/1.1 201 Created
Content-Type: application/json

{
  "post_id": "719284910284719203",
  "status": "processing",
  "created_at": "2026-03-15T18:42:00Z"
}`;

const presignedUrlExample = `GET /api/v1/media/upload-url?type=image&content_type=image%2Fjpeg HTTP/1.1
Host: api.instagram.com
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "upload_url": "https://s3.amazonaws.com/instagram-media/media-uuid-1?AWSAccessKeyId=AKIAIOSFODNN7EXAMPLE&Signature=vjbyPxybdZaNmGa%2ByT272YEAiv4%3D&Expires=1742064120",
  "media_id": "media-uuid-1",
  "expires_in": 900
}`;

const getFeedExample = `GET /api/v1/feed?cursor=719284910284719200&limit=10 HTTP/1.1
Host: api.instagram.com
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "posts": [
    {
      "post_id": "719284910284719200",
      "author": {
        "user_id": "usr_948271",
        "username": "photographer_jane",
        "avatar_url": "https://cdn.instagram.com/avatars/usr_948271.jpg",
        "is_verified": true
      },
      "caption": "Golden gate reflections at dusk.",
      "media_urls": {
        "thumbnail": "https://cdn.instagram.com/media/usr_948271/2026/03/m1/thumb_150.jpg",
        "small": "https://cdn.instagram.com/media/usr_948271/2026/03/m1/small_320.jpg",
        "medium": "https://cdn.instagram.com/media/usr_948271/2026/03/m1/medium_640.jpg",
        "large": "https://cdn.instagram.com/media/usr_948271/2026/03/m1/large_1080.jpg"
      },
      "blurhash": "LEHLk~WB2yk8pyo0adR*.7kCMdnj",
      "like_count": 1420,
      "comment_count": 89,
      "has_liked": false,
      "created_at": "2026-03-15T18:30:00Z"
    }
  ],
  "next_cursor": "719284910284719185",
  "has_more": true
}`;

const getStoriesExample = `GET /api/v1/stories/feed HTTP/1.1
Host: api.instagram.com
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "story_trays": [
    {
      "user": {
        "user_id": "usr_102938",
        "username": "travel_dan",
        "avatar_url": "https://cdn.instagram.com/avatars/usr_102938.jpg"
      },
      "stories": [
        {
          "story_id": "st_9482019283",
          "media_url": "https://cdn.instagram.com/stories/st_9482019283.jpg",
          "created_at": "2026-03-15T14:10:00Z",
          "expires_at": "2026-03-16T14:10:00Z"
        }
      ]
    }
  ]
}`;

const postStoryExample = `POST /api/v1/stories HTTP/1.1
Host: api.instagram.com
Authorization: Bearer <user_token>
Content-Type: application/json

{
  "media_id": "media-uuid-story-1",
  "stickers": ["location_tag_sf", "poll_question_1"],
  "music_id": "track_98124"
}

HTTP/1.1 201 Created
Content-Type: application/json

{
  "story_id": "st_9482019283",
  "created_at": "2026-03-15T18:45:00Z",
  "expires_at": "2026-03-16T18:45:00Z"
}`;

const likeCommentExample = `POST /api/v1/posts/719284910284719200/like HTTP/1.1
Host: api.instagram.com
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{ "success": true, "like_count": 1421 }

POST /api/v1/posts/719284910284719200/comments HTTP/1.1
Host: api.instagram.com
Authorization: Bearer <user_token>
Content-Type: application/json

{ "text": "Amazing photo!" }

HTTP/1.1 201 Created
Content-Type: application/json

{ "comment_id": "cm_82910482", "created_at": "2026-03-15T18:46:12Z" }`;

const postsSchema = `CREATE TABLE posts (
    post_id         BIGINT,         -- Snowflake ID
    user_id         UUID,
    caption         TEXT,
    media_urls      LIST<TEXT>,     -- CDN URLs for different sizes
    location        TEXT,
    hashtags        SET<TEXT>,
    tagged_users    SET<UUID>,
    status          VARCHAR,        -- 'processing', 'published', 'deleted'
    like_count      COUNTER,
    comment_count   COUNTER,
    created_at      TIMESTAMP,
    PRIMARY KEY (post_id)
);

-- User's own posts (profile grid and celebrity pull source)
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
    expires_at  TIMESTAMP,        -- application-level expiry check
    PRIMARY KEY (user_id, story_id)
) WITH CLUSTERING ORDER BY (story_id DESC)
  AND default_time_to_live = 86400;`;

const usersSchema = `CREATE TABLE users (
    user_id         UUID PRIMARY KEY,
    username        VARCHAR(30) UNIQUE,
    display_name    VARCHAR(64),
    bio             TEXT,
    avatar_url      TEXT,
    post_count      INT DEFAULT 0,
    follower_count  INT DEFAULT 0,
    following_count INT DEFAULT 0,
    is_private      BOOLEAN DEFAULT FALSE,
    created_at      TIMESTAMP
);

CREATE TABLE follows (
    follower_id  UUID,
    followee_id  UUID,
    status       ENUM('active', 'pending'),
    created_at   TIMESTAMP,
    PRIMARY KEY (follower_id, followee_id),
    INDEX idx_followee (followee_id)
);`;

const redisFeedSchema = `# Redis Feed Cache Schema & CLI Operations
# Key: feed:{user_id}
# Type: Sorted Set (ZSET)
# Member: post_id
# Score: created_at timestamp
# Purpose: Bounded candidate retrieval with ML ranking computed dynamically at read time
# Max: 500 entries

# Add post pointer to user timeline (scored by creation timestamp)
ZADD feed:usr_8921 1742064120 719284910284719203

# Retrieve bounded chronological candidate post IDs for read-time ranking
ZREVRANGE feed:usr_8921 0 499

# Maintain sliding window cap of 500 posts
ZREMRANGEBYRANK feed:usr_8921 0 -501

# Asynchronous eviction on post deletion or unfollow
ZREM feed:usr_8921 719284910284719203`;

const redisStoryTraySchema = `# Redis Story Tray Schema & CLI Operations
# Key: story_tray:{user_id}
# Type: Sorted Set (ZSET)
# Member: poster_user_id
# Score: latest_story_timestamp
# Lifecycle: Asynchronously updated on story publish or expiry, and periodically rebuilt as a recovery mechanism

# Add or update poster in follower story tray when a story is published
ZADD story_tray:usr_8921 1742064120 usr_102938
EXPIRE story_tray:usr_8921 3600

# Read active story creators ordered by latest timestamp (Story Service authoritatively validates expires_at)
ZREVRANGE story_tray:usr_8921 0 -1 WITHSCORES`;

const s3Structure = `bucket: "instagram-media"
prefix_structure: "/{user_id}/{year}/{month}/{media_id}/"
stored_objects:
  - name: "original.jpg"
    description: "Original master upload archived to Glacier after 180 days"
  - name: "thumb_150.jpg"
    description: "150x150 thumbnail for profile grid and search previews"
  - name: "small_320.jpg"
    description: "320x320 resolution for compact mobile displays"
  - name: "medium_640.jpg"
    description: "640x640 resolution for standard mobile feed display"
  - name: "large_1080.jpg"
    description: "1080x1080 resolution for high-density screens and full-screen view"
  - name: "blurhash.txt"
    description: "Compact string hash placeholder for instant blur preview"`;

const moderationPipeline = `stages:
  stage_1_intake:
    trigger: "Media binary uploaded to S3 staging prefix"
    event: "Post Service persists post(status=processing) and emits post-created event to Kafka"
  stage_2_automated_ml:
    computer_vision: "NSFW, violence, and gore detection models score image frames"
    nlp_analysis: "Optical character recognition (OCR) and caption analysis evaluate hate speech"
  stage_3_decision_tree:
    auto_reject:
      condition: "Violation score > 0.85"
      outcome: "Quarantine asset, update status to rejected in DB, and notify author without publishing"
    human_review:
      condition: "Violation score between 0.40 and 0.85"
      outcome: "Route asset to internal human moderation queue with 15-minute SLA"
    auto_publish:
      condition: "Violation score < 0.40"
      outcome: "Promote media to public CDN, atomically update post status to published in DB, and emit post-published event to Kafka"`;

const kafkaEventDesign = `topics:
  post_events: "post-created (triggers media pipeline), post-published (triggers fan-out, search indexing, and notifications), or post-deleted (triggers cache and index eviction)"
  story_events: "story-created or story-expired"
  like_events: "like or unlike interactions on posts"
  follow_events: "follow, unfollow, or block events for relationship graph updates"
  comment_events: "new comment or comment deletion on posts"
  notification_events: "batched mobile push alerts and in-app activity triggers"

post_events_configuration:
  partitions: 128
  partition_key: "author_id (guarantees strict per-creator ordering across Kafka partitions)"
  retention_period: "7 days"
  replication_factor: 3
  min_insync_replicas: 2

producer_settings:
  idempotence: true # enable.idempotence=true — prevents duplicate Kafka records caused by producer retries
  payload_schema:
    event_id: "UUID"
    event_type: "post-created | post-published | post-deleted"
    post_id: "int64"
    author_id: "UUID"
    status: "processing | published | deleted"
    media_urls: "string[]"
    created_at: "timestamp"

consumer_groups:
  media_pipeline:
    consumes: "post-created"
    action: "Resize variants, generate blurhash, and run moderation, then on success, atomically mark published in DB and emit post-published"
  fan_out_worker:
    consumes: "post-published"
    action: "ZADD post_id to follower Redis feeds for accounts below the illustrative ~50K celebrity threshold"
  search_indexer:
    consumes: "post-published and post-deleted"
    action: "Upsert or delete hashtags and locations in Elasticsearch inverted indexes"
  notification_worker:
    consumes: "post-published, like_events, and comment_events"
    action: "Dispatches batched mobile push notifications and activity feed updates"
  analytics_pipeline:
    consumes: "All post_events, like_events, and story_events"
    action: "Streams events to Apache Flink for windowed aggregations and sinks to ClickHouse"

consumer_idempotency:
  delivery_guarantee: "At-least-once delivery, requiring all consumers to implement idempotent execution"
  fan_out_workers: "Redis ZADD is inherently idempotent on duplicate event replay"
  search_indexer: "Elasticsearch writes use post_id as document ID for idempotent upserts"
  notification_worker: "Deduplicates alerts using Redis SETNX on event_id or post_id:user_id time windows"
  analytics_pipeline: "Flink windowing deduplicates incoming events by event_id before database insertion"

pipeline_paths:
  sync_upload_path: "Client uploads to S3 -> Post Service persists post(status=processing) -> emit post-created -> return 201 Created"
  async_publishing_path: "Media pipeline finishes -> atomically update status=published in DB -> emit post-published event via transactional outbox/CDC -> fan-out, search, and notification consumers process in parallel"
  deletion_path: "Authorize delete -> canonical tombstone/delete in DB -> emit post-deleted event -> async workers remove feed pointers, delete search index docs, and trigger async CDN purge while read-time checks suppress content during propagation"
  dead_letter_queue: "Route to post-events-dlq after 3 retries, and alert when consumer lag exceeds 60s"`;

const feedRankingModelYaml = `model_objective: "Multi-task neural network predicting P(like), P(comment), P(save), P(share), and P(dwell_time > 3s)"
scoring_function: "Score = w1*P(like) + w2*P(comment) + w3*P(save) + w4*P(share) + w5*P(dwell)"
weight_priority: "Saves and shares carry highest weights because they indicate stronger positive intent than likes"

feature_engineering:
  user_author_affinity:
    interaction_score: "Exponential decay of user likes and comments on author content"
    profile_visit_count: "Frequency of explicit profile navigations"
    interaction_history: "Bi-directional user-author interaction history elevates relevant author posts to top of feed"
  post_signals:
    recency_decay: "Exponential decay based on post age in minutes"
    content_format: "Photo, video, or carousel (video receives approximately 1.3x implicit boost)"
    engagement_velocity: "Ratio of likes in first 30 minutes over impressions in first 30 minutes"
    metadata_completeness: "Presence of location tags, caption quality, and hashtag count"
  context_signals:
    temporal: "User local time of day and day of week"
    session_depth: "First daily session prioritizes peak content, while fifth session explores deeper inventory"
    network_connection: "Deprioritize heavy video assets on 3G or constrained cellular connections"

serving_pipeline:
  candidate_generation: "Retrieve bounded candidates from Redis feed cache (scored by created_at) and pull recent celebrity posts"
  visibility_filtering: "Filter out stale pointers from unfollows, blocks, deleted posts, and private accounts"
  inference_stage: "Batch score ~500 merged candidates with ONNX runtime on CPU within 100ms latency budget"
  diversity_injection: "Enforce constraint of no more than 2 consecutive posts from the same author"
  hydration_and_output: "Hydrate top 50 ranked posts with user and media metadata, returning cursor-paginated payload"`;

const twoPhasePublishingYaml = `race_condition_scenario:
  problem: "User creates post -> metadata saved to DB -> premature fan-out triggers -> followers see post in timeline"
  failure_mode: "Followers load feed before media variants are resized or moderated, causing broken image icons"

two_phase_publishing_solution:
  phase_1_staging:
    actions: "Upload media to the S3 staging prefix, while Post Service stores the post with status = 'processing' and emits a post-created event"
    client_behavior: "Displays upload spinner while waiting for processing confirmation (typically 3 to 8 seconds)"
  phase_2_release:
    prerequisite: "All 4 image variants generated, CDN edge warmed, and moderation check passed"
    state_transition: "Atomically update post record in database to status = 'published'"
    event_emission: "Publishing pipeline emits post-published event to Kafka via transactional outbox or CDC"
    fan_out_dispatch: "Fan-Out Service consumes post-published event to populate follower Redis feeds (< ~50K followers)"
    guarantee: "Followers never receive timeline references to posts in 'processing' status because fan-out only consumes post-published"`;

const fanOutTradeoffYaml = `fan_out_on_write_push_model:
  mechanism: "When a creator posts, immediately write post_id to every follower's Redis feed cache (scored by created_at)"
  advantages:
    - "Candidate retrieval is bounded to at most 500 entries, so latency remains effectively constant with respect to total feed history"
    - "Consistent timeline order across devices and rapid in-memory candidate reads"
  disadvantages:
    - "Severe write amplification: an account with 100M followers causes 100M Redis writes per post"
    - "High-follower accounts create thundering herd spikes on worker queues"
    - "Wasted compute and memory for followers who remain inactive"

fan_out_on_read_pull_model:
  mechanism: "When a viewer opens their feed, dynamically query the latest posts from all followed accounts"
  advantages:
    - "Zero write amplification at publication time"
    - "Always returns fresh content without maintaining persistent caches"
  disadvantages:
    - "Read amplification: 500 followed creators require 500 database lookups per feed load"
    - "Unacceptable p99 latency caused by parallel scatter-gather network overhead"

instagram_hybrid_approach:
  regular_users:
    condition: "Audience < 50,000 followers (illustrative threshold tuned dynamically by fan-out cost and lag)"
    strategy: "Fan-out on write: async workers write post_id to Redis feed:{follower_id} sorted set (max 500 entries, scored by created_at)"
    overhead: "Manageable write cost for typical social graphs (200 to 1,000 followers)"
  celebrity_accounts:
    condition: "Audience >= 50,000 followers (illustrative threshold)"
    strategy: "Fan-out on read: bypass push fan-out so posts remain in the creator's user_posts table and are pulled at read time"
  read_time_assembly:
    bounded_candidate_retrieval: "Fetch bounded candidates from Redis feed:{user_id} (regular accounts, scored by created_at)"
    celebrity_timeline: "Fetch latest ~50 posts from each followed celebrity"
    visibility_and_auth_filter: "Filter out stale pointers from unfollows, blocks, deleted posts, or private accounts"
    merge_and_rank: "Merge candidates (~500 posts), execute ML ranking at read time, hydrate post metadata, and return top 50"`;

const photoStorageTieringYaml = `scale_metrics:
  daily_serves: "100B+ photos/day across multiple resolutions"
  primary_cost_drivers: "Storage volume and CDN bandwidth"

resolution_variants:
  thumbnail:
    dimensions: "150x150"
    size: "2 to 3 KB"
    purpose: "Feed grid display and search previews"
  low_res:
    dimensions: "480x480"
    size: "20 to 40 KB"
    purpose: "Mobile feed timeline rendering"
  standard:
    dimensions: "1080x1080"
    size: "100 to 200 KB"
    purpose: "Full-screen detailed view"
  original:
    dimensions: "Unmodified source"
    size: "Up to 10 MB"
    purpose: "Master asset archived in object storage (never served directly)"

storage_tiers:
  hot_tier:
    layer: "CDN edge POPs"
    content: "Thumbnails and low-res variants for posts created in the last 30 days"
    traffic_share: "~80% of all image read requests"
    benefit: "Dramatically reduced origin server egress load during peak popularity"
  warm_tier:
    layer: "S3 Standard storage"
    content: "Standard and low-res variants for posts aged 30 to 180 days"
    access_model: "Fetched on demand by CDN and cached on first request"
  cold_tier:
    layer: "S3 Glacier"
    content: "Original upload files and old variants for content older than 180 days"
    retrieval_sla: "1 to 12 hours asynchronous retrieval delay"
    cost_advantage: "70% cheaper per gigabyte than S3 Standard"

compression_strategy:
  format_migration: "JPEG to WebP achieves 30% to 40% reduction in byte size at equivalent visual quality"
  lossy_settings: "quality=85 for thumbnails, quality=92 for standard 1080px images"
  progressive_rendering: "Progressive encoding enables instant low-fidelity rendering during stream download"
  aggregate_savings: "40% reduction in overall CDN egress expenses"

cdn_hit_rates:
  thumbnails: "~95% cache hit rate"
  standard_resolution: "~80% cache hit rate"
  high_profile_impact: "Celebrity uploads exceeding 1B views are overwhelmingly served from edge caches, minimizing S3 origin egress"`;

const exploreDiscoverySignalsYaml = `discovery_objective:
  target_inventory: "Content from accounts the user does NOT currently follow"
  optimization_goal: "Maximize long-term engagement while introducing users to new creators"

ranking_signals:
  interest_graph:
    importance: "Primary signal"
    mechanism: "Collaborative filtering clusters users with shared interaction patterns"
    example: "Users who interact with wildlife photography also engage with specific outdoor creators"
  content_understanding:
    mechanism: "Computer vision classifiers categorize images into topics (food, travel, architecture)"
    personalization: "Matches visual tags against user historical topic affinity vectors"
  social_graph_proximity:
    mechanism: "Second-degree social graph endorsements"
    signal_strength: "Posts saved or liked by followed connections indicate strong community relevance"
  trending_velocity:
    mechanism: "Detects anomalous like and comment acceleration within the trailing 1-hour window"
    redis_operation: "ZADD trending:explore <velocity_score> <post_id>"

candidate_generation_and_ranking:
  step_1_candidate_pool: "Retrieve ~10,000 candidates from interest graph, social proximity, and trending queues"
  step_2_ml_scoring: "Multi-task model predicts P(like), P(save), and P(follow)"
  step_3_diversity_filter: "Enforce strict ceiling of at most 1 post per creator within the top 50 results"
  step_4_brand_safety: "Filter content against safety heuristics before serving non-personalized slots"
  step_5_novelty_adjustment: "Apply weight bonus to relevant creators the user has never viewed"

architectural_distinction_from_home_feed:
  home_feed: "Optimizes for relationship satisfaction with known creators"
  explore_feed: "Optimizes for network expansion and organic creator discovery"
  novelty_bias: "Explore utilizes elevated novelty weights to prevent echo chambers"`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "09-instagram",
  quickCard: {
    kind: "hld",
    archetype: "A media-heavy feed where the unlock is a two-phase publish, so fan-out only starts after every image variant is resized and moderated.",
    decisions: [
      { choice: "Pre-signed S3 upload straight from the client", why: "App servers never proxy 3 MB originals, and a `post-created` event triggers async resizing and moderation." },
      { choice: "Two-phase publish from processing to published", why: "Fan-out consumes only `post-published`, emitted after 4 variants and moderation pass, so followers never see broken images." },
      { choice: "Hybrid fan-out at an illustrative ~50K followers", why: "Below it, push `post_id` into a Redis feed capped at 500. Above it, pull the latest ~50 posts from `user_posts` at read." },
      { choice: "ML ranking at read time over about 500 candidates", why: "ONNX on CPU within a 100ms budget, with a fallback to reverse-chronological if ranking degrades." },
      { choice: "Stories expire by Cassandra TTL plus an `expires_at` check", why: "The Story Service validates `expires_at` on every read, and stories never fan out into the home feed." },
    ],
    numbers: [
      { label: "daily active users", value: "500M" },
      { label: "photo uploads per day", value: "100M" },
      { label: "total media ingest per day", value: "600 TB/day" },
      { label: "feed load p99 target", value: "< 200ms" },
    ],
    failures: [
      { what: "Celebrity photo hammers one like counter and the CDN origin", fix: "Pre-warm CDN edges before `post-published` fires and shard counters across sub-keys such as `like_count:{post_id}:0..7`." },
      { what: "Media processing backlog strands posts in processing", fix: "Auto-scale Lambda workers, send borderline moderation to a human queue and dead-letter jobs after 3 retries so the user re-uploads." },
      { what: "Deleted post still sits in feeds and CDN caches", fix: "Tombstone it and emit `post-deleted`. Workers `ZREM`, de-index and purge the CDN while read-time checks suppress it meanwhile." },
    ],
    followUps: [
      "Why not start fan-out the moment post metadata is saved?",
      "How do Stories truly expire, and what stops the CDN serving one after 24 hours?",
      "How would the Explore feed differ from the home feed in candidate sources and ranking goals?",
    ],
  },
  stars: 3,
  category: "social",
  difficulty: "easy",
  companies: ["Meta", "Snap", "Amazon"],
  relatedConcepts: [
    "16-cdn-and-edge-delivery",
    "21-storage-types-block-file-object",
    "12-caching-patterns-and-invalidation",
    "31-system-design-interview-patterns",
  ],
  seniorDepth: {
    slug: "09-instagram",
    targetLevel: "senior",
    sheetGuidance: {
      arch25:
        "Cover the upload path (pre-signed S3, async resize, two-phase publish via post-created and post-published events) and hybrid feed fan-out. State 500M DAU, 100M uploads/day, and why you never fan-out before media is ready.",
      arch50:
        "Add Stories (24h logical lifetime via Cassandra TTL and expires_at, story tray in Redis), Explore ranking pipeline, and hashtag search via Elasticsearch. Tie celebrity threshold (illustrative ~50K followers) to the Fan-Out Service in the diagram.",
      arch75:
        "Staff: 600 TB/day storage tiering (~220 PB/year raw annual ingest, S3 Glacier for originals older than 180 days), multi-region CDN, media processing backpressure at 1,200 uploads/sec peak, and cost of serving 5B feed reads/day.",
    },
    preamble: {
      prompt:
        "Design Instagram, a photo-sharing app with a personalized feed, ephemeral Stories, and content discovery.",
      clarifyingQuestions: [
        {
          question:
            "For the home feed, do we fan-out on write, read, or a hybrid? How do celebrity accounts (illustrative threshold: ~50K+ followers) change the answer?",
          why: "This is the central feed trade-off. A celebrity post that fans out on write becomes millions of Redis writes, which means you need the hybrid model before anything else scales.",
        },
        {
          question:
            "What is the Stories lifecycle and do expired stories need hard deletion or is lazy expiry OK?",
          why: "Stories have 500M uploads/day with a 24-hour logical lifetime. Cassandra row TTL (86400s) and expires_at validation govern application visibility, while S3 lifecycle rules asynchronously delete media files.",
        },
        {
          question:
            "How do we store photos, including original plus resized variants? What is the acceptable upload-to-visible latency?",
          why: "At 100M uploads/day (3 MB originals, four resized versions), you're looking at 600 TB/day (~220 PB/year raw annual ingest). The answer determines S3 layout, CDN warming, and the two-phase publish gate.",
        },
        {
          question:
            "What scale are we designing for in terms of DAU, feed reads, and storage growth?",
          why: "Anchors the math: 500M DAU, 5B feed reads/day (~58K/sec), 100M photo uploads/day. Without these numbers every component choice is guesswork.",
        },
      ],
      inScope: [
        "Photo upload pipeline (pre-signed S3, media processing, moderation)",
        "CDN + S3 storage with four resized variants",
        "Hybrid feed fan-out (write for normal users, read-merge for celebrities)",
        "Stories (24h TTL, story tray, CDN delivery)",
        "Hashtag search and Explore discovery",
        "Capacity estimation with shown math",
      ],
      outOfScope: [
        "Full ML ranking model training pipeline",
        "Direct messaging / chat (acknowledged as a core product requirement, but out of scope for this architecture, see Real-Time Chat)",
        "Ad insertion and monetization",
      ],
      assumptions: [
        "500M DAU, 100M photo uploads/day, 5B feed reads/day, 500M story uploads/day",
        "Hybrid fan-out: push to follower feeds for users under ~50K followers (an illustrative threshold tuned dynamically in production based on queue lag and worker capacity), pull-merge for celebrities",
        "Eventual consistency OK for like counts, follower counts, and notifications",
        "Uploaded media must never be lost (S3 11-nines durability)",
      ],
    },
    probes: [
      {
        question: "Walk me through the photo upload pipeline end to end.",
        answer:
          "The client requests a pre-signed S3 URL from Post Service, then uploads the original directly to S3 so that application servers never proxy 3 MB files. Once S3 confirms the upload, the client sends post metadata including caption, hashtags, and location. Post Service writes to Cassandra with status = 'processing' and publishes a post-created event to Kafka. The Media Processing Pipeline, consuming post-created, generates four sizes (150, 320, 640, and 1080 pixels), creates a blurhash placeholder, strips EXIF data, and runs NSFW moderation. Only when all variants pass moderation does the pipeline atomically update post status to 'published' in the database and emit a post-published event to Kafka. Downstream Fan-Out workers consume post-published to push post IDs to follower feeds. At 100M uploads/day, traffic averages ~1,200/sec with ~6K/sec peak. AWS Lambda auto-scales to handle this volume, with a dead-letter queue (DLQ) for failed jobs and a 3-retry cap before prompting the user to re-upload.",
        level: "senior",
      },
      {
        question: "How do CDN and S3 work together for photo delivery?",
        answer:
          "S3 acts as the durable store under /{user_id}/{year}/{month}/{media_id}/ with the original plus four JPEG/WebP variants. CloudFront sits in front as the CDN, where thumbnails and feed-resolution images get edge-cached because 80% of serves hit content from the last 30 days. Originals (>1 MB) are never served directly because users receive the 1080px variant instead. With 600 TB/day ingested (~220 PB/year raw annual ingest), storage tiering is essential: hot storage at the CDN edge for recent thumbnails, S3 Standard for 30 to 180 day content, and Glacier for originals older than 180 days. At ~95% CDN hit rate on hot content, only ~5% of requests reach S3, dramatically reducing origin egress even when a celebrity photo is served 1B times. When a post is deleted, an asynchronous workflow purges CDN caches by URL pattern while read-time tombstone and authorization checks immediately suppress the deleted post during propagation, ensuring logical deletion correctness never relies on instantaneous CDN purge.",
        level: "senior",
      },
      {
        question: "How does hybrid feed fan-out work at Instagram scale?",
        answer:
          "For regular users below the illustrative ~50K follower threshold, the Fan-Out Service consumes the post-published event, reads the follower list from MySQL, and writes post_id into each follower's Redis sorted set (feed:{user_id}, capped at 500 entries) scored by creation timestamp. Candidate retrieval is bounded to at most 500 entries, so latency remains effectively constant with respect to total feed history. Celebrities at or above the ~50K threshold skip push fan-out entirely. When a viewer requests their feed, Feed Service fetches bounded candidates from Redis, pulls the latest ~50 posts from each followed celebrity, applies a read-time visibility filter to drop deleted, blocked, or stale unfollowed posts, and passes the merged ~500 candidates to the ML Ranking Service. The model scores candidates at read time and returns the top 50 hydrated posts. At 5B feed reads/day (~58K/sec), almost all initial candidate reads hit Redis directly, keeping p99 latency under 200ms.",
        level: "senior",
      },
      {
        question: "How do Stories work differently from the main feed?",
        answer:
          "Stories are ephemeral with a 24-hour product lifetime. Cassandra rows use default_time_to_live = 86400 for primary database expiration, while story records carry an explicit expires_at timestamp validated authoritatively by the Story Service on every read (clients may additionally filter expired entries defensively). S3 lifecycle policies asynchronously delete story media objects once they exceed 24 hours, and CDN caching requires signed tokens validated through the Story Service before media playback. When stories are published or expire, the Redis story tray (story_tray:{user_id}) is updated asynchronously, with periodic rebuilds serving as a recovery mechanism rather than the sole freshness guarantee. Stories do not fan out to the main feed, as followers fetch the tray on app launch and pull media from the CDN. View counts batch through Kafka to avoid write amplification. At 500M story uploads/day (~5,800/sec), this bounded lifecycle ensures the active dataset remains limited to one day of story records.",
        level: "staff",
      },
      {
        question: "How would you implement hashtag search and trending?",
        answer:
          "When a post publishes, an asynchronous indexer normalizes hashtags by converting them to lowercase and stripping the hash symbol, then updates an Elasticsearch inverted index mapping each hashtag to post IDs sorted by creation time. User search and hashtag search share the Elasticsearch cluster but apply distinct ranking models. Hashtags rank by post count plus trending velocity based on the z-score of likes in the last hour rather than raw volume alone. A trending hashtag such as #WorldCup receives a dedicated Redis cache key so 10M searches/hour do not overload Elasticsearch. Hashtag pages support both recent views ordered by time and top views weighted by engagement. Full-text search on captions is intentionally excluded because discovery flows through hashtags, Explore, and location pages.",
        level: "staff",
      },
      {
        question: "What breaks first when a celebrity with 100M followers posts a photo?",
        answer:
          "Fan-out write amplification is the primary failure mode. Pre-computing that post into 100M follower feeds requires 100M Redis ZADD operations within minutes, which can choke the Fan-Out Service and create severe hot-spotting on Redis shards. Placing celebrities on the pull path avoids this issue entirely by requiring zero writes at publish time. The second failure mode is the like counter, where 100M followers liking a post within an hour concentrates traffic on a single Redis key. The system mitigates this by sharding counters across sub-keys (such as like_count:{post_id}:0..7) paired with asynchronous Cassandra writes. The third failure mode is CDN origin overload if the photo is not cached at the edge before push notifications go out. The architecture avoids this by pre-warming CDN edge caches in the final stage of the media processing pipeline prior to emitting post-published for fan-out and notification dispatch.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: MVP (0 to 1M DAU)",
        description:
          "Monolith with direct-to-S3 upload, single-region PostgreSQL for users and follows, and chronological feed built on read. No fan-out, no ranking, just ship upload and feed.",
        components: [
          "Monolith (Post + Feed + Social)",
          "PostgreSQL (users, follows, posts)",
          "S3 + CloudFront CDN",
          "Synchronous image resize on upload",
        ],
        trigger:
          "Feed p99 exceeds 500ms at 100K DAU, and synchronous resize operations block the upload path",
      },
      {
        phase: "Phase 2: Growth (1M to 50M DAU)",
        description:
          "Split into Post, Feed, Story, and Social services. Introduce Kafka for post-created events, async media processing (Lambda resize + moderation), Redis feed cache with fan-out on write, and Cassandra for posts and stories. Hybrid fan-out kicks in when celebrity accounts appear.",
        components: [
          "Kafka (post-events, story-events, like-events)",
          "Fan-Out Service + Redis feed cache",
          "Media Processing Pipeline (async, 4 sizes)",
          "Cassandra (posts, stories with TTL)",
          "Elasticsearch (user + hashtag search)",
          "Hybrid fan-out (write <50K followers, read for celebrities)",
        ],
        trigger:
          "A celebrity account exceeding the illustrative ~50K threshold causes 30-minute fan-out lag if pushed, while 10M uploads/day saturates synchronous resize workers",
      },
      {
        phase: "Phase 3: Instagram Scale (50M to 500M DAU)",
        description:
          "Full diagram architecture: ML Ranking Service for feed and Explore, Flink analytics pipeline to ClickHouse, notification batching, S3 storage tiering using Glacier for originals older than 180 days, and multi-region CDN. The MySQL social graph moves to Vitess sharding. As storage hits 600 TB/day (~220 PB/year raw annual ingest), compaction, TTL policies, and tiering become the primary cost levers.",
        components: [
          "Vitess-sharded MySQL (social graph)",
          "ML Ranking Service (feed + Explore)",
          "Explore Service (collab filtering + content signals)",
          "Notification Service (APNs/FCM, batched pushes)",
          "Analytics Pipeline (Flink to ClickHouse)",
          "S3 tiering (Standard to Glacier) + multi-region CDN",
          "Content moderation pipeline (NSFW ML + human review queue)",
        ],
        trigger:
          "The 600 TB/day storage cost becomes unsustainable without tiering, 5B feed reads/day requires an ML ranking latency budget under 100ms, and regional resiliency requires cross-region CDN failover",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Feed load p99 latency",
          target: "< 200ms",
          rationale:
            "With 5B feed reads/day (~58K/sec), bounded Redis candidate retrieval, celebrity merge, visibility filtering, and ML ranking of ~500 candidates must complete within a strict budget",
        },
        {
          metric: "Image render p99 (CDN)",
          target: "< 500ms",
          rationale:
            "Thumbnails are 2 to 3 KB starting with blurhash, moving to 150px, and resolving to the viewport-appropriate size, while achieving a 95% CDN hit rate on recent content",
        },
        {
          metric: "Upload-to-published p99 for automatically publishable uploads",
          target: "< 8s",
          rationale:
            "Covers direct S3 upload, 4-variant resize, automated moderation, and publication (client displays a spinner until status reaches 'published'), while human-review cases follow a separate 15-minute moderation SLA",
        },
        {
          metric: "Service availability",
          target: "99.99%",
          rationale:
            "Feed and upload are core paths, with degraded mode serving the cached feed without ranking if the ML service is down",
        },
        {
          metric: "Media durability",
          target: "99.999999999% (11 nines)",
          rationale:
            "S3 cross-region replication protects originals because ~220 PB/year raw annual ingest means silent data loss cannot be tolerated",
        },
      ],
      incidents: [
        {
          scenario: "Celebrity posts during peak hours (100M+ followers)",
          detection:
            "Fan-Out Service queue depth spikes, and Redis ZADD latency on feed:* keys exceeds 10ms p99",
          mitigation:
            "Celebrities are already on the pull path, so verify no accidental fan-out occurs. Pre-warm the CDN before sending push notifications, enable sharded like counters, and rate-limit Explore indexing for the post.",
        },
        {
          scenario: "Media processing backlog (resize/moderation)",
          detection:
            "Kafka consumer lag rises on the post-created topic, leaving posts stuck in 'processing' longer than 30s",
          mitigation:
            "Auto-scale Lambda workers, route borderline moderation items to a human review queue instead of blocking, and send failed jobs to a dead-letter queue after 3 retries.",
        },
        {
          scenario: "S3 storage growth exceeds budget (600 TB/day)",
          detection:
            "Daily storage cost alert triggers when the S3 Standard bucket size grows linearly without tiering",
          mitigation:
            "Enforce lifecycle policies by transitioning originals to Glacier after 180 days, and delete orphaned uploads where metadata was saved but processing never completed after 7 days.",
        },
      ],
      costDrivers: [
        "CDN egress: 5B feed reads/day x ~30 KB avg thumbnail = ~150 PB/month served, while WebP compression saves ~40%",
        "S3 storage: 600 TB/day ingest x 365 ≈ 220 PB/year raw annual ingest before lifecycle tiering to Glacier and WebP compression savings",
        "Media processing compute: At least ~400M image-variant transformation tasks/day across 100M uploads, plus moderation, metadata, and video-processing workloads",
        "Redis memory: 500M DAU x ~500 feed entries x 8 bytes/post_id ≈ 2 TB for feed cache cluster",
      ],
      multiRegion:
        "Start in a single region (such as us-east-1) with cross-AZ redundancy. Add CloudFront edge POPs globally for media delivery because the latency SLO is CDN-driven rather than API-driven. Move Cassandra and Vitess to multi-region active-active configurations only when data residency regulations require it, accepting conflict resolution for follower counts and like totals.",
    },
  },
  title: "Design Instagram (Photo Sharing + Social Features)",
  order: 9,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Clarify core functional boundaries across photo uploads, personalized feeds, ephemeral stories, and user relationship graphs. Confirm whether real-time chat and interest discovery reside in scope.
          </p>
          <ul>
            <li><strong>Upload photos and videos</strong> with captions, tags, geographic locations, and image filters.</li>
            <li><strong>News feed</strong>: Personalized feed displaying posts published by followed creators.</li>
            <li><strong>Stories</strong>: Ephemeral multimedia content that expires automatically after 24 hours.</li>
            <li><strong>Follow and unfollow</strong>: Social graph relationship management.</li>
            <li><strong>Like, comment, and save</strong>: Real-time interactions and post bookmarks.</li>
            <li><strong>Explore page</strong>: Content discovery recommendations based on viewer interest profiles.</li>
            <li><strong>Direct messaging (DMs)</strong>: Acknowledged as a core product requirement, but out of scope for this system design exercise (see <Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">Real-Time Chat</Link>).</li>
            <li><strong>User profiles</strong>: User timeline grid, biographical details, follower counts, and following counts.</li>
            <li><strong>Hashtags and location search</strong>: Topic-based and geographic content discovery.</li>
            <li><strong>Notifications</strong>: Push and in-app alerts for likes, comments, follows, and user mentions.</li>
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
          <p>
            Photo upload latency and feed read speed matter most. Interviewers will frequently ask whether fan-out starts before transcoding finishes, since CDN and object storage choices follow directly from media payload sizes.
          </p>
          <ul>
            <li><strong>High Availability</strong>: 99.99% uptime target across core feed and upload endpoints.</li>
            <li><strong>Low Latency</strong>: Feed loads in under 200 ms (bounded candidate retrieval and ML ranking), while image thumbnails render in under 500 ms at the CDN edge.</li>
            <li><strong>Scalability</strong>: Architecture supports 2B+ registered accounts and 500M+ daily active users.</li>
            <li><strong>Durability</strong>: Uploaded media must achieve 11 nines durability with zero unrecoverable asset loss across ~220 PB/year raw annual ingest.</li>
            <li><strong>Read-Heavy Profile</strong>: 100:1 read to write ratio between feed browsing and post creation.</li>
            <li><strong>Eventual Consistency</strong>: Eventual consistency is acceptable for feed ordering, like counts, and follower totals.</li>
            <li><strong>Global Reach</strong>: Multi-region CDN edge POPs deliver low-latency asset caching worldwide.</li>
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
          <p>
            Storage math for media ingestion and feed fan-out memory requirements define the foundational boundaries of the system architecture.
          </p>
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
            <p className="text-sm text-muted">
              In the interview, clearly separate media upload from feed fan-out, and never push a post to followers until all media variants are ready.
            </p>
          </div>
          <p>
            Walk two distinct pipelines in parallel: the media upload pipeline, where the client transfers binaries to S3 using a pre-signed URL followed by asynchronous transcoding triggered by a <code>post-created</code> event, and the feed delivery pipeline, where the completion of media processing atomically updates the database to <code>status = published</code> and emits a <code>post-published</code> event. Downstream fan-out workers consume <code>post-published</code> to populate Redis candidate timelines for CDN-served thumbnails. These two pipelines converge only after publication, ensuring fan-out never triggers on a post still in processing.
          </p>
          <p>
            Normal accounts below the illustrative ~50K follower threshold receive fan-out on write into each follower&apos;s Redis sorted-set timeline, scored by creation timestamp for bounded candidate retrieval. High-follower creators skip push fan-out because followers merge celebrity posts dynamically at read time, following the hybrid pattern explored in <Link prefetch={false} href="/system-design/problems/06-news-feed-system" className="content-internal-link">News Feed System</Link> and <Link prefetch={false} href="/system-design/problems/08-twitter-timeline" className="content-internal-link">Twitter Timeline</Link>. Stories follow an independent path with a 24-hour logical lifetime governed by Cassandra TTL and expires_at validation, asynchronous S3 lifecycle deletion, isolated CDN caching, and no fan-out to the main feed.
          </p>
          <p>
            Kafka decouples ingestion and delivers events to independent, parallel consumer groups: Media Processing (consuming <code>post-created</code>), Fan-Out (consuming <code>post-published</code>), Search Indexing, Notifications, and Analytics. None of these consumers depend on Fan-Out finishing first.
          </p>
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
          <p>
            Media handling and feed fan-out represent decoupled architectural domains. The design establishes a strict media readiness gate before timeline distribution begins, then walks through hybrid feed aggregation, ephemeral story caching, and discovery pipelines.
          </p>

          <section>
            <h3>Post Service</h3>
            <p>
              The Post Service manages photo and video intake, persists initial metadata, orchestrates downstream processing, and authorizes deletion workflows without proxying large media payloads through application servers.
            </p>
            <ul>
              <li>Handles photo and video uploads along with post creation and deletion lifecycle events.</li>
              <li>
                <strong>Upload Flow</strong>:
                <ol>
                  <li>The client requests a pre-signed S3 upload URL from Post Service.</li>
                  <li>The client uploads media binaries directly to S3, preventing large payloads from congesting application servers.</li>
                  <li>The client sends post metadata including captions, tags, and location to Post Service.</li>
                  <li>Post Service persists metadata to Cassandra with <code>status = processing</code>.</li>
                  <li>Post Service publishes a <code>post-created</code> event to Kafka for the Media Processing Pipeline.</li>
                </ol>
              </li>
              <li>
                <strong>Post Deletion Flow</strong>:
                <ol>
                  <li>When a user requests post deletion, Post Service verifies account ownership and authorization.</li>
                  <li>Post Service marks the post record as deleted or tombstones it in Cassandra to prevent read hydration.</li>
                  <li>Post Service emits a <code>post-deleted</code> event to Kafka.</li>
                  <li>Background workers consume <code>post-deleted</code> to asynchronously remove the post ID from follower Redis timelines and delete the post document from Elasticsearch.</li>
                  <li>An edge invalidation worker triggers an asynchronous CDN cache purge for the post&apos;s media URL patterns. Because CDN edge purge is asynchronous and takes time to propagate globally, logical deletion correctness relies on read-time tombstone and authorization checks that immediately suppress the post and block media hydration during cache propagation.</li>
                </ol>
              </li>
            </ul>
          </section>

          <section>
            <h3>Media Processing Pipeline</h3>
            <p>
              The Media Processing Pipeline executes asynchronous transcoding, variant generation, and safety filters before content is eligible for distribution.
            </p>
            <ul>
              <li><strong>Triggered by</strong>: The <code>post-created</code> Kafka event emitted after initial metadata persistence.</li>
              <li><strong>Processing steps</strong>:
                <ol>
                  <li><strong>Resize</strong>: Generate 4 standardized versions (150x150 thumbnail, 320x320 small, 640x640 medium, and 1080x1080 large).</li>
                  <li><strong>Apply filters</strong>: If the user selected an image filter, apply the transformation server-side or validate client-side pre-processing.</li>
                  <li><strong>Generate blurhash</strong>: Create a compact string hash representation for progressive placeholder rendering.</li>
                  <li><strong>Extract EXIF</strong>: Read GPS coordinates and camera metadata, and strip sensitive privacy data.</li>
                  <li><strong>Content moderation</strong>: Run automated machine learning models for NSFW and violence detection.</li>
                  <li><strong>Video processing</strong>: Transcode videos into multiple adaptive bitrate streams (360p, 720p, 1080p) using HLS or DASH and extract video thumbnails.</li>
                  <li><strong>Publishing transition</strong>: When all variants and moderation checks pass, atomically update the post record to <code>status = published</code> in Cassandra, warm CDN edge caches, and emit a <code>post-published</code> event to Kafka via transactional outbox or CDC.</li>
                </ol>
              </li>
              <li><strong>Technology</strong>: AWS Lambda for parallel image transformations, FFmpeg for video encoding, and dedicated GPU clusters for computer vision moderation.</li>
              <li><strong>Output</strong>: Multiple resized assets stored back in S3 with corresponding CDN URLs generated.</li>
            </ul>
          </section>

          <section>
            <h3>Fan-Out Service</h3>
            <p>
              The Fan-Out Service consumes published post events and distributes chronological timeline pointers into Redis caches according to creator audience size.
            </p>
            <ul>
              <li>Consumes from Kafka <code>post_events</code> topic specifically for <code>post-published</code> events (never <code>post-created</code>). Fan-out is triggered exclusively by this event after media processing is complete.</li>
              <li>
                <strong>Normal users (&lt; 50K followers)</strong>: Using an illustrative ~50K threshold (tuned dynamically in production based on worker capacity and queue lag), the worker fetches the author&apos;s follower list from the MySQL social graph and executes <code>ZADD</code> for <code>post_id</code> into each follower&apos;s <code>feed:{'{'}user_id{'}'}</code> Redis sorted set (scored by <code>created_at</code> timestamp), maintaining a rolling cap of 500 entries.
              </li>
              <li>
                <strong>Celebrities (≥ 50K followers)</strong>: The worker skips push fan-out entirely. Posts remain in the author&apos;s <code>user_posts</code> Cassandra partition and are pulled dynamically at read time.
              </li>
              <li>
                <strong>Deletion handling</strong>: On receiving a <code>post-deleted</code> event, the worker executes <code>ZREM</code> to evict <code>post_id</code> from follower Redis timelines asynchronously.
              </li>
              <li>
                <strong>Consumer idempotency</strong>: Redis <code>ZADD</code> and <code>ZREM</code> operations are naturally idempotent under Kafka at-least-once delivery, ensuring duplicate event replays cause no timeline corruption.
              </li>
            </ul>
          </section>

          <section>
            <h3>Feed Service (Hybrid Fan-Out)</h3>
            <p>
              Feed Service coordinates bounded candidate retrieval, celebrity timeline pulls, read-time authorization filtering, and dynamic ML ranking before hydrating the final timeline response.
            </p>
            <ul>
              <li>
                Adopts the hybrid approach established in <Link prefetch={false} href="/system-design/problems/06-news-feed-system" className="content-internal-link">News Feed System</Link> and <Link prefetch={false} href="/system-design/problems/08-twitter-timeline" className="content-internal-link">Twitter Timeline</Link>.
              </li>
              <li>
                <strong>Read-Time Assembly Pipeline</strong>:
                <ol>
                  <li><strong>Bounded Candidate Retrieval</strong>: Fetches pre-computed candidate post IDs from the viewer&apos;s Redis sorted set <code>feed:{'{'}user_id{'}'}</code> (scored by creation timestamp). Candidate retrieval is bounded to at most 500 entries, so latency remains effectively constant with respect to total feed history.</li>
                  <li><strong>Celebrity Pull</strong>: Queries the <code>user_posts</code> table for the latest ~50 posts from each followed celebrity (accounts at or above the illustrative ~50K threshold).</li>
                  <li><strong>Visibility and Authorization Filtering</strong>: Evaluates candidate posts against active social graph permissions, dropping stale pointers from recent unfollows, account blocks, post deletions, and private accounts. Stale Redis pointers are harmless because they never bypass this authorization gate.</li>
                  <li><strong>ML Ranking at Read Time</strong>: Passes the combined candidate pool (~500 posts) to the ML Ranking Service, which scores and orders posts dynamically based on viewer affinity and engagement velocity.</li>
                  <li><strong>Hydration and Response</strong>: Hydrates the top 50 ranked post IDs with full post metadata, author profiles, and CDN media URLs, returning a cursor-paginated response to the client.</li>
                </ol>
              </li>
              <li>
                <strong>Feed ranking signals</strong>: The machine learning model re-ranks candidate posts using multiple signals:
                <ul>
                  <li>Relationship strength, measuring interaction frequency and bi-directional user-author interaction history between viewer and author.</li>
                  <li>Post recency, applying exponential decay to older content.</li>
                  <li>Engagement velocity, tracking like and comment acceleration within the initial 30-minute window.</li>
                  <li>Content format affinity, evaluating preferences across static photos, video clips, and carousels.</li>
                  <li>Historical viewer behavior and topical engagement clusters.</li>
                </ul>
              </li>
            </ul>
          </section>

          <section>
            <h3>Story Service</h3>
            <p>
              Story Service manages ephemeral multimedia sharing with automatic 24-hour product expiration enforced through database TTLs, application-level timestamp validation, and asynchronous object lifecycle policies.
            </p>
            <ul>
              <li><strong>Ephemeral content lifecycle</strong>: Stories maintain a strict 24-hour product visibility window. Cassandra enforces primary row expiry with <code>default_time_to_live = 86400</code>, while story records carry an explicit <code>expires_at</code> timestamp.</li>
              <li><strong>Read-time validation</strong>: Story Service and feed requests evaluate <code>expires_at</code> on every read, immediately rejecting expired content regardless of storage or cache propagation states.</li>
              <li><strong>Storage management</strong>: Media assets reside in dedicated S3 prefixes where S3 lifecycle policies make objects eligible for asynchronous deletion after 24 hours.</li>
              <li><strong>CDN delivery and authorization</strong>: CDN media URLs require non-expired signed access, ensuring edge caching never serves logically expired content after the 24-hour window.</li>
              <li><strong>Pre-fetching</strong>: Story thumbnails and initial frames for followed creators are pre-fetched by the client application on launch to eliminate playback buffering.</li>
              <li><strong>Story tray cache</strong>: Redis sorted sets (<code>story_tray:{'{'}user_id{'}'}</code>) store pre-computed lists of followed creator IDs with active stories ordered by latest publication timestamp. The tray is asynchronously updated when stories are published or expire, and is periodically rebuilt as a recovery mechanism. Story Service acts as the authoritative enforcement point by validating <code>expires_at</code> on every read, while mobile clients may also defensively hide expired items.</li>
            </ul>
          </section>

          <section>
            <h3>Explore Service</h3>
            <p>
              Explore Service surfaces discovery content from accounts the user does not currently follow by combining graph clustering, topical embeddings, and engagement velocity.
            </p>
            <ul>
              <li><strong>Discovery objective</strong>: Introduce relevant content outside the follower graph to drive discovery and creator growth.</li>
              <li><strong>Candidate generation</strong>:
                <ol>
                  <li>Collaborative filtering identifies posts liked by users with similar historical consumption profiles.</li>
                  <li>Content-based filtering pairs posts that share hashtags, topics, or location clusters with user affinity vectors.</li>
                  <li>Engagement velocity surfaces rapidly trending posts exhibiting anomalous like and comment acceleration.</li>
                </ol>
              </li>
              <li><strong>Architecture implementation</strong>:
                <ul>
                  <li>Offline pipelines run Apache Spark jobs to cluster user embeddings and pre-generate candidate pools per interest category.</li>
                  <li>Online ranking models score hundreds of candidate posts against real-time user context within a strict 100-millisecond latency budget.</li>
                  <li>Ranked Explore grids are cached in Redis with short expiration windows to balance personalization freshness with computation cost.</li>
                </ul>
              </li>
            </ul>
          </section>

          <section>
            <h3>Social Service (Follow, Like, Comment)</h3>
            <p>
              Social Service handles core engagement interactions by coordinating atomic cache operations with asynchronous durability pipelines.
            </p>
            <ul>
              <li>
                <strong>Follow operations</strong>: Persists edge relationships to MySQL as the source of truth for the social graph, refreshes Redis follower sets, and publishes a <code>follow-event</code> to Kafka for downstream timeline invalidation.
              </li>
              <li>
                <strong>Like interactions</strong>: Executes an atomic check-and-set in Redis using <code>SADD liked:{'{'}post_id{'}'} {'{'}user_id{'}'}</code>, increments the counter with <code>INCR like_count:{'{'}post_id{'}'}</code>, and emits a Kafka event for asynchronous Cassandra persistence and notification triggers.
              </li>
              <li>
                <strong>Comments</strong>: Writes comment payloads directly to Cassandra using <code>post_id</code> as the partition key and <code>comment_id</code> as the clustering key for chronological ordering, while publishing an event to Kafka for the Notification Service.
              </li>
              <li>
                <strong>Deduplication</strong>: The Redis set for <code>liked:{'{'}post_id{'}'}</code> naturally prevents duplicate likes, ensuring that retried network requests remain idempotent.
              </li>
              <li>
                <strong>Anti-spam protection</strong>: Applies rate limiting capped at 20 comments per minute per user alongside machine learning spam classifiers that analyze comment text prior to ingestion.
              </li>
            </ul>
          </section>

          <section>
            <h3>Notification Service</h3>
            <p>
              Channel adapters isolate provider-specific retry logic and fan out push notifications across external mobile gateways and in-app activity feeds. For deep architectural mechanics, review the <Link prefetch={false} href="/system-design/problems/05-notification-system" className="content-internal-link">Notification System</Link>.
            </p>
            <ul>
              <li>Consumes notification events from Kafka topics including <code>post-published</code>, <code>like-events</code>, <code>follow-events</code>, <code>comment-events</code>, and <code>mention-events</code>.</li>
              <li><strong>Delivery channels</strong>: Dispatches mobile push notifications through Apple Push Notification service (APNs) and Firebase Cloud Messaging (FCM), while updating an internal inbox for the in-app Activity tab.</li>
              <li><strong>Consumer idempotency</strong>: Deduplicates push notifications using Redis <code>SETNX</code> on <code>event_id</code> or time-windowed <code>post_id:user_id</code> keys to prevent duplicate pushes under Kafka at-least-once delivery.</li>
              <li><strong>Aggregation and batching</strong>: Collapses multiple engagement events on the same post over a short duration into a single summary notification, such as stating that multiple users liked your photo rather than dispatching dozens of individual pushes.</li>
              <li><strong>Activity feed storage</strong>: Stores notification timelines in Cassandra partitioned by <code>user_id</code> and ordered by event timestamp to power the user activity view.</li>
              <li><strong>Rate limiting</strong>: Enforces a ceiling of at most one push notification per post within a 5-minute window for identical event types to prevent notification fatigue.</li>
            </ul>
          </section>

          <section>
            <h3>Search Service (Elasticsearch)</h3>
            <p>
              Search Service powers typeahead queries and exploratory discovery across user accounts, hashtags, and geographic locations using distributed inverted indexes.
            </p>
            <ul>
              <li><strong>Indexed entities</strong>: Indexes user profiles (username, display name, and bio), hashtags (post count and real-time velocity metrics), and geographic locations (place name and coordinates).</li>
              <li><strong>Query features</strong>: Supports edge n-gram prefix autocomplete for usernames, fuzzy spell correction, and trending hashtag lookups.</li>
              <li><strong>Consumer idempotency</strong>: Elasticsearch consumers ingest <code>post-published</code> events to index hashtags and locations using <code>post_id</code> as the document ID for idempotent upserts, and delete the corresponding document upon receiving <code>post-deleted</code> events.</li>
              <li><strong>Ranking logic</strong>: User searches prioritize verified badges, follower volume, and mutual connections. Hashtag searches prioritize total post count combined with recent trending velocity.</li>
              <li><strong>Data synchronization</strong>: Changes to profile metadata flow through Kafka change data capture (CDC) pipelines, allowing Elasticsearch consumer workers to update index documents asynchronously.</li>
              <li><strong>Architectural constraint</strong>: Post captions are deliberately excluded from full-text search indexing because discovery on Instagram relies primarily on hashtags, Explore recommendations, and location tags rather than open text retrieval.</li>
            </ul>
          </section>

          <section>
            <h3>ML Ranking Service</h3>
            <p>
              The ML Ranking Service runs on the read serving path to score merged candidate posts retrieved from Redis timeline caches and celebrity pulls within low latency bounds.
            </p>
            <ul>
              <li>Scores approximately 500 candidate post IDs sourced from the user&apos;s Redis feed cache (scored by creation timestamp) combined with real-time celebrity pulls.</li>
              <li><strong>Read-time scoring</strong>: Batch-scores candidate posts with ONNX runtime on CPU within a strict 100-millisecond latency budget before passing the top 50 to hydration.</li>
              <li><strong>Model features</strong>: Evaluates relationship strength, post recency, engagement velocity, content format (photo, video, or carousel), and historical topic preferences.</li>
              <li><strong>Service consumers</strong>: Serves both Feed Service for personalized home feeds and Explore Service for discovery candidate scoring.</li>
              <li><strong>Fallback resilience</strong>: Automatically falls back to a simple reverse-chronological sort if the ranking cluster experiences downtime or latency spikes.</li>
            </ul>
          </section>

          <section>
            <h3>Analytics Pipeline</h3>
            <p>
              Analytics runs on a separate service level objective from the hot serving path, aggregating telemetry and engagement events without placing load on transactional databases.
            </p>
            <ul>
              <li>Consumes all Kafka event streams into Apache Flink for real-time windowed aggregations before sinking data into ClickHouse.</li>
              <li><strong>Idempotency</strong>: Flink windowing deduplicates incoming events by <code>event_id</code> before database insertion.</li>
              <li><strong>Computed metrics</strong>: Tracks post engagement rates, story completion percentages, follower growth curves, and creator analytics dashboards.</li>
              <li><strong>Downstream consumers</strong>: Supplies feature pipelines for Explore ranking models, enriches content moderation heuristics, and powers advertising attribution.</li>
            </ul>
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              The event bus decouples producers from consumers, buffers traffic spikes, and coordinates independent parallel consumer groups across asynchronous processing stages.
            </p>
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
          <p>
            RESTful API contracts and client interface definitions for media upload authorization, feed ingestion, ephemeral stories, and real-time social engagement.
          </p>

          <section>
            <h3>Client API Type Definitions</h3>
            <p>
              TypeScript domain interfaces defining upload parameters, feed payloads, story trays, and client service methods:
            </p>
            <CodeBlock language="typescript" code={instagramApiInterface} />
          </section>

          <section>
            <h3>Upload Photo</h3>
            <p>
              Dispatches finalized post metadata, referenced media IDs, and filter options after S3 binary upload completes:
            </p>
            <CodeBlock language="http" code={uploadPostExample} />
          </section>

          <section>
            <h3>Get Pre-signed Upload URL</h3>
            <p>
              Authorizes direct binary transfer from the client to object storage, bypassing application servers:
            </p>
            <CodeBlock language="http" code={presignedUrlExample} />
          </section>

          <section>
            <h3>Get Feed</h3>
            <p>
              Retrieves a paginated list of ranked timeline posts using an opaque cursor:
            </p>
            <CodeBlock language="http" code={getFeedExample} />
          </section>

          <section>
            <h3>Get Stories</h3>
            <p>
              Fetches active story trays for followed accounts within the active 24-hour expiration window:
            </p>
            <CodeBlock language="http" code={getStoriesExample} />
          </section>

          <section>
            <h3>Post Story</h3>
            <p>
              Publishes an ephemeral multimedia asset with interactive stickers and audio attachments:
            </p>
            <CodeBlock language="http" code={postStoryExample} />
          </section>

          <section>
            <h3>Like and Comment</h3>
            <p>
              Executes atomic engagement updates against published post records:
            </p>
            <CodeBlock language="http" code={likeCommentExample} />
          </section>

          <section>
            <h3>Common Error Responses</h3>
            <p>
              Standardized HTTP error envelopes across media validation, rate limiting, and authorization gates:
            </p>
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
            Photos reside in object storage, while post metadata, timelines, and social graph relationships reside across dedicated NoSQL and relational data stores.
          </p>
          <section>
            <h3>Cassandra: Posts</h3>
            <p>
              Primary table for post metadata, status flags, media variant references, and engagement counter columns:
            </p>
            <CodeBlock language="sql" code={postsSchema} />
          </section>
          <section>
            <h3>Cassandra: Stories (with TTL)</h3>
            <p>
              Ephemeral story table utilizing automatic row expiration through native Cassandra TTL configuration alongside application-level expires_at validation:
            </p>
            <CodeBlock language="sql" code={storiesSchema} />
          </section>
          <section>
            <h3>Redis: Feed Cache</h3>
            <p>
              In-memory sorted sets maintaining bounded chronological candidate references per user (scored by creation timestamp), with ML ranking scores computed dynamically at read time:
            </p>
            <CodeBlock language="redis" code={redisFeedSchema} />
          </section>
          <section>
            <h3>Redis: Story Tray</h3>
            <p>
              Pre-computed sorted set indexing followed accounts with active stories ordered by recency, where read queries filter against expires_at:
            </p>
            <CodeBlock language="redis" code={redisStoryTraySchema} />
          </section>
          <section>
            <h3>MySQL: Users and Social Graph</h3>
            <p>
              ACID-compliant relational tables managing user profile attributes and bidirectional follow relationships:
            </p>
            <CodeBlock language="sql" code={usersSchema} />
          </section>
          <section>
            <h3>S3: Media Storage Structure</h3>
            <p>
              Hierarchical prefix organization for original photo assets, processed resolutions, and progressive blurhash tokens:
            </p>
            <CodeBlock language="yaml" code={s3Structure} />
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
          <p>
            Resiliency strategies for handling media loss, transcode failures, cache evictions, and upstream network interruptions.
          </p>
          <section>
            <h3>General Failure Scenarios</h3>
            <p>
              Architectural mechanisms mitigating infrastructure degradation across storage, cache, and queue boundaries:
            </p>
            <ContentTable
              headers={["Concern", "Solution"]}
              rows={[
                { concern: "Media loss", solution: "S3 with 11 nines durability, cross-region replication" },
                { concern: "Upload failure", solution: "Client retries with idempotent media_id, and uses S3 multipart upload for large files" },
                { concern: "Feed cache loss", solution: "Rebuild user timeline from recent posts of followed accounts in user_posts table, degrading to reverse-chronological order without ML ranking while the cache warms" },
                { concern: "Story expiration accuracy", solution: "Cassandra TTL (86400s) and application-level expires_at validation govern logical expiry, while S3 lifecycle asynchronously purges media files and CDN caching requires valid tokens" },
                { concern: "Post deletion propagation", solution: "Authorize deletion, tombstone or delete the canonical record in the database, and emit a post-deleted event. Background workers asynchronously evict Redis feed pointers, delete Elasticsearch documents, and trigger asynchronous CDN purge, while read-time tombstone and authorization checks immediately suppress deleted posts so correctness does not depend on instant cache invalidation." },
                { concern: "Media processing failure", solution: "Dead-letter queue for failed processing jobs, retried up to 3 times before asking user to re-upload" },
                { concern: "Kafka consumer restarts", solution: "Consumers are idempotent because Kafka delivery is at-least-once (Redis ZADD/ZREM replay safe, ES upsert by ID, notification deduplication via event_id)" },
              ]}
            />
          </section>

          <section>
            <h3>Specific: Handling Image Upload Failures</h3>
            <p>
              Step-by-step recovery workflow for client and server errors during media ingestion:
            </p>
            <ol>
              <li>The client uploads to S3 using resumable multipart upload protocols.</li>
              <li>If the network drops mid-stream, the client retries starting from the last verified byte chunk rather than restarting the entire payload.</li>
              <li>If post metadata persists successfully but media processing experiences a worker crash, the post remains in the <code>processing</code> state.</li>
              <li>An asynchronous dead-letter queue worker retries image processing jobs up to 3 times with exponential backoff.</li>
              <li>After 3 consecutive failures, mark the processing job as failed and notify the user to re-upload the asset.</li>
            </ol>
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
          <p>
            Deep-dive operational topics covering progressive image rendering, automated safety filters, geo-discovery, privacy controls, video streaming, and race condition prevention.
          </p>
          <section>
            <h3>Progressive Image Loading</h3>
            <p>
              Progressive loading provides instant visual feedback while minimizing cellular bandwidth usage on mobile clients.
            </p>
            <ol>
              <li>First, the client renders a blurhash placeholder string that decodes into an instant blurred preview with zero network latency.</li>
              <li>Next, the client fetches the lightweight 150px thumbnail to give the user a low-resolution recognizable view.</li>
              <li>Then, the client downloads the final resolution (320px, 640px, or 1080px) matched to the device display density and viewport dimensions.</li>
              <li>The web and mobile clients utilize <code>srcset</code> and <code>sizes</code> attributes to let the browser request the optimal image asset.</li>
            </ol>
          </section>

          <section>
            <h3>Content Moderation Pipeline</h3>
            <p>
              The content moderation pipeline runs automated computer vision and NLP models on every uploaded asset before fan-out begins. For a dedicated deep dive on moderation architectures, review the <Link prefetch={false} href="/system-design/problems/81-content-moderation-system" className="content-internal-link">Content Moderation System</Link>.
            </p>
            <CodeBlock language="yaml" code={moderationPipeline} />
          </section>

          <section>
            <h3>Hashtag and Location Pages</h3>
            <p>
              Dedicated aggregation pages index posts by semantic tags and geographic metadata to facilitate organic content discovery.
            </p>
            <ul>
              <li><strong>Hashtag aggregation</strong>: Queries Elasticsearch for post records containing the requested hashtag token, filtered by public visibility.</li>
              <li><strong>Location queries</strong>: Executes geospatial boundary queries using Elasticsearch <code>geo_point</code> fields or PostGIS indexes to locate posts created within specific geographical coordinates.</li>
              <li><strong>Sorting tabs</strong>: Supports both recent views sorted strictly by timestamp and top views weighted by engagement acceleration.</li>
            </ul>
          </section>

          <section>
            <h3>Private Accounts</h3>
            <p>
              Privacy boundaries restrict content distribution across feed caches, search indexes, and exploration surfaces.
            </p>
            <ul>
              <li>Follow requests require explicit creator approval, creating relationship records with <code>status = pending</code>.</li>
              <li>Posts published by private accounts are viewable only by approved followers with active relationship status.</li>
              <li>Feed fan-out workers distribute timeline post pointers exclusively to approved followers in the social graph.</li>
              <li>Feed authorization guarantee: Even if a denormalized post pointer lingers in a user&apos;s Redis feed cache following a privacy change or unfollow, the read-time visibility filter validates the active relationship against the social graph before ranking and hydration, ensuring unapproved viewers never see private posts.</li>
              <li>Explore ranking models, public hashtag clusters, and trending indexers explicitly filter out private account media.</li>
            </ul>
          </section>

          <section>
            <h3>Instagram Reels (Video Feed)</h3>
            <p>
              Reels operates as an independent short-form video feed optimized for low-latency playback and continuous scroll engagement.
            </p>
            <ul>
              <li>Operates as an immersive, full-screen vertical video feed powered by a dedicated recommendation pipeline.</li>
              <li>Transcodes ingested video into multi-bitrate HLS and DASH streams to support adaptive streaming across varying cellular networks.</li>
              <li>The recommendation engine evaluates completion rates, rewatch signals, and multimodal video embeddings to generate personalized video streams.</li>
              <li>Mobile clients pre-fetch the next 3 video segments in the feed to achieve instant, zero-buffer scrolling transitions.</li>
            </ul>
          </section>

          <section>
            <h3>Feed Ranking Model: ML Deep Dive</h3>
            <p>
              The feed ranking system shifts from chronological ordering to predicted user engagement through multi-task learning models that balance immediate interactions with long-term retention.
            </p>
            <CodeBlock language="yaml" code={feedRankingModelYaml} />
          </section>

          <section>
            <h3>Race Condition: Post Visible Before Media Processed</h3>
            <p>
              A two-phase publishing gate prevents followers from loading feed entries while image variants and moderation pipelines are still completing.
            </p>
            <CodeBlock language="yaml" code={twoPhasePublishingYaml} />
          </section>

          <section>
            <h3>Related Problems and Concepts</h3>
            <p>
              Feed generation patterns overlap with <Link prefetch={false} href="/system-design/problems/06-news-feed-system" className="content-internal-link">News Feed System</Link> and <Link prefetch={false} href="/system-design/problems/08-twitter-timeline" className="content-internal-link">Twitter Timeline</Link> for hybrid fan-out mechanics and timeline cache management. Direct messaging patterns are detailed in <Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">Real-Time Chat</Link>. Media ingestion and asynchronous transformation pipelines connect directly to <Link prefetch={false} href="/system-design/problems/62-image-processing-pipeline" className="content-internal-link">Image Processing Pipeline</Link>. Ephemeral content storage patterns connect to <Link prefetch={false} href="/system-design/problems/49-ephemeral-stories" className="content-internal-link">Ephemeral Stories</Link>, while push delivery integrates with <Link prefetch={false} href="/system-design/problems/05-notification-system" className="content-internal-link">Notification System</Link>. Deepen your foundational systems knowledge in <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">CDN and Edge Delivery</Link>, <Link prefetch={false} href="/system-design/core-concepts/21-storage-types-block-file-object" className="content-internal-link">Storage Types (Block, File, Object)</Link>, <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>, and <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">Back-of-the-Envelope Estimation</Link>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <p>
              Structuring the 45-minute Instagram system design interview across a disciplined sequence of requirements, core architecture, edge cases, and operational scaling.
            </p>
            <ul>
              <li>
                <strong>25-Minute Interview Strategy</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on the media ingestion pipeline and hybrid fan-out mechanics before detailing Stories TTL, Explore discovery ranking, and CDN caching tiering.</p>
                <ul className="minute-cut-list">
                  <li>Phase 1: Requirements, Scope, and Capacity Math (4 min)</li>
                  <li>Phase 2: Upload Flow &amp; Asynchronous Media Processing (6 min)</li>
                  <li>Phase 3: Hybrid Feed Fan-Out &amp; Read-Time Assembly (6 min)</li>
                  <li>Phase 4: Stories Ephemeral Lifecycle &amp; Explore Discovery (5 min)</li>
                  <li>Phase 5: Storage Tiering, CDN Caching, and Resiliency (4 min)</li>
                </ul>
              </li>
              <li>
                <strong>Phase 1: Requirements, Scope, and Capacity Math (4 min)</strong>: Explicitly establish 500M DAU, 100M photo uploads/day, and 5B feed reads/day (~58K reads/sec). Clarify that direct messaging is out of scope for the session. Calculate 100M x 3 MB = 300 TB/day of original photos (~110 PB/year originals), scaling with 4 resized variants to 600 TB/day total ingest (~220 PB/year raw annual ingest).
              </li>
              <li>
                <strong>Phase 2: Upload Flow &amp; Asynchronous Media Processing (6 min)</strong>: Detail the pre-signed S3 upload path that prevents application servers from proxying large payloads. Walk through initial post creation with <code>status = processing</code> and the emission of a <code>post-created</code> Kafka event. Explain variant generation, blurhash calculation, and automated moderation. Highlight the two-phase publishing gate: only after all variants pass moderation does the system atomically update the database to <code>status = published</code> and emit a <code>post-published</code> event, ensuring followers never encounter broken image links.
              </li>
              <li>
                <strong>Phase 3: Hybrid Feed Fan-Out &amp; Read-Time Assembly (6 min)</strong>: Walk through the hybrid fan-out model using an illustrative ~50K follower threshold (tuned dynamically based on worker lag). For normal users, workers consume <code>post-published</code> to push post IDs to Redis sorted set timelines scored by creation timestamp (capped at 500 entries). For celebrities, bypass push fan-out and rely on read-time pulls from <code>user_posts</code>. Detail the 5-step read pipeline: bounded candidate retrieval from Redis, celebrity pull-merge, read-time visibility filtering (dropping stale pointers from unfollows, blocks, deleted posts, or private accounts), ML ranking of ~500 candidates within a 100ms latency budget, and final hydration.
              </li>
              <li>
                <strong>Phase 4: Stories Ephemeral Lifecycle &amp; Explore Discovery (5 min)</strong>: Detail the 24-hour story lifecycle: logical expiration via Cassandra <code>default_time_to_live = 86400</code> and authoritative Story Service <code>expires_at</code> validation, asynchronous S3 lifecycle deletion, and Redis story tray caching (asynchronously updated and periodically rebuilt). Explain that Stories never fan out to the main feed. Introduce the Explore discovery pipeline: offline Spark candidate clustering, real-time ML ranking based on engagement velocity and computer vision embeddings, and diversity filtering.
              </li>
              <li>
                <strong>Phase 5: Storage Tiering, CDN Caching, and Resiliency (4 min)</strong>: Present storage tiering math (hot CDN edge for 80% of serves, S3 Standard for 30 to 180 days, S3 Glacier for originals older than 180 days saving 70%). Walk through the complete post deletion lifecycle (authorization, canonical tombstone in DB, <code>post-deleted</code> event, async Redis ZREM, Elasticsearch document deletion, and asynchronous CDN purge, emphasizing that read-time tombstone checks ensure deletion correctness does not depend on instant edge cache invalidation). Explain feed cache recovery from <code>user_posts</code>, dead-letter queue retries for failed media processing jobs, and consumer idempotency under Kafka at-least-once delivery.
              </li>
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
          <p>
            Core architectural trade-offs between fan-out models, media storage tiering strategies, and discovery ranking algorithms.
          </p>
          <section>
            <h3>Fan-Out on Write vs Fan-Out on Read for Feed Generation</h3>
            <p>
              The central feed generation trade-off balances write amplification against read-time aggregation latency by partitioning accounts around an audience threshold.
            </p>
            <CodeBlock language="yaml" code={fanOutTradeoffYaml} />
          </section>

          <section>
            <h3>Photo Storage Optimization: CDN Tiering and Image Compression</h3>
            <p>
              Managing petabyte-scale media ingestion requires hierarchical storage tiering combined with modern image compression formats to curtail CDN egress expenses.
            </p>
            <CodeBlock language="yaml" code={photoStorageTieringYaml} />
          </section>

          <section>
            <h3>Explore Page: Content Discovery via Graph Signals</h3>
            <p>
              The Explore discovery engine surfaces high-affinity content from creators outside the user&apos;s direct social graph by blending interest clusters, computer vision signals, and engagement velocity.
            </p>
            <CodeBlock language="yaml" code={exploreDiscoverySignalsYaml} />
          </section>
        </div>
      ),
    },
  ],
};
