A normal download gets slower as more people want the file. A swarm can hold its speed, because every downloader also uploads. The interview question is how strangers with flaky connections find each other, share the work and never trust a bad byte.

> **The answer in 30 seconds.** Split the file into hashed pieces. Find peers through a tracker, with a distributed hash table as backup. Download small blocks from many peers at once, take the rarest pieces first, verify each piece before sharing it, and upload mostly to peers who upload to you.

## Functional requirements

1. Publish a file so that others can download it from a link or a small metadata file.
2. Find other peers that have the same file.
3. Download from many peers in parallel and verify what arrives.
4. Upload verified pieces while still downloading.
5. Pause, restart and resume without downloading again.

**Out of scope:** searching for content, moderation, anonymity and live streaming.

**Ask before designing:** must discovery work with no server at all, are peers trusted, and are they behind home routers? A swarm inside one company data centre needs far less machinery than a public one.

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Integrity | No corrupt piece is kept or passed on | A hash for every piece, known in advance |
| Scale | 10,000 peers per file without growing the publisher's bandwidth | Downloaders must upload |
| No single point of failure | New peers can still join when the tracker is down | A second way to discover peers |
| Fast start | 95% of peers hold a verified piece within 30 seconds | New peers need a free first helping |
| Completion | At least 1.5 copies of the file spread across connected peers | Spread rare pieces first |
| Fairness | A peer that never uploads gets little | Upload slots are earned |

## Capacity estimates

Take a 4 GiB file, 2 MiB pieces and a swarm of 2,000 seeders (have the whole file) and 8,000 downloaders, each uploading at 1 Mbps.

| Estimate | Working | So what |
|---|---|---|
| Metadata | 4 GiB ÷ 2 MiB = 2,048 pieces × 20-byte hash = 40 KB | Small enough to fetch from any peer |
| Swarm speed | 10,000 × 1 Mbps = 10 Gbps ÷ 8,000 = 1.25 Mbps each | About 7.6 hours per download |
| One server instead | 8,000 × 4 GiB = 34 TB, about 76 hours at 1 Gbps | The publisher cannot do this alone |
| Tracker load | 10,000 peers ÷ 1,800 s = about 6 requests a second | Replicate it for availability, not load |

Say this aloud: **peers do not create bandwidth, they contribute it**, so average download speed is total upload divided by the number of downloaders. Home upload is the limit, and 7.6 hours is the ideal case.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Torrent info | File names, sizes, piece length, every piece hash | Info hash, which is the hash of this record |
| Piece | 2 MiB, the unit of verification | Piece index |
| Block | 16 KiB, the unit of request | Piece index and offset |
| Local progress | Bitmap of verified pieces, requests in flight | Info hash, on your disk |
| Swarm entry | A peer's address, expiring unless renewed | Info hash, in the tracker or DHT |
| Connection | Their piece bitmap, choke state, transfer rate | Peer address |

The truth about content is the piece hashes. Peer lists are only hints.

```
On your disk (survives restarts)
  info_hash, save path, verified[2048 bits]

In memory
  availability[piece]        how many connected peers have it
  partial[piece]             blocks received, and from whom
  inflight[(piece,offset)]   peer and time requested

Tracker (memory only, rebuilt by announces)
  info_hash -> { peer -> (ip, port, left, last_seen) }
```

## API design

```
Tracker (HTTP)
  GET /announce?info_hash&peer_id&port&uploaded&downloaded&left
      -> { interval: 1800, peers: [ip:port, ...] }

Peer to peer (one long connection)
  handshake(info_hash, peer_id)
  bitfield | have(piece)
  interested | not_interested | choke | unchoke
  request(piece, offset, 16 KiB)  ->  piece(piece, offset, bytes)
  cancel(piece, offset)

DHT (UDP)
  get_peers(info_hash)                  -> peers or closer nodes, plus a token
  announce_peer(info_hash, port, token)
```

A request that times out, or is dropped by a `choke`, goes back into your queue for another peer. A duplicate block is harmless, because it has a fixed position in the file.

## High-level design

### Who knows who has the file?

This choice shapes the system, because it is the only part that could be a central server.

| | Tracker | Distributed hash table (DHT) |
|---|---|---|
| Finding peers | One fast request | Several hops across other peers |
| Failure | Down means no new peers from it | No single machine to lose |
| Control | You can authenticate and measure | Open to anyone, including attackers |
| Choose it for | Private swarms, fast joins | Public swarms that must outlive their publisher |

**My advice:** use both. The tracker gives a quick start, and the DHT plus peer exchange (peers telling each other about peers) keeps the swarm alive without it. For a private corporate swarm, keep only the tracker. In every case, file bytes never pass through either.

