export const diagram1 = `
                                 Database Sharding Strategies
                                                                  
      Range-Based Sharding                       Hash-Based Sharding
  ┌────────────────────────────┐             ┌────────────────────────────┐
  │ User ID: 000k - 099k ─────►│ Shard A     │ User ID: 100 ─────────────►│ hash(100) % 3
  │ User ID: 100k - 199k ─────►│ Shard B     │              ─────────────►│  = Shard 1 (Node A)
  └────────────────────────────┘             └────────────────────────────┘
  
      Directory Lookup Sharding                  Geo-Located Sharding
  ┌────────────────────────────┐             ┌────────────────────────────┐
  │ User ID: 123 ─────────────►│ Lookup Map  │ Region = US-East ─────────►│ Shard US-1 (Virginia)
  │   - routes to Node 3       │  (Routing)  │ Region = EU-West ─────────►│ Shard EU-1 (Dublin)
  └────────────────────────────┘             └────────────────────────────┘`;

export const diagram2 = ``;
export const diagram3 = ``;
export const diagram4 = ``;
