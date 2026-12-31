import type { ConceptContent } from "@/content/content-types";
import { ContentTable, FlowList, Formula } from "@/content/components";
import Link from "@/components/link";

export const title = "Merkle Trees";
export const summary = "Hash hierarchies localize replica differences and authenticate blocks with logarithmic proofs, provided both sides compare the same canonical snapshot.";

const treeCosts = [
  {
    Choice: "Small leaf ranges",
    Benefit: "Less repair traffic for a sparse mismatch and finer proof targets.",
    Cost: "More hashes, tree storage, comparisons, and maintenance work.",
  },
  {
    Choice: "Large leaf ranges",
    Benefit: "Fewer nodes and cheaper tree construction.",
    Cost: "A one-record difference can force transfer and comparison of a large range.",
  },
  {
    Choice: "Deep binary tree",
    Benefit: "Short branching paths and straightforward inclusion proofs.",
    Cost: "More levels and metadata than a higher-fanout tree.",
  },
  {
    Choice: "Bounded-depth repair tree",
    Benefit: "Predictable traversal and memory during anti-entropy.",
    Cost: "The bottom node identifies a range, not necessarily an individual key; inspect or stream that range to finish repair.",
  },
];

export const content: ConceptContent = {
  slug: "27-merkle-tree",
  title,
  summary,
  order: 27,
  sections: [
    {
      type: "section-1",
      title: "1. A root hash is a summary of a specific snapshot",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>Hashing an entire dataset tells two peers whether it changed, but not where. A Merkle tree hashes data leaves, then hashes child hashes into parents until one root remains. Equal roots let peers skip equal subtrees; unequal roots focus comparison on the differing branches.</p>
          <p>For a replica token range, define a leaf over canonical sorted records and include enough identity and version information to distinguish values. One possible leaf is <Formula inline>{String.raw`H(0x00 \parallel key \parallel version \parallel value)`}</Formula>, with a distinct domain prefix for parent nodes. Both replicas must use identical serialization, ordering, range boundaries, hash rules, and snapshot semantics. Comparing different schemas or mutable points in time produces meaningless mismatch work.</p>
          <p>A matching root is evidence of equality under collision resistance and correct construction, not proof that the data is fresh or that the newest write won. Repair still needs replication versions and conflict-resolution rules.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Repair narrows a range before moving records",
      icon: "↗",
      content: (
        <div className="stack-md">
          <FlowList
            items={[
              { title: "Freeze comparable views.", children: "Select a token range and snapshot/epoch on each replica. Writes continue into newer state rather than mutating hashes being compared." },
              { title: "Build or load both trees.", children: "Hash canonical leaves and their ancestors. This normally reads the covered local data even when no mismatch exists." },
              { title: "Compare roots, then children.", children: "Stop at equal hashes. Descend only unequal branches and batch sibling comparisons to avoid one network round trip per node." },
              { title: "Resolve the differing bottom ranges.", children: "Exchange the necessary records and versions, not blindly the older or larger value. Apply the store&rsquo;s conflict rule and preserve tombstones." },
              { title: "Verify the repaired snapshot.", children: "Recompute affected hashes or the next epoch's root. A matching old root does not include writes that arrived during repair." },
            ]}
          />
          <p>With <Formula inline>N</Formula> leaves and <Formula inline>d</Formula> isolated differences, comparison is roughly <Formula inline>{String.raw`O(d\log N)`}</Formula> divergent paths, with shared prefixes and batching changing the exact count. This is not logarithmic total repair cost: building trees is <Formula inline>O(N)</Formula> local I/O and hashing, and transferring <Formula inline>d</Formula> changed records is unavoidable.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Choose leaves by repair granularity",
      icon: "▦",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Choice", "Benefit", "Cost"]} rows={treeCosts} />
          <p>A full binary tree over <Formula inline>N</Formula> leaves has about <Formula inline>2N - 1</Formula> nodes. With 32-byte SHA-256 hashes, raw node hashes for one million leaves are roughly 64 MB before pointers, alignment, persistence, and per-range duplication. That estimate explains why implementations group keys into ranges and often bound tree depth.</p>
          <p>Cassandra-style repair compares trees over token ranges and then streams the mismatching partitions or ranges. Do not claim it always identifies one divergent key in exactly <Formula inline>{String.raw`\log_2N`}</Formula> messages. The useful property is avoiding full-range data transfer when large subtrees agree.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Inclusion proofs answer another question",
      icon: "✓",
      content: (
        <div className="stack-md">
          <p>To verify leaf <Formula inline>B</Formula> in a four-leaf tree, a server returns its data plus sibling hashes <Formula inline>{String.raw`H_A`}</Formula> and <Formula inline>{String.raw`H_{CD}`}</Formula>. The client computes:</p>
          <Formula>{String.raw`H_{AB}=H(H_A\parallel H_B),\qquad R'=H(H_{AB}\parallel H_{CD})`}</Formula>
          <p>If <Formula inline>{String.raw`R'`}</Formula> equals a root the client already trusts, the supplied block is included at that position. The proof has about <Formula inline>{String.raw`\log_2N`}</Formula> hashes: one million leaves need about 20 SHA-256 hashes, or 640 raw bytes, plus the block and path metadata. The trusted root must come from an authenticated source; accepting both root and proof from the same untrusted server proves nothing.</p>
          <p>A plain Merkle inclusion proof does not prove absence, freshness, or completeness of a mutable database. Sorted authenticated trees can support non-membership with boundary proofs, while transparency logs use separate consistency proofs between roots. State which guarantee you need rather than using “Merkle proof” as a catch-all.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Churn and concurrency dominate the easy diagram",
      icon: "⚠",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-2">
            <li><strong>Continuous writes:</strong> changing a leaf changes every ancestor. Maintain trees incrementally when feasible, or build immutable epoch trees asynchronously and throttle repair scans. Never serialize foreground writes on a full rebuild.</li>
            <li><strong>Divergent snapshots:</strong> two live roots can differ solely because writes arrived at different times. Use epochs, capture ranges consistently, and iterate on later epochs rather than treating every difference as corruption.</li>
            <li><strong>Lost deletes:</strong> a leaf containing only live values can resurrect deleted data during reconciliation. Include tombstones and their versions until retention says every replica has passed them.</li>
            <li><strong>Repair hotspots:</strong> many peers repairing the same popular range duplicate reads and outbound traffic. Schedule pairs, cap concurrent streams, and prioritize ranges by divergence and durability risk.</li>
            <li><strong>Hostile data:</strong> use a collision-resistant hash and canonical domain-separated encoding for integrity across trust boundaries. A non-cryptographic checksum may detect accidental corruption but does not supply Merkle security.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Use trees where localization pays",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <p>Use a Merkle tree when peers already store the data, differences are usually sparse, and saving network transfer justifies background scans and metadata. For a small range, an inventory of keys and versions or a full streamed snapshot is simpler. If every leaf differs, the tree adds work without reducing the repair payload.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/03-key-value-store" className="content-internal-link">Key-Value Store</Link> uses per-token-range repair after hint expiration or partition divergence, alongside vector-clock conflict handling. <Link prefetch={false} href="/system-design/problems/92-p2p-file-transfer-bittorrent" className="content-internal-link">BitTorrent</Link> authenticates pieces; its v2 design uses SHA-256 Merkle trees with 16 KiB leaves so data can be verified at finer granularity.</p>
          <p><Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link> defines the ranges being repaired, <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">Replication and Failover</Link> determines authoritative versions, and <Link prefetch={false} href="/system-design/core-concepts/28-gossip-protocol" className="content-internal-link">Gossip</Link> can schedule and disseminate repair metadata. Gossip moves the information; Merkle comparison locates missing data.</p>
        </div>
      ),
    },
  ],
};
