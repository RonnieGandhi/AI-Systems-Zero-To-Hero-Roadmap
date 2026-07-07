export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────┐
│                        Client (Mobile App)                           │
│                                                                      │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐                │
│  │ Feed Player  │  │ Upload +     │  │ Social       │                │
│  │              │  │ Creation     │  │ (Like,       │                │
│  │ • Pre-buffer │  │ Tools        │  │  Comment,    │                │
│  │   next 3     │  │              │  │  Follow)     │                │
│  │   videos     │  │ • Record     │  │              │                │
│  │ • Adaptive   │  │ • Edit/Trim  │  │              │                │
│  │   bitrate    │  │ • Effects    │  │              │                │
│  │ • Swipe UX   │  │ • Music      │  │              │                │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘                │
└─────────┼─────────────────┼─────────────────┼────────────────────────┘
          │                 │                 │
          ▼                 ▼                 ▼
┌───────────────────────────────────────────────────────────────────────┐
│                        API Gateway / L7 LB                            │
│  Rate limiting, auth (JWT), routing, geo-routing                      │
└──────┬───────────────┬─────────────────┬──────────────────────────────┘
       │               │                 │
┌──────▼──────┐ ┌──────▼───────┐ ┌───────▼───────┐
│ Feed Service│ │Upload Service│ │Social Service │
└──────┬──────┘ └──────┬───────┘ └───────┬───────┘
       │               │                 │
       │          ┌────▼─────────────────┴─────────────────────────┐
       │          │         Video Upload & Processing Pipeline     │
       │          │                                                │
       │          │  1. Client uploads to S3 (pre-signed URL)      │
       │          │  2. Upload Service creates metadata in MySQL   │
       │          │  3. Kafka event: "video-uploaded"              │
       │          │  4. Transcoding Pipeline (GPU workers):        │
       │          │     • Transcode to HLS: 360p, 480p, 720p, 1080p│
       │          │     • Generate thumbnails (3 per video)        │
       │          │     • Extract audio fingerprint (music ID)     │
       │          │     • Content moderation (nudity, violence ML) │
       │          │     • Compute video embeddings (for rec system)│
       │          │  5. Output → S3 (HLS segments) + CDN warm-up   │
       │          │  6. Update metadata: status = "published"      │
       │          │  7. Feed to recommendation pipeline            │
       │          └─────────────────────┬──────────────────────────┘
       │                                │
       │          ┌─────────────────────▼──────────────────────────┐
       │          │    Recommendation System (ML Pipeline)         │
       │          │                                                │
       │          │  Feature Store (Redis):                        │
       │          │    user_features:{user_id}                     │
       │          │    = {watch_history_embedding, interests,      │
       │          │       location, age_group, language,           │
       │          │       time_of_day_preferences}                 │
       │          │                                                │
       │          │    video_features:{video_id}                   │
       │          │    = {content_embedding, hashtags, music,      │
       │          │       creator_id, completion_rate, like_rate,  │
       │          │       share_rate}                              │
       │          │                                                │
       │          │  Candidate Generation (recall):                │
       │          │    1. Collaborative filtering (users like you) │
       │          │    2. Content-based (videos similar to watched)│
       │          │    3. Trending/popular in region               │
       │          │    4. Creator-based (followed creators)        │
       │          │    → 10,000 candidates                         │
       │          │                                                │
       │          │  Ranking (precision):                          │
       │          │    Deep learning model (transformer/DNN)       │
       │          │    Input: user features + video features       │
       │          │    Output: P(watch_complete), P(like), P(share)│
       │          │    Score = weighted sum of predicted actions   │
       │          │    → Top 500 ranked videos                     │
       │          │                                                │
       │          │  Re-ranking (diversity):                       │
       │          │    • De-duplicate creators (max 2 per creator) │
       │          │    • Category diversity (not all dance videos) │
       │          │    • Freshness boost (new videos get exposure) │
       │          │    • Brand safety filter                       │
       │          │    → Final 200 videos for this session         │
       │          │                                                │
       │          │  Pre-compute: Every 30 min per active user     │
       │          │  Store in Redis: feed:{user_id} = [video_ids]  │
       │          └────────────────────────────────────────────────┘
       │
┌──────▼───────────────────────────────────────────────────────────────┐
│                         Feed Service                                 │
│                                                                      │
│  GET /feed:                                                          │
│  1. Read pre-computed feed from Redis: feed:{user_id}                │
│  2. If empty/expired → call Rec System synchronously (fallback)      │
│  3. Filter: remove already-watched videos (Redis SET watched:{uid})  │
│  4. Return next 10 videos with metadata + HLS URLs                   │
│  5. Client pre-buffers videos 2, 3, 4 while user watches video 1     │
│                                                                      │
│  Engagement tracking:                                                │
│  • Video start → Kafka event                                         │
│  • Watch duration → Kafka event (every 5 seconds heartbeat)          │
│  • Like/comment/share → Kafka event                                  │
│  • Swipe away (skip) → Kafka event                                   │
│  → All feed back into recommendation model training                  │
└──────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────┐
│                      Storage/Data Layer                              │
│                                                                      │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌────────────┐   │
│  │ S3 + CDN    │  │   MySQL     │  │   Redis     │  │ Cassandra  │   │
│  │             │  │  (Vitess)   │  │   Cluster   │  │            │   │
│  │ Video files │  │             │  │             │  │ Comments,  │   │
│  │ HLS segments│  │ Users,      │  │ Feed cache, │  │ likes,     │   │
│  │ Thumbnails  │  │ Videos meta,│  │ Feature     │  │ user       │   │
│  │             │  │ Follows,    │  │ store,      │  │ activity   │   │
│  │ 225 PB/day  │  │ Music       │  │ Watched set │  │ (write-    │   │
│  │ served via  │  │             │  │             │  │  heavy)    │   │
│  │ CDN         │  │ Sharded by  │  │             │  │            │   │
│  │             │  │ user_id     │  │             │  │            │   │
│  └─────────────┘  └─────────────┘  └─────────────┘  └────────────┘   │
└──────────────────────────────────────────────────────────────────────┘
`;
