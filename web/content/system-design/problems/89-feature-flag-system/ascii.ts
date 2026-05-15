export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                   MANAGEMENT PLANE                                     │
│                                                                        │
│  ┌─────────────────────────────────────────────────────────────┐       │
│  │  Admin Dashboard (React UI)                                  │       │
│  │  - Create/edit/delete flags                                  │       │
│  │  - Configure targeting rules + percentage rollout            │       │
│  │  - View flag status across environments                      │       │
│  │  - Audit log viewer (who changed what, when)                 │       │
│  │  - Kill switch button (one click → globally off)             │       │
│  └──────────────────────┬──────────────────────────────────────┘       │
│                         │                                              │
│  ┌──────────────────────▼──────────────────────────────────────┐       │
│  │  Flag Management API Service (Stateless, behind LB)          │       │
│  │  - CRUD for flags and targeting rules                       │       │
│  │  - Validate rules (no circular dependencies)                │       │
│  │  - Write to PostgreSQL (source of truth)                    │       │
│  │  - Invalidate Redis cache                                   │       │
│  │  - Publish change event to Kafka                            │       │
│  │  - Write audit log entry                                    │       │
│  └──────────────────────┬──────────────────────────────────────┘       │
│                         │                                              │
└─────────────────────────│──────────────────────────────────────────────┘
                          │
         ┌────────────────┼────────────────────┐
         │                │                    │
┌────────▼───────┐ ┌──────▼──────┐  ┌──────────▼───────────┐
│  PostgreSQL    │ │  Redis      │  │  Kafka               │
│  (Truth)       │ │  (Cache)    │  │  (Change Stream)     │
│                │ │             │  │                      │
│  - Flag defs   │ │  - Full flag│  │  Topic: flag-changes │
│  - Environments│ │    snapshot │  │  - Consumed by relay │
│  - Rules       │ │  - TTL: 5m  │  │    service           │
│  - Audit log   │ │             │  │                      │
└────────────────┘ └─────────────┘  └──────────┬───────────┘
                                               │
                          ┌────────────────────▼────────────────────────┐
                          │  FLAG RELAY SERVICE (Edge-deployed)          │
                          │                                              │
                          │  - SSE/WebSocket connections to all SDKs    │
                          │  - On flag change → push update instantly   │
                          │  - Full flag set on initial SDK connect     │
                          │  - Horizontally scaled (one per region)     │
                          │  - If SDK disconnects → SDK polls every 30s │
                          └────────────────────┬───────────────────────┘
                                               │
┌──────────────────────────────────────────────▼───────────────────────┐
│               APPLICATION SERVICES (SDK in-process)                   │
│                                                                       │
│  ┌─────────────────────────────────────────────────────────────┐      │
│  │  Feature Flag SDK (in-process library)                      │      │
│  │                                                              │      │
│  │  ┌───────────────────────────────────────────────┐           │      │
│  │  │  In-Memory Flag Store                          │           │      │
│  │  │  - ConcurrentHashMap of all flag definitions   │           │      │
│  │  │  - Updated atomically via pointer swap         │           │      │
│  │  │  - Evaluation: ZERO I/O, pure memory           │           │      │
│  │  └──────────────────────┬────────────────────────┘           │      │
│  │                         │                                    │      │
│  │  ┌──────────────────────▼────────────────────────┐           │      │
│  │  │  Evaluation Engine                             │           │      │
│  │  │                                                │           │      │
│  │  │  evaluate("new_checkout", userCtx):            │           │      │
│  │  │    1. Kill switch OFF? → return default        │           │      │
│  │  │    2. User in allowlist? → return variant      │           │      │
│  │  │    3. Attribute rules match?                   │           │      │
│  │  │       country=US AND plan=premium → true       │           │      │
│  │  │    4. Percentage rollout:                      │           │      │
│  │  │       hash(flag_key + user_id) % 100           │           │      │
│  │  │       < rollout_pct? → true                    │           │      │
│  │  │    5. Return fallthrough variant                │           │      │
│  │  └────────────────────────────────────────────────┘           │      │
│  │                                                              │      │
│  │  ┌────────────────────────────────────────────────┐           │      │
│  │  │  Persistent Disk Cache                          │           │      │
│  │  │  - Survives restart; fallback when relay down  │           │      │
│  │  └────────────────────────────────────────────────┘           │      │
│  └──────────────────────────────────────────────────────────────┘      │
│                                                                       │
│  if (featureFlags.isEnabled("new_checkout", userCtx)) {               │
│      showNewCheckout();                                                │
│  } else { showLegacyCheckout(); }                                     │
└───────────────────────────────────────────────────────────────────────┘
`;