> The trade itself is covered in [Client-Server vs P2P](/system-design/core-concepts/02-client-server-vs-peer-to-peer).

### Draw this

```board
group green Finding peers: tracker dht
group blue Good bytes: sched verify disk

tracker [1,0] white: Tracker | info_hash to peer list | entries expire
dht [2,0] white: DHT + peer exchange | works without a tracker
meta [0,1] white: Torrent or magnet | info hash | piece hashes
client [1,1] green: Your client | one link per peer | 3 upload slots + 1 random
peers [2,1] white: Other peers | advertise their pieces | trade 16 KiB blocks
origin [3,1] white: Origin seed | holds every piece
sched [1,2] blue: Scheduler | rarest piece first | endgame at the tail
verify [2,2] blue: Verifier | collects a 2 MiB piece | hash must match
disk [3,2] yellow: File + bitmap | verified pieces only | resume from here

meta -> client
client -> tracker: announce
client -> dht: look up
client -> peers
origin -> peers
client -> sched
peers -> verify: blocks
verify -> disk
```

1. **One server, one client:** state why it fails at 8,000 downloaders.
2. **Split and hash:** pieces can now come from anyone and still be checked.
3. **Find peers:** tracker first, DHT as backup.
4. **Choose well:** rarest piece first, and upload slots for those who give back.

### One download, end to end

1. The user opens a magnet link, which carries the info hash.
2. The client asks the tracker and the DHT for peers, and gets addresses.
3. It connects to a few dozen of them and fetches the torrent info from one. The info must hash to the value in the link.
4. Each peer sends a bitfield saying which pieces it has.
5. Someone unchokes the client. It requests blocks, at first from random pieces.
6. A piece completes, passes its hash check and is written to the file. The client sends `have` to everyone.
7. Now it has something to trade, and it switches to rarest first.
8. Near the end it asks several peers for the last blocks. It then stays on as a seeder.

## Deep dives

### Which piece do you ask for next?

**The obvious approach** downloads pieces in order. Every peer then holds the same early pieces and nobody needs them from each other, while late pieces exist only on seeders. When the seeders leave, the swarm can never finish.

**Instead**, change the rule with the stage:

| Stage | Rule | Why |
|---|---|---|
| First few pieces | Pick at random | You need something to trade, fast |
| Most of the file | Rarest first among your peers | Rare pieces get copied before their holders leave |
| The last blocks | Ask several peers, `cancel` the losers | One slow peer cannot stall the finish |

```
when a peer has room for another request:
    finish a piece already started, if this peer has it
    else among pieces this peer has and I lack:
        take the lowest availability[], break ties at random
```

Finishing started pieces first matters, because half a piece cannot be shared. The random tie break stops thousands of clients chasing the same piece.

Pieces are verified whole but requested as 16 KiB blocks, 128 to a piece. Keep several requests in flight on each connection. With a 200 ms round trip, one request at a time moves 16 KiB every 200 ms, about 0.66 Mbps, however fast the link is.

**The trap:** "rarest" is only an estimate from the peers you are connected to. And if the only copy of a piece leaves, no scheduling trick brings it back, which is why a publisher keeps an origin seed online.

### How do you know the bytes are right?

**The obvious approach** checks one hash for the whole file at the end. One bad block then costs you 4 GiB, and by then you may have passed it to hundreds of peers.

**Instead**, the metadata lists a hash per piece, and the info hash protects that list:

```diagram
blocks from many peers
          │
          ▼
  staging buffer (2 MiB)
          │ all 128 blocks present
          ▼
     hash matches?───no──►discard, fetch again, remember who sent it
          │ yes
          ▼
  write to file, set bit───►send "have" to peers
```

Unverified bytes may sit in a staging area, but they are never marked complete and never uploaded. Flush the data before you save the bit. After an unclean shutdown, rehash anything you are unsure of.

A bad piece built from blocks of several peers does not tell you who lied. Fetch it again from a single peer to find out, and ban repeat offenders.

The original protocol uses SHA-1. Its weakness is collisions, where an attacker crafts two files with one hash in advance. Forging data to match an existing hash is still far harder. Version 2 uses SHA-256 in a [Merkle tree](/system-design/core-concepts/27-merkle-tree) with 16 KiB leaves, so one block can be checked alone. Recommend it for anything new.

### How do you stop free riders?

**The obvious approach** uploads to everyone who asks. With 50 connections and 1 Mbps, each gets 20 kbps, and a peer that gives nothing gets the same share as one that gives a lot.

**Instead**, upload well to a few. A client **chokes** (refuses) most peers and unchokes some:

