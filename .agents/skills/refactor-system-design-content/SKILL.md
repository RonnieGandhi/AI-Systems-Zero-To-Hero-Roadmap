---
name: refactor-system-design-content
description: Standardized workflow and quality guidelines for refactoring system design problem and core concept articles to eliminate cryptic #number references, establish direct anchored internal links, fix inverted heading-paragraph hierarchies, upgrade code blocks with accurate syntax highlighting and clean styling, eliminate choppy prose and telegraphic sentence fragments, and strictly preserve 100% of technical depth.
---

# Refactor System Design Content

This skill defines the official, generalized workflow and editorial guidelines for upgrading High-Level System Design (HLD) problem and core concept articles across the platform.

---

## Core Objectives & Guidelines

### 1. Eliminate Prose Choppiness & Telegraphic Fragments (Fluency & Flow)
A critical goal of refactoring is making the content read as authoritative, polished, professional engineering prose rather than choppy raw notes or AI-generated shorthand:

- **Eliminate AI Em-Dashes (`—`) in Running Text**:
  - *Choppy*: `For a Dynamo-style store, your interviewer cares about availability under partition — not ACID transactions.`
  - *Fluent*: `For a Dynamo-style store, interviewers care about availability under partition rather than heavy ACID transactions.`
  - *Choppy*: `LSM engine is why this store handles write-heavy workloads — walk through write and read paths.`
  - *Fluent*: `The LSM engine enables high write throughput by converting random writes into sequential disk operations.`

- **Eliminate Semicolon Splices (`;`) in English Prose**:
  - *Choppy*: `Choose LSM for write-heavy KV at scale; B-tree for read-heavy with moderate writes.`
  - *Fluent*: `Choose LSM for write-heavy KV at scale, and B-tree for read-heavy workloads with moderate writes.`
  - *Choppy*: `Walk through Consistent Hashing with virtual nodes; interviewers expect you to explain rebalancing.`
  - *Fluent*: `Walk through Consistent Hashing with virtual nodes first, because interviewers expect you to explain rebalancing when nodes join or leave.`

- **Transform Telegraphic Arrow Chains (`→`) into Coherent Steps**:
  - *Choppy*: `If Bloom filter says "maybe" → check SSTable's sparse index → locate data block → read and decompress`
  - *Fluent*: `If the Bloom filter says "maybe", consult the SSTable's sparse index to locate the data block offset, then read and decompress the block.`
  - *Choppy*: `If roots match → replicas are identical, done`
  - *Fluent*: `If roots match, replicas are identical and reconciliation is complete.`

- **Maintain Concise, High-Signal Style**:
  - Eliminating choppiness does **NOT** mean bloating bullet points into paragraphs. Keep bullet points punchy and direct, but ensure they form complete, grammatically sound clauses with proper connectors (*because*, *which*, *when*, *so that*).

---

### 2. Code Block Styling & Semantic Language Tagging (High Weightage)
Upgrading code blocks with proper language tagging and clean comment formatting unlocks the UI language badge (`TYPESCRIPT`, `JSON`, `YAML`, `SQL`, `HTTP`), interactive `Copy` button, and Prism theme syntax highlighting.

- **Standardize API Signatures (`language="typescript"`)**:
  - Convert unformatted pseudo-signatures into clean, typed function signatures with standard `//` comments:
    ```typescript
    // Store a key-value pair; context contains version vector and consistency level
    put(key: bytes, value: bytes, context: Context): void;

    // Retrieve value and causal metadata for conflict resolution
    get(key: bytes, consistency: Level): { value: bytes; context: Context };

    // Remove a key-value pair by writing a tombstone deletion marker
    delete(key: bytes, context: Context): void;
    ```
  - *Rule*: Keep natural domain types (`bytes`, `Context`, `Level`, `Ack`, `Range`, `number`, `string`). Do **not** over-engineer into artificial SDK types (`Uint8Array`, `Promise<Ack>`) unless the article specifically showcases SDK code.

- **Language Mapping Matrix**:
  | Content Type | Target `language` | Why & Visual Result |
  | :--- | :--- | :--- |
  | **API Signatures & Interfaces** | `language="typescript"` | Highlights function names, parameter types, return types, and `//` comments. Displays `TYPESCRIPT` header badge + copy button. |
  | **Key-Value Schemas & Memory Layouts** | `language="yaml"` | Highlights keys (`Data Structure:`, `Max Size:`) and values in distinct theme colors with `YAML` badge. |
  | **Paylod Envelopes & Metadata** | `language="json"` | Syntax highlights JSON keys, strings, numbers, and booleans with `JSON` badge. |
  | **Database Schemas & DDL** | `language="sql"` | Highlights SQL keywords (`CREATE TABLE`, `PRIMARY KEY`, `INDEX`) with `SQL` badge. |
  | **Cache Operations & CLI Commands** | `language="redis"` | Highlights Redis commands (`ZADD`, `ZREMRANGEBYSCORE`, `HMSET`) with `REDIS` badge. |
  | **Atomic Scripts** | `language="lua"` | Highlights production Lua scripts (`redis.call(...)`) with `LUA` badge. |
  | **Network Protocols & Headers** | `language="http"` | Highlights HTTP methods, statuses, and headers (`HTTP/1.1 429`, `Retry-After: 30`) with `HTTP` badge. |
  | **Shell & Terminal Invocations** | `language="bash"` | Highlights cURL and CLI utility commands with `BASH` badge. |
  | **ASCII Decision Trees & Byte Layouts** | `language="text"` | Plain text rendering for fixed-width byte offset tables (`| CRC (4B) | ... |`), trade-off checklists (`✓`, `✗`), and decision trees. |

