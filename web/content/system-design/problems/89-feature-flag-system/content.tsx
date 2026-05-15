import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Feature flags (total)", value: "10,000" },
  { metric: "Active flags", value: "2,000" },
  { metric: "Flag evaluations / sec", value: "~12K/sec per instance Ã— 100 instances" },
  { metric: "Flag changes / day", value: "~50" },
  { metric: "SDK instances", value: "100,000" },
  { metric: "Flag definition payload", value: "~50 KB" },
  { metric: "Streaming update bandwidth", value: "~1.7 MB/sec" },
];

const ftRows = [
  { concern: "SDK disk cache", solution: "Survives restart; fallback when relay unreachable" },
  { concern: "Default values", solution: "Flag not found â†’ hardcoded default" },
  { concern: "Streaming + polling", solution: "SSE primary, 30s poll backup, disk cache last resort" },
  { concern: "PostgreSQL replicas", solution: "Read replicas for API reads" },
  { concern: "Kafka RF=3", solution: "Change events survive broker failure" },
  { concern: "Relay redundancy", solution: "Multiple instances per region; SDK reconnects on failure" },
];

export const content: ProblemContent = {
  slug: "89-feature-flag-system",
  title: "Design a Feature Flag System",
  order: 89,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
        <ul>
          <li>Create, update, and delete feature flags (boolean, string, number, JSON variants)</li>
          <li>Target flags by user ID, user attributes (country, plan, device), percentage rollout</li>
          <li>Gradual rollout: 1% â†’ 5% â†’ 25% â†’ 50% â†’ 100% (with rollback at any point)</li>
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
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>Ultra-Low Latency</strong>: Flag evaluation in &lt; 1Âµs (local in-memory, no network call)</li>
          <li><strong>High Availability</strong>: 99.999% â€” flag evaluation must never fail (default fallback)</li>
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
      icon: "âŠž",
      content: (
        <ContentTable
          headers={["Metric", "Value"]}
          rows={capacityRows}
        />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "â¬¡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "â‡Œ",
      content: (
        <div className="stack-md">
          <section>
            <h3>Flag Relay Service</h3>
            <p><strong>Why a dedicated relay?</strong> Direct DB polling from 100K SDKs = 100K queries/sec â†’ DB dies. Relay multiplexes: 1 Kafka consumer â†’ 100K SSE pushes.</p>
            <p><strong>Scaling</strong>: 1 relay handles ~10K SSE connections. 10 relays per region.</p>
            <p><strong>Regional deployment</strong>: us-east, eu-west, ap-south â†’ low latency push.</p>
          </section>
          <section>
            <h3>Deterministic Percentage Rollout (Key Algorithm)</h3>
            <CodeBlock language="text" code={`bucket = murmurhash3(flag_key + ":" + user_id) % 100

rollout_percent = 25 â†’ bucket < 25 â†’ ON

Monotonic increase:
  25% â†’ 50%: users 0-24 STILL ON, users 25-49 NOW ON
  Nobody loses access â€” only gains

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
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
      icon: "{ }",
      content: (
        <CodeBlock language="text" code={`POST   /api/flags              â†’ Create flag with targeting rules
GET    /api/flags               â†’ List all flags (paginated)
GET    /api/flags/{key}         â†’ Flag details with all environments
PUT    /api/flags/{key}         â†’ Update flag (creates audit entry)
DELETE /api/flags/{key}         â†’ Archive flag (soft delete)
POST   /api/flags/{key}/toggle  â†’ Kill switch enable/disable
GET    /api/flags/{key}/audit   â†’ Audit log with diffs
POST   /api/flags/{key}/schedule â†’ Schedule future enable/disable

# SDK endpoints
GET    /api/sdk/flags?env=prod   â†’ Full flag definitions
GET    /api/sdk/stream?env=prod  â†’ SSE stream of changes
POST   /api/sdk/evaluate         â†’ Server-side evaluation for client SDKs`} />
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "â—«",
      content: (
        <div className="stack-md">
          <section>
            <h3>PostgreSQL â€” Source of Truth</h3>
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
      icon: "â›¨",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Technique", "Application"]}
            rows={ftRows}
          />
          <section>
            <h3>SDK Resilience</h3>
            <p>Startup: disk cache â†’ relay fetch â†’ defaults. Runtime: streaming â†’ polling â†’ cache. Evaluation NEVER makes a network call.</p>
          </section>
          <section>
            <h3>Concurrent Flag Updates</h3>
            <p>Optimistic locking â€” <code>UPDATE ... WHERE version = $expected</code>. Conflict â†’ 409, UI shows diff.</p>
          </section>
          <section>
            <h3>Relay Failure</h3>
            <p>SDKs detect disconnect â†’ reconnect to another relay â†’ send last_seen_version â†’ receive delta. If ALL relays down â†’ poll API. If API down â†’ use cached flags.</p>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "â‡†",
      content: (
        <div className="stack-md">
          <section>
            <h3>Full Snapshot Push vs Delta Updates</h3>
            <CodeBlock language="text" code={`Full Snapshot (this design, LaunchDarkly approach):
  Every update: relay sends complete set of all flag definitions (~50 KB)
  SDK replaces entire in-memory map atomically
  âœ“ Always consistent
  âœ“ Recovery is trivial
  âœ— Bandwidth: 100K SDKs Ã— 50 KB Ã— 50 updates/day = 250 GB/day

Delta Updates:
  Only send the changed flag definition (~1 KB)
  âœ“ 50Ã— less bandwidth
  âœ— Ordering matters: missed delta â†’ state diverges
  âœ— Need sequence numbers and gap detection

Recommendation: Full snapshot (simplicity + consistency > bandwidth)
  50 KB compressed to ~15 KB with gzip â†’ 75 GB/day â†’ trivial at scale`} />
          </section>
          <section>
            <h3>In-Process SDK vs Remote Evaluation API</h3>
            <CodeBlock language="text" code={`In-Process SDK (recommended):
  Latency: ~100 ns, Availability: 100%, works offline
  âœ— Flag definitions exposed, SDK must be updated

Remote Evaluation API:
  Latency: 5-20 ms, Availability: depends on service
  âœ“ Secure, no SDK per language
  âœ— Network failure â†’ flags stop working

Production pattern:
  Server-side: in-process SDK â†’ 0ms latency
  Client-side: server evaluates on behalf of client`} />
          </section>
          <section>
            <h3>Deterministic Hash vs Server-Assigned Cohort</h3>
            <CodeBlock language="text" code={`Deterministic Hash (MurmurHash3):
  âœ“ Stateless, no storage, monotonic rollout
  âœ— Can't manually override specific users

Server-Assigned Cohort:
  âœ“ Full control, stable assignment
  âœ— Requires DB lookup, storage expensive

Recommendation: Deterministic hash for most flags.
  Server-assigned only for formal A/B experiments.`} />
          </section>
          <section>
            <h3>Consistency Model â€” Bounded Eventual Consistency</h3>
            <CodeBlock language="text" code={`Timeline of a flag change:
  T+0s:     Admin clicks "Enable flag"
  T+0.1s:   API writes to PostgreSQL
  T+0.2s:   API publishes to Kafka
  T+0.5s:   Relay Service consumes from Kafka
  T+1s:     Relay pushes update via SSE
  T+5s:     All healthy SDKs have received update
  T+10s:    Reconnecting SDKs have received update (poll fallback)

CAP analysis: AP system by design.
  Network partition â†’ SDKs serve stale cached flags (availability over consistency)
  Flags are NOT a source of truth for critical business logic.`} />
          </section>
        </div>
      ),
    },
  ],
};

