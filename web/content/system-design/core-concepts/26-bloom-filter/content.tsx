import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2, diagram3, diagram4, diagram5 } from "./ascii";

export const title = "Bloom Filter";
export const summary = "Cache penetration is a classic problem: an attacker queries non-existent keys → every request misses cache → hits the database → DB overload. Bloom filters a...";

const tableData_0 = [
  {
    "parameter": "**Bit array size**",
    "symbol": "\\`m\\`",
    "what_it_means": "Memory used"
  },
  {
    "parameter": "**Number of elements**",
    "symbol": "\\`n\\`",
    "what_it_means": "How many items you expect to insert"
  },
  {
    "parameter": "**Number of hash functions**",
    "symbol": "\\`k\\`",
    "what_it_means": "How many bits to set/check per element"
  },
  {
    "parameter": "**False positive rate**",
    "symbol": "\\`p\\`",
    "what_it_means": "Probability of \"yes\" when item not in set"
  }
];

const tableData_1 = [
  {
    "bits_per_element__m_n": "4",
    "false_positive_rate": "~15%"
  },
  {
    "bits_per_element__m_n": "8",
    "false_positive_rate": "~2%"
  },
  {
    "bits_per_element__m_n": "10",
    "false_positive_rate": "~1%"
  },
  {
    "bits_per_element__m_n": "13",
    "false_positive_rate": "~0.1%"
  },
  {
    "bits_per_element__m_n": "17",
    "false_positive_rate": "~0.01%"
  }
];

const tableData_2 = [
  {
    "data_structure": "**Bloom Filter**",
    "memory": "Very low (~10 bits/element)",
    "false_positives": "Configurable (e.g., 1%)",
    "deletion": "No",
    "use": "Cache penetration, crawler URL dedup"
  },
  {
    "data_structure": "**Counting Bloom**",
    "memory": "Low (~40 bits/element)",
    "false_positives": "Configurable",
    "deletion": "Yes",
    "use": "Rate limiting, counting distinct items"
  },
  {
    "data_structure": "**Cuckoo Filter**",
    "memory": "Very low (~8 bits/element)",
    "false_positives": "Configurable",
    "deletion": "Yes",
    "use": "Similar to Bloom but supports deletion"
  },
  {
    "data_structure": "**Hash Set**",
    "memory": "High (~100+ bytes/element)",
    "false_positives": "None",
    "deletion": "Yes",
    "use": "When exact membership needed"
  },
  {
    "data_structure": "**Hash Table**",
    "memory": "Very high",
    "false_positives": "None",
    "deletion": "Yes",
    "use": "Full key-value store"
  }
];

