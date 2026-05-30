import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Feature flags (total)", calculation: "Given", value: "10,000" },
  { metric: "Active flags", calculation: "Given", value: "2,000" },
  { metric: "Flag evaluations / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "~12K/sec per instance × 100 instances" },
  { metric: "Flag changes / day", calculation: "~50 ÷ 86400", value: "~50" },
  { metric: "SDK instances", calculation: "Given", value: "100,000" },
  { metric: "Flag definition payload", calculation: "Given", value: "~50 KB" },
  { metric: "Streaming update bandwidth", calculation: "Given", value: "~1.7 MB/sec" },
];

const ftRows = [
  { concern: "SDK disk cache", solution: "Survives restart; fallback when relay unreachable" },
  { concern: "Default values", solution: "Flag not found → hardcoded default" },
  { concern: "Streaming + polling", solution: "SSE primary, 30s poll backup, disk cache last resort" },
  { concern: "PostgreSQL replicas", solution: "Read replicas for API reads" },
  { concern: "Kafka RF=3", solution: "Change events survive broker failure" },
  { concern: "Relay redundancy", solution: "Multiple instances per region; SDK reconnects on failure" },
];



const kafkaEventDesign = `Topic: feature_flag_system-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "feature_flag_system-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: feature_flag_system-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Feature Flag System: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrorsForProblem("89-feature-flag-system");
export const content: ProblemContent = {
  slug: "89-feature-flag-system",
  title: "Design a Feature Flag System",
  order: 89,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li>Create, update, and delete feature flags (boolean, string, number, JSON variants)</li>
          <li>Target flags by user ID, user attributes (country, plan, device), percentage rollout</li>
          <li>Gradual rollout: 1% → 5% → 25% → 50% → 100% (with rollback at any point)</li>
          <li>A/B testing integration: assign users to experiment variants deterministically</li>
          <li>Kill switch: instantly disable a feature globally in &lt; 5 seconds</li>
          <li>Flag dependencies: flag B requires flag A to be enabled</li>
          <li>Audit log: who changed what flag, when, and why</li>
          <li>SDK support: server-side (Java, Go, Python) and client-side (JS, iOS, Android)</li>
          <li>Environment separation: dev, staging, prod with independent flag states</li>
          <li>Scheduled flags: auto-enable at a specific time (launch events)</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Ultra-Low Latency</strong>: Flag evaluation in &lt; 1µs (local in-memory, no network call)</li>
          <li><strong>High Availability</strong>: 99.999%: flag evaluation must never fail (default fallback)</li>
          <li><strong>Consistency</strong>: Flag change propagated to all servers within 10 seconds</li>
          <li><strong>Scalability</strong>: 10K+ flags, 1B+ evaluations/day</li>
          <li><strong>Resilience</strong>: SDK works offline / when flag service is down (cached state)</li>
          <li><strong>Zero Performance Impact</strong>: No measurable overhead in the hot path</li>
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
            <h3>Flag Relay Service</h3>
            <p><strong>Why a dedicated relay?</strong> Direct DB polling from 100K SDKs = 100K queries/sec → DB dies. Relay multiplexes: 1 Kafka consumer → 100K SSE pushes.</p>
            <p><strong>Scaling</strong>: 1 relay handles ~10K SSE connections. 10 relays per region.</p>
            <p><strong>Regional deployment</strong>: us-east, eu-west, ap-south → low latency push.</p>
          </section>
          <section>
            <h3>Deterministic Percentage Rollout (Key Algorithm)</h3>
            <CodeBlock language="text" code={`bucket = murmurhash3(flag_key + ":" + user_id) % 100

rollout_percent = 25 → bucket < 25 → ON

Monotonic increase:
  25% → 50%: users 0-24 STILL ON, users 25-49 NOW ON
  Nobody loses access — only gains

