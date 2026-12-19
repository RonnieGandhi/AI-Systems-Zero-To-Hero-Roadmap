export const diagram1 = `
                       ┌─────────────────┐
                       │  Origin Server  │  (Your Datacenter)
                       └────────┬────────┘
                                │
                       ┌────────┴────────┐
                       │  Origin Shield  │  (Regional mid-tier cache)
                       └─┬──────┬──────┬─┘
                         │      │      │
         ┌───────────────┘      │      └───────────────┐
         ▼                      ▼                      ▼
┌────────────────┐     ┌────────────────┐     ┌────────────────┐
│  Edge PoP A    │     │  Edge PoP B    │     │  Edge PoP C    │  (Anycast → nearest PoP)
└─┬────────────┬─┘     └──────┬─────────┘     └────────┬───────┘
  ▼            ▼              ▼                        ▼
[User 1]    [User 2]       [User 3]                 [User 4]`;

export const diagram2 = `
 User Request ──► Edge PoP (Cache-Key lookup)
                    │
                    ├─► [ HIT ] ─────────────────────────────► Return (lowest TTFB)
                    │
                    └─► [ MISS ] ──► Origin Shield
                                       │
                                       ├─► [ HIT ] ──► fill Edge ──► Return
                                       │
                                       └─► [ MISS ] ──► Origin Server
                                                           │
                                                           ▼
                                                    populate Shield → Edge → Return`;

export const diagram3 = `
 User uploads new avatar ──► Origin (persist + versioned URL)
                               │
                               ▼
                        Publish purge by cache-tag / URL
                               │
     ┌─────────────────────────┼─────────────────────────┐
     ▼                         ▼                         ▼
Edge PoP A                Edge PoP B                Edge PoP C
(evict stale key)         (evict stale key)         (evict stale key)
     │                         │                         │
     ▼                         ▼                         ▼
Next request: MISS        Next request: MISS        Next request: MISS
 → fetch fresh v2         → fetch fresh v2          → fetch fresh v2`;
