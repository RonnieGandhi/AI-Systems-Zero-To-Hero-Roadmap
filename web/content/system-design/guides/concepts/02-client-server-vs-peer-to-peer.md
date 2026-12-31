In client-server, a service you run answers every request. In peer-to-peer, participants also send data to each other. Most real systems mix the two, and the skill is deciding which part goes where.

> **The answer in 30 seconds.** Keep decisions on a server: balances, bookings, permissions, membership. Move bytes between peers only when the payload is large, many people want the same thing, you can verify every piece, and you can afford the fallback when a direct connection fails. For ordinary product APIs use client-server, and for mass downloads or video use a CDN before you think about peers.

## Why it matters

The label "decentralised" hides the real question: **which operations need one trusted answer, and which only move data?**

A software download can split cleanly. A service hands out the file list, the access rules and the hash of every piece. The pieces themselves can come from anyone, because a bad piece fails its hash check.

A payment cannot split. The command and the balance change both need the ledger to decide. Two peers cannot agree on their own that money moved.

So draw two paths. The **authority path** carries commands and truth. The **byte path** carries bulk data. They can have completely different shapes.

Two beliefs to drop early:

- **Central does not mean one machine.** A central service can be replicated, partitioned and run in several regions.
- **Peer-to-peer does not mean fault tolerant.** If the only peer holding a rare piece leaves, that piece is gone, however many other peers remain.

## How it works

### The four shapes

| Shape | Who holds the truth | What you pay for | Fits |
|---|---|---|---|
| Client-server | Your service | Server capacity and egress grow with use | Payments, inventory, accounts, moderation, most APIs |
| Tracker-assisted peers | Central metadata, peers hold content | Discovery, integrity checks, peers leaving, peer upload | Large files many people want |
| Full mesh | Everyone talks to everyone | Each client's upload grows with group size | Very small live calls |
| Server-relayed media | Central signalling, a relay forwards streams | Relay bandwidth and fan-out | Group calls |

```board
title: Central control, shared byte path
group blue Control: api tracker
group grey Bytes: seed peera peerb

api [0,0] white: API | auth and file manifest | piece hashes
tracker [1.5,0] blue: Tracker or DHT | who has which pieces
seed [0,2] yellow: CDN seed | always has every piece
peera [1.5,2] green: Your peer | checks each hash
peerb [3,2] white: Other peers | download and upload

peera -> api: manifest
peera -> tracker: find peers
seed ..> peera: pieces
peera -> peerb: pieces
peerb -> peera
```

### A file swarm

The [P2P file transfer](/system-design/problems/92-p2p-file-transfer-bittorrent) design, in the style of BitTorrent, shows the whole mechanism.

Cut a 4 GiB file into 2 MiB pieces. That gives 2,048 pieces, each with a known hash. A peer advertises a piece only after it has checked the hash. A bad piece is thrown away and fetched elsewhere. Inside a piece, the downloader asks for small 16 KiB blocks and keeps several requests in flight, so the link does not sit idle. The trade is that one bad block spoils the whole 2 MiB piece.

Four rules keep a swarm healthy:

1. **Discover.** A tracker returns a sample of peers. A distributed hash table (DHT) and peer exchange keep discovery working when the tracker is down.
2. **Use many sources.** Ask different peers for different blocks, so one slow uplink does not set your speed.
3. **Fetch the rarest piece first.** It gets copied before its few holders leave. Downloading strictly in order can leave the swarm with the first half of a file everywhere and the end nowhere.
4. **Reward upload.** Give upload slots to peers who give back, often called tit-for-tat, and keep one random slot so newcomers can get started. Without this, free riders drain the swarm.

The tracker is cheaper than people expect. 10,000 peers reporting every 30 minutes is about **5.6 requests a second**. You add a DHT for availability and sudden crowds across many files, not to save that load.

The saving is in bytes. Sending 4 GiB to 10,000 people is about 39 TiB from your origin. If peers supply 80% of it, you serve about 8 TiB.

### Finding peers without a server

A DHT such as Kademlia gives every node and every file an identifier in the same space, and measures distance with XOR:

```
distance(x, y) = x XOR y
```

To find who has a file, ask a few nodes you already know that are closest to its identifier. Each answers with peers, or with nodes closer still. You repeat, and reach the target in about `O(log N)` steps without flooding the network. Entries expire and must be refreshed, so there is never an exact list of who is online.

