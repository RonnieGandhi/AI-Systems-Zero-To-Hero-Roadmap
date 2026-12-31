# The Design Round System Design curriculum workbench

This directory is internal editorial evidence for the HLD curriculum project. It is not registered as public content, indexed in search, or imported by production rendering. The original problem articles remain the source for Engineering Deep Dive.

## Method

1. Audit every one of the 119 existing designs at the decision level. The `briefs/` files record requirements, workload anchors, access patterns, invariants, components, technologies, failures, graph topology, and uncertainties.
2. Derive the curriculum from recurring decisions across those briefs, not from a reference site's topic catalog. A playbook earns a page when it recurs across designs or captures an important transferable correctness boundary.
3. Write Design Primitives, Technology Field Guides, and Design Playbooks before mass-producing Interview answers. Rendering and diagram infrastructure can be developed independently.
4. Apply the foundation to every Interview answer. Feed back genuinely reusable discoveries into the canonical guide and recheck affected designs. Keep one-off optimizations in the problem article.

The audit is evidence to validate, not an assumption that every existing architecture is correct. Preserve useful mechanisms and figures while resolving contradictions explicitly in the new Interview content.

## Native destinations

- **Design Primitives** (`/system-design/core-concepts`): the mechanism and correctness vocabulary behind design decisions. Existing URLs remain compatible.
- **Technology Field Guides** (listed on `/system-design/core-concepts`): workload-specific responsibilities, operating limits, guarantees, and alternatives for a technology class.
- **Design Playbooks** (listed on `/system-design/core-concepts`): compact decision aids for recurring engineering problems, with original examples and correctness boundaries.
- **Applied Designs** (`/system-design/problems`): the Interview answer and the complete Engineering Deep Dive for each problem.

The public connection is **Build this answer**: readers can start at a design and follow a specific choice back to its mechanism, or start with a playbook and compare its real applications.

## Catalog decision index

This index is the initial hypothesis to check against the completed 119-brief audit. Final guide boundaries are derived from the evidence, not fixed by this list.

| Decision family | Questions the foundation must answer | Catalog evidence to inspect |
| --- | --- | --- |
| Hot state and authority | What is authoritative? How large is the distinct working set? How are misses, expiry, invalidation, and hot keys bounded? | URL Shortener, Cache, Key-Value Store, News Feed, Presence |
| Exclusive ownership and safe retries | Who arbitrates a race? What happens if the response is lost? Which operation must be atomic? | Ticketing, Flash Sale, Wallet, Payment Gateway, Lock Manager |
| Live state delivery | Which clients need updates? How are connections, fan-out, offline catch-up, and ordering handled? | Chat, Live Comments, Collaborative Editing, Vehicle Tracking, Games |
| Work beyond a request | How is progress made durable? How do retries, scheduling, backpressure, cancellation, and completion work? | Job Scheduler, Worker Queue, Transcoding, CI/CD, Temporal |
| Payloads outside the API tier | How do clients upload and fetch large objects without proxying bytes through application servers? | Dropbox, Blob Storage, Video Streaming, Image Pipeline |
| Ordered facts and derived state | Which log is authoritative? How are projections rebuilt and external side effects made safe? | Banking Ledger, Event Sourcing, CDC, Exchange, Message Broker |
| Read assembly | Which results are materialized, fetched, or mixed at read time? How do celebrity/hot partitions behave? | News Feed, Twitter Timeline, Instagram, Follower Graph |
| Retrieval and ranking | How are candidates selected before scoring? Which freshness, relevance, and pagination guarantees matter? | Search Engine, Typeahead, Recommendations, Ad Prediction |
| Spatial and temporal locality | How are nearby or time-windowed records indexed without hot cells or unbounded histories? | Uber, Proximity, Maps, Metrics, Time-Series Database |
| Event windows and aggregation | How do late/duplicate events affect a window? Where is state checkpointed and replayed? | Analytics, Trending, Stream Processing, Flink workloads |
| Intelligence with resource limits | How are inference, retrieval, context, tools, cost, and unsafe execution isolated and observed? | LLM Chat, RAG, Vector DB, Coding Agents, Multi-Agent Orchestration |
| Control planes and membership | How are desired state, leases, leadership, failure detection, and reconciliation kept coherent? | ZooKeeper, Service Discovery, Kubernetes, Feature Flags |

## Interview editorial contract

An Interview answer is the preferred complete production design for a 45-minute discussion, not a beginner subset or an intentionally weak starting point. It contains scope, measurable constraints, decision-driving math, architecture and flows, APIs, data model/access patterns, critical mechanisms, failure behavior, and explicit trade-offs. It uses short, direct explanations and concrete examples. It does not require Engineering Deep Dive to make sense.

