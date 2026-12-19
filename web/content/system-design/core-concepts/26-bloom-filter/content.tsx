import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "Probabilistic Data Structures";
export const summary = "Bloom filters answer \"maybe in set\" or \"definitely not\" in fixed memory, which is useful for skipping disk I/O on negative lookups. Related structures estimate frequency (Count-Min Sketch) and cardinality (HyperLogLog).";

const tableOperations = [
  {
    "operation": "Check 'Alice'",
    "mechanic": "Checks bits 3, 7, and 11. All are set to 1.",
    "result": "POSSIBLY in set (bits match, so it requires disk lookups to confirm)."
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
    "system": "Web Crawler",
    "application": "URL Crawled Tracking",
    "rationale": "Tracks which URLs were already discovered and skips pages that are definitely already crawled. Sizing: 1 billion URLs at a 1 percent false positive rate need m = 9.585 bits per element, so about 9.6 billion bits, or about 1.2 GB of RAM."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Extreme Space Savings** (about 1.2 MB per million items at a 1 percent false positive rate, instead of storing the full keys)",
    "cost": "**False Positives** (due to bit collisions, the filter occasionally says 'Yes' for non-existent items, forcing fallback seeks)"
  },
  {
    "benefit": "**Fast Lookups** (typically well under a microsecond for in-memory lookups, since K hash functions map to K bit array reads in O(K) time)",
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
          <p className="text-sm mb-3">When you need to ask "have we seen this before?" millions of times per second and can tolerate false positives, a Bloom filter saves RAM. We never use it when false positives are unacceptable.</p>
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
          <p className="text-sm text-muted mb-2">This article covers three related structures, namely <strong>Bloom filters</strong> (membership), <strong>Count-Min Sketch</strong> (frequency), and <strong>HyperLogLog</strong> (cardinality), all united by fixed memory and acceptable error. The slug says &quot;bloom-filter&quot; but the scope is broader, so name the right structure for the question.</p>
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
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say false positives are possible but false negatives are not, because that is the contract. A classic use is Cassandra checking Bloom filters before disk seeks, while a CDN checks whether a URL was cached. Size it with the expected insertions and desired false-positive rate.</p>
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
          <p className="text-sm mb-2">Bloom filters answer "maybe yes or definitely no" in constant space, which is perfect for pre-filtering before expensive lookups. Three lenses:</p>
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
          <p className="text-sm">Walk Bloom filter usage as interview steps. <strong>Step 1 (insert):</strong> hash the item k times and set the bits in the bit array. <strong>Step 2 (query):</strong> if any bit is 0, the item is definitely not present. <strong>Step 3 (maybe present):</strong> if all bits are 1, it could be a false positive. <strong>Step 4 (placement):</strong> a gateway or cache front rejects unknown keys before the DB. <strong>Step 5 (tune):</strong> the size m and hash count k trade memory against the false-positive rate.</p>
          <AsciiDiagram diagram={diagram1} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Clarify false positives are OK for "maybe in cache" but not for "user exists in auth." Say where in the path you place the filter and what happens on positive.</p>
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
          <p className="text-sm mb-2">Space efficiency, no deletion in the standard form, and a tunable false-positive rate are what we compare, starting with what the bit array tells you on a lookup:</p>
          <ContentTable headers={["Query Operation", "Bit Array Checked Mechanic", "Evaluation Outcome"]} rows={tableOperations} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Count-Min Sketch (CMS)</strong>: Answers &quot;how many times have we seen this key?&quot; via a 2D counter array, returning the <em>minimum</em> across probed counters because collisions only overcount. Use it for trending velocity and rate-limit thresholds when exact counts are unnecessary, as in the <Link prefetch={false} href="/system-design/problems/14-top-k-rankings" className="content-internal-link">Top-K Rankings</Link> and <Link prefetch={false} href="/system-design/problems/43-trending-topics" className="content-internal-link">Trending Topics</Link> problems.</li>
            <li><strong>HyperLogLog (HLL)</strong>: Estimates the distinct count (unique visitors, unique IPs) in roughly 12 KB with about 0.81% standard error. Redis <code>PFADD</code> and <code>PFCOUNT</code> are the interview-friendly example. Pair it with a Bloom filter, using one for membership and the other for cardinality.</li>
          </ul>
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">O(1) membership tests trade exactness for memory, so we state both:</p>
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
          <p className="text-sm mb-2">False positives, no delete in the basic form, and rebuild on saturation are the usual pitfalls, so we name mitigations:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🌩️ The False Positive Rate Degradation (Memory Saturation)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> As you insert more elements into a Bloom filter of fixed size *m*, the ratio of 1 bits in the array rises. Eventually, almost all bits are set to 1. The false positive rate degrades to 100%, causing the filter to approve all lookups, rendering it useless.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Monitor fill ratio and rebuild into a larger bit array when saturation pushes the false-positive rate too high (rebuild once the element count passes the capacity n the filter was sized for, since a correctly sized filter is already about 50% full at its design capacity).</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 The Cryptographic Hash Computation Penalty</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Utilizing slow cryptographic hash functions (e.g. SHA-256) inside Bloom filters chokes the CPU, adding unnecessary execution latency to every memory seek.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Use fast non-cryptographic hashes (MurmurHash3, xxHash), since cryptographic hashes add CPU cost with no benefit here.</p>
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
          <p className="text-sm mb-2">Cache penetration defense, URL dedup, and distributed DB SSTable checks use Bloom filters:</p>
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
          <p className="text-sm mb-2">Reach for Bloom filter when negative lookups are common and memory is tight:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think probabilistic structures when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li><strong>Bloom</strong>: Skip disk I/O on definite negatives (SSTable checks, crawler URL dedup, DDoS key shields).</li>
              <li><strong>Count-Min Sketch</strong>: Approximate per-key frequency at fixed memory (trending, heavy-hitter detection).</li>
              <li><strong>HyperLogLog</strong>: Unique visitor and distinct ID counts without storing every ID.</li>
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
          <p className="text-sm">Bloom filters connect to indexing, time-series storage, and distributed SSTable architecture. They complement the B-tree indexes in LSM engines from <Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing and Query Optimization</Link>, and HyperLogLog handles approximate cardinality when the TSDB labels in <Link prefetch={false} href="/system-design/core-concepts/33-time-series-and-metrics-storage" className="content-internal-link">Time-Series and Metrics Storage</Link> explode. For full builds, the <Link prefetch={false} href="/system-design/problems/13-web-crawler" className="content-internal-link">Web Crawler</Link> problem uses a Bloom filter for billion-URL deduplication, the <Link prefetch={false} href="/system-design/problems/14-top-k-rankings" className="content-internal-link">Top-K Rankings</Link> problem uses a Count-Min Sketch for approximate frequency, and the <Link prefetch={false} href="/system-design/problems/03-key-value-store" className="content-internal-link">Key-Value Store</Link> problem uses per-SSTable Bloom filters to skip disk seeks.</p>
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
          <p className="text-sm font-semibold mb-2">The two-hash trick</p>
          <p className="text-xs text-muted mb-2">Kirsch and Mitzenmacher mathematically proved that you can simulate $K$ independent hash functions using only **two** hash calculations (e.g., $h_1(x)$ and $h_2(x)$) via the following formula:</p>
          <CodeBlock language="text" code="g_i(x) = (h_1(x) + i * h_2(x)) mod m" />
          <p className="text-xs mt-2">By running a fast loop where $i$ ranges from $0$ to $K-1$, the system generates $K$ highly uniform, collision-resistant index mappings with only two hash invocations, which cuts the hashing work from K calls to two.</p>

          <h3>Worked Sizing Example</h3>
          <p className="text-sm">For n expected elements and a target false positive rate p, the optimal bit count is m = -n ln p / (ln 2)^2 and the optimal hash count is k = (m/n) ln 2.</p>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>p = 1%</strong>: m/n = 4.605 / 0.4805 = about 9.6 bits per element, so k = 9.585 x 0.693 = about 7. One million items need about 1.2 MB.</li>
            <li><strong>p = 0.1%</strong>: m/n = 6.908 / 0.4805 = about 14.4 bits per element, so k = 14.38 x 0.693 = about 10. One million items need about 1.8 MB.</li>
          </ul>

          <h3>Count-Min Sketch (Frequency Estimation)</h3>
          <p className="text-sm">Where a Bloom filter answers &quot;is this key possibly in the set?&quot;, a **Count-Min Sketch** answers &quot;how many times have we seen this key?&quot; It is a 2D array of counters probed by multiple hash functions. On each event, every probed counter is incremented, and to estimate frequency you return the **minimum** across the probed counters.</p>
          <p className="text-sm">The minimum matters because hash collisions only ever **overcount**, since a colliding key inflates a counter but never deflates it. The smallest probed counter is the tightest upper bound on the true count. You will never undercount, which makes Count-Min Sketch safe for rate-limiting and abuse detection thresholds.</p>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>Trending / top-K detection</strong>: Track per-URL or per-hashtag event counts in a fixed-size sketch instead of a HashMap that grows unbounded.</li>
            <li><strong>Heavy hitter monitoring</strong>: Combine with a min-heap of candidate top-K items, then re-estimate counts from the sketch to confirm which keys truly dominate traffic.</li>
            <li><strong>CDN and edge analytics</strong>: Each edge node maintains a local sketch, and periodic merges produce global frequency estimates without shipping every raw event to a central aggregator.</li>
          </ul>

          <h3>HyperLogLog (Cardinality Estimation)</h3>
          <p className="text-sm">HyperLogLog estimates **how many distinct elements** exist in a stream, which is the &quot;unique visitors&quot; (UV) problem, using roughly **12 KB of memory** regardless of whether the stream contains thousands or billions of unique IDs. It works by hashing each element and counting leading zeros in the hash, where the longest run of leading zeros observed across many buckets statistically correlates with cardinality.</p>
          <p className="text-sm">Standard error is approximately **1.04 / √m** where m is the number of buckets, so with 16,384 buckets (the common default) you can expect about **0.81% standard error** (1.04 / 128, the figure Redis documents). That is accurate enough for dashboard UV counts, ad impression reach, and &quot;how many unique IPs hit this endpoint today?&quot; without storing every ID in a Set.</p>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>Redis HyperLogLog</strong>: Native <strong>PFADD</strong> and <strong>PFCOUNT</strong> commands merge sketches across shards with <strong>PFMERGE</strong>, which is ideal for distributed unique-count aggregation.</li>
            <li><strong>Database query optimization</strong>: Approximate COUNT(DISTINCT user_id) on billion-row event tables when an exact count is unnecessary for the product decision.</li>
            <li><strong>Pair with Bloom filters</strong>: Use a Bloom filter for &quot;have we seen this key before?&quot; (membership) and HyperLogLog for &quot;how many unique keys total?&quot; (cardinality), as complementary tools in the same probabilistic toolkit.</li>
          </ul>
        </div>
      )
    }
  ]
};
