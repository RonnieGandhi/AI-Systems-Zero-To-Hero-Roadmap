export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                             VIDEO CONFERENCING ARCHITECTURE                                      │
│  Scale: 10M meetings | 100M+ connected users | 50M media participants | 175 Tbps peak            │
│  SLO: < 150ms glass to glass | 20M signaling messages/sec | 99.99% availability                  │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                        CLIENTS                                                   │
│  Browser / Desktop / Mobile                                                                      │
│  ┌───────────────────────────────────────────────┐                                               │
│  │ Client Media Engine                           │                                               │
│  │ • Camera / microphone capture                 │                                               │
│  │ • VP8 / VP9 / H.264 / AV1 encode              │                                               │
│  │ • Opus audio encode                           │                                               │
│  │ • Jitter buffer, FEC, NACK                    │                                               │
│  │ • TWCC / REMB adaptive bitrate                │                                               │
│  │ • Echo cancellation / noise suppression       │                                               │
│  │ • Virtual background via local ML             │                                               │
│  └──────────────────────┬────────────────────────┘                                               │
│                         │                                                                        │
│              ┌──────────┴──────────┐                                                             │
│              │                     │                                                             │
│              │ WebSocket / TCP     │ UDP / SRTP / DTLS                                           │
│              │ Signaling           │ Media                                                       │
│              └──────────┬──────────┘                                                             │
└─────────────────────────│────────────────────────────────────────────────────────────────────────┘
                          │
                          │ REST join + WebSocket signaling                                      
                          │
┌─────────────────────────▼────────────────────────────────────────────────────────────────────────┐
│                                      SIGNALING PLANE                                             │
│                                                                                                  │
│  ┌────────────────────────────────┐        ┌─────────────────────────────────┐                   │
│  │ Regional Signaling Cluster     │───────►│ Meeting / Auth Services         │                   │
│  │ • Join / leave / controls      │        │ • JWT / SSO / OAuth             │                   │
│  │ • SDP offer / answer           │        │ • Waiting room / permissions    │                   │
│  │ • ICE candidate exchange       │        │ • Meeting state / SFU assignment│                   │
│  │ • Breakout room assignment     │        │ • E2E key exchange setup        │                   │
│  │ • WebSocket session control    │        └─────────────────────────────────┘                   │
│  └───────────────┬────────────────┘                                                              │
│                  │                                                                               │
│       Redis: active meeting state, participant state, SFU assignment, TURN allocations           │
│       Regional signaling scales horizontally and never carries RTP media packets                 │
└──────────────────┼───────────────────────────────────────────────────────────────────────────────┘
                   │
                   │ SDP / ICE / meeting control                                                 
                   │ SFU discovery and failover                                                   
                   ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                        MEDIA PLANE                                               │
