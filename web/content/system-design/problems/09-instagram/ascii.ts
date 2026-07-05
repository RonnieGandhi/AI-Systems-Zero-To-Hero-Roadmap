export const architectureAscii = `
┌──────────────┐
│    Client    │
│  (iOS/Android│
│   /Web)      │
└──────┬───────┘
       │
┌──────▼───────┐
│    CDN       │  ← Serves images, videos, stories (edge-cached)
│ (CloudFront) │
└──────┬───────┘
       │
┌──────▼───────┐
│ API Gateway  │  ← Auth (JWT), rate limiting, geo-routing
└──────┬───────┘
       │
       ├─────────┬──────────┬─────────┬─────────┬─────────┐
       │         │          │         │         │         │
┌──────▼──┐ ┌────▼────┐ ┌───▼───┐ ┌───▼───┐ ┌───▼───┐ ┌───▼────┐
│ Post    │ │ Feed    │ │Story  │ │Search │ │Explore│ │Social  │
│ Service │ │ Service │ │Service│ │Service│ │Service│ │Service │
│         │ │         │ │       │ │       │ │       │ │(Follow,│
│ Upload  │ │ Hybrid  │ │24h TTL│ │Users, │ │Content│ │ Like,  │
│ + meta  │ │ fan-out │ │ ephem.│ │ Tags, │ │ reco  │ │ Comment│
│ + event │ │ + rank  │ │       │ │ Locs  │ │ ML    │ │ Notif) │
└────┬────┘ └────┬────┘ └───┬───┘ └───┬───┘ └───┬───┘ └───┬────┘
     │           │          │         │         │         │
     │      ┌────▼────┐     │    ┌────▼───┐  ┌──▼──────┐  │
     │      │ Redis   │     │    │Elastic │  │ ML      │  │
     │      │(Feed    │     │    │Search  │  │ Ranking │  │
     │      │ Cache   │     │    │(users, │  │ Service │  │
     │      │ per user│     │    │ tags,  │  │(collab  │  │
     │      │ ZSET)   │     │    │ places)│  │ filter +│  │
     │      └─────────┘     │    └────────┘  │ content)│  │
     │                      │                └─────────┘  │
     │                      │                             │
┌────▼──────────────────────▼─────────────────────────────▼─────┐
│                          Kafka                                │
│  (post-events, story-events, like-events, follow-events,      │
│   comment-events, notification-events)                        │
└────┬────────────────┬──────────────────┬─────────────────┬────┘
     │                │                  │                 │
┌────▼────┐    ┌──────▼───────┐   ┌──────▼──────┐   ┌──────▼─────┐
│Fan-Out  │    │ Media        │   │ Notification│   │ Analytics  │
│Service  │    │ Processing   │   │ Service     │   │ Pipeline   │
│         │    │ Pipeline     │   │             │   │            │
│ Normal  │    │              │   │ • Push      │   │ Flink →    │
│ user:   │    │ • Resize 4   │   │   (APNs/    │   │ ClickHouse │
│ < 50K:  │    │   sizes      │   │   FCM)      │   │            │
│ push to │    │ • Blurhash   │   │ • "X liked  │   │ Engagement │
│ follower│    │ • EXIF strip │   │   your      │   │ metrics,   │
│ feeds   │    │ • Content    │   │   photo"    │   │ creator    │
│         │    │   moderation │   │ • "X        │   │ analytics  │
│ Celeb:  │    │   (NSFW ML)  │   │   started   │   │            │
│ ≥ 50K:  │    │ • Video:     │   │   following │   │            │
│ skip    │    │   transcode  │   │   you"      │   │            │
│ (pull   │    │   HLS multi- │   │ • Batch:    │   │            │
│  on     │    │   bitrate    │   │   "and 42   │   │            │
│  read)  │    │ • CDN warm   │   │   others"   │   │            │
└────┬────┘    └──────┬───────┘   └─────────────┘   └────────────┘
     │                │
┌────▼────────────────▼───────────────────────────────────────────┐
│                       DATA LAYER                                │
│                                                                 │
│ ┌──────────────┐  ┌───────────┐  ┌──────────┐  ┌──────────────┐ │
│ │ Cassandra /  │  │   S3      │  │  Redis   │  │ MySQL        │ │
│ │ DynamoDB     │  │ (Object   │  │          │  │ (Vitess)     │ │
│ │              │  │  Storage) │  │ • Feed   │  │              │ │
│ │ • Posts      │  │           │  │   cache  │  │ • Users      │ │
│ │ • Feeds      │  │ • Images  │  │ • Like   │  │ • Follows    │ │
│ │ • Stories    │  │   (4 sizes│  │   counts │  │ • Blocks     │ │
│ │ • Comments   │  │   per     │  │ • Story  │  │ • Auth       │ │
│ │ • User feed  │  │   image)  │  │   tray   │  │ • Settings   │ │
│ │   timelines  │  │ • Videos  │  │ • Session│  │              │ │
│ │              │  │   (HLS)   │  │ • Explore│  │ Source of    │ │
│ │ Write-       │  │ • Story   │  │   cache  │  │ truth for    │ │
│ │ optimized    │  │   media   │  │          │  │ social graph │ │
│ └──────────────┘  └───────────┘  └──────────┘  └──────────────┘ │
└─────────────────────────────────────────────────────────────────┘
`;
