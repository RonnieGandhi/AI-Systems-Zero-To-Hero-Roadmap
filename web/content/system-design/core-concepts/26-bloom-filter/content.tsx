import type { ConceptContent } from "@/content/content-types";
import { ContentTable, FlowList, Formula, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Probabilistic Data Structures";
export const summary = "Trade exact answers for bounded memory with Bloom membership filters, Count-Min frequency sketches, and HyperLogLog cardinality estimates—only where the error contract is safe.";

const membershipOutcomes = [
  {
    "Filter answer": "Any selected bit is 0",
    "What it proves": "The key was never inserted into this intact filter. A false negative would require lost, stale, or corrupted filter state.",
    "Next action": "Skip the SSTable, cache lookup, or exact seen-URL check.",
  },
  {
    "Filter answer": "All selected bits are 1",
    "What it proves": "The key may have been inserted, or unrelated keys may have set those bits.",
    "Next action": "Consult authoritative state when correctness depends on membership; otherwise pay the speculative lookup.",
  },
];

const structureChoices = [
  {
    Question: "Have I seen this key?",
    Structure: "Bloom filter",
    "Error and state cost": "False positives, no false negatives while state is intact; about 9.6 bits/key at 1% false positives.",
  },
  {
    Question: "How often did this key occur?",
    Structure: "Count-Min Sketch",
    "Error and state cost": "Collisions overcount, never undercount with nonnegative increments; fixed counter matrix.",
  },
  {
    Question: "How many distinct keys occurred?",
    Structure: "HyperLogLog",
    "Error and state cost": "Statistical relative error in either direction; fixed registers, mergeable across shards.",
  },
  {
    Question: "Which exact keys or counts are authoritative?",
    Structure: "Hash map, index, or database",
    "Error and state cost": "Exact after normal storage semantics; memory grows with retained keys and values.",
  },
];

export const content: ConceptContent = {
  slug: "26-bloom-filter",
  title,
  summary,
  order: 26,
  sections: [
    {
      type: "section-1",
      title: "1. Buy a cheap rejection, not an approximate fact",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>A Bloom filter is a bit array plus <Formula inline>k</Formula> hash mappings. Inserting a key sets its <Formula inline>k</Formula> bits; querying tests the same positions. Its value is the definite negative: one zero bit can avoid a disk seek or database query without storing the key itself.</p>
          <p>The positive answer is only an admission hint. For an LSM read, a false positive merely wastes an SSTable lookup. For crawler deduplication, treating a false positive as “already crawled” silently drops a new URL, so a positive must be checked against the exact seen-URL store. Never use a probabilistic yes as proof of account existence, authorization, uniqueness, or payment ownership.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Put the exact check behind the filter",
      icon: "↗",
      content: (
        <div className="stack-md">
          <FlowList
            items={[
              { title: "Normalize the key.", children: "Canonicalize URLs or identifiers before hashing. Otherwise equivalent inputs occupy different bits and the same logical item can produce a false negative." },
              { title: "Insert on the authoritative event.", children: "Set every selected bit when the key is admitted to the set. Keep the filter's definition aligned with the exact store: discovered, queued, and crawled are different sets." },
              { title: "Test every selected bit.", children: "Stop at the first zero. If all are one, the answer is maybe-present, not present." },
              { title: "Resolve a positive as required.", children: "A speculative cache or SSTable lookup can proceed directly; a decision that discards new work needs exact confirmation." },
              { title: "Recover and rebuild.", children: "Persist or checkpoint the bit array where restart cost matters. Rebuild from authoritative keys after loss, then atomically swap generations." },
            ]}
          />
          <ContentTable headers={["Filter answer", "What it proves", "Next action"]} rows={membershipOutcomes} />
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Size from insertions and tolerable waste",
      icon: "∑",
      content: (
        <div className="stack-md">
          <FormulaList
            items={[
              { label: "Bits required", formula: String.raw`m = -\frac{n\ln p}{(\ln 2)^2}` },
              { label: "Optimal hash count", formula: String.raw`k = \frac{m}{n}\ln 2` },
              { label: "Approximate false-positive rate", formula: String.raw`p \approx \left(1-e^{-kn/m}\right)^k` },
            ]}
          />
          <p>At a 1% target, <Formula inline>{String.raw`m/n \approx 9.585`}</Formula> bits and <Formula inline>{String.raw`k \approx 7`}</Formula>. One million entries need about 1.20 MB; 100 billion need about 120 GB before allocator, replication, and sharding overhead. At 0.1%, the target rises to about 14.4 bits/key and ten hashes. These are raw bit-array sizes, not a promise about a particular product.</p>
          <p>The optimal filter is roughly half filled with ones at design capacity. Inserting beyond <Formula inline>n</Formula> increases collision probability; it does not create a hard capacity error. Monitor actual insertions and estimated fill, then build a larger generation before accuracy misses the design target.</p>
          <p>Two base hashes can derive the positions with <Formula inline>{String.raw`g_i(x)=h_1(x)+i h_2(x) \pmod m`}</Formula>. Use well-distributed non-cryptographic hashes unless adversarial inputs require keyed hashing; cryptographic strength alone does not fix poor sizing.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Deletion, expiration, and recovery change the structure",
      icon: "△",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-2">
            <li><strong>Standard Bloom deletion is unsafe.</strong> Clearing one key&rsquo;s bits can clear bits shared by another key and introduce false negatives. Use a counting filter with overflow handling, a quotient/cuckoo-style alternative, or rebuild.</li>
            <li><strong>Expiring sets need generations.</strong> Maintain active and building filters for time windows, rotate them, and query all generations that still represent live data. A single ever-growing filter cannot model a sliding set by itself.</li>
            <li><strong>Missing updates invert the contract.</strong> A replica that misses inserts can return false negatives. Construct and replicate filters from the same ordered mutations as the exact set, or treat an uncertain filter as bypass-only until repaired.</li>
            <li><strong>Sharding needs stable ownership.</strong> Partition by a canonical key and route insert and query identically. Resharding requires rebuilding or redistributing filters; checking only the wrong shard is not a valid global negative.</li>
            <li><strong>Memory is still finite.</strong> A distributed filter consumes RAM and rebuild bandwidth. For a small working set or common positive lookups, an exact hash set may be simpler and faster overall.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Frequency and cardinality are different questions",
      icon: "▦",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Question", "Structure", "Error and state cost"]} rows={structureChoices} />
          <p>A Count-Min Sketch increments one counter in each of <Formula inline>d</Formula> rows and returns the minimum selected counter. With nonnegative updates, collisions only inflate counts. For width <Formula inline>w</Formula> and depth <Formula inline>d</Formula>, a conventional bound is error at most <Formula inline>{String.raw`\varepsilon N`}</Formula> with probability at least <Formula inline>{String.raw`1-\delta`}</Formula>, using <Formula inline>{String.raw`w=\lceil e/\varepsilon\rceil`}</Formula> and <Formula inline>{String.raw`d=\lceil\ln(1/\delta)\rceil`}</Formula>.</p>
          <p>That one-sided error is useful for finding heavy hitters, but it does not make approximate counts safe for billing or a strict rate limit: a collision can reject a customer who is actually below the threshold. Exact counters remain appropriate when their key space fits comfortably.</p>
          <p>HyperLogLog hashes identifiers into registers and estimates cardinality from hash-prefix statistics. Standard error is approximately <Formula inline>{String.raw`1.04/\sqrt{m}`}</Formula> for <Formula inline>m</Formula> registers; 16,384 registers give about 0.81%. Redis documents a roughly 12 KB dense HLL representation, not a universal size for every implementation. Use it for reach or unique-visitor estimates, not exact financial reconciliation.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Repository designs put the error on different paths",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>The <Link prefetch={false} href="/system-design/problems/03-key-value-store" className="content-internal-link">Key-Value Store</Link> checks per-SSTable filters before sparse-index and data-block reads, where a false positive only wastes I/O. The <Link prefetch={false} href="/system-design/problems/13-web-crawler" className="content-internal-link">Web Crawler</Link> follows a filter positive with an exact Cassandra lookup so a new URL is not lost. Its roughly 120 GB filter is sharded infrastructure, not a single process&rsquo;s bit array.</p>
          <p><Link prefetch={false} href="/system-design/problems/14-top-k-rankings" className="content-internal-link">Top-K Rankings</Link> compares exact counters with Count-Min state and uses a candidate heap for the visible board; <Link prefetch={false} href="/system-design/problems/43-trending-topics" className="content-internal-link">Trending Topics</Link> applies the same approximate-frequency family to velocity. <Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing and Query Optimization</Link> covers the disk structures these filters protect, while <Link prefetch={false} href="/system-design/technologies/redis-as-derived-state" className="content-internal-link">Redis as derived state</Link> covers native probabilistic counters and rebuildable state.</p>
        </div>
      ),
    },
  ],
};