Why MurmurHash3: fast (~5ns), uniform distribution, deterministic`} />
          </section>
          <section>
            <h3>Multi-Variant Experiments</h3>
            <CodeBlock language="text" code={`Flag: "checkout_layout"
  Variant A: "single_page" (33%), Variant B: "multi_step" (33%), Variant C: "wizard" (34%)

Mutual exclusion via experiment layers:
  Layer 1 (checkout): hash1(user_id) % 100 < 50
  Layer 2 (pricing): hash2(user_id) % 100 >= 50
  Different hash seed per layer ensures non-correlation`} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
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
            <CodeBlock language="text" code={`POST   /api/flags              → Create flag with targeting rules
GET    /api/flags               → List all flags (paginated)
GET    /api/flags/{key}         → Flag details with all environments
PUT    /api/flags/{key}         → Update flag (creates audit entry)
DELETE /api/flags/{key}         → Archive flag (soft delete)
POST   /api/flags/{key}/toggle  → Kill switch enable/disable
GET    /api/flags/{key}/audit   → Audit log with diffs
POST   /api/flags/{key}/schedule → Schedule future enable/disable

# SDK endpoints
GET    /api/sdk/flags?env=prod   → Full flag definitions
GET    /api/sdk/stream?env=prod  → SSE stream of changes
POST   /api/sdk/evaluate         → Server-side evaluation for client SDKs`} />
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
            <h3>PostgreSQL: Source of Truth</h3>
            <p><strong>Why PostgreSQL?</strong> ACID for metadata, JSONB for flexible rules, reliable for low-write workload (~50 writes/day).</p>
            <CodeBlock language="sql" code={`CREATE TABLE feature_flags (
    flag_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    flag_key    TEXT UNIQUE NOT NULL,
    name        TEXT NOT NULL,
    description TEXT,
    flag_type   TEXT NOT NULL CHECK (flag_type IN ('boolean','string','number','json')),
    created_by  UUID, created_at TIMESTAMPTZ DEFAULT NOW(),
    archived    BOOLEAN DEFAULT FALSE
);

CREATE TABLE flag_environments (
    flag_id         UUID REFERENCES feature_flags(flag_id),
    environment     TEXT NOT NULL,
    enabled         BOOLEAN DEFAULT FALSE,
    default_variant JSONB,
    fallthrough     JSONB,
    rules           JSONB,
    version         BIGINT DEFAULT 1,
    updated_at      TIMESTAMPTZ DEFAULT NOW(),
    updated_by      UUID,
    PRIMARY KEY (flag_id, environment)
);

CREATE TABLE flag_audit_log (
    audit_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    flag_id    UUID NOT NULL,
    flag_key   TEXT NOT NULL,
    environment TEXT,
    action     TEXT NOT NULL,
    old_value  JSONB,
    new_value  JSONB,
    changed_by UUID NOT NULL,
    reason     TEXT,
    changed_at TIMESTAMPTZ DEFAULT NOW()
);`} />
          </section>
          <section>
            <h3>Redis Cache</h3>
            <CodeBlock language="text" code={`SET flags:production '{...all flags...}' EX 300
