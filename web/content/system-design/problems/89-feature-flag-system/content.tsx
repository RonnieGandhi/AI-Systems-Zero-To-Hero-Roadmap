import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Feature flags (total)", calculation: "Given", value: "10,000" },
  { metric: "Active flags", calculation: "Given", value: "2,000" },
  { metric: "Flag evaluations / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "~12K/sec per instance x 100 instances" },
  { metric: "Flag changes / day", calculation: "~50 ÷ 86400", value: "~50" },
  { metric: "SDK instances", calculation: "Given", value: "100,000" },
  { metric: "Flag definition payload", calculation: "Given", value: "~50 KB" },
  { metric: "Streaming update bandwidth", calculation: "Given", value: "~1.7 MB/sec" },
];

const ftRows = [
  { concern: "SDK disk cache", solution: "Survives restart; fallback when relay unreachable" },
  { concern: "Default values", solution: "A flag that is not found falls back to a hardcoded default" },
  { concern: "Streaming + polling", solution: "SSE primary, 30s poll backup, disk cache last resort" },
  { concern: "PostgreSQL replicas", solution: "Read replicas for API reads" },
  { concern: "Kafka RF=3", solution: "Change events survive broker failure" },
  { concern: "Relay redundancy", solution: "Multiple instances per region; SDK reconnects on failure" },
];



