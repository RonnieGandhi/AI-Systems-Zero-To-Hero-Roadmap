Two servers each hold a billion records that should match. A Merkle tree lets them find the few that differ by exchanging a handful of hashes instead of the data.

> **The answer in 30 seconds.** Hash each block or key range to make a leaf. Hash pairs of children to make parents, up to a single root. Equal roots mean the two copies match. Unequal roots send you down only the branches that differ. The same structure lets a server prove that one block belongs to a trusted root with about `log₂N` hashes.

## Why it matters

Replicas drift. A node misses writes while it is down, a disk corrupts a block, a hint expires before it is delivered. You have to find the differences and fix them.

The blunt way is to send everything, or at least a list of every key and version. For a billion keys at about 50 bytes each, that list alone is 50 GB per comparison.

One hash of the whole dataset is tiny, but it only says "something differs", not where. A Merkle tree gives you both: a small summary, and a way to narrow down.

The same idea appears in many places. Git names trees of files by their hashes. File sharing verifies downloaded pieces. Certificate transparency logs use it to prove an entry was recorded.

## How it works

### Building the tree

```board
title: Replica B disagrees about block C
root [1.5,0] red: Root | H(H_AB, H_CD) | differs
ab [0.5,1] green: H_AB | matches, skip it
cd [2.5,1] red: H_CD | differs, descend
a [0,2] white: Leaf H_A | block A
b [1,2] white: Leaf H_B | block B
c [2,2] red: Leaf H_C | block C differs
d [3,2] white: Leaf H_D | block D

root -> ab
root -> cd
ab -> a
ab -> b
cd -> c
cd -> d
```

Each leaf is the hash of some data. Each parent is the hash of its children's hashes. Change one byte in block C and `H_C`, `H_CD` and the root all change, while `H_AB` stays the same.

For a database replica, a leaf usually covers a range of keys, hashed in order:

```python
def leaf_hash(records):                 # records sorted by key
    h = sha256(b"\x00")                 # 0x00 marks a leaf
    for r in records:
        for field in (r.key, r.version, r.value):
            h.update(len(field).to_bytes(4, "big") + field)
    return h.digest()

def node_hash(left, right):
    return sha256(b"\x01" + left + right).digest()   # 0x01 marks a parent
```

Two details matter here. The **length prefix** stops `("ab", "c")` and `("a", "bc")` from hashing the same. The **different prefix bytes** stop someone passing off a parent node as a leaf.

Both sides must agree on everything: encoding, sort order, range boundaries, hash function and which point in time they are hashing. If any differ, every hash differs and the comparison is useless.

### Repairing two replicas

1. **Fix a comparable view.** Pick a key or token range and a snapshot or epoch on each side. New writes go into newer state.
2. **Build or load both trees.** This reads all the local data in the range, even if nothing is wrong.
3. **Compare roots, then children.** Stop wherever hashes match. Send sibling hashes in batches so you do not pay a round trip per node.
4. **Exchange the differing bottom ranges.** Compare records and versions, and apply the database's conflict rule. Do not blindly copy the larger or "older" side.
5. **Verify on the next round.** A root from the old snapshot says nothing about writes that arrived during the repair.

A worked example. A range holds 1 million records of 1 KB, about 1 GB. You build 32,768 leaf ranges, which is 15 levels and about 30 records per leaf. One record differs. The replicas exchange about 30 hashes, roughly 1 KB, then about 30 KB of records. Sending the range would have cost 1 GB.

With `d` scattered differences you follow about `d` paths, so comparison costs roughly `O(d log N)` hashes, less where paths overlap. Be precise about what is logarithmic. Building the trees is still `O(N)` disk reads and hashing, and the changed records still have to move.

A matching root shows the two copies are equal. It does not show they are fresh or that the right write won. That comes from [replication](/system-design/core-concepts/08-replication-failover-and-leader-election) versions and conflict rules.

### Proving one block belongs

A client holds only a trusted root and wants to check block B from an untrusted server. The server sends B plus the sibling hashes along the path: `H_A` and `H_CD`.

```python
h_ab  = node_hash(h_a, leaf_hash(block_b))
root2 = node_hash(h_ab, h_cd)
assert root2 == trusted_root
```

For one million leaves the proof is about 20 SHA-256 hashes, 640 bytes, plus the block and the position information saying which side each sibling is on.

The root must come from a source you already trust, such as a signature or a consensus log. If the same untrusted server hands you both the root and the proof, you have proved nothing.

A plain inclusion proof also does not show that a key is **absent**, that the data is current, or that nothing was left out. Absence proofs need a tree sorted by key, so you can show the two neighbours with nothing between them. Showing that today's log only appends to yesterday's needs a separate consistency proof between the two roots.

## Choosing and trade-offs

### How big should a leaf be?

| Choice | You gain | You give up |
|---|---|---|
| Small leaf ranges | Little data moved for a single mismatch | More hashes to compute, store and compare |
| Large leaf ranges | A small, cheap tree | One bad record means transferring the whole range |
| Higher fanout | Fewer levels and round trips | More sibling hashes per proof or step |
| Fixed maximum depth | Predictable memory and time | The bottom node names a range, not one key |

A full binary tree with `N` leaves has `2N - 1` nodes. A million leaves with 32-byte hashes is about 64 MB of raw hashes, before pointers and overhead, and you keep one tree per range. That is why databases hash **ranges** of keys and cap the depth.

