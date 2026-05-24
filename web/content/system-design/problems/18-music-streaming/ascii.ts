export const architectureAscii = `
┌───────────────────────────────────────────────────────────────────────┐
│                     Client (Mobile / Desktop / Web)                   │
│                                                                       │
│  ┌──────────────┐  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  │
│  │ Audio Player │  │ Browse /    │  │ Playlist    │  │ Spotify     │  │
│  │              │  │ Search      │  │ Manager     │  │ Connect     │  │
│  │ • Prefetch   │  │             │  │             │  │ (Device     │  │
│  │   next track │  │ • Autocmplt │  │ • Collab    │  │  Switch)    │  │
│  │ • Adaptive   │  │ • Fuzzy     │  │   playlists │  │             │  │
│  │   bitrate    │  │   search    │  │ • Offline   │  │             │  │
│  │ • Gapless    │  │             │  │   downloads │  │             │  │
│  │   playback   │  │             │  │             │  │             │  │
│  └──────┬───────┘  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘  │
└─────────┼─────────────────┼────────────────┼────────────────┼─────────┘
          │ HTTP Range      │ HTTPS          │ HTTPS          │ WS/MQTT
          │ Requests        │                │                │
   ┌──────▼───────┐   ┌─────▼────────────────▼────────────────▼─────────┐
   │     CDN      │   │              API Gateway                        │
   │ (Audio Edge  │   │  Auth (JWT), rate limiting, geo-routing         │
   │  Servers)    │   └──────┬───────────┬─────────┬──────────┬─────────┘
   └──────┬───────┘          │           │         │          │
          │                  │           │         │          │
   ┌──────▼───────┐   ┌──────▼───┐  ┌────▼────┐ ┌──▼──────┐ ┌─▼──────────┐
   │ Object Store │   │ Music    │  │ Search  │ │Playlist │ │ Device     │
   │ (S3)         │   │ Catalog  │  │ Service │ │ Service │ │ Session    │
   │              │   │ Service  │  │         │ │         │ │ Service    │
   │ /track_id/   │   └────┬─────┘  └────┬────┘ └───┬─────┘ │(Spotify    │
   │  24.ogg      │        │             │          │       │ Connect)   │
   │  96.ogg      │   ┌────▼─────┐   ┌───▼────┐     │       └────┬───────┘
   │  160.ogg     │   │ MySQL    │   │Elastic │     │            │
   │  320.ogg     │   │(Metadata)│   │Search  │     │       ┌────▼───────┐
   │              │   └──────────┘   └────────┘     │       │ Redis      │
   │              │                                 │       │(Session +  │
   └──────────────┘                           ┌─────▼───┐   │ Device Map)│
                                              │Cassandra│   └────────────┘
                                              │(Playlist│
                                              │ + Listen│
                                              │ History)│
                                              └─────────┘
┌────────────────────────────────────────────────────────────────────────┐
│                   RECOMMENDATION PIPELINE                              │
│                                                                        │
│  ┌──────────┐     ┌───────────┐     ┌───────────┐     ┌─────────────┐  │
│  │ Spark    │────►│ Model     │────►│ Redis     │────►│ Recommend   │  │
│  │(Batch ML:│     │ Serving   │     │(Reco      │     │ Service     │  │
│  │ Collab   │     │(embed-    │     │ Cache:    │     │ (serves     │  │
│  │ Filter + │     │ ding ANN) │     │ discover  │     │  /recommend │  │
│  │ Audio    │     │           │     │ _weekly,  │     │  endpoint)  │  │
│  │ Embed)   │     │           │     │ daily_mix)│     │             │  │
│  └──────────┘     └───────────┘     └───────────┘     └─────────────┘  │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│                   PLAYBACK & ROYALTY PIPELINE                          │
│                                                                        │
│  Client ──playback report──► API ──► Kafka (playback-events)           │
│                                          │                             │
│                                    ┌─────▼──────┐                      │
│                                    │ Flink      │                      │
│                                    │(Dedup,     │                      │
│                                    │ validate   │                      │
│                                    │ ≥30s,      │                      │
│                                    │ fraud      │                      │
│                                    │ filter)    │                      │
│                                    └─────┬──────┘                      │
│                                          │                             │
│                              ┌───────────┼───────────┐                 │
│                              │           │           │                 │
│                        ┌─────▼─────┐ ┌───▼──────┐ ┌──▼────────┐        │
│                        │ PostgreSQL│ │ClickHouse│ │ Royalty   │        │
│                        │(Stream    │ │(Listening│ │ Ledger DB │        │
│                        │ Counts)   │ │Analytics)│ │(Payments) │        │
│                        └───────────┘ └──────────┘ └───────────┘        │
└────────────────────────────────────────────────────────────────────────┘
`;

export const playbackRoyaltyAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                   PLAYBACK & ROYALTY PIPELINE                          │
│                                                                        │
│  Client ──playback report──► API ──► Kafka (playback-events)           │
│                                          │                             │
│                                    ┌─────▼──────┐                      │
│                                    │ Flink      │                      │
│                                    │(Dedup,     │                      │
│                                    │ validate   │                      │
│                                    │ ≥30s,      │                      │
│                                    │ fraud      │                      │
│                                    │ filter)    │                      │
│                                    └─────┬──────┘                      │
│                                          │                             │
│                              ┌───────────┼───────────┐                 │
│                              │           │           │                 │
│                        ┌─────▼─────┐ ┌───▼──────┐ ┌──▼────────┐        │
│                        │ PostgreSQL│ │ClickHouse│ │ Royalty   │        │
│                        │(Stream    │ │(Listening│ │ Ledger DB │        │
│                        │ Counts)   │ │Analytics)│ │(Payments) │        │
│                        └───────────┘ └──────────┘ └───────────┘        │
└────────────────────────────────────────────────────────────────────────┘
`;

export const rangeRequestsAscii = `
Client                                                 CDN Edge
  │                                                       │
  │ GET /audio/track-42/320.ogg                           │
  │ Range: bytes=0-262143                                 │  ← First 256 KB chunk
  │──────────────────────────────────────────────────────►│
  │                                                       │
  │ 206 Partial Content                                   │
  │ Content-Range: bytes 0-262143/5242880                 │
  │◄──────────────────────────────────────────────────────│
  │                                                       │
  │ (decode + start playing after ~1s)                    │
  │                                                       │
  │ Range: bytes=262144-524287                            │  ← Second chunk (prefetch)
  │──────────────────────────────────────────────────────►│
  │                                                       │
  │ ...continues until song ends...                       │
`;