```
every 10 s:  unchoke the 3 interested peers that sent me the most
every 30 s:  move the extra slot to a random choked peer
```

The random slot is the **optimistic unchoke**. It lets a newcomer with nothing to offer get its first piece, and it discovers faster partners than the ones you have. A free rider still gets something from it, just not much.

This is a heuristic, not a guarantee. A client that gives each partner just enough to stay in the top three can game it.

**Follow-up:** a seeder downloads nothing, so it cannot rank by what it receives. It ranks by how fast each peer accepts data, or rotates through them so one fast peer cannot take everything.

### How do you find peers without a tracker?

**The obvious approach** asks every node you know, which asks everyone it knows. That floods the network with each search.

**Instead**, use a DHT (Kademlia). Every node gets a 160-bit ID, the same size as an info hash, and the distance between two IDs is their XOR. The 8 or so nodes closest to an info hash remember who has that file.

Each node keeps a routing table of buckets, detailed about near IDs and sparse about far ones. A lookup goes like this:

1. Send `get_peers` to the 3 closest nodes you know.
2. Each replies with peers, or with nodes closer to the target.
3. Ask the closer ones, and repeat until nobody closer appears. The number of rounds grows with log₂ of the network size, roughly 23 for 10 million nodes and usually fewer.
4. Send `announce_peer` to the closest nodes, with the token they gave you, so others can find you.

Entries expire, so peers announce again periodically. It is slower than a tracker and needs one known node to start from.

A **magnet link** carries only the info hash. The client fetches the torrent info from the peers it finds and checks that it hashes to the value in the link, so no peer can swap the content.

> Peer exchange is a form of [Gossip Protocol](/system-design/core-concepts/28-gossip-protocol).

### How do two peers behind home routers connect?

**The obvious approach** takes an address from the tracker and opens a connection. A home router using NAT (many devices sharing one public address) drops inbound traffic it did not ask for, so most such attempts die.

**Instead**, try the cheap options in order:

1. **Ask the router** to forward a port, using UPnP or NAT-PMP. A peer with an open port can accept anyone.
2. **Connect outward.** If either side is reachable, the hidden one dials it, and the connection then carries data both ways.
3. **Punch a hole.** A third peer connected to both tells them to send to each other over UDP at the same moment. Each router sees an outgoing packet first and lets the reply in.
4. **Give up on that pair.** With some router types punching fails. In a large swarm, pick another peer.

Data over UDP needs its own reliability and congestion control. BitTorrent's version, uTP, slows down when it sees delay building, so a download does not ruin the household's video call.

**What fails next:** two hidden peers can never be each other's source, so a swarm with few reachable peers leans on them heavily. Relaying through a paid server (TURN) defeats the cost saving, so native clients avoid it. A browser version (WebTorrent) uses WebRTC, which brings STUN for address discovery and optional TURN.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Tracker down | Slower joins | DHT and peer exchange. Trackers hold only expiring entries, so a restart refills within an interval |
| Peer vanishes mid-piece | A short stall | Its requests time out and go to another peer |
| Last seeder leaves | Everyone stops at the same percentage | Origin seed or an HTTP web seed supplies missing pieces |
| Corrupt data | One piece fetched twice | Discard, attribute, ban |
| Router blocks inbound | Fewer peers | Open a port or punch through, else use others |
| Client crashes | Restart | Load the bitmap, recheck doubtful pieces |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Peer-to-peer delivery | Supply grows with demand | Speed depends on strangers' uplinks |
| Tracker plus DHT | Fast joins that survive tracker loss | Two discovery systems to run |
| Larger pieces | Less metadata and chatter | Slower first upload, more waste on a bad piece |
| Rarest first | A swarm that survives departures | No in-order playback |
| Endgame duplicates | A short tail | A little wasted bandwidth |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "The tracker sends the file" | The tracker only returns addresses, bytes move between peers |
| "P2P is always faster" | It saves the publisher bandwidth, but is capped by total upload |
| "Verify the whole file at the end" | Verify each piece before anyone else receives it |
| "Download pieces in order" | Rarest first, or the swarm loses pieces when seeders leave |
| "Everyone can connect to everyone" | Home routers block inbound connections, so plan for NAT |

**How deep to go:** with one to two years of experience, pieces, hashes, parallel download and peer discovery make a solid answer. Senior candidates are expected to raise rarest first, choking and NAT without prompting.

## 60-second recall

- **Shape:** 2 MiB pieces, 16 KiB block requests, one hash per piece.
- **Find:** tracker for speed, DHT and peer exchange for survival.
- **Schedule:** random first, then rarest, then endgame.
- **Fairness:** three earned upload slots and one random.
- **Safety:** verify before you advertise.
- **Numbers:** 1.25 Mbps per downloader, about 7.6 hours.
- **Line to remember:** peers contribute bandwidth, they do not create it.