│                          GLOBAL EDGE / 50+ REGIONAL PoPs                                         │
│                                                                                                  │
│  Native path: Client ─────────────────────► Primary SFU ─────────────────────► Subscribers       │
│                      UDP / SRTP / DTLS                                                           │
│                                                                                                  │
│  ┌─────────────────────────────┐       ┌─────────────────────────────┐                           │
│  │ Primary SFU                 │◄─────►│ Hot Standby SFU             │                           │
│  │ • One meeting pinned here   │       │ • Participant state         │                           │
│  │ • Forwards packets only     │       │ • ICE candidates            │                           │
│  │ • No server transcoding     │       │ • Fast failover             │                           │
│  │ • Selects layer per client  │       │ • Reconnect after failure   │                           │
│  └──────────────┬──────────────┘       └─────────────────────────────┘                           │
│                 │                                                                                │
│        ┌────────┴─────────┐        ┌──────────────────────────────────────┐                      │
│        │ TURN / STUN edge │        │ Regional SFU cascading               │                      │
│        │ • ICE / NAT      │        │ US East ↔ EU West ↔ APAC             │                      │
│        │ • TURN fallback  │        │ SFU to SFU relay                     │                      │
│        │   when direct    │        │ Each stream crosses a region once    │                      │
│        │   path fails     │        │ 30 Mbps vs 870 Mbps direct example   │                      │
│        │ • Edge PoPs      │        └──────────────────────────────────────┘                      │
│        └────────┬─────────┘                                                                      │
│                 │ TURN relay path only when direct ICE fails                                     │
│                 │                                                                                │
│                 └──────────────────────────────► Primary SFU                                     │
│                                                                                                  │
│  ┌─────────────────────────┐                                                                     │
│  │ SIP / PSTN Gateway      │──────────────────────────────► Primary SFU                          │
│  │ • G.711 ↔ Opus          │                                                                     │
│  │ • DTMF / PIN            │                                                                     │
│  │ • Synthetic participant │                                                                     │
│  └─────────────────────────┘                                                                     │
│                                                                                                  │
│  Camera: one upstream media path carrying 3 simulcast encodings                                  │
│  Simulcast: 180p / 720p / 1080p       SVC: layered single stream                                 │
│  Screen share: separate high bitrate track       Congestion: selected stream toward ~500 Kbps    │
│  Active speaker: higher quality       Thumbnails: lower quality                                  │
│                                                                                                  │
│  Large webinar: interactive speakers → SFU | passive viewers → CDN / HLS (5 to 10 sec delay)     │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                     BACKEND SERVICES                                             │
│                                                                                                  │
│  ┌─────────────────┐ ┌──────────────────┐ ┌─────────────────┐ ┌──────────────────────────────┐   │
│  │ Meeting Service │ │ Recording        │ │ Auth / Identity │ │ Quality Analytics            │   │
│  │ • Create /      │ │ Service          │ │ • OAuth / SSO   │ │ • Packet loss / jitter       │   │
│  │   schedule      │ │ • Recording bot  │ │ • JWT           │ │ • RTT / resolution           │   │
│  │ • Join / leave  │ │ • Composite      │ │ • E2E setup     │ │ • CPU / encode time          │   │
│  │ • Controls      │ │ • S3 chunks      │ │ • Waiting room  │ │ • Regional quality           │   │
│  │ • Breakout room │ │ • Transcode      │ │ • Meeting auth  │ │ • 95th percentile quality    │   │
│  │                 │ │ • Speech to text │ │                 │ │   by region                  │   │
│  └────────┬────────┘ └─────────┬────────┘ └────────┬────────┘ └──────────────┬───────────────┘   │
│           │                    │                   │                         │                   │
│           └────────────────────┴───────┬───────────┴─────────────────────────┘                   │
│                                        │                                                         │
│                              ┌─────────▼──────────┐                                              │
│                              │      DATA LAYER    │                                              │
│                              │                    │                                              │
│                              │ PostgreSQL         │                                              │
│                              │ • Meetings         │                                              │
│                              │ • Participants     │                                              │
│                              │ • Chat history     │                                              │
│                              │ • Schedules        │                                              │
│                              │                    │                                              │
│                              │ Redis              │                                              │
│                              │ • Active meetings  │                                              │
│                              │ • Participants     │                                              │
│                              │ • SFU assignment   │                                              │
│                              │ • TURN allocations │                                              │
│                              │                    │                                              │
│                              │ S3 / GCS           │                                              │
│                              │ • Recording chunks │                                              │
│                              │ • Final recordings │                                              │
│                              │                    │                                              │
│                              │ Kafka              │                                              │
│                              │ • Call quality     │                                              │
│                              │ • Chat events      │                                              │
│                              │ • Async archive    │                                              │
│                              │                    │                                              │
│                              │ ClickHouse         │                                              │
│                              │ • Quality analytics│                                              │
│                              └────────────────────┘                                              │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                  CRITICAL FLOWS / GUARANTEES                                     │
│                                                                                                  │
│  Join: REST token → WebSocket → SDP / ICE → SFU endpoint → UDP / SRTP                            │
│  NAT failure: direct ICE path → TURN relay at edge                                               │
│  SFU failure: heartbeat miss < 3 sec → standby → ICE restart ~1 to 2 sec → rejoin                │
│  Quality: client metrics every 5 sec → Kafka → ClickHouse → alerts / regional analysis           │
│  Recording: SFU recording bot → local chunks → S3 → transcode → searchable transcript            │
│  E2EE 1:1: client encryption → SFrame → SFU routes using RTP headers without decrypting media    │
│  Scale: 10M meetings × 2 signals/sec = 20M signaling messages/sec                                │
│  Media never traverses Kafka or the signaling server                                             │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
`;
