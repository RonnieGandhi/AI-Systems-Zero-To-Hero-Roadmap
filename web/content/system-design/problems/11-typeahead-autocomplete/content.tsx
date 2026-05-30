import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, flinkStreamingAscii } from "./ascii";

const capacityRows = [
  { metric: "DAU", calculation: "Given", value: "500M" },
  { metric: "Searches / day", calculation: "500M DAU × 10", value: "5B" },
  { metric: "Autocomplete requests / search", calculation: "Given", value: "6 (avg 6 keystrokes before selecting)" },
  { metric: "Autocomplete requests / day", calculation: "5B searches × 6", value: "30B" },
  { metric: "Autocomplete requests / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "~350K" },
  { metric: "Unique query terms", calculation: "Given", value: "1B" },
  { metric: "Avg query length", calculation: "Given", value: "20 characters" },
  { metric: "Trie storage (with counts)", calculation: "Given", value: "~50 GB" },
];

const ftRows = [
  { concern: "Trie server crash", solution: "Stateless; LB routes to healthy instances. New instance loads trie from S3" },
  { concern: "Trie build failure", solution: "Servers keep serving old trie; alert ops. Fallback: serve last known good trie" },
  { concern: "Stale suggestions", solution: "Acceptable: users get suggestions from 15-60 min ago" },
  { concern: "S3 unavailable", solution: "Trie blob cached locally on each server; survives S3 outage" },
  { concern: "Data pipeline lag", solution: "Trending topics appear with slight delay; fallback to existing trie data" },
];



const commonApiErrors = buildApiErrorsForProblem("11-typeahead-autocomplete");
export const content: ProblemContent = {
  slug: "11-typeahead-autocomplete",
  category: "search",
  difficulty: "medium",
  stars: 3,
  title: "Design Google Typeahead / Autocomplete",
  order: 11,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li>As the user types, suggest top 5-10 matching search queries in real-time</li>
          <li>Suggestions ranked by popularity (search frequency)</li>
          <li>Support prefix matching (typing "sys" {'\u2192'} "system design", "system architecture")</li>
          <li>Update suggestions based on new/trending search data</li>
          <li>Handle multi-language queries</li>
          <li>Personalized suggestions (based on user's search history: optional)</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Ultra-Low Latency</strong>: Suggestions must appear within 50-100 ms</li>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Scalability</strong>: Handle 100K+ autocomplete requests/sec</li>
          <li><strong>Freshness</strong>: New trending terms appear within minutes to hours</li>
          <li><strong>Consistency</strong>: Eventual consistency acceptable (slightly stale suggestions OK)</li>
          <li><strong>Fault Tolerant</strong>: System degrades gracefully (show slightly stale suggestions)</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Trie Data Structure: The Core Algorithm</h3>
            <p><strong>Standard Trie</strong>:</p>
            <p>A trie node stores a character, a count of how many times the full path forms a top query, and child pointers. For the prefix "sy", the path traverses root {'\u2192'} s {'\u2192'} y and exposes completions like:</p>
            <ul>
              <li>"system": count 50,000</li>
              <li>"system design": count 20,000</li>
              <li>"system architecture": count 5,000</li>
            </ul>
            <p>Each node caches its top-3 completions so a prefix lookup is O(prefix length), not a subtree traversal. On write, the counts propagate upward and the cached top-3 lists are refreshed asynchronously.</p>
            <CodeBlock language="text" code={"Root\n\u2514\u2500\u2500 s\n    \u2514\u2500\u2500 y\n        \u2514\u2500\u2500 s\n            \u2514\u2500\u2500 t\n                \u2514\u2500\u2500 e\n                    \u2514\u2500\u2500 m (\u2605 \"system\" count=50000)\n                        \u2514\u2500\u2500 d \u2192 e \u2192 s \u2192 i \u2192 g \u2192 n (\u2605 \"system design\" count=20000)\n                        \u2514\u2500\u2500 a \u2192 r \u2192 c \u2192 h (\u2605 \"system architecture\" count=5000)"} />
            <p><strong>Optimization 1: Store Top-K results at each node</strong>: At each trie node, pre-compute and cache the top 10 most popular completions. When user types "sys" {'\u2192'} go to node 's' {'\u2192'} 'y' {'\u2192'} 's' {'\u2192'} return pre-cached top 10. Avoids traversing the entire subtree at query time {'\u2192'} O(prefix_length) lookup.</p>
            <CodeBlock language="text" code={"Node 'sys':\n  top_10: [\n    (\"system design\", 20000),\n    (\"system architecture\", 5000),\n    (\"system requirements\", 3000),\n    ...\n  ]"} />
            <p><strong>Optimization 2: Compressed Trie (Radix Tree / Patricia Trie)</strong>: Merge nodes with single children: s {'\u2192'} y {'\u2192'} s {'\u2192'} t {'\u2192'} e {'\u2192'} m becomes "system" as one node. Reduces memory by 50-70%.</p>
            <p><strong>Optimization 3: Trie Serialization</strong>: Serialize trie as a flat byte array for compact storage and fast loading. Use memory-mapped files for instant startup.</p>
          </section>
          <section>
            <h3>Offline Data Pipeline</h3>
            <ul>
              <li><strong>Search Logs</strong>: Every search query logged with timestamp, user_id (anonymized), location</li>
              <li><strong>Kafka</strong>: Buffers search events</li>
              <li><strong>Flink/Spark Aggregation</strong>: Count query frequency in sliding windows (hourly, daily, weekly). Apply decay function: score = {'\u03a3'} (count_i {'\u00d7'} decay^(age_in_hours)). Recent queries weigh more than old ones. Filter: Remove queries with {'<'} 5 occurrences (noise), profanity, PII. Output: <code>query_string {'\u2192'} popularity_score</code> to Aggregated Query DB</li>
              <li><strong>Trie Builder</strong>: Read aggregated query-score pairs. Build trie in memory. At each node, compute top-K descendants. Serialize to binary blob {'\u2192'} upload to S3. Frequency: Rebuild every 15 minutes (trending) or hourly (stable)</li>
            </ul>
          </section>
          <section>
            <h3>Autocomplete Service</h3>
            <ul>
              <li>Stateless: Each server loads the trie blob into memory on startup</li>
              <li>Trie refresh: New trie blob published to S3 {'\u2192'} servers poll every N minutes {'\u2192'} atomically swap old trie with new trie (double-buffering)</li>
              <li>Lookup: trie.search(prefix) {'\u2192'} returns pre-cached top 10 suggestions in O(prefix_length)</li>
              <li>Scaling: Horizontally scale by adding servers (each holds a full copy of the trie). For very large tries: shard by first character(s) of the query</li>
            </ul>
          </section>
          <section>
            <h3>CDN Caching</h3>
            <ul>
              <li>Popular prefixes ("how to", "what is", "why") are cached at CDN edge</li>
              <li>TTL: 1 hour (popularity is relatively stable for common prefixes)</li>
              <li>Cache key: <code>autocomplete:{'\u007b'}prefix{'\u007d'}</code></li>
              <li>Impact: 30-50% of autocomplete requests served from CDN</li>
            </ul>
          </section>
          <section>
            <h3>Client-Side Optimizations</h3>
            <ul>
              <li><strong>Debouncing</strong>: Only send request after 100-200 ms of no typing (reduces 70% of requests)</li>
              <li><strong>Local cache</strong>: Cache previous responses. "syst" {'\u2192'} "syste" {'\u2192'} reuse results from "syst" client-side</li>
              <li><strong>Prefetch</strong>: After showing suggestions for "sys", prefetch "syst", "sysa", etc. in background</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Autocomplete</h3>
            <CodeBlock language="http" code={"GET /api/v1/autocomplete?q=system+des&limit=10&lang=en\nResponse: 200 OK\n{\n  \"suggestions\": [\n    {\"query\": \"system design\", \"score\": 20000},\n    {\"query\": \"system design interview\", \"score\": 15000},\n    {\"query\": \"system design primer\", \"score\": 8000},\n    {\"query\": \"system design patterns\", \"score\": 5000},\n    {\"query\": \"system design basics\", \"score\": 3000}\n  ]\n}"} />
          </section>
          <section>
            <h3>Log Search (Internal)</h3>
            <CodeBlock language="http" code={"POST /api/v1/search-log (internal)\n{\n  \"query\": \"system design\",\n  \"user_id\": \"anon-hash\",\n  \"timestamp\": \"2026-03-13T10:00:00Z\",\n  \"location\": \"US\"\n}"} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>

        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>In-Memory Trie Node</h3>
            <CodeBlock language="java" code={"class TrieNode {\n    Map<Character, TrieNode> children;   // or array[26] for ASCII lowercase\n    boolean isEnd;                        // marks a complete query\n    List<Pair<String, Long>> topK;       // pre-cached top-K suggestions with scores\n}"} />
          </section>
          <section>
            <h3>Aggregated Query DB (Cassandra / DynamoDB)</h3>
            <CodeBlock language="sql" code={"-- Stores aggregated query frequencies\nKey:    query_string (partition key)\nValue:  {\n          hourly_count: 500,\n          daily_count: 5000,\n          weekly_count: 25000,\n          score: 15234.5,         -- weighted score with decay\n          last_updated: timestamp\n        }"} />
          </section>
          <section>
            <h3>Kafka Topic: search-events</h3>
            <CodeBlock language="json" code={"{\n  \"query\": \"system design\",\n  \"user_id\": \"anon-hash-uuid\",\n  \"timestamp\": \"2026-03-13T10:00:00Z\",\n  \"country\": \"US\",\n  \"language\": \"en\",\n  \"result_count\": 1250000\n}"} />
          </section>
          <section>
            <h3>Trie Blob (Serialized Binary Format)</h3>
            <CodeBlock language="text" code={"Header: { version, node_count, total_queries, built_at }\nNodes:  [ { char, is_end, child_count, child_offsets[], topK[] } ]\nStrings: [ offset \u2192 query_string ]"} />
            <ul>
              <li>Stored in S3, ~5-50 GB depending on query corpus</li>
              <li>Memory-mapped for fast loading</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftRows}
          />
          <section>
            <h3>Specific: Trie Hot-Swap Without Downtime</h3>
            <ol>
              <li>New trie blob built and uploaded to S3</li>
              <li>Each server has two trie slots (A and B): double buffering</li>
              <li>Server loads new trie into inactive slot (B) while serving from active slot (A)</li>
              <li>Atomic pointer swap: active = B. Old trie (A) is garbage collected</li>
              <li>Zero downtime, zero latency spike during refresh</li>
            </ol>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Handling Trending / Breaking News</h3>
            <ul>
              <li>Standard trie rebuild (hourly) is too slow for breaking news</li>
              <li><strong>Solution</strong>: Maintain a small "trending overlay" trie updated every 5 minutes</li>
              <li>At query time: merge results from main trie + trending trie</li>
              <li>Trending trie is built from Flink real-time stream (last 1-hour window)</li>
            </ul>
          </section>
          <section>
            <h3>Personalized Suggestions</h3>
            <ul>
              <li>Augment global suggestions with user's own search history</li>
              <li>Client stores recent 100 queries locally {'\u2192'} searched client-side first</li>
              <li>Merge: Show 2-3 personalized + 7-8 global suggestions</li>
              <li><strong>Privacy</strong>: Personalized suggestions computed client-side (no server-side history needed)</li>
            </ul>
          </section>
          <section>
            <h3>Multi-Language Support</h3>
            <ul>
              <li>Separate trie per language (detected from user's locale or keyboard input)</li>
              <li>CJK (Chinese, Japanese, Korean): Tokenization differs: use n-gram based approach instead of character trie</li>
            </ul>
          </section>
          <section>
            <h3>Handling Offensive / Sensitive Queries</h3>
            <ul>
              <li>Blocklist of offensive terms: filtered out of suggestions</li>
              <li>PII detection: Don't suggest queries containing email addresses, phone numbers, SSNs</li>
              <li>Legal/DMCA: Remove specific queries upon legal request</li>
            </ul>
          </section>
          <section>
            <h3>Sampling for Scale</h3>
            <ul>
              <li>Don't log/count every single search query</li>
              <li>Sample 1 in 10 (or 1 in 100) queries for frequency estimation</li>
              <li>Multiply counts accordingly: statistically valid for large-scale trends</li>
              <li>Reduces data pipeline cost by 10-100x</li>
            </ul>
          </section>
          <section>
            <h3>Spell Correction Integration</h3>
            <ul>
              <li>If no suggestions found for a prefix, try spelling correction</li>
              <li>Use edit distance (Levenshtein) to find closest matching prefix in trie</li>
              <li>"systm desi" {'\u2192'} "system desi" {'\u2192'} suggestions for "system design"</li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>State latency target first (&lt;100ms p99) — this forces an in-memory trie over database prefix queries.</li>
              <li>Describe the trie structure: each node stores top-K suggestions for its prefix, ranked by popularity or click-through rate.</li>
              <li>Shard tries by first character or prefix range across servers; replicate hot shards for read scaling.</li>
              <li>Update suggestions asynchronously via a stream of search logs — batch rebuilds nightly, incremental updates for trending queries.</li>
              <li>Add a CDN or edge cache layer for the most common prefixes ("a", "th", "the") to absorb global traffic spikes.</li>
              <li>Integrate personalization as a second signal blended with global popularity — keep the trie as fallback for cold users.</li>
              <li>Common pitfall: querying the database with <code>LIKE 'prefix%'</code> on every keystroke — full table scans cannot meet sub-100ms at scale.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Flink Streaming Aggregation for Trending Detection</h3>
            <p><strong>Problem:</strong> Hourly trie rebuild is too slow for breaking news. "earthquake in Tokyo" happens at 2:15 PM {'\u2192'} must appear in suggestions by 2:20 PM.</p>
            <p><strong>Exactly-once guarantees:</strong> Flink checkpointing (every 30s) + Kafka transactional producer. On failure: Flink restores from checkpoint, replays Kafka from offset: no duplicate counts, no lost events.</p>
            <AsciiDiagram diagram={flinkStreamingAscii} />
          </section>
          <section>
            <h3>Decay Function Scoring: Worked Example</h3>
            <p>Recent searches should weigh more than old searches. Exponential decay: score = {'\u03a3'} count_i {'\u00d7'} decay^(age_in_hours) with decay = 0.97 (lose 3% weight per hour). Smoother than linear decay which has an abrupt cutoff at T hours.</p>
            <p>Tuning the decay rate: 0.99 = very slow, 0.97 = moderate (default), 0.90 = fast. Different rates for different verticals: news queries decay=0.90, product queries decay=0.99.</p>
          </section>
          <section>
            <h3>Trie Sharding for Very Large Query Corpuses</h3>
            <p><strong>Approach 1: Shard by first character(s)</strong>: simple routing but uneven shards and can't serve cross-shard suggestions.</p>
            <p><strong>Approach 2: Full trie replicated on every server</strong>: each server can answer any query. 50 GB {'\u00d7'} 20 servers = 1 TB RAM total. This is the preferred approach: 50 GB RAM is cheap and the operational simplicity is worth it.</p>
            <p><strong>Approach 3: Two-level trie</strong>: Level 1 (all servers): top 100K queries (fits in 1 GB) covers 80%+ of requests. Level 2 (sharded): long-tail queries. Fast for common queries but higher latency for rare queries.</p>
          </section>
        </div>
      ),
    },
  ],
};
