import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Probabilistic Data Structures";
export const summary = "Space-efficient probabilistic structures — Bloom filters for membership tests, Count-Min Sketches for frequency estimation, and HyperLogLog for approximate cardinality — trade exactness for RAM and latency wins at scale.";

const tableOperations = [
  {
    "operation": "Check 'Alice'",
    "mechanic": "Checks bits 3, 7, and 11. All are set to 1.",
    "result": "POSSIBLY in set (bits match; requires disk lookups to confirm)."
  },
  {
    "operation": "Check 'Bob'",
    "mechanic": "Checks bits 3, 5, and 11. Bit 5 is 0.",
    "result": "DEFINITELY NOT in set (a single 0 bit absolute-vetoes existence)."
  }
];

const tableUsage = [
  {
    "system": "LSM-Tree Engines (Cassandra / RocksDB)",
    "application": "SSTable I/O Skipping",
    "rationale": "Before executing expensive disk seeks on hundreds of SSTable files, check the local in-memory Bloom filter. If it returns 'No', skip reading that file, saving massive disk I/O."
  },
  {
    "system": "Google Chrome Crawler",
    "application": "URL Crawled Tracking",
    "rationale": "Buffers billions of discovered URLs in a tiny 1 GB in-memory Bloom filter, immediately skipping pages that are definitely already crawled."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Extreme Space Savings** (holds millions of items inside tiny Kilobyte bit arrays in RAM, avoiding full data memory storage)",
    "cost": "**False Positives** (due to bit collisions, the filter occasionally says 'Yes' for non-existent items, forcing fallback seeks)"
  },
  {
    "benefit": "**Sub-Microsecond Lookups** (calculating K fast hash functions maps instantly to bit array lookups in O(K) time)",
    "cost": "**No Delete Support** (clearing a bit to delete 'Alice' accidentally wipes out overlapping 'Bob' bits, requiring complex structures)"
  }
];

