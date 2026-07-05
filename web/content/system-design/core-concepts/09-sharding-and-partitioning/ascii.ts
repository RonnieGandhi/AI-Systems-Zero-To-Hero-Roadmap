export const diagram1 = `
                                 Database Sharding Strategies

      Range-Based Sharding                       Hash-Based Sharding
  ┌────────────────────────────┐             ┌────────────────────────────┐
  │ user_id 0 – 99,999    ────►│ Shard A     │ user_id 100 ──► hash(100)  │
  │ user_id 100k – 199k   ────►│ Shard B     │      % 3 = 1 ─────────────►│ Shard B
  └────────────────────────────┘             │ (use consistent hashing      │
                                             │  when N changes frequently)  │
                                             └────────────────────────────┘

      Directory Lookup Sharding                  Geo-Located Sharding
  ┌────────────────────────────┐             ┌────────────────────────────┐
  │ user_id 123 ──► Lookup Svc │             │ region=us-east ───────────►│ Shard US-1
  │   shard_map → Node 3       │             │ region=eu-west ───────────►│ Shard EU-1
  └────────────────────────────┘             └────────────────────────────┘

      Scatter-Gather (avoid in hot paths)
  Query without shard key ──► Coordinator ──► ALL shards ──► merge in app (slow)`;