const kafkaEventDesign = `Topic: flag-changes
  Partitions: 16 (low volume ~50 flag edits/day; headroom for bursts)
  Partition key: flag_key (all variants for one flag stay ordered)
  Retention: 30 days (audit + rollback replay)
  Producers: Flag Management API after PostgreSQL commit
  Consumers: Flag Relay Service (SSE push to 100K SDKs), analytics pipeline, audit log

Topic: flag-evaluation-samples
  Partitions: 64 (partition by flag_key)
  Sampling: 1% of evaluations for experimentation dashboards
  Consumers: A/B metrics aggregator (variant exposure counts)

Admin edit path: validate rules → PostgreSQL → invalidate Redis → publish flag-changes → 200
  Relay pushes full flag snapshot to connected SDKs; disconnected SDKs poll every 30s`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "89-feature-flag-system",
  quickCard: {
    kind: "hld",
    archetype: "A read-hot config problem where SDKs evaluate flags from local memory and a relay pushes snapshots over SSE, so no network call ever sits on the evaluation path.",
    decisions: [
      { choice: "SDKs evaluate from an in-memory map swapped by pointer", why: "Evaluation never makes a network call, and a `volatile` map replaced whole means readers never see a half-updated config." },
      { choice: "Deterministic MurmurHash3 bucketing for percentage rollouts", why: "`murmurhash3(flag_key + \":\" + user_id) % 100` is stateless, and growing 25% to 50% only adds users." },
      { choice: "Regional relay service fans one Kafka consumer out over SSE", why: "100K SDKs polling PostgreSQL would mean 100K queries per second, so each relay holds about 10K connections." },
      { choice: "Full snapshot push over delta updates", why: "Always consistent and trivial to recover, while a missed delta would diverge state and need gap detection." },
      { choice: "Optimistic locking with `WHERE version = $expected`", why: "Concurrent admin edits get a 409 and a diff instead of silently overwriting each other." },
    ],
    numbers: [
      { label: "SDK instances", value: "100,000" },
      { label: "active flags", value: "2,000" },
      { label: "flag definition payload", value: "~50 KB" },
      { label: "SSE connections per relay", value: "~10K SSE connections" },
    ],
    failures: [
      { what: "Relay goes down and SDKs serve stale config", fix: "SDKs reconnect to another relay with `last_seen_version`, fall back to 30s polling, then the disk cache and hardcoded defaults." },
      { what: "An untested feature is rolled out to 100% by mistake", fix: "Flip the kill switch to 0% rollout, and auto-rollback if error rate passes 2σ within 5 minutes of the change." },
      { what: "A flag dependency cycle hangs evaluation", fix: "Run cycle detection when a flag is saved and cap evaluation at a 5ms timeout." },
    ],
    followUps: [
      "Why does a user in the 25% bucket stay on when you raise the rollout to 50%?",
      "How do you run two experiments on the same users without correlated assignment?",
      "How do client-side JS SDKs get flag results without exposing every rule?",
    ],
  },
  category: "observability-devops",
  difficulty: "medium",
  companies: ["LaunchDarkly", "Netflix", "Meta", "Google"],
  relatedConcepts: ["12-caching-patterns-and-invalidation", "13-redis-patterns-for-interview-systems", "07-cap-theorem-and-consistency-models", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "89-feature-flag-system",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "SDK local eval < 1ms. Config push via SSE. Disk cache survives restart.",
      "arch50": "12K evals/sec per instance x 100K SDKs. 2K active flags, ~50 changes/day.",
      "arch75": "Percentage rollouts, user segmentation, kill switches, flag dependency graph."
    },
    "preamble": {
      "prompt": "Design a feature flag system serving 2,000 active flags across 100,000 SDK instances with ~12K evaluations/sec per instance, supporting percentage rollouts, user segmentation, and instant kill switches.",
      "clarifyingQuestions": [
        { "question": "Server-side evaluation or client-side SDK?", "why": "Client-side = zero latency but stale config; server-side = fresh but adds network hop per eval." },
        { "question": "Percentage rollout or explicit user targeting?", "why": "hash(user_id) % 100 for sticky percentage; explicit lists for beta testers." },
        { "question": "What is the kill switch propagation SLA, seconds or minutes?", "why": "A bad deploy needs flag flip to reach all 100K instances within seconds." },
        { "question": "Flag dependencies (flag B requires flag A enabled)?", "why": "2K active flags with dependencies need evaluation order and conflict detection." }
      ],
      "inScope": [
        "Flag evaluation engine",
        "Percentage rollouts",
        "User segmentation",
        "Kill switches",
        "Flag dependency graph",
        "Audit trail"
      ],
      "outOfScope": [
        "Detailed frontend/UI pixel implementation",
        "Org structure, staffing, and hiring plan"
      ],
      "assumptions": [
        "Clarify scale (DAU, QPS, data volume) for feature flag system in the first 5 minutes",
        "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
        "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
      ]
    },
    "probes": [
      { "question": "How would you design Flag evaluation engine?", "answer": "Invariant: flag check adds < 1ms to request path. SDK loads full flag config (~50 KB for 2K flags) into memory on startup. Evaluation: check rules in order, starting with user segment, then percentage, then default. Pure in-memory, no network call. Config refresh via SSE stream from relay server. Disk cache survives restart. 12K evals/sec per instance x 100K instances. Alert on SDK config age > 60s.", "level": "senior" },
      { "question": "How would you design percentage rollouts?", "answer": "Invariant: same user always gets same variant. a user is enabled when hash(flag_key + user_id) % 100 < rollout_percentage. Sticky across sessions and devices (tied to user_id, not session). Changing percentage from 10% to 20% adds new users, never removes existing. ~50 flag changes/day go through the admin API, then Kafka, then a relay push. Alternative (random per request) breaks user experience consistency.", "level": "senior" },
      { "question": "How would you design user segmentation?", "answer": "Invariant: beta testers and enterprise customers get targeted experiences. Segment rules: user attributes (plan=tier_enterprise, country=US, created_at > date). Evaluated before percentage rollout. Explicit user ID allowlist for internal testing. Segments cached in SDK config payload. 2K active flags with ~100 segment definitions.", "level": "senior" },
      { "question": "How would you design kill switches?", "answer": "Invariant: bad feature disabled globally within 30 seconds. Kill switch = flag set to 0% rollout + default=false. An admin flips the flag, which is written to PostgreSQL, published as a Kafka event, and pushed by the relay over SSE, so all 100K SDKs update within 30s. Polling fallback every 30s if SSE disconnected. Disk cache as last resort. Audit trail on every flag change. Alternative (redeploy to disable) takes minutes and risks further damage.", "level": "staff" },
      { "question": "How would you design flag dependency graph?", "answer": "Invariant: dependent flags respect parent state. Flag B (new_checkout) requires Flag A (new_payment_api) = true. Evaluation: check dependencies first; if parent disabled, child returns false regardless of own rules. DAG stored in config; cycle detection on flag creation. Topological sort determines evaluation order. Prevents enabling checkout redesign without payment backend ready.", "level": "staff" },
      { "question": "What is the first thing that breaks as traffic grows 10x?", "answer": "Relay server SSE fan-out. 100K SDK connections becomes 1M, so each flag change pushes to all connections (~1.7 MB/sec becomes 17 MB/sec). Fix: regional relay servers, coalesce changes (batch push every 100ms), connection pooling. Alert on relay push latency > 5s.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1: Config file flags", "description": "Feature flags in config files deployed with code. No runtime changes.", "components": ["Config file per environment", "Deploy pipeline", "Manual flag toggle"], "trigger": "Need runtime flag changes without deploy" },
      { "phase": "Phase 2: SDK + relay", "description": "Client SDK with local eval, SSE config push, disk cache. Admin UI for flag management. Percentage rollouts.", "components": ["Client SDK", "Relay server (SSE)", "Admin API + PostgreSQL", "Kafka change events"], "trigger": "100K SDK instances or need kill switches" },
      { "phase": "Phase 3: Enterprise platform", "description": "User segmentation, flag dependencies, audit trail, multi-region relays. Integration with A/B testing platform.", "components": ["Segment engine", "Dependency DAG", "Multi-region relays", "Audit + approval workflow"], "trigger": "Compliance audit or flag interaction causes production incident" }
    ],
    "operational": {
      "slos": [
        { "metric": "Flag evaluation latency", "target": "< 1ms", "rationale": "12K evals/sec per instance; must be in-memory" },
        { "metric": "Kill switch propagation", "target": "< 30 seconds globally", "rationale": "Bad feature must stop affecting users within 30s of flip" },
        { "metric": "SDK config freshness", "target": "< 60 seconds", "rationale": "SSE push + 30s polling fallback" },
        { "metric": "Flag service availability", "target": "99.99%", "rationale": "SDK disk cache + hardcoded defaults survive outage" }
      ],
      "incidents": [
        { "scenario": "Relay server down, SDKs serving stale config", "detection": "SSE disconnect rate spikes; SDK config age > 120s", "mitigation": "SDK falls back to 30s polling then disk cache; multiple relay instances per region; hardcoded safe defaults" },
        { "scenario": "Accidental 100% rollout of untested feature", "detection": "Error rate spike correlated with flag change; guardrail metrics fire", "mitigation": "Kill switch flip (0% rollout); auto-rollback if error rate > 2σ within 5 min of flag change" },
        { "scenario": "Flag dependency cycle causes evaluation hang", "detection": "SDK evaluation timeout; CPU spike on flag check", "mitigation": "Cycle detection on flag save; evaluation timeout (5ms max); break cycle by disabling lowest-priority flag" }
      ],
      "costDrivers": ["Relay server connections (100K SSE long-polls)", "Kafka change event throughput (~50/day, low volume)", "PostgreSQL for flag definitions (small, 2K active flags)", "SDK bandwidth (50 KB config x 100K instances on change)"],
      "multiRegion": "Regional relay servers push config to local SDK instances. Flag definitions authoritative in primary region; replicated to regional PostgreSQL read replicas. Kill switch propagates to all regions within 30s via Kafka and then the regional relays."
    }
  },
  title: "Design a Feature Flag System",
  order: 89,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer what flag types and targeting rules are in scope. Confirm kill-switch latency, percentage rollout, and whether SDK offline resilience is required.</p>
          <ul>
            <li>Create, update, and delete feature flags (boolean, string, number, JSON variants)</li>
            <li>Target flags by user ID, user attributes (country, plan, device), percentage rollout</li>
            <li>Gradual rollout in steps of 1%, 5%, 25%, 50%, and then 100% (with rollback at any point)</li>
            <li>A/B testing integration: assign users to experiment variants deterministically</li>
            <li>Kill switch: instantly disable a feature globally in &lt; 5 seconds</li>
            <li>Flag dependencies: flag B requires flag A to be enabled</li>
            <li>Audit log: who changed what flag, when, and why</li>
            <li>SDK support: server-side (Java, Go, Python) and client-side (JS, iOS, Android)</li>
            <li>Environment separation: dev, staging, prod with independent flag states</li>
            <li>Scheduled flags: auto-enable at a specific time (launch events)</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will care most about sub-microsecond local evaluation and kill-switch propagation under 5 seconds. Flag checks run on every request, so they must never add a network hop on the hot path.</p>
          <ul>
            <li><strong>Ultra-Low Latency</strong>: Flag evaluation in &lt; 1µs (local in-memory, no network call)</li>
            <li><strong>High Availability</strong>: 99.999%: flag evaluation must never fail (default fallback)</li>
            <li><strong>Consistency</strong>: Flag change propagated to all servers within 10 seconds</li>
            <li><strong>Scalability</strong>: 10K+ flags, 1B+ evaluations/day</li>
            <li><strong>Resilience</strong>: SDK works offline / when flag service is down (cached state)</li>
            <li><strong>Zero Performance Impact</strong>: No measurable overhead in the hot path</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>Run this math before you size relay servers. Flag count and evaluations per day are cheap; SSE connection fan-out from config pushes drives relay cluster sizing.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: SDK local evaluation in &lt;1ms, with the relay pushing config via SSE, so you never hit the database per flag check on the hot path.</p>
          </div>

          <p>Walk your interviewer through the local-eval vs push-refresh split. SDKs evaluate flags locally from an in-memory config cache, refreshed via SSE push from regional relay servers when flag definitions change in the admin API. I draw evaluation as a pure in-process hash lookup with no network on the hot path.</p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>I start with the flag relay because 100K SDKs polling the database directly would kill it, and the relay multiplexes one Kafka consumer into SSE pushes.</p>
          <section>
            <p>The relay is the scaling bottleneck for config propagation, so explain regional deployment and ~10K SSE connections per relay instance.</p>
            <h3>Flag Relay Service</h3>
            <p><strong>Why a dedicated relay?</strong> Direct DB polling from 100K SDKs means 100K queries/sec, and the DB dies. The relay multiplexes instead: 1 Kafka consumer feeds 100K SSE pushes.</p>
            <p><strong>Scaling</strong>: 1 relay handles ~10K SSE connections. 10 relays per region.</p>
            <p><strong>Regional deployment</strong>: us-east, eu-west, and ap-south, which gives low latency push.</p>
          </section>
          <section>
            <p>Deterministic MurmurHash rollout is the core algorithm, because users must never flip between on and off when you increase percentage.</p>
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
            <p>Startup uses the disk cache first, then a relay fetch, then the defaults. Runtime uses streaming first, then polling, then the cache. Evaluation NEVER makes a network call.</p>
          </section>
          <section>
            <h3>Concurrent Flag Updates</h3>
            <p>Optimistic locking: <code>UPDATE ... WHERE version = $expected</code>. A conflict returns 409 and the UI shows the diff.</p>
          </section>
          <section>
            <h3>Relay Failure</h3>
            <p>SDKs detect the disconnect, reconnect to another relay, send last_seen_version, and receive the delta. If ALL relays are down, they poll the API. If the API is down, they use cached flags.</p>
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

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>SDK local eval &lt; 1ms (8 min)</li>
                  <li>Config push via SSE from relay (9 min)</li>
                  <li>Disk cache survives relay restart (8 min)</li>
                </ul>
              </li>
              <li>Separate admin plane (flag definitions in PostgreSQL) from data plane (SDK local evaluation). The relay pushes snapshots, so the hot path never hits the DB per request.</li>
              <li>Deterministic percentage rollout: <code>murmurhash3(flag_key + &quot;:&quot; + user_id) % 100</code>. Because the increase is monotonic, users never lose access when rollout expands from 25% to 50%.</li>
              <li>SDK evaluates flags locally with zero network calls on the hot path. The relay pushes updates over SSE, and the fallback chain is the disk cache, then the relay, then the defaults.</li>
              <li>Flag relay multiplexes 100K SDK connections through Kafka consumers, because direct DB polling from every SDK instance kills the database.</li>
              <li>Experiment layers with independent hash seeds prevent correlated flag assignments across overlapping experiments.</li>
              <li>Optimistic locking on flag updates (<code>WHERE version = $expected</code>) prevents silent overwrites during concurrent admin edits.</li>
              <li>Common pitfall: random per-request rollout, where users flip between variants on every page load, breaking experiments and eroding trust in gradual releases.</li>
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
          <p>Feature flags trade evaluation speed against config freshness, with a local SDK cache on one side and server-side evaluation on the other.</p>
          <section>
            <h3>Full Snapshot Push vs Delta Updates</h3>
            <CodeBlock language="text" code={`Full Snapshot (this design, LaunchDarkly approach):
  Every update: relay sends complete set of all flag definitions (~50 KB)
  SDK replaces entire in-memory map atomically
  ✓ Always consistent
  ✓ Recovery is trivial
  ✗ Bandwidth: 100K SDKs x 50 KB x 50 updates/day = 250 GB/day

Delta Updates:
  Only send the changed flag definition (~1 KB)
  ✓ 50x less bandwidth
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
