export const diagram1 = `
                       ┌─────────────────┐
                       │  Origin Server  │  (Your Datacenter)
                       └────────┬────────┘
                                │
                       ┌────────┴────────┐
                       │  Shield Cache   │  (Regional Mid-Tier Aggregation)
                       └─┬──────┬──────┬─┘
                         │      │      │
         ┌───────────────┘      │      └───────────────┐
         ▼                      ▼                      ▼
┌────────────────┐     ┌────────────────┐     ┌────────────────┐
│  Edge PoP A    │     │  Edge PoP B    │     │  Edge PoP C    │  (Near Users globally)
└─┬────────────┬─┘     └──────┬─────────┘     └────────┬───────┘
  ▼            ▼              ▼                        ▼
[User 1]    [User 2]       [User 3]                 [User 4]`;

export const diagram2 = `
 User Request ──► Edge PoP (Cache Check)
                    │
                    ├─► [ Cache HIT ] ───────────────────────► Return Content (Low Latency)
                    │
                    └─► [ Cache MISS ] ──► Regional Shield
                                             │
                                             ├─► [ HIT ] ────► Sync to Edge ──► Return
                                             │
                                             └─► [ MISS ] ───► Origin Server (DB Fetch)
                                                                 │
                                                                 ▼
                                                             Update Shield ──► Update Edge ──► Return`;

export const diagram3 = `
 User uploads new avatar ──► Origin Server (Saves to DB)
                               │
                               ▼
                        Publish Purge event
                               │
     ┌─────────────────────────┼─────────────────────────┐ (Fanout Purge Signal)
     ▼                         ▼                         ▼
Edge PoP A                Edge PoP B                Edge PoP C
(Purge key)               (Purge key)               (Purge key)
     │                         │                         │
     ▼                         ▼                         ▼
Next request: MISS        Next request: MISS        Next request: MISS
   [Rebuild]                 [Rebuild]                 [Rebuild]`;