This is not the same job as [consistent hashing](/system-design/core-concepts/05-consistent-hashing). A cache ring decides who **owns** a key. A DHT lookup **searches** towards an identifier and tolerates partial, out-of-date answers.

### Live media is a different problem

A file piece can arrive late. A video frame cannot, and every participant produces a continuous stream. In a full mesh each sender uploads a separate copy to everyone else:

```
upload = (N - 1) x bitrate
5 people at 1.5 Mbps = 4 x 1.5 = 6 Mbps upload each
```

Many home connections cannot hold that, and encoding the copies costs CPU too. Sending several quality levels (simulcast) pushes upload higher again.

A [video call](/system-design/problems/83-video-conferencing-zoom) therefore uses a **selective forwarding unit (SFU)**. Each client uploads once. The SFU forwards packets without decoding them, and picks a quality level for each receiver. A mixing server (MCU) goes further and composes one picture for everyone, which saves the receiver's bandwidth but costs server CPU and adds delay.

An SFU is a central relay, and that is fine. Use a direct connection for a two-person call when it works. Move to the SFU for larger groups, recording or poor networks, and size its network and encryption capacity explicitly.

### NAT: why direct connections fail

Most devices sit behind a router that will not accept unexpected inbound traffic. WebRTC uses a method called ICE, which tries several addresses until one pair works:

| Candidate | How it is found | Cost to you |
|---|---|---|
| Local address | The device itself | None |
| Public address | A STUN server reports what it sees | Tiny |
| Relay address | A TURN server forwards every packet | Full bandwidth |

Some NAT types and firewalls that block UDP defeat direct paths. TURN fixes it by relaying everything, which brings the server bandwidth bill back. Provision it as real capacity. TURN over TCP or TLS gets through stricter networks, but lost packets then delay everything behind them.

A native BitTorrent client has another choice: give up on that peer and use a different one, or open a port through the router, or try UDP hole punching. It does not normally relay file pieces through TURN. A browser version built on WebRTC does need STUN and TURN.

Even with direct media you still need **signalling**, a server that handles login, membership and the exchange of connection details. If signalling fails mid-call, audio can carry on while joins and mute controls stop working.

## Choosing and trade-offs

Start with client-server. Add a peer path only after you have measured origin egress, how much peers will really upload, how often you fall back to a relay, and the security work.

| Question | If the answer is no |
|---|---|
| Is the payload large and wanted by many at once? | Stay client-server |
| Can recipients upload (not a metered phone)? | Use a CDN |
| Can each piece be verified against a trusted hash? | Do not accept data from peers |
| Can you tolerate peers leaving mid-transfer? | Use a server or CDN as supply |
| Can you afford the relay fallback? | Do not depend on direct paths |

For most distribution, a [CDN](/system-design/core-concepts/16-cdn-and-edge-delivery) gets you most of the bandwidth benefit with none of the swarm complexity. For passive viewers who can accept a few seconds of delay, short video segments over HTTP through a CDN are far simpler than a live media session per viewer.

The design you usually end with is mixed: a central service for login and manifests, a CDN or web seed as guaranteed supply, peer exchange as a cost optimisation, and a durable service for account state. Commands, balances, bookings and moderation stay central and scale through ordinary [replication](/system-design/core-concepts/08-replication-failover-and-leader-election). Peer copies do not remove the need to settle conflicting writes.

## Failure modes

A server response can rely on your own authorisation and validation. Data from a peer can rely on nothing.

| What goes wrong | Why | What you do |
|---|---|---|
| Poisoned pieces | A peer sends garbage | Verify every piece before using or sharing it. A failed piece built from several peers does not say which one lied, so refetch from one source to find out |
| Weak hashes | Old BitTorrent (v1) uses SHA-1, where collisions are now practical | Use SHA-256. Version 2 uses [Merkle trees](/system-design/core-concepts/27-merkle-tree), which verify individual blocks |
| Fake or Sybil nodes | One attacker poses as many peers | Mix tracker, DHT and peer exchange, and limit peers per address range |
| Missing piece | Its holders left | Keep at least one reliable seed |
| Address exposure | Direct peers see your IP | A relay hides it, and the relay operator sees the connection data instead |
| Unauthorised download | A content hash is not a permission | Expiring credentials, membership checks and revocation on the server |
| Resource exhaustion | A hostile swarm floods you | Cap connections, queued blocks, metadata size and announcements |