:::depth Senior | What version 2 changes | Smaller proofs, and damage you can pin down.
Version 1 lists one SHA-1 hash per piece, so you learn that 2 MiB is wrong but not which of its 128 blocks. You discard them all, and blame is shared between every peer who sent one.

Version 2 builds a SHA-256 tree per file with a leaf for each 16 KiB block. The metadata holds the root, and a client asks peers for the hashes along the path. Each hash pair combines into its parent, so a lie anywhere changes the root.

```
root = h(h(b0, b1), h(b2, b3))
to check b2, ask for: b3's hash and h(b0, b1)
```

A bad block is now rejected on arrival and attributed to the peer that sent it. One file also has the same root in any torrent, which helps swarms find shared content. The cost is a second format to support while old clients remain.

For the 4 GiB file there are 262,144 leaves, and proving one needs about 18 hashes of 32 bytes. Those are fetched once per neighbourhood and reused, so the overhead stays far below the data it protects.
:::

:::depth Senior | Why not 64 MiB pieces? | Piece size is a three-way trade.
A peer can upload a piece only after verifying all of it. Large pieces therefore delay the moment a newcomer becomes useful, and one bad block throws away far more data. At 1.25 Mbps, a 64 MiB piece takes about 7 minutes to finish. A 2 MiB piece takes about 13 seconds.

Tiny pieces swell the hash list and the bitmaps, and every finished piece triggers a `have` message to every connection. At 256 KiB, the 4 GiB file has 16,384 pieces and about 320 KB of hashes.

For this file, 2 MiB gives 2,048 pieces and a 40 KB list. Scale the piece size with the file so the count stays in the low thousands. The 16 KiB request block stays the same.

Very large pieces also raise memory use, since each partly downloaded piece is buffered until it can be checked. Ten pieces in progress at 64 MiB is 640 MiB. So treat piece size as fixed at publish time and choose it with the slowest expected peer in mind, since changing it creates a new info hash and a new swarm.
:::

:::depth Senior | The first hour of a new file | One seeder and 8,000 hungry peers.
At the start every piece exists in exactly one place, and the seeder's uplink limits the swarm. A 100 Mbps origin needs about 6 minutes to send one full copy, and only if it never sends the same piece twice.

**Super-seeding** makes the seeder reveal one piece at a time to each peer, and offer another only after it sees the first one reach someone else. A full copy enters the swarm with far fewer uploaded bytes.

For a long-tail file with no seeders left, a **web seed** (an ordinary HTTP server holding the file) fills the gaps with range requests. Those bytes pass the same piece hashes, so the server needs no special trust. That hybrid is often the right product answer.

After that first copy, supply grows quickly, because every downloader with a verified piece is another source. The early minutes are what you protect. Watch the number of distributed copies, and keep the origin seeding until it stays comfortably above 1.
:::

:::depth Staff | An open network has hostile members | Discovery can be poisoned even when content cannot.
Hashes stop fake content, not disruption.

- **Sybil attack:** one actor creates many node IDs close to an info hash and returns useless peers. Limit nodes per IP, tie node IDs to addresses, prefer long-lived entries and keep a second discovery source.
- **Fake announces:** a DHT token proves the announcer can receive at its own address. It says nothing about whether it holds the file.
- **Lying bitfields:** a peer claiming rare pieces and never sending them skews rarest first. Time out requests and drop it.
- **Reflection:** never let unauthenticated UDP trigger a much larger reply to a forged address.

Measure the defence. Track the share of dialled addresses that complete a handshake and send valid data, per discovery source. When one source turns mostly useless, weight it down. Cap how many connections come from one address range as well.
:::

:::depth Staff | When to use a CDN instead | The honest answer is often a hybrid.
A [CDN](/system-design/core-concepts/16-cdn-and-edge-delivery) gives predictable speed, works behind any router and keeps you in control. It bills for every byte.

Peer assistance pays off when files are large, many people want them at the same time and clients are software you ship, such as game patches or image rollouts across a fleet. Inside a data centre upload bandwidth is plentiful and NAT is absent. There, add rack awareness so peers trade within a rack before crossing the network core.

It pays off badly on mobile, where upload costs battery and data allowance, and for small or unpopular files, where there is no crowd to help.

A common hybrid ships a web seed backed by the CDN and lets peers serve what they can. You pay for the cold start and the long tail, and the crowd pays for the peak. Measure the share of bytes that peers actually supplied before counting any saving.
:::
