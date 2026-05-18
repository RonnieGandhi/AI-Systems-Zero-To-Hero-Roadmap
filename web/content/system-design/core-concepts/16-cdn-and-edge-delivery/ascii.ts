export const diagram1 = `                    [Origin Server]  (your datacenter)
                          │
                    [Shield / Mid-Tier Cache]  (regional aggregation)
                    ┌─────────┼─────────┐
               [Edge PoP 1]  [Edge PoP 2]  [Edge PoP 3]  ... (near users)
               ┌───┼───┐
          [User A] [User B] [User C]`;

export const diagram2 = `User request → Edge PoP
  ├─ Cache HIT (90%+ target) → Return immediately
  └─ Cache MISS
      └─ Shield Cache
          ├─ HIT → Return to Edge (cache it) → Return to User
          └─ MISS → Origin Server → Return to Shield → Return to Edge → Return to User`;

export const diagram3 = `User uploads new profile picture
  → Origin updates → Purge signal sent to CDN
  → Edge PoPs globally purge cache entry
  → Next request: cache miss → fetch from origin → cache

Time to global consistency: Purge propagation time (~1-5 seconds)`;

