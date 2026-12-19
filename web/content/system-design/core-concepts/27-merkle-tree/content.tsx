import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock, Formula } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "Merkle Tree";
export const summary = "Merkle trees hash data blocks into a single root fingerprint. Comparing roots finds divergent replicas in O(log N) steps without transferring entire datasets.";

const tableComparisons = [
  {
    "step": "1. Compare Root Hash",
    "mechanic": "Nodes exchange Root hashes. If identical, the replicas are perfectly in sync.",
    "overhead": "One hash exchanged per replica pair (no data blocks cross the network)."
  },
  {
    "step": "2. Traverse Divergent Nodes",
    "mechanic": "If Root hashes differ, recursively traverse child branch hashes.",
    "overhead": "About O(log N) hash comparisons per differing leaf (O(d log N) for d differing leaves), pinpointing mismatch locations."
  },
  {
    "step": "3. Sync Target Blocks",
    "mechanic": "Replicate strictly the out-of-sync leaf blocks identified.",
    "overhead": "Transfers only the minimal modified bytes, saving network capacity."
  }
];

const tableUsage = [
  {
    "system": "Apache Cassandra Cluster",
    "application": "Active Anti-Entropy Repair",
    "rationale": "Replicas build Merkle trees over token ranges, which requires reading the data being repaired. Comparing the trees identifies which ranges differ, and only those ranges are streamed. The tree has a bounded depth, so a range is the smallest unit it can pinpoint."
  },
  {
    "system": "Git Version Control System",
    "application": "Git Commit Indexing",
    "rationale": "Git models directories as parent trees and file contents as blobs. Storing parent SHA hashes makes state comparison and checkout calculations instant."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Logarithmic Sync Speed** (identifies out-of-sync blocks inside Terabyte datasets in O(log N) branch lookup traversals)",
    "cost": "**Computational Hash Overhead** (every leaf modification triggers recursive re-hashing up to the Root)"
  },
  {
    "benefit": "**Small Proof Footprints** (verifying an item's existence inside a huge file requires sending only its sibling branch hashes)",
    "cost": "**Memory Tree Storage** (maintaining the hash structure in RAM or local disk introduces small storage capacity footprints)"
  }
];