Cassandra's repair works this way: it compares trees over token ranges, then streams the mismatching ranges. It does not pinpoint one key in exactly `log₂N` messages. The benefit is that large matching subtrees are never transferred.

### When to use it

Use a Merkle tree when both sides already hold most of the data, differences are few, and network is worth more than a background scan.

| Alternative | Better when |
|---|---|
| Send the whole range | It is small, or most of it differs |
| Exchange key and version lists | Thousands of keys, not billions |
| Tail the replication log | Replicas are only slightly behind and the log still exists |
| Hinted handoff | The outage was short and the missed writes were queued |

In a Dynamo-style [key-value store](/system-design/problems/03-key-value-store), hinted handoff covers short outages and Merkle repair catches what hints missed. [BitTorrent](/system-design/problems/92-p2p-file-transfer-bittorrent) v2 uses SHA-256 Merkle trees with 16 KiB blocks as leaves, so a peer can reject a bad block without waiting for a whole large piece.

## Failure modes

| What goes wrong | Why | Fix |
|---|---|---|
| Constant writes keep changing roots | Every leaf change rewrites all its ancestors | Build immutable trees per epoch, or update incrementally in the background |
| Replicas differ with no real fault | Each hashed a different moment | Compare the same snapshot or cut-off, then repeat on a later one |
| Deleted data comes back | The tree only hashed live values | Include tombstones and keep them until every replica has repaired past them |
| Repair hurts live traffic | Full range scans and streaming compete for disk and network | Throttle, cap concurrent streams, schedule replica pairs |
| Everything mismatches | Different serialisation or schema version | Version the hash format and compare like with like |
| Tampering goes unnoticed | A weak checksum can be forged | Use a collision-resistant hash across trust boundaries |

Deletes are the one to mention. Suppose replica A deletes a row and discards the tombstone, while replica B was offline. Repair sees a row on B and not on A, and copies it back. [Gossip](/system-design/core-concepts/28-gossip-protocol) may tell you B was away, but only the tombstone tells you the row was deleted.

Never block writes while a tree is rebuilt. Hash a snapshot.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Merkle trees sync in O(log N)" | Comparing is cheap, building is still a full scan |
| "The roots match so the data is correct" | The copies are identical, which is all it shows |
| "Use it for replication" | It repairs drift, the replication log carries normal writes |
| "Each key gets a leaf" | Leaves cover ranges to keep the tree small |
| "A proof shows the record is current" | It shows inclusion under one root, nothing about time |

## 60-second recall

- **Shape:** leaves hash data, parents hash children, one root.
- **Compare:** equal hash, skip the subtree. Unequal, go down.
- **Cost:** few hashes on the wire, full scan to build.
- **Proof:** about `log₂N` sibling hashes against a trusted root.
- **Care:** same snapshot and encoding, keep tombstones.
- **Line to remember:** it finds what differs, not which side is right.

:::depth Senior | Where the ranges come from | Repair follows the partitioning scheme.
In a ring using [consistent hashing](/system-design/core-concepts/05-consistent-hashing), a node stores several token ranges, each shared with a different set of replicas. Build one tree per range, so that the two nodes comparing it hold exactly the same keys. A single tree over everything on a node would never match any peer, because no peer holds the same set.

With virtual nodes this means many small trees. That is good for parallel work and for repairing one range at a time, and it adds bookkeeping: hundreds of repair sessions to schedule and retry.

Leaves are cut by hash-of-key position rather than by key order. Keys spread evenly, so leaves hold similar amounts of data. The cost is that one busy range of business keys is scattered across many leaves.

When nodes join or leave, ranges split or merge, and the old trees no longer apply. Rebuild after the move completes. Track progress per range so a failed session resumes instead of restarting.
:::

:::depth Senior | Incremental repair | Do not re-verify data you already proved equal.
A full repair rereads everything each time. On terabytes that takes hours and competes with users.

Incremental repair marks data that has been verified and only builds trees over what was written since. LSM storage makes this practical because files are immutable: a file is either in the repaired set or not.

The saving has a blind spot. A block that silently corrupts on disk **after** it was marked repaired is not looked at again. So you still run an occasional full repair, or a separate scrub that rereads files and checks their checksums.

Schedule repair so every range is covered within the tombstone retention period. If tombstones are kept for 10 days and a full cycle takes 14, deleted rows can return. Check this whenever data grows, because a schedule that fitted last year may not fit now. Alert when a range is close to the limit, while there is still time to act.
:::

:::depth Staff | Append-only logs and consistency proofs | Prove that history was not rewritten.
An audit log serves clients who do not trust the operator. Each entry is a leaf, new leaves are added on the right, and the operator publishes signed roots.

A client that saw the root at size 1,000 and later receives a root at size 1,500 asks for a consistency proof. It is a small set of hashes showing that the first 1,000 leaves of the new tree are exactly the old tree. If an old entry had been edited or removed, no such proof exists.

Inclusion proofs then show a specific entry is in the log. Together they give tamper evidence, not tamper prevention.

One gap remains. The operator could show different histories to different clients, each consistent on its own. Catching that needs clients or independent monitors to compare the roots they were given. Without that comparison, the signatures alone do not protect you. In a design answer, say who checks the roots and how often.
:::
