export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                   ADMIN PLANE                                          │
│                                                                        │
│  ┌─────────────────────────────────────────────────────────────┐       │
│  │  Admin Dashboard (React UI)                                 │       │
│  │  - Create/edit/archive flags                                │       │
│  │  - Targeting rules, rollout %, prerequisites                │       │
│  │  - Audit log viewer (who changed what, when)                │       │
│  │  - Kill switch button (enabled = false)                     │       │
│  └──────────────────────┬──────────────────────────────────────┘       │
│                         │                                              │
│  ┌──────────────────────▼──────────────────────────────────────┐       │
│  │  Flag Management API (stateless, behind LB)                 │       │
│  │  - Validate rules, reject dependency cycles                 │       │
│  │  - ONE PostgreSQL transaction:                              │       │
│  │      flag row (version + 1), env_version + 1,               │       │
│  │      audit row, outbox row                                  │       │
│  │  - 409 on version conflict (optimistic lock)                │       │
│  └──────────────────────┬──────────────────────────────────────┘       │
│                         │                                              │
└─────────────────────────│──────────────────────────────────────────────┘
                          │
         ┌────────────────┴────────────────┐
         │                                 │
┌────────▼────────────┐          ┌─────────▼────────────┐
│  PostgreSQL         │          │  Outbox publisher    │
│  (source of truth)  │          │  drains flag_outbox  │
│                     │          │  after the commit    │
│  - Flags, rules     │          └─────────┬────────────┘
│  - env_versions     │                    │
│  - flag_outbox      │          ┌─────────▼────────────┐   ┌──────────────────┐
│  - Audit log        │          │  Kafka               │   │  Redis           │
└─────────────────────┘          │  flag-changes        │   │  snapshot cache  │
                                 │  3 partitions, RF=3  │   │  TTL 5m, deleted │
                                 │  ~50 events/day      │   │  on each change  │
                                 └─────────┬────────────┘   └────────┬─────────┘
                                           │ every relay reads       │ snapshot reads
                                           │ ALL partitions          │ (and 30s polls)
                          ┌────────────────▼─────────────────────────▼──┐
                          │  FLAG RELAY SERVICE (3 regions x 10 relays) │
                          │                                             │
                          │  - ~10K SSE connections per relay           │
                          │  - 30 relays, 300K connection capacity      │
                          │  - On event: load snapshot, push over SSE   │
                          │  - On connect: send snapshot if SDK is      │
                          │    behind last_seen_version                 │
                          │  - SSE down: SDK polls every 30s            │
                          └────────────────────┬────────────────────────┘
                                               │ ~50 KB snapshot (~15 KB compressed)
                                               │
┌──────────────────────────────────────────────▼───────────────────────┐
│          APPLICATION SERVICES (100K SDK instances, in process)       │
│                                                                      │
│  ┌────────────────────────────────────────────────────────────┐      │
│  │  Feature Flag SDK (in-process library)                     │      │
│  │                                                            │      │
│  │  ┌───────────────────────────────────────────────┐         │      │
│  │  │  In-Memory Flag Store                         │         │      │
│  │  │  - Immutable map of ~200 flags (~50 KB)       │         │      │
│  │  │  - Swapped by one reference assignment        │         │      │
│  │  │  - Evaluation: ZERO I/O, pure memory          │         │      │
│  │  └──────────────────────┬────────────────────────┘         │      │
│  │                         │                                  │      │
│  │  ┌──────────────────────▼────────────────────────┐         │      │
│  │  │  Evaluation Engine (~12K evals/sec/instance)  │         │      │
│  │  │                                               │         │      │
│  │  │  evaluate("new_checkout", userCtx):           │         │      │
│  │  │    1. Environment disabled? → off variant     │         │      │
│  │  │    2. Prerequisites all on? else → off        │         │      │
│  │  │    3. User in allowlist? → that variant       │         │      │
│  │  │    4. Targeting rules, first match wins       │         │      │
│  │  │       country=US AND plan=premium → variant   │         │      │
│  │  │    5. Fallthrough: murmurhash3(flag_key       │         │      │
│  │  │       + ":" + user_id) % 100 < rollout_pct    │         │      │
│  │  │    Missing flag or error → coded default      │         │      │
│  │  └───────────────────────────────────────────────┘         │      │
│  │                                                            │      │
│  │  ┌────────────────────────────────────────────────┐        │      │
│  │  │  Persistent Disk Cache                         │        │      │
│  │  │  - Survives restart, used when relay and API   │        │      │
│  │  │    are both unreachable                        │        │      │
│  │  └────────────────────────────────────────────────┘        │      │
│  └────────────────────────────────────────────────────────────┘      │
│                                                                      │
│  if (featureFlags.isEnabled("new_checkout", userCtx)) {              │
│      showNewCheckout();                                              │
│  } else { showLegacyCheckout(); }                                    │
└──────────────────────────────────────────────────────────────────────┘
`;
