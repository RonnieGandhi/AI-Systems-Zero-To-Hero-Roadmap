import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3, diagram4, diagram5 } from "./ascii";

export const title = "Merkle Tree";
export const summary = "'How do you efficiently detect differences between two replicas with terabytes of data?' Merkle trees. this is critical to analyze whether you understand inc...";

const tableData_0 = [
  {
    "aspect": "**Build cost**",
    "behavior": "O(n) — must hash every data block (expensive for millions of blocks)"
  },
  {
    "aspect": "**Storage overhead**",
    "behavior": "2× number of blocks × hash size (internal node count ≈ leaf count)"
  },
  {
    "aspect": "**Update cost**",
    "behavior": "O(log n) — only update path to root (efficient for incremental changes)"
  },
  {
    "aspect": "**Comparison cost**",
    "behavior": "O(log n) comparisons to find a single difference"
  },
  {
    "aspect": "**Network cost for sync**",
    "behavior": "Only differing blocks transferred; no full dataset comparison"
  },
  {
    "aspect": "**Hash collisions**",
    "behavior": "Use cryptographic hash (SHA-256) to avoid collisions; negligible risk"
  }
];

const tableData_1 = [
  {
    "variant": "**Standard Merkle Tree**",
    "description": "Binary tree of hashes",
    "use": "General integrity, sync, Git"
  },
  {
    "variant": "**Merkle Patricia Tree**",
    "description": "Compressed trie with Merkle hashing",
    "use": "Ethereum state trie"
  },
  {
    "variant": "**Sparse Merkle Tree**",
    "description": "Fixed-size (2^256 leaves); proofs of non-inclusion",
    "use": "Blockchain state proofs"
  },
  {
    "variant": "**Merkle DAG**",
    "description": "Directed acyclic graph of hashes (not strictly a tree)",
    "use": "IPFS, Git (commit graph)"
  }
];

const tableData_2 = [
  {
    "trap": "Rebuilding too frequently",
    "why_it_kills_you": "O(n) cost for every write kills performance",
    "how_to_avoid": "\"Trees built periodically (e.g., every N minutes or on demand); incremental updates when possible\""
  },
  {
    "trap": "Using non-cryptographic hash",
    "why_it_kills_you": "Collisions → false equivalence → data inconsistency",
    "how_to_avoid": "\"SHA-256 for collision resistance; the computational cost is acceptable for periodic builds\""
  },
  {
    "trap": "Ignoring build cost",
    "why_it_kills_you": "\"We'll use Merkle trees\" but database has 1B records → hours to build",
    "how_to_avoid": "\"We build incrementally or shard the tree (one tree per partition)\""
  },
  {
    "trap": "Assuming real-time consistency",
    "why_it_kills_you": "Merkle trees detect inconsistency eventually, not immediately",
    "how_to_avoid": "\"Merkle trees for anti-entropy background process; replication for real-time consistency\""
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
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>"How do you efficiently detect differences between two replicas with terabytes of data?" Merkle trees. this is critical to analyze whether you understand incremental data comparison at scale. If your answer is "compare every file hash," you'll transfer the entire dataset to find one changed block. A Merkle tree finds the difference in O(log n) comparisons.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>A Merkle tree (hash tree) is a tree where:</p>
          <ul>
  <li><strong>Leaf nodes</strong> contain hashes of data blocks</li>
  <li><strong>Internal nodes</strong> contain hashes of their children concatenated</li>
  <li><strong>Root hash</strong> represents the entire dataset</li>
</ul>
          <AsciiDiagram diagram={diagram1} />
          <h3>How It Detects Differences (Anti-Entropy)</h3>
          <p>Two replicas compare their trees to find divergent data:</p>
          <AsciiDiagram diagram={diagram2} />
          <p>Only 4 hash comparisons to find the divergent block out of 4 blocks, instead of comparing all 4 data blocks byte-by-byte.</p>
          <p>For 1 million blocks: finds divergence in ~20 hash comparisons instead of 1 million block transfers.</p>
          <h3>production Use Cases</h3>
          <h3>1. Replica Synchronization (Cassandra, Dynamo)</h3>
          <AsciiDiagram diagram={diagram3} />
          <h3>2. Dropbox / Delta Sync</h3>
          <AsciiDiagram diagram={diagram4} />
          <h3>3. Blockchain / Data Integrity</h3>
          <CodeBlock language="text" code={"Bitcoin block header = Merkle root of all transactions in the block.\nSPV (Simplified Payment Verification): verify a transaction is in a block \nwithout downloading the entire block."} />
          <h3>4. Git Version Control</h3>
          <AsciiDiagram diagram={diagram5} />
          <h3>Trade-offs</h3>
          <ContentTable headers={["Aspect","Behavior"]} rows={tableData_0} />
          <h3>Merkle Tree Variants</h3>
          <ContentTable headers={["Variant","Description","Use"]} rows={tableData_1} />
          <h3>When to Use Merkle Trees</h3>
          <ul>
  <li>Comparing large datasets between two nodes</li>
  <li>Efficient incremental synchronization (only transfer changed blocks)</li>
  <li>Verifying data integrity without trusting the data source</li>
  <li>Proving inclusion of a specific item in a large dataset (Merkle proofs)</li>
  <li>When rebuild cost (O(n)) is acceptable (done periodically, not per-write)</li>
</ul>
          <h3>When NOT to Use Merkle Trees</h3>
          <ul>
  <li>Write-heavy workloads (too expensive to rebuild after every write)</li>
  <li>Small datasets (overhead &gt; benefit; just compare directly)</li>
  <li>When you need real-time synchronization (trees are built periodically)</li>
  <li>When simple hash of the entire dataset is sufficient (only need to know IF different, not WHERE)</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_2} />
        </div>
      ),
    },
    {
      type: "section-4",
      title: "3. Practical Real-World Implementations",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <ul>
  <li><strong>KV Store</strong> (Problem 10): Cassandra-style read-repair and anti-entropy using Merkle trees</li>
  <li><strong>Dropbox</strong> (Problem 19): Delta sync — file tree with hashes to detect changed chunks</li>
  <li><strong>Blob Storage S3</strong> (Problem 15 Batch 2): Block-level integrity verification</li>
  <li><strong>P2P File Transfer</strong> (Problem 30 Batch 2): Chunk hash verification in BitTorrent (piece hashes form a Merkle tree-like structure)</li>
  <li><strong>Distributed Consensus</strong> (Problem 30): State machine replication verification</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Takeaways & Core Concepts Summary",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <ul>
  <li>Merkle tree: leaf = hash(data block), parent = hash(left || right), root = hash of everything</li>
  <li>Difference detection: compare roots {"\u2192"} if different, recurse {"\u2192"} O(log n) to find differing block</li>
  <li>Build cost: O(n) — must hash all blocks. Update cost: O(log n) — only root path changes.</li>
  <li>Use: replica sync (Cassandra anti-entropy), delta sync (Dropbox), integrity (blockchain), content-addressing (Git)</li>
  <li>Hash: cryptographic (SHA-256) to avoid collisions. Non-crypto for performance if collision risk acceptable.</li>
  <li>Not for: write-heavy (too expensive), real-time (periodic builds), small datasets (overhead &gt; benefit)</li>
</ul>
        </div>
      ),
    },
  ],
};