Piece hashes only protect you if the list of hashes came from somewhere you trust, such as an authenticated manifest.

Also think about deletion. Any peer may keep a copy forever, so do not use peer distribution for data you promise to erase or audit centrally.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "P2P scales for free" | "Upload moves to users. I still pay for discovery, seeding and relay fallback" |
| "P2P has no single point of failure" | "A rare piece can have one holder, so I keep a reliable seed" |
| "WebRTC connects users directly" | "Usually, and when NAT blocks it TURN relays and I pay for the bandwidth" |
| "Use mesh for the group call" | "Upload grows with each person, so beyond a few I use an SFU" |
| "Peers sync the account balance" | "Anything that needs one winner stays on an authoritative server" |

## 60-second recall

- **Split** the authority path from the byte path.
- **Swarm:** hashed pieces, many sources, rarest first, reward upload, keep a seed.
- **DHT:** XOR distance, logarithmic lookup, entries expire.
- **Calls:** mesh upload is `(N-1) x bitrate`, so groups use an SFU.
- **NAT:** STUN finds your address, TURN relays when direct fails.
- **Trust:** verify every piece, and a hash is not authorisation.
- **Default:** client-server, then a CDN, then peers only if the numbers demand it.

:::depth Senior | Why rarest-first beats in-order | A swarm can die with 99% of a file in thousands of copies.
Picture 1,000 peers downloading pieces in order from one original seed. Everyone holds the early pieces, so peers have nothing useful to trade with each other and all crowd the seed for the next one. If the seed leaves when the furthest peer is at 90%, the last 10% no longer exists anywhere.

Rarest-first turns this around. Each peer looks at what its neighbours advertise and asks for the piece with the fewest holders. Different peers soon hold different pieces, so they can trade, and the seed's upload is spent on pieces nobody else has. A full copy of the file gets spread across the swarm early, after which the seed can leave safely.

Two exceptions are worth naming. A brand new peer has nothing to trade, so it picks a random or common piece to get one quickly. Near the end, a peer may ask several neighbours for the same last blocks so that one slow connection does not stall completion.

Streaming playback wants in-order delivery, which fights swarm health. The usual compromise is a sliding window near the playback position in order, with rarest-first beyond it and a server seed for anything about to be late.
:::

:::depth Senior | Mesh, SFU or MCU, in numbers | The choice is about where the upload and the CPU land.
Take a six-person call where one good stream is 1.5 Mbps.

| Design | Each client uploads | Each client downloads | Server does |
|---|---|---|---|
| Mesh | 5 x 1.5 = 7.5 Mbps | 7.5 Mbps | Nothing but signalling |
| SFU | 1.5 Mbps (more with simulcast) | Up to 7.5 Mbps | Receives 9 Mbps, sends up to 45 Mbps |
| MCU | 1.5 Mbps | 1.5 Mbps | Decodes 6, composes, encodes |

The SFU's outbound total is `6 x 5 x 1.5`, and it grows with the square of the group. Large meetings survive because the SFU sends full quality only for the active speaker, small thumbnails for a few others and nothing for people off screen. That is why clients publish several layers.

The MCU is kindest to weak devices and old meeting-room hardware. It is the most expensive to run and adds a decode and encode step of delay.

The answer that lands: "SFU by default, direct for two people, and MCU-style composition only for recording or for clients that can take one stream." End-to-end encryption also pushes you towards forwarding, since a server that composes video has to see it.
:::

:::depth Staff | Keeping control when bytes leave your servers | Revocation is only as strong as the path you still own.
A team distributing a private 20 GB build to 5,000 machines is a good peer candidate: same file, same time, reliable devices on fast internal links. The design question is control.

Give each release a signed manifest with piece hashes. Require a short-lived token to join the swarm, and have peers check each other's tokens before serving, so knowing the content hash is not enough. Encrypt the content with a release key handed out by your service, which lets you stop new machines from reading a withdrawn release even though ciphertext copies remain.

Be honest about the limit. A machine that already decrypted the file keeps it. Revocation stops future access, not past possession. If the requirement is "we can prove this was erased everywhere", peer distribution cannot meet it and you should say so.

Also plan the operational fallback. A kill switch in the manifest service, a server or CDN path that works with peers disabled, and metrics for the share of bytes from peers. If that share is 15% instead of the 80% you assumed, the complexity is not paying for itself.
:::
