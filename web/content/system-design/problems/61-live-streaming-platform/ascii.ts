export const architectureAscii = `
┌──────────────┐                              ┌──────────────┐
│  Streamer    │                              │  Viewer      │
│  (OBS/App)   │                              │  (Browser/   │
│              │                              │   App)       │
└──────┬───────┘                              └──────┬───────┘
       │ RTMP/SRT                                    │ HLS/LL-HLS
       │                                             │
┌──────▼───────────┐                    ┌────────────▼────────┐
│  Ingest Edge     │                    │        CDN          │
│  Servers         │                    │   (Edge Servers     │
│  (Regional PoPs) │                    │    200+ PoPs)       │
│                  │                    │                     │
│  RTMP → Decode   │                    │  LL-HLS segments    │
│  → Re-encode     │                    │  cached at edge     │
└──────┬───────────┘                    └────────────┬────────┘
       │                                             │ (cache miss)
       │ Internal transport                          │
       │ (SRT / RIST)                                │
┌──────▼───────────────────────────────────────┐     │
│            Transcoding Cluster               │     │
│                                              │     │
│  ┌────────┐ ┌────────┐ ┌────────┐ ┌───────┐  │     │
│  │ 1080p  │ │  720p  │ │  480p  │ │ Audio │  │     │
│  │ 60fps  │ │ 30fps  │ │ 30fps  │ │ only  │  │     │
│  └────┬───┘ └────┬───┘ └────┬───┘ └───┬───┘  │     │
│       │          │          │         │      │     │
│  ┌────▼──────────▼──────────▼─────────▼────┐ │     │
│  │  HLS Packager (generate .ts segments    │ │     │
│  │  + .m3u8 playlists every 2 seconds)     │ │     │
│  └─────────────────────┬───────────────────┘ │     │
└────────────────────────┼─────────────────────┘     │
                         │                           │
                  ┌──────▼───────┐                   │
                  │  Origin      │◄──────────────────┘
                  │  Storage     │
                  │  (S3 + Origin│
                  │   Shield)    │
                  └──────┬───────┘
                         │
          ┌──────────────┼──────────────┐
          │              │              │
   ┌──────▼──────┐  ┌────▼──────┐  ┌────▼──────┐
   │ Chat        │  │ Stream    │  │ VOD       │
   │ Gateway     │  │ Metadata  │  │ Service   │
   │ (WebSocket  │  │ Service   │  │ (Archive  │
   │  cluster)   │  │ (MySQL)   │  │  past     │
   └──────┬──────┘  └───────────┘  │  streams) │
          │                        └───────────┘
   ┌──────▼───────┐
   │    Kafka     │  chat-messages (partition by channel_id)
   │  Chat Bus    │  → Flink fan-out → 100ms batch push to viewers
   └──────────────┘
`;
