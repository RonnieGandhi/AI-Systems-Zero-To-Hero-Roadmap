export const diagram1 = `users_000000_099999 → Shard A
users_100000_199999 → Shard B
users_200000_299999 → Shard C`;

export const diagram2 = `hash(user_id) % N → Shard assignment`;

export const diagram3 = `Lookup Table:
  partition_A → Node 1
  partition_B → Node 2
  partition_C → Node 3`;

export const diagram4 = `region=US-East → Shard US-1
region=EU-West → Shard EU-1
region=AP-South → Shard AP-1`;