SET flag_version:production 42`} />
          </section>
          <section>
            <h3>SDK In-Memory (Atomic Pointer Swap)</h3>
            <CodeBlock language="java" code={`class FlagStore {
    volatile Map<String, FlagDef> flags;
    FlagDef get(String key) { return flags.get(key); }
    void update(Map<String, FlagDef> n) { this.flags = Map.copyOf(n); }
}`} />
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
            headers={["Technique", "Application"]}
            rows={ftRows}
          />
          <section>
            <h3>SDK Resilience</h3>
            <p>Startup: disk cache → relay fetch → defaults. Runtime: streaming → polling → cache. Evaluation NEVER makes a network call.</p>
          </section>
          <section>
            <h3>Concurrent Flag Updates</h3>
            <p>Optimistic locking: <code>UPDATE ... WHERE version = $expected</code>. Conflict → 409, UI shows diff.</p>
          </section>
          <section>
            <h3>Relay Failure</h3>
            <p>SDKs detect disconnect → reconnect to another relay → send last_seen_version → receive delta. If ALL relays down → poll API. If API down → use cached flags.</p>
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
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Separate metadata (bucket, key, version, locations) from blob data (append-only volumes on data nodes) — interviewers expect this split on day one.</li>
              <li>Deterministic percentage rollout: <code>murmurhash3(flag_key + &quot;:&quot; + user_id) % 100</code> — monotonic increase means users never lose access when rollout expands from 25% to 50%.</li>
              <li>SDK evaluates flags locally with zero network calls on the hot path — relay/SSE pushes updates; disk cache → relay → defaults is the fallback chain.</li>
              <li>Flag relay multiplexes 100K SDK connections through Kafka consumers — direct DB polling from every SDK instance kills the database.</li>
              <li>Experiment layers with independent hash seeds prevent correlated flag assignments across overlapping experiments.</li>
              <li>Optimistic locking on flag updates (<code>WHERE version = $expected</code>) prevents silent overwrites during concurrent admin edits.</li>
              <li>Common pitfall: random per-request rollout — users flip between variants on every page load, breaking experiments and eroding trust in gradual releases.</li>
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
            <h3>Full Snapshot Push vs Delta Updates</h3>
            <CodeBlock language="text" code={`Full Snapshot (this design, LaunchDarkly approach):
  Every update: relay sends complete set of all flag definitions (~50 KB)
  SDK replaces entire in-memory map atomically
  ✓ Always consistent
  ✓ Recovery is trivial
  ✗ Bandwidth: 100K SDKs × 50 KB × 50 updates/day = 250 GB/day

Delta Updates:
  Only send the changed flag definition (~1 KB)
  ✓ 50× less bandwidth
  ✗ Ordering matters: missed delta → state diverges
  ✗ Need sequence numbers and gap detection

Recommendation: Full snapshot (simplicity + consistency > bandwidth)
  50 KB compressed to ~15 KB with gzip → 75 GB/day → trivial at scale`} />
          </section>
          <section>
            <h3>In-Process SDK vs Remote Evaluation API</h3>
            <CodeBlock language="text" code={`In-Process SDK (recommended):
  Latency: ~100 ns, Availability: 100%, works offline
  ✗ Flag definitions exposed, SDK must be updated

Remote Evaluation API:
  Latency: 5-20 ms, Availability: depends on service
  ✓ Secure, no SDK per language
  ✗ Network failure → flags stop working

Production pattern:
  Server-side: in-process SDK → 0ms latency
  Client-side: server evaluates on behalf of client`} />
          </section>
          <section>
            <h3>Deterministic Hash vs Server-Assigned Cohort</h3>
            <CodeBlock language="text" code={`Deterministic Hash (MurmurHash3):
  ✓ Stateless, no storage, monotonic rollout
  ✗ Can't manually override specific users

Server-Assigned Cohort:
  ✓ Full control, stable assignment
  ✗ Requires DB lookup, storage expensive

Recommendation: Deterministic hash for most flags.
  Server-assigned only for formal A/B experiments.`} />
          </section>
          <section>
            <h3>Consistency Model: Bounded Eventual Consistency</h3>
            <CodeBlock language="text" code={`Timeline of a flag change:
  T+0s:     Admin clicks "Enable flag"
  T+0.1s:   API writes to PostgreSQL
  T+0.2s:   API publishes to Kafka
  T+0.5s:   Relay Service consumes from Kafka
  T+1s:     Relay pushes update via SSE
  T+5s:     All healthy SDKs have received update
  T+10s:    Reconnecting SDKs have received update (poll fallback)

CAP analysis: AP system by design.
  Network partition → SDKs serve stale cached flags (availability over consistency)
  Flags are NOT a source of truth for critical business logic.`} />
          </section>
        </div>
      ),
    },
  ],
};