Every important choice needs a reason tied to this problem. Every FR must be visible in the API/model/flow, and every major NFR needs a corresponding mechanism. Do not repeat generic component definitions from a guide; link the relevant guide and explain this design's application.

Engineering Deep Dive preserves the full existing article, probes, evolution, operational material, ASCII diagrams, and recall card. It is for readers who want exhaustive implementation and operational exploration, not a seniority gate.

## Guide and diagram originality

Use original headings, article composition, examples, pattern boundaries, and visual layouts. Standard technical subjects naturally overlap across engineering education; do not reproduce another site's named curriculum, signature lesson sequence, rhetorical formulas, prose, or diagrams. Do not reuse the exploratory commit `9c7fac4` as an editorial template.

Architecture SVGs are generated from authored graph definitions. Nodes explain their responsibilities; arrows identify the request or data flow. Diagram layouts must be reviewed visually in both themes and on narrow screens, not accepted merely because an SVG exported.

## Review ledger

- Catalog briefs: pending completion of all ranges 01–119.
- Foundation guides: to be finalized from the completed decision evidence.
- Interview migration: pending foundation completion.
- Application feedback and unresolved contradictions: recorded here and in the relevant brief as they are reviewed.

## Completed catalog evidence and canonical guide map

All 119 existing problems now have compact reviewed briefs in `briefs/`. The following guide boundaries emerged across multiple ranges. They are The Design Round's native decision map, not a mirror of an external pattern catalog.

| Native guide | Evidence-backed responsibility |
| --- | --- |
| Keep Hot State Fast Without Losing the Truth | Durable authority, cached/derived reads, freshness and invalidation, working-set sizing, hot keys, miss admission, and recovery. |
| Make Retries Safe and Scarcity Enforceable | Idempotent commands, conditional state transitions, unique ownership, fencing, holds and their complete release/confirm lifecycle. |
| Preserve the Facts, Rebuild the Views | Transactional outbox/CDC, ordered facts, source versions, projection checkpoints, replay-safe sinks, and explicit read freshness. |
| Deliver Live State Without Confusing a Push for the Truth | Connection epochs, recipient scoping, lossy notification hints, sequence/timestamp guards, durable history or snapshot recovery. |
| Make Long Work Recoverable, Not Just Asynchronous | Job state machines, attempt leases, checkpoints, idempotent handlers, timer ownership, fairness, backpressure, and completion semantics. |
| Move Large Payloads Around the Request Tier | Direct multipart transfer, staging, integrity/policy validation, immutable processing generations, atomic publication, signed delivery. |
| Bound Retrieval Before Spending on Ranking | Eligible recall, lexical/semantic/behavioral fusion, bounded scoring stages, ACL/policy enforcement, point-in-time training and quality gates. |
| Make Event-Time Answers Reproducible | Occurrence versus processing time, window semantics, watermarks, lateness, keyed state, checkpoint/sink barriers, hot additive aggregation. |
| Own the Control Plane and Fence the Writer | Leadership, quorum/leases, epochs and conditional writes, declarative reconciliation, watch freshness, membership, and safe external effects. |
| Execute AI Workloads Within Explicit Boundaries | Context/token budgets, prefill/decode capacity, streaming resume, hybrid retrieval ACLs, untrusted tool inputs, sandboxing, run state and model/version recovery. |

### Corrections that Interview authoring must not propagate

- A weighted average is not a p99 target, and component latencies must be composed on the actual critical path.
- `202 Accepted`, broker ACK, sender ACK, database commit, consumer checkpoint, and external provider delivery are different milestones.
- A lease or leader label does not stop a paused former writer. Protected resources need a checked epoch/fence where external effects are possible.
- Database -> cache -> queue chains need an outbox/CDC or explicit recovery record. A queue does not make arbitrary effects exactly once.
- Cached authorization, expiry, private content, or availability must not override current policy. Revalidate or bound the exposure explicitly.
- Hybrid fan-out moves work to reads, ranking, counters, and hydration; it does not make celebrity traffic disappear.
- Storage floors are not compute-capacity proofs. Include skew, connection/fan-out state, query fan-out, and recovery headroom.
- Media staging/processing generations become visible only after integrity and policy checks. Logical expiry is separate from physical cleanup.
- Model/tool inputs are untrusted data. Host policy controls capabilities, and validation or execution needs the appropriate isolation boundary.
- Index refresh, source commit, replica visibility, watch freshness, and active-version activation are separate contracts.

### Foundation application log

The foundation remains editable only for evidence-backed reusable gaps. Each new mechanism should refine the canonical guide above rather than create a near-duplicate. Problem-specific calculations and edge cases stay in their design brief and Interview article.