export const content: ConceptContent = {
  slug: "26-bloom-filter",
  title,
  summary,
  order: 26,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">A highly space-efficient, probabilistic data structure consisting of a bit array initialized to 0, coupled with multiple independent hash functions.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Filtering out non-existent keys at the memory layer, preventing expensive database and disk I/O seek operations.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">LSM-Tree SSTable seek optimizations, web crawler URL deduplication, and database query DDoS shields.</p>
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
          <p className="text-sm text-muted mb-2">How should I think about this inside system architectures?</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🎯 Absolute Definite No</p>
              <p className="text-xs mt-1">If any hash index bit evaluates to 0, the element is **definitively not** in the set. Zero false negatives guaranteed.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🎲 Probabilistic Maybe Yes</p>
              <p className="text-xs mt-1">If all checked bits are 1, the element **might** be in the set. A slight chance of false positives exists due to hash index collisions.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🧹 Zero Bit Deletes</p>
              <p className="text-xs mt-1">Because multiple elements share overlapping bits, you cannot 'delete' an item by setting its bits back to 0.</p>
            </div>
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
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Designing storage engines (LSM-trees), shielding API databases from random key 404 scans, or managing massive deduplication lists in RAM.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Catastrophic disk I/O seek storms for non-existent records, database connection pool exhaustion, and memory exhaustion.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Disk read conservation, RAM storage density boundaries, API endpoint latency distribution, and network resource capacity.</p>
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
          <p className="text-sm">Bloom filters map keys to bit indices. If a check spots a 0 bit, it short-circuits the query immediately, avoiding disk scans:</p>
          <AsciiDiagram diagram={diagram1} />
        </div>
      )
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Bit Lookup Evaluation Matrix</strong>: Mapping element state queries:</li>
          </ul>
          <ContentTable headers={["Query Operation", "Bit Array Checked Mechanic", "Evaluation Outcome"]} rows={tableOperations} />
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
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
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🌩️ The False Positive Rate Degradation (Memory Saturation)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> As you insert more elements into a Bloom filter of fixed size *m*, the ratio of 1 bits in the array rises. Eventually, almost all bits are set to 1. The false positive rate degrades to 100%, causing the filter to approve all lookups, rendering it useless.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Dynamically monitor the bit saturation density. Periodically re-allocate and rebuild a larger Bloom filter array when the load factor exceeds 50% of capacity.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 The Cryptographic Hash Computation Penalty</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Utilizing slow cryptographic hash functions (e.g. SHA-256) inside Bloom filters chokes the CPU, adding unnecessary execution latency to every memory seek.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Banish slow hashes. Use high-speed, non-cryptographic hash functions like **MurmurHash3** or **xxHash** to perform sub-nanosecond calculations.</p>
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
          <ContentTable headers={["Production System", "Bloom Filter Application", "Architectural Rationale"]} rows={tableUsage} />
        </div>
      )
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Bloom Filter When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing storage engines where checking non-existent keys triggers heavy disk-read bottlenecks.</li>
              <li>You need to protect API endpoints against heavy random-key scraper attacks (DDoS protection).</li>
              <li>You want to maintain massive deduplication lists in RAM (e.g., checking if a user has already viewed a specific news post).</li>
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
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Database Indexing & Query Optimization</strong>: Using bloom filters to complement index lookups.</li>
            <li><strong>Consistent Hashing</strong>: Hash rings steering queries across distributed node fleets.</li>
            <li><strong>Caching Patterns & Invalidation</strong>: Short-circuiting cache misses at the memory edge.</li>
          </ul>
        </div>
      )
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>The Kirsch-Mitzenmacher Optimization Trick</h3>
          <p className="text-sm">To calculate $K$ independent hashes per element, a naive Bloom filter implementation requires executing $K$ independent hash function loops. If $K = 8$, computing 8 distinct hashes per key consumes valuable CPU cycles.</p>
          <p className="text-sm font-semibold mb-2">**Solution: The Two-Hash Generation Formula**</p>
          <p className="text-xs text-muted mb-2">Kirsch and Mitzenmacher mathematically proved that you can simulate $K$ independent hash functions using only **two** hash calculations (e.g., $h_1(x)$ and $h_2(x)$) via the following formula:</p>
          <CodeBlock language="text" code="g_i(x) = (h_1(x) + i * h_2(x)) mod m" />
          <p className="text-xs mt-2">By running a fast loop where $i$ ranges from $0$ to $K-1$, the system generates $K$ highly uniform, collision-resistant index mappings with only two hash invocations, slashing CPU overhead by 70% in high-concurrency production networks.</p>

          <h3>Count-Min Sketch (Frequency Estimation)</h3>
          <p className="text-sm">Where a Bloom filter answers &quot;is this key possibly in the set?&quot;, a **Count-Min Sketch** answers &quot;how many times have we seen this key?&quot; It is a 2D array of counters probed by multiple hash functions. On each event, every probed counter is incremented; to estimate frequency, return the **minimum** across the probed counters.</p>
          <p className="text-sm">The minimum matters because hash collisions only ever **overcount** — a colliding key inflates a counter, but never deflates it. The smallest probed counter is the tightest upper bound on the true count. You will never undercount, which makes Count-Min Sketch safe for rate-limiting and abuse detection thresholds.</p>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>Trending / top-K detection</strong>: Track per-URL or per-hashtag event counts in a fixed-size sketch instead of a HashMap that grows unbounded.</li>
            <li><strong>Heavy hitter monitoring</strong>: Combine with a min-heap of candidate top-K items; re-estimate counts from the sketch to confirm which keys truly dominate traffic.</li>
            <li><strong>CDN / edge analytics</strong>: Each edge node maintains a local sketch; periodic merges produce global frequency estimates without shipping every raw event to a central aggregator.</li>
          </ul>

          <h3>HyperLogLog (Cardinality Estimation)</h3>
          <p className="text-sm">HyperLogLog estimates **how many distinct elements** exist in a stream — the &quot;unique visitors&quot; (UV) problem — using roughly **12 KB of memory** regardless of whether the stream contains thousands or billions of unique IDs. It works by hashing each element and counting leading zeros in the hash; the longest run of leading zeros observed across many buckets statistically correlates with cardinality.</p>
          <p className="text-sm">Standard error is approximately **1.04 / √m** where m is the number of buckets — with 16,384 buckets (the common default), expect **~2% relative error**. That is accurate enough for dashboard UV counts, ad impression reach, and &quot;how many unique IPs hit this endpoint today?&quot; without storing every ID in a Set.</p>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>Redis HyperLogLog</strong>: Native <strong>PFADD</strong> / <strong>PFCOUNT</strong> commands merge sketches across shards with <strong>PFMERGE</strong> — ideal for distributed unique-count aggregation.</li>
            <li><strong>Database query optimization</strong>: Approximate COUNT(DISTINCT user_id) on billion-row event tables when an exact count is unnecessary for the product decision.</li>
            <li><strong>Pair with Bloom filters</strong>: Bloom filter for &quot;have we seen this key before?&quot; (membership); HyperLogLog for &quot;how many unique keys total?&quot; (cardinality) — complementary tools in the same probabilistic toolkit.</li>
          </ul>
        </div>
      )
    }
  ]
};
