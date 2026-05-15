export const title = "Client-Server vs Peer-to-Peer Architecture";
export const summary = "| | |";
export const content = `# Client-Server vs Peer-to-Peer Architecture

| | |
|---|---|
| **Study time** | 15 min |
| **Interview weight** | Medium — appears in architecture justification and "why not P2P" questions |
| **Prerequisites** | Estimation (01) |
| **Taught in** | CDN, Chat, P2P File Transfer (BitTorrent), Video Conferencing, Live Streaming, Blob Storage |

## Why Interviewers Ask This

Interviewers want to see if you can select architecture based on workload, not dogma. The candidate who says "everything is client-server" misses cost, resilience, and throughput trade-offs. The candidate who says "P2P is always better for file transfer" misses security, audit, and consistency requirements. The correct answer is always: "It depends on the control, consistency, and cost profile of the workload."

## The Decision Framework

Ask these three questions in order:

**1. Do you need centralized control?** If you need strong consistency, auditing, access control, compliance — you need client-server (at minimum for the control plane, even if the data plane is P2P).

**2. Is bandwidth cost a major driver?** If you're serving large files (video, software updates, game assets) to millions of users, P2P can cut origin/CDN egress by 80%+. This is why BitTorrent, Skype (pre-Microsoft), and WebTorrent exist.

**3. Can you tolerate eventual behavior?** P2P systems are eventually convergent. You cannot guarantee ordering, freshness, or consistency across all peers simultaneously. If users can tolerate 2–5 seconds of staleness, P2P becomes viable.

## Comparison Table

| Dimension | Client-Server | Peer-to-Peer | Hybrid |
|---|---|---|---|
| **Control plane** | Centralized | Distributed | Centralized trackers + P2P data |
| **Consistency** | Strong (single source of truth) | Eventual (anti-entropy/gossip) | Tunable per operation |
| **Scalability cost** | Infrastructure-heavy (server farm) | Shared across peers (peer upload) | Server for control, peers for bulk |
| **Security & trust** | Easier governance, ACLs, audit | Harder — peers may be malicious | Server-verified chunks + P2P distribution |
| **NAT/firewall issues** | Minimal (outbound client connections) | Significant (needs STUN/TURN/relays) | Relay as fallback for unreachable peers |
| **Latency (first byte)** | Server RTT | Depends on peer distance + discovery | Server for bootstrap, peers for data |
| **Cost profile** | Linear with traffic | Sub-linear (peers absorb distribution) | Fixed control cost + peer bandwidth |
| **Failure mode** | Server outage = system down | Partition-tolerant, graceful degradation | Control plane down = no new joins |

## When to Use Each

### Use Client-Server When
- Strong consistency or ACID semantics required (payments, ledgers, inventory)
- Access control and compliance matter (GDPR, HIPAA, PCI)
- Business logic must be centrally enforced (pricing, fraud rules, auth)
- Debugging and audit trails are non-negotiable

### Use P2P When
- Large file distribution dominates (video, software updates, game patches)
- Bandwidth cost is a major concern at scale
- Best-effort availability is acceptable (not life-critical systems)
- Users are willing to contribute resources (tit-for-tat incentives)

### Use Hybrid (Centralized Control Plane + P2P Data Plane) When
- You need content moderation or access control but want to offload bandwidth
- Users need discovery (tracker) but data transfer is large and cacheable
- You can serve a server-verified hash list while peers distribute chunks

## Real-World Systems

| System | Architecture | Why |
|---|---|---|
| WhatsApp | Client-server (XMPP variant) | Message ordering, delivery guarantees, E2E encryption needs central relay |
| BitTorrent | P2P (tracker-assisted DHT) | File distribution cost, resilience to tracker failure |
| Zoom | Client-server (SFU-based) | Media server mixes/forwards streams; P2P-only fails for >2 participants |
| Spotify (initial) | P2P + server | Saved 85% bandwidth costs; moved to server-only as CDN costs dropped |
| Blockchain | P2P | Decentralized trust; no central authority required |
| CDN | Client-server (edge proxies) | Cache control, invalidation, geo-routing are centrally managed |
| Git | Hybrid (server for coordination, peer-to-peer file transfer via pack files on fetch) | Centralized source-of-truth repo, distributed clones |

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| Defaulting to client-server without analysis | Shows you can't evaluate trade-offs | Walk through the 3-question framework |
| Assuming P2P is always cheaper | NAT traversal needs relay servers (~10% of peers); relay costs can match CDN | Mention relay fallback costs |
| Ignoring incentive mechanisms | P2P dies without peers contributing | Mention tit-for-tat, reputation, or BitTorrent's rarest-first |
| Forgetting security | Malicious peers inject bad data | Mention hash verification (Merkle), chunk signing, tracker trust |
| No churn handling | Peers come and go constantly | Mention DHT redundancy, piece rarity, redundant connections |

## Where This Appears Across the 103 Problems

- **P2P File Transfer** (Problem 30 Batch 2): Core design — tracker, DHT, piece selection, incentive model
- **CDN** (Problem 18): Why CDN is client-server, not P2P (cache control, invalidation, security)
- **Video Conferencing** (Problem 17 Batch 2): Why SFU (server-based) beats mesh (P2P) for 25+ participants
- **Chat** (Problem 7): Why WhatsApp is client-server, not P2P (message ordering, offline queue)
- **Live Streaming** (Problem 10 Batch 2): Ingest is client-server; distribution might use P2P for cost
- **Blob Storage S3** (Problem 15 Batch 2): Pure client-server — strong consistency needed

## 5-Minute Revision Card

- Decision framework: control → cost → consistency → choose
- P2P bandwidth scales with peers; server bandwidth scales with users
- Hybrid = centralized control plane + decentralized data plane
- P2P needs: discovery (DHT/tracker), integrity (Merkle/hash), incentives (tit-for-tat)
- Always mention NAT traversal cost (~10% relay) when proposing P2P`;
