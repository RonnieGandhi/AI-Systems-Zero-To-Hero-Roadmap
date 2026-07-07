export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────┐
│                          Client (Mobile App)                         │
│                                                                      │
│  ┌──────────────────┐  ┌──────────────┐  ┌──────────────────────┐    │
│  │  Story Tray      │  │  Camera /    │  │  Story Viewer        │    │
│  │  (Horizontal     │  │  Upload      │  │  (Full-screen,       │    │
│  │   scroll at top) │  │              │  │   auto-advance)      │    │
│  │                  │  │  Capture →   │  │                      │    │
│  │  Shows ring      │  │  Edit →      │  │  Pre-fetch next 3    │    │
│  │  indicators:     │  │  Audience →  │  │  stories while       │    │
│  │ 🔵 = unviewed    │  │  Publish     │  │  viewing current     │    │
│  │ ⚪ = all viewed  │  │              │  │                      │    │
│  └────────┬─────────┘  └─────┬────────┘  └────────┬─────────────┘    │
└───────────┼──────────────────┼────────────────────┼──────────────────┘
            │                  │                    │
            ▼                  ▼                    ▼
┌──────────────────────────────────────────────────────────────────────┐
│                         API Gateway                                  │
└───────┬───────────────┬──────────────────┬───────────────────────────┘
        │               │                  │
┌───────▼───────┐ ┌─────▼───────┐   ┌──────▼──────┐
│ Story Tray    │ │ Upload      │   │ View        │
│ Service       │ │ Service     │   │ Tracking    │
│               │ │             │   │ Service     │
│ "Whose stories│ │             │   │             │
│  should I     │ │             │   │ Record who  │
│  show?"       │ │             │   │ viewed what │
└───────┬───────┘ └─────┬───────┘   └──────┬──────┘
        │               │                  │
        │         ┌─────▼──────────────────────────────────────────┐
        │         │         Story Upload Pipeline                  │
        │         │                                                │
        │         │  1. Client uploads media → S3 (pre-signed URL) │
        │         │  2. Create metadata in Cassandra:              │
        │         │     status = "processing"                      │
        │         │  3. Kafka event → Media Processing Workers:    │
        │         │     • Resize (multiple resolutions)            │
        │         │     • Generate thumbnail                       │
        │         │     • Content moderation (nudity/violence ML)  │
        │         │  4. Upload processed media → S3 + CDN warm-up  │
        │         │  5. Update metadata: status = "active"         │
        │         │  6. Set TTL: auto-delete at posted_at + 24h    │
        │         │  7. Fan-out to followers' story trays (Redis)  │
        │         └────────────────────────────────────────────────┘
        │
┌───────▼──────────────────────────────────────────────────────────────┐
│                    Story Tray Generation                             │
│                                                                      │
│  For user U requesting their story tray:                             │
│                                                                      │
│  1. Get list of users U follows (Social Graph Service)               │
│     → [Alice, Bob, Carol, ...] (1000 followings max)                 │
│                                                                      │
│  2. For each followed user, check if they have active stories:       │
│     Redis: SISMEMBER active_stories {followed_user_id}               │
│     → Filter to only users with active stories                       │
│     → [Alice, Carol] (150 have stories)                              │
│                                                                      │
│  3. For each, check if U has viewed ALL their stories:               │
│     Redis: story_viewed:{U}:{author_id} vs story_count:{author_id}   │
│     → Unviewed: ring = 🔵, Viewed: ring = ⚪                         │
│                                                                      │
│  4. Rank:                                                            │
│     a. Unviewed stories first                                        │
│     b. Among unviewed: closest friends first (interaction score)     │
│     c. Among viewed: recency (most recently posted first)            │
│                                                                      │
│  5. Cache result in Redis: tray:{U} = [author_ids] (TTL: 5 min)      │
│                                                                      │
│  6. Return first 20 story authors with metadata                      │
└──────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────┐
│                      Storage Architecture                           │
│                                                                     │
│  ┌──────────────┐  ┌──────────────┐  ┌───────────────────┐          │
│  │ S3 + CDN     │  │  Cassandra   │  │   Redis           │          │
│  │              │  │              │  │                   │          │
│  │ Media files  │  │ Story meta:  │  │ active_stories    │          │
│  │ (auto-delete │  │ story_id,    │  │  = SET of         │          │
│  │  via S3      │  │ author_id,   │  │  user_ids with    │          │
│  │  lifecycle   │  │ media_url,   │  │  active stories   │          │
│  │  policy,     │  │ audience,    │  │                   │          │
│  │  24h expiry) │  │ posted_at,   │  │ story_viewed:     │          │
│  │              │  │ expires_at   │  │  {viewer}:{author}│          │
│  │              │  │              │  │  = SET of         │          │
│  │              │  │ TTL = 24h    │  │  viewed story_    │          │
│  │              │  │ (auto-delete)│  │  ids              │          │
│  │              │  │              │  │                   │          │
│  │              │  │ Story viewers│  │ tray:{uid}        │          │
│  │              │  │ (write-heavy)│  │  = cached tray    │          │
│  └──────────────┘  └──────────────┘  └───────────────────┘          │
└─────────────────────────────────────────────────────────────────────┘
`;