- **When to Use `language="text"` vs Semantic Languages**:
  - Use `language="text"` strictly for visual ASCII diagrams, byte offset visualizations, and trade-off comparison checklists.
  - Use semantic languages whenever the block contains structured code, schemas, API contracts, queries, or configs.

---

### 3. Replace `#number` References with Direct Anchored Links
- **Eliminate raw `#number` syntax**: Never use raw `#number` (e.g., `#26`, `#02`, `#12`, `#42`, `#68`, `#110`) in prose, walkthroughs, or related section links.
- **Route to Canonical Paths**:
  - **Problems**: Route to `/system-design/problems/${slug}` (e.g., `/system-design/problems/01-url-shortener`, `/system-design/problems/27-distributed-cache`).
  - **Core Concepts**: Route to `/system-design/core-concepts/${slug}` (e.g., `/system-design/core-concepts/05-consistent-hashing`, `/system-design/core-concepts/07-cap-theorem-and-consistency-models`).
- **Standardized Link Styling**:
  - Import `Link` from `@/components/link`:
    ```tsx
    import Link from "@/components/link";
    ```
  - Standard internal link pattern:
    ```tsx
    <Link prefetch={false} href="/system-design/problems/01-url-shortener" className="content-internal-link">
      URL Shortener
    </Link>
    ```
  - **Do NOT wrap `<strong>` inside `<Link className="content-internal-link">`** because `.content-internal-link` already supplies `font-weight: 600` and the theme accent color.

---

### 4. Layout & Heading Hierarchy (Headings Before Paragraphs)
- **Heading-First Layout**: In all sections (`Component Deep Dives`, `Data Model`, `Fault Tolerance`, `Additional Considerations`, `Engineering Trade-offs`), the section or subsection title (`<h3>` or `<h4>`) **must come first**, followed immediately by its explanatory or lead `<p>` paragraph.
- **Fix Inverted Layouts**: If an existing file has an introductory `<p>` sitting *above* an `<h3>` or `<h4>` tag inside a `<section>`, move that `<p>` tag to sit **directly below** the heading.

---

- **Preserve Inline Comments & Annotations**:
  - Keep all helpful inline annotations (`// idempotency key`, `-- 90 days retention`, `# 128 partitions`) across code blocks to clarify payload properties, constraints, and operational defaults.

- **Data Model Schemas vs Deep Dive Topologies**:
  - In *Component Deep Dives*, showcase holistic system topologies, message flow queues, and consumer group design (`language="yaml"` or `text`).
  - In *Data Model*, provide the structured data representation for all entities, including database DDL (`sql`), key-value stores (`yaml`), and complete JSON message/payload schemas (`json`).

---

### 5. Strict Technical Preservation & Quantitative Integrity (Zero Loss)
Refactoring is strictly **non-destructive**. Never delete, compress, or summarize technical content:

- **Strict Zero-Number-Loss Directive**:
  - Every numerical metric, scale factor (`K`, `M`, `B`, `%`), timeout (`30s`, `5s`, `200ms`), port number (`80`, `443`), capacity estimation, and equation must be retained verbatim.
  - *Do not summarize or generalize numbers*: If the original text says `100M documents`, do not rephrase to *smaller corpora*; if the original mentions `360/480/720/1080`, keep every resolution number.
- **Preserve 100% of Calculations & Metrics**: Capacity estimations (QPS, throughput, storage math, node fleet calculations), byte sizes, and SLA/SLO metrics must remain untouched.
- **Preserve All Walkthrough Steps & Algorithms**: Numbered step-by-step flows (e.g., Coordinator write path steps 1–6, read path steps 1–5 with sub-steps a–d) must be preserved in full.
- **Preserve All Bullet Points & Edge Cases**: When rephrasing telegraphic notes into complete grammatical sentences, never drop edge-case bullets (e.g., OS-level push permission handling, token cleanup on uninstall, circuit breaker failure counts).
- **Preserve All Sub-sections & Scenarios**: Deep-dive subsections (e.g., Merkle trees, Bloom filters, tombstones, hot keys, compaction strategies) and concrete failure/partition traces must be retained completely.
- **Preserve Trade-off Breakdowns**: Keep all pros/cons comparisons, mitigations (e.g., HLC hybrid clocks, vector clock truncation), and interview recommendation notes.