export const content: ConceptContent = {
  slug: "27-merkle-tree",
  title,
  summary,
  order: 27,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="mb-3">Merkle trees let you compare two large datasets by comparing root hashes instead of every byte. We use them for sync efficiency, and Git, Dynamo anti-entropy, and blockchain all rely on this pattern.</p>
          <div className="-col gap-3">
            <div>
              <p className="font-bold concept-subsection">What:</p>
              <p className="concept-subsection">A cryptographic binary tree where every leaf node is the hash of a data block, and every parent node is the hash of its children concatenated.</p>
            </div>
            <div>
              <p className="font-bold concept-subsection">Purpose:</p>
              <p className="concept-subsection">Efficiently verifying integrity and validating differences between large datasets distributed across multiple servers.</p>
            </div>
            <div>
              <p className="font-bold concept-subsection">Common uses:</p>
              <p className="concept-subsection">Cassandra anti-entropy replica sync, BitTorrent block verification, Git commit tracking, and Blockchain ledger structures.</p>
            </div>
          </div>
        </div>
      )
    },
    {
      type: "section-2",
      title: "2. Core Mental Model",
      icon: "🧠",
      content: (
        <div className="stack-md">
          <p className="mb-2">A single SHA-256 of a 1 TB file changes if <em>any</em> byte changes, but comparing two hashes cannot pinpoint <em>where</em> they diverge. Merkle trees enable <Formula inline>{String.raw`O(\log N)`}</Formula> divergence detection. The <Link prefetch={false} href="/system-design/problems/03-key-value-store" className="content-internal-link">Key-Value Store</Link> problem uses Merkle trees for anti-entropy repair across replicas.</p>
          <div >
            <div >
              <p className="font-bold concept-subsection">👑 Root Hash Identity</p>
              <p className="concept-subsection">The Root Hash represents the absolute cryptographic fingerprint of the entire dataset. If a single byte changes, the Root Hash changes completely.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">🌳 Logarithmic Synchronization</p>
              <p className="concept-subsection">Compare trees from top to bottom. Sibling branches that match are skipped instantly. Traverse only differing paths to pinpoint out-of-sync blocks.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">🛡️ Lightweight Verification</p>
              <p className="concept-subsection">Prove block membership (Merkle Proof) to a client by sending only <Formula inline>{String.raw`O(\log N)`}</Formula> sibling hashes along the path to the root, saving bandwidth.</p>
            </div>
          </div>
          <div className="concept-subsection">
            <p className="font-bold">Practical guidance</p>
            <p className="concept-subsection">Don't dive into Merkle trees unless the prompt involves sync or integrity verification. Explain that you hash the leaves, hash pairs up the tree, and compare roots, and if the roots differ you recurse down only the differing branches.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-3",
      title: "3. Why It Matters in HLD",
      icon: "🎯",
      content: (
        <div className="stack-md">
          <p className="mb-2">Merkle trees hash subtrees into a root, enabling efficient sync and integrity proofs across distributed nodes. Consider three factors:</p>
          <div >
            <div >
              <p className="font-bold concept-subsection">Use when:</p>
              <p className="concept-subsection">Designing distributed datastores with peer-to-peer data syncing, or building file backup engines matching delta blocks changes.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">Avoids:</p>
              <p className="concept-subsection">Wasting massive network bandwidth on full-dataset transfers, database synchronization stalls, and silent block corruptions.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">Optimizes for:</p>
              <p className="concept-subsection">Synchronization speed, network payload size, data integrity guarantees, and peer verification times.</p>
            </div>
          </div>
        </div>
      )
    },
    {
      type: "section-4",
      title: "4. Architecture & Data Flow",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <p>Anti-entropy sync has five steps:</p>
          <ol>
            <li><strong>Build the tree</strong>: Hash each key or block, then hash each pair of child hashes to form its parent.</li>
            <li><strong>Compare roots</strong>: Replicas exchange root hashes. Matching roots mean the datasets agree.</li>
            <li><strong>Descend on mismatch</strong>: Compare child hashes only along branches that differ.</li>
            <li><strong>Sync changed blocks</strong>: Transfer only the differing leaves instead of scanning the full dataset.</li>
            <li><strong>Verify the proof</strong>: The client checks the sibling hashes along the path to the root.</li>
          </ol>
          <AsciiDiagram diagram={diagram1} />
        
          <div className="concept-subsection">
            <p className="font-bold">Practical guidance</p>
            <p className="concept-subsection">A full checksum detects that a file changed but not where it changed. Compare root hashes first and descend only on mismatch to avoid transferring the whole dataset.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <p className="mb-2">Tree depth, hash function choice, and fan-out determine sync efficiency, which we compare across the anti-entropy sync steps from root comparison to block transfer:</p>
          <ContentTable headers={["Sync Phase Step", "State Mechanic", "Network / Compute Overhead"]} rows={tableComparisons} />
          <p className="concept-subsection"><strong>vs flat checksums:</strong> An MD5 or SHA of the whole file detects corruption but requires re-transferring the entire file to find diffs. Merkle trees localize divergence, so only mismatched leaf blocks cross the network. <strong>Divergent-path walk:</strong> when Node A's root differs from Node B's root, you compare children at depth 1, skip the entire left subtree when it matches, descend into the right branch that differs, and recurse until one leaf block differs, then transfer only that block.</p>
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="mb-2">Bandwidth-efficient sync trades vs tree maintenance overhead, so each choice has a cost:</p>
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
        </div>
      )
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p className="mb-2">Collision assumptions, unbalanced trees, and concurrent updates are the usual pitfalls, so the main failure modes are:</p>
          <div >
            <span className="font-bold text-accent">🌩️ The CPU Hashing Storm (High update frequencies)</span>
            <p className="concept-subsection mb-2"><strong>Problem:</strong> In high-throughput databases (thousands of updates/sec), updating values triggers recursive parent re-hashing up to the Root, exhausting CPU cycles and choking queries.</p>
            <p ><strong>Mitigation:</strong> Batch writes and rebuild the tree asynchronously between epochs instead of rehashing on every single update.</p>
          </div>

          <div >
            <span className="font-bold text-accent">🐢 Memory State Footprint Bloat</span>
            <p className="concept-subsection mb-2"><strong>Problem:</strong> Storing millions of hashes for tiny data blocks exhausts active server RAM, starving primary application caches.</p>
            <p ><strong>Mitigation:</strong> Increase block sizes (e.g. hash 64 KB chunks rather than 1 KB blocks) to bound tree depth and metadata footprint.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-8",
      title: "8. Common HLD Usage",
      icon: "💼",
      content: (
        <div className="stack-md">
          <p className="mb-2">Cassandra repair, Git commits, and blockchain integrity use Merkle trees:</p>
          <ContentTable headers={["Production System", "Merkle Tree Application", "Architectural Rationale"]} rows={tableUsage} />
        </div>
      )
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="mb-2">Use Merkle trees when replicas must detect divergence without full data transfer:</p>
          <div >
            <span className="font-bold text-accent-2 block mb-2">🎯 Think Merkle Tree When:</span>
            <ul className="list-disc pl-4 space-y-1">
              <li>You are designing distributed peer-to-peer data syncing systems where replicas must reconcile states with minimal network transfers.</li>
              <li>You need to build trustless storage verification mechanisms (e.g., proof of reserve or blockchain block receipts).</li>
              <li>You are configuring file syncing tools (like Dropbox or Rsync) that optimize upload payloads by transmitting block deltas only.</li>
            </ul>
          </div>
        </div>
      )
    },
    {
      type: "section-10",
      title: "10. Related Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p >Merkle trees connect to replication, gossip, and consistent hashing. They drive the replica sync after partitions in <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">Replication, Failover, and Leader Election</Link>, and the anti-entropy style exchanges described in <Link prefetch={false} href="/system-design/core-concepts/28-gossip-protocol" className="content-internal-link">Gossip Protocol</Link> can compare Merkle roots instead of full state. The partition ranges in <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link> each carry a per-range Merkle tree. For full builds, the <Link prefetch={false} href="/system-design/problems/03-key-value-store" className="content-internal-link">Key-Value Store</Link> problem uses Merkle repair in Dynamo-style systems, and the <Link prefetch={false} href="/system-design/problems/92-p2p-file-transfer-bittorrent" className="content-internal-link">P2P File Transfer (BitTorrent)</Link> problem uses per-piece hash verification in P2P transfers.</p>
        </div>
      )
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Merkle Log Membership Proofs</h3>
          <p >To verify that a specific transaction block <Formula inline>T</Formula> is present in a huge database ledger without downloading all transactions, Merkle Trees generate a **Log Membership Proof**:</p>
          <ol className="list-decimal pl-4 space-y-1">
            <li>Suppose a client holds <strong>Block B</strong> (leaf hash <Formula inline>H_B</Formula>) and wants to verify inclusion against the trusted root.</li>
            <li>The server returns only <strong>sibling hashes</strong> along the path: <Formula inline>H_A</Formula> (sibling leaf) and <Formula inline>{String.raw`H_{CD}`}</Formula> (sibling branch).</li>
            <li>The client computes:
              <Formula>{String.raw`H_{AB} = H(H_A \parallel H_B), \qquad \mathrm{Computed\_Root} = H(H_{AB} \parallel H_{CD})`}</Formula>
            </li>
            <li>If `Computed_Root` matches the trusted public Root Hash, the client has proof of block inclusion, which holds as long as the hash function is collision resistant.</li>
          </ol>
          <p >For a tree of <Formula inline>N</Formula> blocks, this proof payload is small, requiring only <Formula inline>{String.raw`O(\log_2 N)`}</Formula> sibling hashes. With N = 1,000,000 blocks the tree has about 20 levels, so the proof is 20 hashes. At 32 bytes per SHA-256 hash that is 640 bytes, vs downloading all 1,000,000 blocks. With N = 4 as in the diagram, the proof is 2 hashes, which matches the example above.</p>
        </div>
      )
    }
  ]
};
