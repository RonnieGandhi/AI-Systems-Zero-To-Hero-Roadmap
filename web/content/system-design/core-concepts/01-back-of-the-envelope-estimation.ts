export const title = "Back-of-the-Envelope Estimation";
export const summary = "| | |";
export const content = `# Back-of-the-Envelope Estimation

| | |
|---|---|
| **Study time** | 20 min |
| **Interview weight** | Critical first 5 min of every design round |
| **Prerequisites** | None — this is your starting point |
| **Taught in** | URL Shortener, KV Store, Rate Limiter, News Feed, Chat, Uber, YouTube, CDN, Blob Storage, Dropbox, every capacity-heavy problem |

## Why Interviewers Ask This

Interviewers do NOT need exact numbers. They need proof you can connect product scale to system constraints without pausing. A candidate who says "let me estimate" and produces defensible numbers in 2 minutes signals engineering maturity. A candidate who skips estimation signals they might draw a whiteboard sketch with no grounding in reality.

## The 2-Minute Estimation Drill

### Step 1 — State assumptions (15 sec)

Pick a DAU, request volume, read:write ratio, and object size. Anchor in reality:
- URL Shortener: 100M DAU, 100:1 read:write, URL ~100 bytes
- Chat: 500M DAU, 50 msgs/user/day, 1:1 read:write, msg ~100 bytes
- YouTube: 200M DAU, 5 views/user/day, video average 50 MB

### Step 2 — Compute QPS (30 sec)

\`\`\`
Avg QPS = (DAU × requests per user per day) / 86,400
Peak QPS = Avg QPS × peak multiplier (3× to 10× depending on the system)
\`\`\`

- URL Shortener writes: \`100M users × 1 write/day / 86,400\` ≈ 1,157 write QPS. Peak ≈ 3,500.
- URL Shortener reads: \`1,157 × 100\` ≈ 115K avg QPS. Peak ≈ 350K–1M.
- A read-heavy system at 1M peak QPS immediately justifies CDN + cache. You don't need to be told this — the numbers tell you.

### Step 3 — Estimate storage (30 sec)

\`\`\`
Daily storage = writes/day × bytes per write × replication factor
Yearly storage = daily storage × 365
\`\`\`

Always state your replication factor (typically 3× for durability).

### Step 4 — Estimate bandwidth (30 sec)

\`\`\`
Egress = read QPS × response size
Ingress = write QPS × payload size
\`\`\`

### Step 5 — Apply headroom (15 sec)

Add 30–50% safety margin. Explicitly say: "I'm adding 40% headroom for unexpected spikes and operational overhead."

## Numbers to Memorize (Approximate Anchors)

| Metric | Value | Why it matters |
|---|---|---|
| Seconds in a day | 86,400 | QPS conversion |
| Seconds in a month | ~2.6M | Monthly traffic estimates |
| 1 KB = 10³ bytes | 1,024 | Don't confuse bits and bytes |
| 1 MB = 10⁶ bytes | ≈ 1 million | Media sizing |
| 1 GB = 10⁹ bytes | ≈ 1 billion | Storage volumes |
| Compression ratio (text) | 3×–10× | Gzip/brotli savings |
| Replication factor (default) | 3 | Hadoop/Zookeeper/Kafka convention |
| Cache hit save | ~10× latency + DB offload | Justifies cache sizing |
| CDN hit save | RTT from 200 ms → 20 ms | Justifies edge expansion |

## Worked Example: Twitter Timeline (30 seconds)

Assumptions: 300M DAU, each user loads feed 30×/day, average 20 tweets, each tweet 2 KB.

\`\`\`
Read QPS = 300M × 30 / 86,400 ≈ 104K avg, peak ≈ 500K
Eg. bandwidth = 500K × 20 tweets × 2 KB ≈ 20 GB/s
\`\`\`

**What this tells you**: A 20 GB/s egress cannot possibly come from a single datacenter. You need CDN at edge. You need precomputed timelines (not fanout-on-read). The estimate DRIVES the architecture decision.

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| Mixing bits and bytes | 8× error instantly wrong | Always state your units, convert to bytes |
| Forgetting peak multiplier | Designing for average load guarantees failure | Always state avg AND peak |
| Ignoring replication | Storage estimate wrong by 3× | Explicitly multiply by replication factor |
| Using DAU without request volume | 1 DAU ≠ 1 request | Multiply by requests-per-user-per-day |
| No headroom | Production runs at 40–70% capacity | Say "I'm adding 40% headroom" |
| Estimating without stating assumptions | Numbers are unfalsifiable | Lead with "Assuming DAU = X, reads/user/day = Y..." |

## Where This Appears Across the 103 Problems

Every capacity-heavy problem needs estimation. Here are the ones where the estimate directly drives the architecture choice:

- **URL Shortener** (Problem 1): 100:1 read:write → justifies massive cache layer
- **CDN** (Problem 18): edge hit ratios, origin bandwidth, PoP count → all driven by traffic estimates
- **YouTube** (Problem 17): video ingest bandwidth → justifies chunked upload + transcoding pipeline
- **Dropbox** (Problem 19): delta sync bandwidth → justifies chunk-based diff instead of full-file transfer
- **Blob Storage S3** (Problem 15 Batch 2): object count and access frequency → justifies tiering decisions
- **Uber** (Problem 14): location updates/sec → drives geospatial index choice and partitioning

## 5-Minute Revision Card

- **86,400 seconds/day** — burn this into memory
- Always state: DAU → requests/user/day → avg QPS → peak QPS
- Always multiply storage by replication factor (3×)
- Always add 30–50% headroom and say you're doing it
- Estimate drives architecture: 1M peak read QPS → you owe the interviewer a CDN + cache plan
- The estimate is not the answer — the **architecture decision it forces** is the answer`;
