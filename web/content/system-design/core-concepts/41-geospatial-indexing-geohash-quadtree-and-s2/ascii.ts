export const diagram1 = `
  Geohash length 5 around San Francisco: home cell 9q8yy and its 8 neighbours

                 west            home             east
            ┌──────────────┬──────────────┬──────────────┐
  north     │    9q8zj     │    9q8zn     │    9q8zp     │  lat 37.793 to 37.837
            ├──────────────┼──────────────┼──────────────┤
  home row  │    9q8yv     │   [9q8yy]    │    9q8yz     │  lat 37.749 to 37.793
            ├──────────────┼──────────────┼──────────────┤
  south     │    9q8yt     │    9q8yw     │    9q8yx     │  lat 37.705 to 37.749
            └──────────────┴──────────────┴──────────────┘
  Each cell is about 3.9 km wide and 4.9 km tall at this latitude.

  Prefix means containment (sizes at the equator)     Boundary problem

  9        about 5,000 km                              9q8yy      |      9q8yz
  9q       1,250 km by 625 km                                P ●  |  ● X
  9q8      156 km by 156 km                              P and X are 40 m apart
  9q8y     39 km by 19.5 km                              but sit in different cells.
  9q8yy    4.9 km by 4.9 km
                                                       Searching 9q8yy alone misses X,
                                                       so read 9q8yy plus its 8 neighbours.`;

export const diagram2 = `
  Nearest neighbour recipe: radius 3 km near San Francisco, geohash length 5

  query point (lat, lng) and radius r = 3 km
        │
        ▼
  1. Encode the point at length 5            gives the home cell 9q8yy
        │
        ▼
  2. Add the 8 neighbours                    9 cell ids, one key lookup or range scan each
        │
        ▼
  3. Fetch candidates from the 9 cells       block is 11.6 km by 14.6 km, about 170 km2
        │                                    for example 1,000 candidates at even density
        ▼
  4. Exact haversine distance per candidate  keep d <= 3 km, circle is 28.3 km2
        │                                    28.3 / 170 = 17%, so about 170 survive
        ▼
  5. Sort by distance and cut off            return the top 20
        │
        ▼
  Fewer than 20 survived? Widen to the next ring of cells (or a coarser length) and repeat from step 3.

  Finer cells waste less: at length 6 the cover is 99 cells (9 by 11) of about 58 km2, so 48% survive,
  but that is 99 lookups instead of 9.`;

export const diagram3 = `
  Shard by cell, then split the hot cell

  location write or nearby query (lat, lng)
        │   encode at length 5, route on the length 4 prefix
        ▼
  ┌────────────────────────────────┐
  │ cell router (prefix to shard)  │   routing table cached in every gateway
  └───────┬───────────────┬────────┘
          │               │
          ▼               ▼
   prefix 9q8z       prefix 9q8y  (holds downtown cell 9q8yy)
   Shard B           Shard A   <-- hot: far more traffic than its neighbours
   steady            CPU and memory saturate
                           │
                           │  split the hot cell one level: 9q8yy has 32 children
                           ▼
          9q8yy0  9q8yy1  ...  9q8yyz     each child about 1.0 km by 0.6 km here
             │       │              │
             ▼       ▼              ▼
          Shard A1  Shard A2 ... Shard A4  (children spread by hash(child))
                           │
                           ▼
  The hot cell's load is now spread over 4 shards, and a query that covers the
  whole cell touches at most those 4.`;
