export const architectureAscii = `
┌───────────────────────────────────────────────────────────────────────┐
│                            CLIENTS                                    │
│   Desktop App / Browser (WebRTC) / Mobile App / PSTN Phone            │
│                                                                       │
│   ┌───────────────────────────────────────────┐                       │
│   │  Media Engine (per client)                │                       │
│   │  - Camera/mic capture                     │                       │
│   │  - VP8/VP9/H.264/AV1 encode               │                       │
│   │  - Opus audio encode                      │                       │
│   │  - Jitter buffer, FEC, NACK               │                       │
│   │  - Adaptive bitrate (sender-side)         │                       │
│   │  - Echo cancellation, noise suppression   │                       │
│   │  - Virtual background (local ML)          │                       │
│   └──────────────────────┬────────────────────┘                       │
│                          │ SRTP/DTLS (encrypted media)                │
│                          │ + WebSocket (signaling)                    │
└──────────────────────────│────────────────────────────────────────────┘
                           │
┌──────────────────────────│────────────────────────────────────────────┐
│              SIGNALING LAYER                                          │
│                          │                                            │
│              ┌───────────▼───────────┐                                │
│              │  Signaling Server     │  (Stateless, horizontally      │
│              │                       │   scalable)                    │
│              │  - SDP exchange       │                                │
│              │    (offer/answer)     │                                │
│              │  - ICE candidate      │                                │
│              │    exchange           │                                │
│              │  - Room management    │                                │
│              │  - Participant join/  │                                │
│              │    leave events       │                                │
│              │  - Chat relay         │                                │
│              │  - Meeting controls   │                                │
│              │    (mute, kick, etc.) │                                │
│              └───────────┬───────────┘                                │
│                          │                                            │
└──────────────────────────│────────────────────────────────────────────┘
                           │
┌──────────────────────────│─────────────────────────────────────────────┐
│              MEDIA LAYER  (Global Edge Network)                        │
│                          │                                             │
│    ┌─────────────────────▼──────────────────────┐                      │
│    │          SFU (Selective Forwarding Unit)   │                      │
│    │          One SFU cluster per meeting       │                      │
│    │                                            │                      │
│    │  How SFU works:                            │                      │
│    │  - Each participant sends ONE stream to SFU│                      │
│    │  - SFU selectively forwards streams to     │                      │
│    │    each participant based on:              │                      │
│    │    · Layout (who's visible)                │                      │
│    │    · Bandwidth (send lower quality to      │                      │
│    │      constrained clients)                  │                      │
│    │    · Speaking (active speaker gets HD,     │                      │
│    │      others get thumbnail)                 │                      │
│    │  - Simulcast: sender encodes 3 qualities   │                      │
│    │    (1080p, 720p, 180p) → SFU picks per     │                      │
│    │    receiver                                │                      │
│    │  - SVC: Scalable Video Coding — single     │                      │
│    │    layered stream, SFU drops layers        │                      │
│    └──────────┬──────────────────┬──────────────┘                      │
│               │                  │                                     │
│    ┌──────────▼──────┐  ┌────────▼─────────┐                           │
│    │  TURN/STUN      │  │  Cascaded SFU    │                           │
│    │  Server         │  │  (for multi-     │                           │
│    │                 │  │   region)        │                           │
│    │  - NAT traversal│  │                  │                           │
│    │  - Relay for    │  │  SFU in US-East  │                           │
│    │    symmetric NAT│  │  ←── relay ──►   │                           │
│    │  - Allocated per│  │  SFU in EU-West  │                           │
│    │    edge region  │  │                  │                           │
│    └─────────────────┘  │  Only 1 copy of  │                           │
│                         │  each stream     │                           │
│                         │  crosses regions │                           │
│                         └──────────────────┘                           │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│                    BACKEND SERVICES                                    │
│                                                                        │
│  ┌────────────┐  ┌─────────────┐  ┌──────────────┐  ┌──────────────┐   │
│  │ Meeting    │  │ Recording   │  │ Auth &       │  │ Analytics    │   │
│  │ Service    │  │ Service     │  │ Identity     │  │ Service      │   │
│  │            │  │             │  │              │  │              │   │
│  │ - Create   │  │ - Composite │  │ - SSO/OAuth  │  │ - Call       │   │
│  │   meeting  │  │   recording │  │ - JWT tokens │  │   quality    │   │
│  │ - Schedule │  │   (mix all  │  │ - E2E key    │  │   metrics    │   │
│  │ - Join/    │  │   streams)  │  │   exchange   │  │ - Usage      │   │
│  │   leave    │  │ - Store to  │  │ - Meeting    │  │   stats      │   │
│  │ - Controls │  │   S3/GCS    │  │   passwords  │  │ - Network    │   │
│  │ - Breakout │  │ - Transcode │  │ - Waiting    │  │   quality    │   │
│  │   rooms    │  │   to MP4    │  │   room auth  │  │   per region │   │
│  └─────┬──────┘  └──────┬──────┘  └──────┬───────┘  └──────┬───────┘   │
│        │                │                │                 │           │
│  ┌─────▼────────────────▼────────────────▼─────────────────▼─────────┐ │
│  │                     DATA LAYER                                    │ │
│  │                                                                   │ │
│  │  PostgreSQL          Redis              S3 / GCS      Kafka       │ │
│  │  - Meetings          - Active rooms     - Recordings  - Call      │ │
│  │  - Users             - Participants     - Shared      quality     │ │
│  │  - Schedules         - TURN allocations   files       events      │ │
│  │  - Chat history      - Rate limits                    - Chat      │ │
│  │  - Billing           - Session tokens                   events    │ │
│  └───────────────────────────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────────────────┘
`;