const tableData_3 = [
  {
    "trap": "Treating \"yes\" as definite",
    "why_it_kills_you": "False positives mean you must verify with the source-of-truth",
    "how_to_avoid": "\"Bloom filter says 'possibly present' → we query DB to confirm. The value is eliminating 99% of DB queries.\""
  },
  {
    "trap": "Not tuning size",
    "why_it_kills_you": "\"Just use a Bloom filter\" — but how big?",
    "how_to_avoid": "\"1M expected elements at 1% FP rate → m ≈ 9.6M bits ≈ 1.2 MB. k ≈ 7 hash functions.\""
  },
  {
    "trap": "Forgetting that Bloom filters grow stale",
    "why_it_kills_you": "Added to DB but Bloom filter not updated → false negatives (filter says \"no\" but DB has it)",
    "how_to_avoid": "Periodically rebuild from source-of-truth; or use incremental update"
  },
  {
    "trap": "Using for delete-heavy workloads",
    "why_it_kills_you": "Cannot delete from standard Bloom filter; count becomes inaccurate",
    "how_to_avoid": "Use Counting Bloom filter or Cuckoo filter"
  },
  {
    "trap": "No hash function selection",
    "why_it_kills_you": "Cryptographic hash (SHA-256) is slow for millions of ops/sec",
    "how_to_avoid": "Use fast non-cryptographic hashes: MurmurHash3, xxHash, double-hashing technique"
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
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>Cache penetration is a classic problem: an attacker queries non-existent keys {"\u2192"} every request misses cache {"\u2192"} hits the database {"\u2192"} DB overload. Bloom filters are the standard defense. this is critical to analyze whether you understand probabilistic data structures and can trade off accuracy for memory efficiency. The mental model: "I can tell you if something is DEFINITELY not present with 100% certainty, using negligible memory."</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>A Bloom filter is a space-efficient probabilistic data structure for set membership:</p>
          <ul>
  <li><strong>Returns</strong>: "definitely NOT in set" or "possibly in set"</li>
  <li><strong>No false negatives</strong> (if it says no, it's truly not there)</li>
  <li><strong>Possible false positives</strong> (it might say yes when the item is not there)</li>
  <li><strong>Cannot delete</strong> items (standard Bloom filter; counting Bloom filter variant supports deletion)</li>
</ul>
          <h3>How It Works</h3>
          <AsciiDiagram diagram={diagram1} />
          <h3>The Math</h3>
          <ContentTable headers={["Parameter","Symbol","What It Means"]} rows={tableData_0} />
          <CodeBlock language="text" code={"Optimal k = (m/n) × ln(2)\n\nAt optimal k, p ≈ (0.6185)^(m/n)\n\nTo achieve false positive rate p, you need:\n  m/n ≈ -1.44 × log₂(p) bits per element"} />
          <ContentTable headers={["Bits per element (m/n)","False positive rate"]} rows={tableData_1} />
          <p><strong>Practical sizes</strong>:</p>
          <ul>
  <li>1 million items at 1% FP rate {"\u2192"} ~1.2 MB (10 bits/element)</li>
  <li>100 million items at 1% FP rate {"\u2192"} ~120 MB</li>
  <li>1 billion items at 0.1% FP rate {"\u2192"} ~1.6 GB</li>
</ul>
          <h3>production Use Cases</h3>
          <h3>1. Cache Penetration Prevention</h3>
          <AsciiDiagram diagram={diagram2} />
          <p>Without Bloom filter: every random key miss {"\u2192"} DB query {"\u2192"} cache write of "null" {"\u2192"} wasteful.</p>
          <p>With Bloom filter: 99% of non-existent keys filtered at ~1 MB memory cost.</p>
          <h3>2. Web Crawler — URL Seen Check</h3>
          <AsciiDiagram diagram={diagram3} />
          <h3>3. Typeahead / Search — Term Existence</h3>
          <AsciiDiagram diagram={diagram4} />
          <h3>4. Distributed Database — SSTable Key Check</h3>
          <AsciiDiagram diagram={diagram5} />
          <h3>Counting Bloom Filter — Deletion Support</h3>
          <p>Standard Bloom filter: can't delete because resetting a bit might affect another key that also hashed to that bit.</p>
          <p>Counting Bloom filter: instead of a bit, store a counter per position.</p>
          <ul>
  <li>Insert: increment counters at hash positions</li>
  <li>Delete: decrement counters at hash positions</li>
  <li>Check: all counters &gt; 0 {"\u2192"} possibly present; any counter = 0 {"\u2192"} definitely absent</li>
</ul>
          <p><strong>Cost</strong>: 4× to 8× the memory of a standard Bloom filter (counters are 4–8 bits each instead of 1 bit).</p>
          <h3>Bloom Filter vs Alternatives</h3>
          <ContentTable headers={["Data Structure","Memory","False Positives","Deletion","Use"]} rows={tableData_2} />
        </div>
      ),
    },
    {
      type: "section-3",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_3} />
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
  <li><strong>URL Shortener</strong> (Problem 1): Bloom filter to check if short code already exists; avoids DB lookup for unique codes</li>
  <li><strong>Distributed Cache</strong> (Problem 3): Bloom filter for cache penetration prevention</li>
  <li><strong>Typeahead</strong> (Problem 12): Bloom filter to check term existence before trie lookup</li>
  <li><strong>Search Engine</strong> (Problem 11): Bloom filter on each index segment to skip irrelevant shards</li>
  <li><strong>Web Crawler</strong> (Problem 13): URL deduplication at scale</li>
  <li><strong>Key-Value Store</strong> (Problem 10): Bloom filter on SSTables to reduce read amplification in LSM-tree</li>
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
  <li>Bloom filter = "definitely NOT present" or "possibly present." No false negatives.</li>
  <li>Insert: hash to k positions {"\u2192"} set bits. Check: if all k bits set {"\u2192"} possibly present.</li>
  <li>False positive rate p: requires ~1.44 × log₂(1/p) bits per element</li>
  <li>Typical: 10 bits/element {"\u2192"} ~1% FP rate. 13 bits/element {"\u2192"} ~0.1% FP rate.</li>
  <li>Primary use case: eliminate expensive negative lookups (cache penetration, DB reads)</li>
  <li>Cannot delete from standard Bloom; use Counting Bloom or Cuckoo Filter</li>
  <li>Must rebuild periodically from source-of-truth to stay current</li>
  <li>Hash: MurmurHash3/xxHash; NOT cryptographic (too slow)</li>
</ul>
        </div>
      ),
    },
  ],
};