---

## Step-by-Step Execution Workflow

1. **Pre-Flight Audit**:
   - Check if `import Link from "@/components/link";` is needed and import it.
   - Scan for `#` references to map all problem and concept links to canonical paths.
   - Identify code blocks and choose optimal syntax language tags (`typescript`, `yaml`, `json`, `sql`, `redis`, `lua`, `http`, `bash`, `python`, `text`).

2. **Heading & Section Alignment**:
   - Move any `<p>` descriptions placed above `<h3>` or `<h4>` titles inside `<section>` blocks to sit directly below their headings.

3. **Anti-Choppiness & Fluency Polish**:
   - Refactor running narrative prose paragraphs and bullet points to eliminate robotic em-dashes (`—`), semicolons (`;`), and telegraphic arrow chains (`→`).
   - Form smooth, coherent sentences while keeping the concise, bullet-driven technical signal.

4. **Code Block Formatting & Syntax Tagging**:
   - Format API contracts with `language="typescript"` and standard `//` comments.
   - Format schemas with `yaml`/`json`/`sql`, HTTP exchanges with `http`, mathematical ranking scripts with `python`, and keep ASCII diagrams in `text`.

5. **Linkification**:
   - Replace raw `#number` text and concept mentions in `Interview Walkthrough` or `Related Problems and Concepts` with `<Link prefetch={false} href="..." className="content-internal-link">`.

6. **Quantitative & Numerical Integrity Self-Audit**:
   - Verify that all capacity math, table rows, constants, byte counts, and architectural walkthrough metrics are 100% preserved with zero omissions.

7. **Post-Flight Verification**:
   - Run `npx tsc --noEmit` from `web/` to confirm zero type or build errors.
   - Run `bun run generate:readme && bun run generate:internal-links` if links or assets were updated.

---

## Canonical Slug Reference Table

### Core Problems (Reference)
- `01-url-shortener` → `/system-design/problems/01-url-shortener`
- `02-api-rate-limiter` → `/system-design/problems/02-api-rate-limiter`
- `03-key-value-store` → `/system-design/problems/03-key-value-store`
- `04-unique-id-generator` → `/system-design/problems/04-unique-id-generator`
- `05-notification-system` → `/system-design/problems/05-notification-system`
- `06-news-feed-system` → `/system-design/problems/06-news-feed-system`
- `07-real-time-chat` → `/system-design/problems/07-real-time-chat`
- `08-twitter-timeline` → `/system-design/problems/08-twitter-timeline`
- `13-web-crawler` → `/system-design/problems/13-web-crawler`
- `26-pastebin` → `/system-design/problems/26-pastebin`
- `27-distributed-cache` → `/system-design/problems/27-distributed-cache`
- `31-distributed-worker-queue` → `/system-design/problems/31-distributed-worker-queue`
- `32-distributed-message-broker` → `/system-design/problems/32-distributed-message-broker`
- `42-like-count-high-profile` → `/system-design/problems/42-like-count-high-profile`
- `68-flash-sale-system` → `/system-design/problems/68-flash-sale-system`
- `105-relational-database-postgresql` → `/system-design/problems/105-relational-database-postgresql`
- `110-api-gateway-kong` → `/system-design/problems/110-api-gateway-kong`

### Core Concepts (Reference)
- `01-back-of-the-envelope-estimation` → `/system-design/core-concepts/01-back-of-the-envelope-estimation`
- `04-scaling-0-to-1m-users` → `/system-design/core-concepts/04-scaling-0-to-1m-users`
- `05-consistent-hashing` → `/system-design/core-concepts/05-consistent-hashing`
- `06-sql-vs-nosql` → `/system-design/core-concepts/06-sql-vs-nosql`
- `07-cap-theorem-and-consistency-models` → `/system-design/core-concepts/07-cap-theorem-and-consistency-models`
- `08-replication-failover-and-leader-election` → `/system-design/core-concepts/08-replication-failover-and-leader-election`
- `09-sharding-and-partitioning` → `/system-design/core-concepts/09-sharding-and-partitioning`
- `12-caching-patterns-and-invalidation` → `/system-design/core-concepts/12-caching-patterns-and-invalidation`
- `13-redis-patterns-for-interview-systems` → `/system-design/core-concepts/13-redis-patterns-for-interview-systems`
- `23-wal-and-data-durability` → `/system-design/core-concepts/23-wal-and-data-durability`
- `26-bloom-filter` → `/system-design/core-concepts/26-bloom-filter`
- `27-merkle-tree` → `/system-design/core-concepts/27-merkle-tree`
- `28-gossip-protocol` → `/system-design/core-concepts/28-gossip-protocol`
- `31-system-design-interview-patterns` → `/system-design/core-concepts/31-system-design-interview-patterns`
- `32-api-contract-and-integration-design` → `/system-design/core-concepts/32-api-contract-and-integration-design`
