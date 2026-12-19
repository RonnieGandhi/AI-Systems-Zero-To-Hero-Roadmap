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
          │ ~10M req/s edge │                │                │
   ┌──────▼───────┐   ┌─────▼────────────────▼────────────────▼─────────┐
   │   CDN Edge   │   │              API Gateway                        │
   │+Origin Shield│   │  Auth (JWT), rate limiting, geo-routing         │
   │+ Geo-Routing │   └──────┬───────────┬─────────┬──────────┬─────────┘
   └──────┬───────┘          │           │         │          │
          │                  │           │         │          │
   ┌──────▼───────┐   ┌──────▼───┐  ┌────▼────┐ ┌──▼──────┐ ┌─▼──────────┐
   │ Object Store │   │ Music    │  │ Search  │ │Playlist │ │ Device     │
   │ (S3 Origin)  │   │ Catalog  │  │ Service │ │ Service │ │ Session    │
   │ Multi-Region │   │ Service  │  │         │ │         │ │ Service    │
   │ Replication  │   └────┬─────┘  └────┬────┘ └───┬─────┘ │(Spotify    │
   │ /track_id/   │        │             │          │       │ Connect)   │
   │  24.ogg      │   ┌────▼─────┐   ┌───▼────┐     │       └────┬───────┘
   │  96.ogg      │   │ MySQL    │CDC│Elastic │     │            │
   │  160.ogg     │   │(Metadata)│──►│Search  │     │       ┌────▼───────┐
   │  320.ogg     │   └──────────┘   └────────┘     │       │ Redis      │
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
│                                Kafka (royalty-events)                  │
│                                          │                             │
│                              ┌───────────┼───────────┐                 │
│                              │           │           │                 │
│                        ┌─────▼─────┐ ┌───▼──────┐ ┌──▼────────┐        │
│                        │ PostgreSQL│ │ClickHouse│ │ Royalty   │        │
│                        │(Stream    │ │(Listening│ │ Ledger DB │        │
│                        │ Counts)   │ │Analytics)│ │(Immutable │        │
│                        └───────────┘ └──────────┘ │ Financial │        │
│                                                   │  Ledger)  │        │
│                                                   └─────┬─────┘        │
│                                                         │              │
│                                                   ┌─────▼─────┐        │
│                                                   │Spark Batch│        │
│                                                   │Settlement/│        │
│                                                   │ Pro-Rata  │        │
│                                                   └───────────┘        │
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
│                                Kafka (royalty-events)                  │
│                                          │                             │
│                              ┌───────────┼───────────┐                 │
│                              │           │           │                 │
│                        ┌─────▼─────┐ ┌───▼──────┐ ┌──▼────────┐        │
│                        │ PostgreSQL│ │ClickHouse│ │ Royalty   │        │
│                        │(Stream    │ │(Listening│ │ Ledger DB │        │
│                        │ Counts)   │ │Analytics)│ │(Immutable │        │
│                        └───────────┘ └──────────┘ │ Financial │        │
│                                                   │  Ledger)  │        │
│                                                   └─────┬─────┘        │
│                                                         │              │
│                                                   ┌─────▼─────┐        │
│                                                   │Spark Batch│        │
│                                                   │Settlement/│        │
│                                                   │ Pro-Rata  │        │
│                                                   └───────────┘        │
└────────────────────────────────────────────────────────────────────────┘
`;

export const rangeRequestsAscii = `
Client                                                 CDN Edge
  │                                                       │
  │ GET /audio/trk_9b8f2a1c/320.ogg                       │
  │ Range: bytes=0-262143                                 │  ← Initial 256 KB chunk (~6.6 s @ 320 kbps)
  │──────────────────────────────────────────────────────►│
  │                                                       │
  │ 206 Partial Content                                   │
  │ Content-Range: bytes 0-262143/14160000                │
  │◄──────────────────────────────────────────────────────│
  │                                                       │
  │ (decode + start playing as first frames arrive)       │
  │                                                       │
  │ Range: bytes=262144-524287                            │  ← Next chunk (prefetch ahead)
  │──────────────────────────────────────────────────────►│
  │                                                       │
  │ ...continues until song ends...                       │
`;
