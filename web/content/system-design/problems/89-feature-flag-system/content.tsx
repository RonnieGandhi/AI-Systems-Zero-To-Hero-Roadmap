import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList, FormulaList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Feature flags (total)", calculation: "Given", value: "10,000" },
  { metric: "Active flags", calculation: "Given. Spread over about 10 projects, so about 200 active flags per project", value: "2,000" },
  { metric: "SDK instances", calculation: "Given, all server-side SDKs", value: "100,000" },
  { metric: "Flag evaluations / sec per instance", calculation: "Given", value: "~12K" },
  { metric: "Flag evaluations / sec fleet wide", calculation: "12K x 100K instances. All in process, so none of it reaches the flag service", value: "~1.2B/sec" },
  { metric: "Flag changes / day", calculation: "Given. 50 ÷ 86,400 is about 0.0006 per second", value: "~50" },
  { metric: "Snapshot an SDK receives", calculation: "About 200 flags in its project x ~250 bytes of rules, variants and segments", value: "~50 KB" },
  { metric: "Snapshot on the wire", calculation: "~50 KB, assuming gzip or similar compression gives about 3x", value: "~15 KB" },
  { metric: "Relay instances", calculation: "100K SSE connections ÷ 10K per relay = 10 minimum. We deploy 10 per region in 3 regions", value: "30 relays" },
  { metric: "Push per change, all SDKs", calculation: "100K x 15 KB, worst case where every change reaches every SDK", value: "~1.5 GB" },
  { metric: "Push per day", calculation: "50 changes x 1.5 GB = 75 GB, and 75 GB ÷ 86,400 is about 0.87 MB/sec average", value: "~75 GB/day" },
  { metric: "Polling fallback load", calculation: "If every SDK polls every 30 s: 100K ÷ 30, answered from Redis", value: "~3.3K req/sec" },
  { metric: "Exposure summaries", calculation: "1 summary per SDK per minute: 100K ÷ 60", value: "~1.7K msgs/sec" },
];

const ftRows = [
  { concern: "SDK disk cache", solution: "Survives restart and is the fallback when no relay or API is reachable" },
  { concern: "Default values", solution: "A flag that is not found falls back to a hardcoded default in code" },
  { concern: "Streaming plus polling", solution: "SSE is primary, a 30 s poll is the backup, and the disk cache is the last resort" },
  { concern: "PostgreSQL failure", solution: "Streaming SDKs are unaffected because they already hold a snapshot. Admin writes pause until a replica is promoted, and Redis keeps serving polls" },
  { concern: "Kafka RF=3", solution: "With min.insync.replicas=2, change events survive one broker failure. The outbox row keeps them durable if Kafka is down" },
  { concern: "Relay redundancy", solution: "10 relays per region, and SDKs reconnect with jitter and last_seen_version" },
  { concern: "Region loss", solution: "The 20 relays in the other two regions hold 200K connections, which covers all 100K SDKs" },
];

const kafkaEventDesign = `flag-changes:
  partitions: 3  # about 50 edits a day; volume is tiny and per-flag ordering is what matters
  replication: { rf: 3, min.insync.replicas: 2 }
  partition_key: flag_key  # edits to one flag stay ordered
  retention: 30 days  # replay and audit
  event: { env, flag_key, env_version, action, changed_at }
  producer: outbox publisher that reads flag_outbox rows after the PostgreSQL commit
  consumers:
    relay: every relay instance reads ALL partitions under its own consumer group id because each relay must see every change
    other: Analytics and the audit sink use their own groups

flag-exposure-summaries:
  partitions: 12  # about 1.7K messages/sec at one summary per SDK per minute
  partition_key: flag_key
  event: per SDK, per 60 s window, evaluation counts per (flag, variant) for experiment flags only
  consumers: A/B metrics aggregator
`;

export const content: ProblemContent = {
  slug: "89-feature-flag-system",
  quickCard: {
    kind: "hld",
    archetype: "A read-hot config problem where SDKs evaluate flags from local memory and relays push snapshots over SSE, so no network call sits on the evaluation path.",
    decisions: [
      { choice: "SDKs evaluate from an in-memory map swapped by pointer", why: "Evaluation never makes a network call, and a map replaced whole behind a volatile reference means readers never see a half-updated config." },
      { choice: "Deterministic MurmurHash3 bucketing for percentage rollouts", why: "`murmurhash3(flag_key + \":\" + user_id) % 100` is stateless, and growing 25% to 50% only adds users." },
      { choice: "Regional relays fan Kafka change events out over SSE", why: "Polling for 5 second freshness would mean tens of thousands of requests per second, so each relay instead holds about 10K connections." },
      { choice: "Full snapshot push over delta updates", why: "Always consistent and trivial to recover, at about 75 GB per day compressed. A missed delta would diverge state." },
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
      { what: "An untested feature is rolled out to 100% by mistake", fix: "Flip the kill switch (`enabled = false`), and auto-rollback if error rate passes 2σ within 5 minutes of the change." },
      { what: "A flag dependency cycle hangs evaluation", fix: "Run cycle detection when a flag is saved and cap evaluation at a 5ms watchdog that returns the default." },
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
    slug: "89-feature-flag-system",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "Evaluate in process from an in-memory snapshot of about 50 KB, so a flag check is a few microseconds and never a network call. Relays push new snapshots over SSE, and the disk cache plus hardcoded defaults cover every outage.",
      arch50:
        "Size the push path: 100K SDKs, 10K SSE connections per relay, 30 relays across 3 regions, about 1.5 GB pushed per change and 75 GB per day compressed. Add the 30 second polling fallback, the version gap check on reconnect, and a kill switch that lands in 5 seconds p99.",
      arch75:
        "Go to staff depth with prerequisite flags and save-time cycle detection, the outbox that closes the PostgreSQL-to-Kafka dual write, full snapshot vs delta at 10x, reconnect storms, experiment layers with independent hash seeds, and results-only evaluation for browser and mobile SDKs.",
    },
    preamble: {
      prompt:
        "Design a feature flag system for 100,000 server-side SDK instances. About 2,000 flags are active, each instance runs about 12K flag evaluations per second, and roughly 50 flag changes happen per day. It must support percentage rollouts, user targeting, prerequisite flags, experiments and a kill switch that works within seconds.",
      clarifyingQuestions: [
        {
          question: "Do SDKs evaluate flags locally, or does a service evaluate on every request?",
          why: "At 12K evaluations per second per instance a network hop per check is impossible, so server SDKs must hold the rules in memory. That choice moves the whole difficulty into pushing fresh config, and it exposes the rules to the host process, which matters for browser and mobile clients.",
        },
        {
          question: "How fast must a kill switch take effect, and is a stale flag during an outage acceptable?",
          why: "A 5 second target for connected SDKs justifies a push channel with 10K connections per relay. If minutes were fine, a 30 second poll against Redis would be enough and no relay would be needed. Accepting stale flags during a partition is what makes the system AP and keeps evaluation available.",
        },
        {
          question: "Is a percentage rollout allowed to change a user's variant between requests?",
          why: "If assignment must be sticky across sessions and devices, buckets must come from a stable hash of flag key and user id, not a random draw. That makes raising a rollout from 25% to 50% only add users.",
        },
        {
          question: "Can one flag depend on another, and do experiments overlap on the same users?",
          why: "Prerequisites need save-time cycle detection and a bounded evaluation depth. Overlapping experiments need layers with independent hash seeds, otherwise the same users land in every treatment group and results are correlated.",
        },
      ],
      inScope: [
        "In-process evaluation with a fixed rule order and results in microseconds",
        "Deterministic percentage rollouts and user or attribute targeting",
        "Prerequisite flags with cycle detection, plus a per-environment kill switch",
        "Relay fan-out over SSE with a 30 second polling fallback and a disk cache",
        "Optimistic locking, an audit log and an outbox from PostgreSQL to Kafka",
        "Experiment layers and aggregated exposure summaries",
      ],
      outOfScope: [
        "The admin dashboard UI",
        "Statistical analysis and experiment readouts, which belong to the A/B testing platform",
        "Sizing the browser and mobile tier, which gets results-only evaluation and is not part of the 100K server SDKs",
        "Billing and access control beyond environment-scoped SDK keys",
      ],
      assumptions: [
        "100,000 server SDK instances, about 12K evaluations per second each, so about 1.2B evaluations per second fleet wide, none of which reach the flag service",
        "2,000 active flags spread over about 10 projects. An SDK key is scoped to one project and environment, so a snapshot is about 200 flags at about 250 bytes each, or about 50 KB (about 15 KB compressed)",
        "About 50 flag changes per day, and in the worst case every change reaches every SDK",
        "Connected SDKs see a change within 5 seconds at p99. SDKs on the polling fallback see it within about 30 seconds, and a config age over 60 seconds raises an alert",
        "Flag evaluation availability is effectively 100% because it is local. The flag service itself targets 99.99%",
      ],
    },
    probes: [
      {
        question: "Walk me through what runs when a request handler calls isEnabled for a flag. Where could it block?",
        answer:
          "It cannot block, because the check is a pure in-memory function. The SDK reads one immutable map (a snapshot of about 50 KB) through a single volatile reference. It looks up the flag and applies a fixed order: environment enabled (the kill switch), prerequisite flags, user allowlist, targeting rules, then the percentage rollout or fallthrough variant. The bucket is murmurhash3(flag_key + \":\" + user_id) % 100, which costs tens of nanoseconds for a short key, so a whole evaluation is a few microseconds against a contract of p99 under 1 ms. A missing flag returns the hardcoded default from code. The failure mode is staleness, not latency, so we alert when the snapshot age exceeds 60 seconds.",
        level: "senior",
      },
      {
        question: "Product raises a rollout from 25% to 50%. How do you guarantee nobody who had the feature loses it?",
        answer:
          "Assignment is a stateless function of the user, not a random draw per request. bucket = murmurhash3(flag_key + \":\" + user_id) % 100, and a user is on when bucket is below the rollout percentage. Users in buckets 0 to 24 stay on at 50%, and buckets 25 to 49 are added, so the change is monotonic and sticky across sessions and devices. Because the flag key is part of the hash, two flags at 25% pick different users instead of the same 25%. The failure modes are changing the hash input (which reshuffles everyone) and anonymous users with no stable id, who need a device id or cookie as the bucketing key.",
        level: "senior",
      },
      {
        question: "A bad release needs a kill switch. How does a flip reach 100K SDKs, and what is the real SLA?",
        answer:
          "The admin API commits enabled=false with version+1 and an outbox row in one PostgreSQL transaction. The outbox publisher puts the event on Kafka, each relay consumes it, loads the snapshot from Redis and pushes it over SSE. That takes about 1 second end to end, with p99 under 5 seconds for connected SDKs. SDKs whose stream is down poll every 30 seconds, so the worst case for them is about 30 seconds, and the disk cache never helps because it only holds old state. The kill switch is checked first in evaluation, so no rule can override it. The weak point is the admin API itself, so it runs multi-AZ and the polling path reads from Redis rather than from PostgreSQL.",
        level: "senior",
      },
      {
        question: "Why build a relay tier at all? Could 100K SDKs just poll the flag API?",
        answer:
          "Polling can only meet a 5 second kill switch target by polling every 2 to 5 seconds. That is 20K to 50K requests per second of mostly identical responses, and 304 responses on an ETag cut the bytes but not the request count. Push costs 100K held connections instead. With 10K SSE connections per relay that is 10 relays minimum, and we run 10 in each of 3 regions (30 relays, 300K connections) so one region can fail and the other 20 relays still hold all 100K SDKs. Each relay reads every Kafka event under its own consumer group id, and the topic carries only about 50 events a day. We still keep the 30 second poll (about 3.3K requests per second if every SDK used it) as the safety net.",
        level: "senior",
      },
      {
        question: "Traffic grows 10x to 1M SDK instances. What breaks first?",
        answer:
          "Push fan-out and reconnect storms break first. One change now pushes 1M x 15 KB, about 15 GB, and a daily total of about 750 GB instead of 75 GB. A relay restart makes its 10K SDKs reconnect at once, each fetching a 15 KB snapshot, which is about 150 MB of burst per relay and worse if a whole region flaps. The fixes are jittered exponential backoff on reconnect, coalescing changes inside a 100 ms window into one push, scoping snapshots to the SDK key's project so a change reaches only its own project, and moving to delta pushes with a gap check. Relays scale linearly to about 100 instances, so the relay count is not the real risk.",
        level: "senior",
      },
      {
        question: "Defend full snapshot push over delta updates, and say when you would switch.",
        answer:
          "A snapshot is idempotent. The SDK swaps the whole map, so a lost, duplicated or reordered message cannot diverge state, and recovery after a reconnect is the same code path as startup. The price is bandwidth. In the worst case every change reaches every SDK, which is 100K x 50 KB = 5 GB raw or about 1.5 GB compressed per change, and 250 GB per day raw or about 75 GB compressed. A delta of about 1 KB would be 100 MB per change and about 5 GB per day, which is 50x less than the raw snapshot and about 15x less than the compressed one. At 100K SDKs with 50 changes a day the snapshot cost is roughly 0.87 MB per second on average, so it is cheap. I would switch to deltas with a per-environment sequence number and a full snapshot on any gap once changes reach thousands per day or the fleet passes about 1M instances.",
        level: "staff",
      },
      {
        question: "Flag B requires flag A to be on. How do you stop dependency cycles and limit blast radius?",
        answer:
          "At save time the admin API runs a depth-first search over the prerequisite graph for the project and rejects any cycle. Two admins can each save an edit that is acyclic alone (A requires B and B requires A), so the check runs inside the same transaction under a per-project advisory lock rather than before it. At evaluation time the SDK caps prerequisite depth at 10 and runs a 5 ms watchdog that returns the default and bumps a metric, which protects against a corrupt snapshot. If the parent is off, the child returns its off variant regardless of its own rules, so killing a parent switches off every dependent. The UI should show dependents before the flip because that blast radius is the cost of the feature.",
        level: "staff",
      },
      {
        question: "Two admins edit the same flag, and the API crashes between the PostgreSQL commit and the Kafka publish. What is lost?",
        answer:
          "Concurrent edits use optimistic locking with UPDATE ... WHERE version = $expected. The loser gets a 409 with a diff and no silent overwrite. For the crash, a plain write then publish is a dual write that can drop the event, so the API writes the flag row, the audit row and a flag_outbox row in one PostgreSQL transaction, and a publisher drains the outbox to Kafka with at-least-once delivery. A duplicate is harmless because each event carries env_version and a relay ignores any version it already holds. If a relay misses an event, the next event shows a version gap and the relay reloads the snapshot, and SDKs still catch up through the 30 second poll with last_seen_version.",
        level: "staff",
      },
      {
        question: "How do browser and mobile apps use flags when shipping every rule to the client is unacceptable?",
        answer:
          "Server-side SDKs hold full rules, and their SDK key is secret. Browser and mobile clients get a public client id and call POST /api/sdk/evaluate with a user context, and the service returns only that user's resulting variants, never the rules or other segments. The result is cached per user and refreshed when the client receives a small change ping over SSE. That tier is sized separately, because millions of devices would break the 10K connections per relay math, so it sits behind an edge cache. The trade-offs are an extra network hop at app start, 5 to 20 ms per remote evaluation, and stale results if the device is offline, which is why client flags need defaults too.",
        level: "staff",
      },
      {
        question: "How do you run two overlapping experiments without correlated assignment, and keep exposure data from flooding Kafka?",
        answer:
          "Use experiment layers. Inside one layer, experiments take disjoint bucket ranges of hash(layer_seed + user_id) % 100, so they are mutually exclusive. Different layers use different seeds, so a user's assignment in checkout is independent of pricing. Variant splits such as 33, 33 and 34 use cumulative ranges of a second hash. Logging every evaluation would be about 1.2B events per second, so each SDK instead aggregates counts per (flag, variant) for experiment flags and sends one summary a minute, about 1.7K messages per second across 100K SDKs. The trade-off is that you lose per-user event timing, so experiments that need it send explicit exposure events once per user per flag.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Config file flags",
        description:
          "Flags live in config files deployed with the code. Every change is a deploy, so there is no runtime kill switch and no per-user targeting.",
        components: ["Config file per environment", "Deploy pipeline", "Manual flag toggle"],
        trigger: "A bad feature needs to be turned off faster than a deploy takes, or product wants gradual rollouts.",
      },
      {
        phase: "Phase 2: SDK, relay and admin API",
        description:
          "Add an in-process SDK with a snapshot and disk cache, an admin API on PostgreSQL with optimistic locking and an audit log, and a Kafka outbox feeding relays that push over SSE with a 30 second polling fallback. Percentage rollouts and a kill switch ship here.",
        components: ["SDK with disk cache", "Relay servers (SSE)", "Admin API and PostgreSQL", "flag_outbox and Kafka", "Redis snapshot cache"],
        trigger: "More than a few thousand SDK instances, or a kill switch that must work in seconds.",
      },
      {
        phase: "Phase 3: Enterprise platform",
        description:
          "Add prerequisite flags with cycle detection, segments, experiment layers with exposure summaries, scheduled flags, approvals, multi-region relays, and results-only evaluation for browser and mobile. Move to project-scoped delta pushes once changes or SDK counts grow past about 1M instances.",
        components: ["Segment engine", "Prerequisite graph", "Experiment layers", "Multi-region relays", "Approval workflow", "Evaluation API for clients"],
        trigger: "A compliance audit, a flag interaction that caused an incident, or a fleet near 1M SDK instances.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Flag evaluation latency",
          target: "p99 < 1 ms, typically a few microseconds",
          rationale: "About 1.2B evaluations per second run across the fleet, so every check must be a pure in-memory lookup with no I/O.",
        },
        {
          metric: "Kill switch propagation to connected SDKs",
          target: "p99 < 5 seconds",
          rationale: "The path is commit, outbox, Kafka, relay and SSE, which takes about 1 second when healthy, leaving room for retries.",
        },
        {
          metric: "SDK config age",
          target: "Alert above 60 seconds",
          rationale: "A connected SDK is seconds old and a polling SDK is at most about 30 seconds old, so 60 seconds means both channels have failed.",
        },
        {
          metric: "Flag service availability",
          target: "99.99%",
          rationale: "That is about 4.3 minutes of downtime a month, and SDKs keep evaluating from memory, the disk cache and defaults during it.",
        },
      ],
      incidents: [
        {
          scenario: "A relay or a whole region goes down and SDKs serve stale config",
          detection: "SSE disconnect rate spikes and SDK config age passes 60 seconds",
          mitigation: "SDKs reconnect to another relay with jittered backoff and last_seen_version, then fall back to 30 second polling, then the disk cache and defaults. The remaining 20 relays hold all 100K connections.",
        },
        {
          scenario: "An untested feature is accidentally rolled out to 100%",
          detection: "Error rate rises together with a flag change, or a guardrail metric moves more than 2σ within 5 minutes",
          mitigation: "Flip the kill switch (enabled = false) and auto-rollback to the previous version. The audit log shows who changed what and why.",
        },
        {
          scenario: "A flag dependency cycle or corrupt snapshot hangs evaluation",
          detection: "Evaluation watchdog counter rises and CPU spikes on flag checks",
          mitigation: "The SDK returns the default after the 5 ms watchdog or a depth of 10, and save-time cycle detection blocks new cycles. Roll back to the last good env_version.",
        },
        {
          scenario: "A relay restart causes a reconnect storm",
          detection: "Snapshot fetch rate and relay bandwidth spike",
          mitigation: "Jittered exponential backoff on SDKs, a connection rate limit per relay, and Redis serving every snapshot read so PostgreSQL stays untouched.",
        },
      ],
      costDrivers: [
        "Relay instances: 30 relays holding 100K long-lived SSE connections",
        "Push bandwidth: about 75 GB per day compressed in the worst case",
        "Redis for snapshot reads and the polling fallback at about 3.3K requests per second",
        "Kafka, which is tiny at about 50 change events a day",
      ],
      multiRegion:
        "Flag definitions are authoritative in one primary region, and Kafka events are replicated to the other regions where the local relays read them. Each region runs 10 relays near its SDKs, and the kill switch must reach all regions within 5 seconds p99. Because all SDKs can poll Redis in their own region, a primary region outage blocks admin edits but not evaluation or the last known kill state.",
    },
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
          <p>Start by asking your interviewer which flag types and targeting rules are in scope, how fast a kill switch must act, and whether SDKs must keep working when the flag service is down. Those three answers decide almost every later choice.</p>
          <ul>
            <li>Create, update, and archive feature flags (boolean, string, number, JSON variants)</li>
            <li>Target flags by user ID, user attributes (country, plan, device), segments, and percentage rollout</li>
            <li>Gradual rollout in steps of 1%, 5%, 25%, 50%, and then 100%, with rollback at any point</li>
            <li>Experiment support: assign users to variants deterministically, with layers so overlapping experiments stay independent</li>
            <li>Kill switch: disable a feature globally within 5 seconds (p99) for connected SDKs and about 30 seconds for SDKs on the polling fallback</li>
            <li>Prerequisite flags: flag B requires flag A to be on</li>
            <li>Audit log: who changed what flag, when, and why</li>
            <li>SDK support: server-side (Java, Go, Python) with full rules, and client-side (JS, iOS, Android) with results-only evaluation</li>
            <li>Environment separation: dev, staging, and prod with independent flag states</li>
            <li>Scheduled flags: auto-enable at a specific time, such as a launch event</li>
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
          <p>Your interviewer will care most about a flag check that never leaves the process and about how quickly a kill switch lands. Flag checks run on every request, so they must never add a network hop to the hot path.</p>
          <ul>
            <li><strong>Evaluation latency</strong>: a few microseconds typically and under 1 ms at p99, with local memory only and no network call</li>
            <li><strong>Availability</strong>: evaluation is effectively 100% because it is local and falls back to defaults. The flag service itself targets 99.99%.</li>
            <li><strong>Propagation</strong>: p99 under 5 seconds to connected SDKs, and about 30 seconds for SDKs polling</li>
            <li><strong>Scale</strong>: 10,000 flags (2,000 active), 100K SDK instances, and about 1.2B evaluations per second fleet wide, all served from local memory</li>
            <li><strong>Resilience</strong>: SDKs work offline or while the flag service is down, using the last snapshot, the disk cache, and hardcoded defaults</li>
            <li><strong>Zero measurable overhead</strong>: no I/O, no locks, and no allocation worth mentioning on the hot path</li>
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
          <p>Evaluation volume looks scary at about 1.2B per second, but it never touches the service, so it costs nothing to size. What drives the flag platform is the push path. The snapshot size, the SSE connection count per relay, and how many bytes one change multiplies into decide the relay fleet.</p>
          <CapacityTable rows={capacityRows} />
          <p className="text-sm text-muted">The 50 KB snapshot follows from scoping: an SDK key belongs to one project and environment, so it receives about 200 flags and not all 2,000. The push numbers are an upper bound that assumes every change reaches every SDK.</p>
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
            <p className="text-sm text-muted">In the room: say that evaluation is a pure in-memory lookup, and that the relay pushes new snapshots over SSE, so you never hit the database per flag check.</p>
          </div>
          <p>Walk your interviewer through the split between the admin plane and the data plane. Admins write to PostgreSQL through a stateless API. In the same transaction the API writes an audit row and an outbox row, and a publisher moves the outbox row to the <code>flag-changes</code> topic in <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka</Link>. Each regional relay consumes every change, loads the new snapshot, and pushes it over SSE to its SDKs. Each SDK swaps its in-memory map and evaluates locally from then on.</p>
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
          <section>
            <h3>Flag Relay Service</h3>
            <p>The relay is the scaling bottleneck for config propagation, so explain why it exists and how it is deployed. To get a 5 second kill switch by polling, each SDK would have to poll every 2 to 5 seconds, which is 20K to 50K requests per second for mostly identical answers. A relay holds the connections open and pushes only when something changes.</p>
            <p><strong>Scaling.</strong> One relay holds about 10K SSE connections, so 100K SDKs need 10 relays. We run 10 per region in us-east, eu-west, and ap-south. That is 30 relays and 300K connections, so losing a region leaves 20 relays and 200K connections, which still covers every SDK.</p>
            <p><strong>Fan-out.</strong> Every relay must see every change, so each relay reads the whole <code>flag-changes</code> topic under its own consumer group id. A shared group would give each relay only part of the events. The topic is tiny at about 50 events a day. On each event the relay loads the new snapshot from Redis (falling back to the primary) and pushes it. If an event shows an <code>env_version</code> gap, the relay simply reloads the snapshot.</p>
            <p><strong>Reconnects.</strong> An SDK that reconnects sends <code>last_seen_version</code>. The relay answers with a full snapshot if the SDK is behind and with nothing if it is current. Reconnects use jittered exponential backoff so a relay restart does not make 10K SDKs fetch 15 KB each in the same instant.</p>
          </section>
          <section>
            <h3>Evaluation Order</h3>
            <p>The SDK applies a fixed order, and the first step that decides the result wins. Keeping the order fixed and documented is what makes behavior predictable when several features interact.</p>
            <p>For <code>evaluate(&quot;new_checkout&quot;, userCtx)</code>, the decision order is:</p>
            <FlowList items={[
              { title: "Environment enabled?", children: "If no, return off variant (this is the kill switch)." },
              { title: "Prerequisites all on?", children: "If no, return off variant (depth cap 10, 5 ms watchdog)." },
              { title: "User in explicit allowlist?", children: "If yes, return that variant." },
              { title: "Targeting rules, in order.", children: "First match wins, and a rule may carry its own percentage rollout." },
              { title: "Fallthrough.", children: "Use a percentage rollout or a fixed variant." },
            ]} />
            <p>A missing flag or error returns the hardcoded default from code.</p>
          </section>
          <section>
            <h3>Deterministic Percentage Rollout (Key Algorithm)</h3>
            <p>Deterministic MurmurHash rollout is the core algorithm, because users must never flip between on and off when you increase the percentage. The bucket is a pure function of the flag and the user, so no assignment table is needed.</p>
            <FormulaList items={[
              { label: "Bucket assignment", formula: String.raw`\mathrm{bucket} = \mathrm{murmurhash3}(\mathrm{flag\_key} + \text{":"} + \mathrm{user\_id}) \bmod 100` },
              { label: "25% rollout", formula: String.raw`\mathrm{rollout\_percent} = 25 \Rightarrow \mathrm{bucket} < 25 \Rightarrow \mathrm{ON}` },
            ]} />
            <p><strong>Monotonic increase</strong>: moving from 25% to 50% leaves buckets 0-24 STILL ON and turns buckets 25-49 NOW ON. Nobody loses access, and users only gain it.</p>
            <ul>
              <li><strong>Why MurmurHash3</strong>: tens of nanoseconds for a short key, uniform distribution, deterministic</li>
              <li><strong>Why <code>flag_key</code> is in the hash</strong>: two flags at 25% select different users</li>
              <li><strong>Anonymous users</strong>: bucket on a stable device id or cookie, otherwise they flip on every session</li>
            </ul>
          </section>
          <section>
            <h3>Multi-Variant Experiments and Layers</h3>
            <p>Overlapping experiments need two kinds of separation. Experiments in the same layer must be mutually exclusive, so a user sees at most one of them. Experiments in different layers must be independent, so being in one tells you nothing about the other. The platform that analyzes the results is covered in <Link prefetch={false} href="/system-design/problems/80-ab-testing-platform" className="content-internal-link">A/B Testing and Experimentation Platform</Link>.</p>
            <p>For flag <code>&quot;checkout_layout&quot;</code>, variant A is <code>&quot;single_page&quot;</code> (33%), variant B is <code>&quot;multi_step&quot;</code> (33%), and variant C is <code>&quot;wizard&quot;</code> (34%). Cumulative ranges of a second hash assign 0-32 to A, 33-65 to B, and 66-99 to C.</p>
            <FormulaList items={[
              { label: 'Layer "checkout"', formula: String.raw`\mathrm{slot} = \mathrm{murmurhash3}(\text{"layer-checkout"} + \text{":"} + \mathrm{user\_id}) \bmod 100`, note: "Experiment X owns slots 0-49, experiment Y owns slots 50-99 (mutually exclusive)" },
              { label: 'Layer "pricing"', formula: String.raw`\mathrm{slot} = \mathrm{murmurhash3}(\text{"layer-pricing"} + \text{":"} + \mathrm{user\_id}) \bmod 100`, note: "A different seed makes pricing assignment independent of checkout assignment" },
            ]} />
            <p><strong>Exposure data</strong>: one summary per SDK per minute with counts per <code>(flag, variant)</code>, about 1.7K messages/sec across 100K SDKs, not one event per evaluation.</p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Kafka carries two very different streams. The change stream has almost no volume but must never lose an event. The exposure stream has real volume but tolerates loss.</p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
            <p>The admin edit path validates rules and the dependency graph, then runs one PostgreSQL transaction: <code>UPDATE flag_environments</code> (<code>version + 1</code>, <code>env_version + 1</code>), <code>INSERT flag_audit_log</code>, and <code>INSERT flag_outbox</code>.</p>
            <FlowList items={[
              { title: "Publish the change.", children: <>The outbox publisher deletes the Redis key <code>flags:&lt;project&gt;:&lt;env&gt;</code>, then sends the event to <code>flag-changes</code>.</> },
              { title: "Reload and push at each relay.", children: <>The relay consumes the event and loads the snapshot (Redis, else primary). It reloads from the primary if the snapshot <code>env_version</code> is below the event <code>env_version</code>, which guards a stale cache refill, then pushes the snapshot over SSE.</> },
              { title: "Catch up after a missed push.", children: <>SDKs poll every 30 s with <code>last_seen_version</code>.</> },
            ]} />
          </section>
          <section>
            <h3>Prerequisite Flags</h3>
            <p>Flag B can require flag A. The admin API runs a depth-first search on the project&apos;s prerequisite graph when a flag is saved and rejects cycles. The search runs inside the saving transaction under a per-project advisory lock, because two admins can each save an edit that is acyclic on its own (A requires B, and B requires A). The SDK still caps prerequisite depth at 10 and runs a 5 ms watchdog that returns the default, so a corrupt snapshot cannot hang a request. Turning off a parent turns off all dependents, so the UI should list them before the flip.</p>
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
            <h3>Admin and SDK Endpoints</h3>
            <p>Admin endpoints change flags and always write an audit entry. SDK endpoints are read only, authenticated by an environment scoped SDK key, and the browser and mobile variant returns results rather than rules.</p>
            <CodeBlock language="http" code={`POST   /api/flags                  Create flag with targeting rules
GET    /api/flags                  List all flags (paginated)
GET    /api/flags/{key}            Flag details with all environments
PUT    /api/flags/{key}            Update flag, body carries expected version (409 on conflict)
DELETE /api/flags/{key}            Archive flag (soft delete)
POST   /api/flags/{key}/toggle     Kill switch enable or disable
GET    /api/flags/{key}/audit      Audit log with diffs
POST   /api/flags/{key}/schedule   Schedule future enable or disable

# SDK endpoints
GET    /api/sdk/flags?env=prod     Full snapshot for the key's project, ETag = env_version
GET    /api/sdk/stream?env=prod    SSE stream of snapshots, accepts last_seen_version
POST   /api/sdk/evaluate           Results-only evaluation for browser and mobile clients`} />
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
            <p>PostgreSQL gives ACID updates for metadata and JSONB for flexible rules, and the write load is tiny at about 50 changes a day. The outbox table is what ties a flag change to its Kafka event without a dual write.</p>
            <CodeBlock language="sql" code={`CREATE TABLE feature_flags (
    flag_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    flag_key    TEXT UNIQUE NOT NULL,
    project     TEXT NOT NULL,
    name        TEXT NOT NULL,
    description TEXT,
    flag_type   TEXT NOT NULL CHECK (flag_type IN ('boolean','string','number','json')),
    created_by  UUID, created_at TIMESTAMPTZ DEFAULT NOW(),
    archived    BOOLEAN DEFAULT FALSE
);

CREATE TABLE flag_environments (
    flag_id         UUID REFERENCES feature_flags(flag_id),
    environment     TEXT NOT NULL,
    enabled         BOOLEAN DEFAULT FALSE,   -- the kill switch
    default_variant JSONB,
    fallthrough     JSONB,
    rules           JSONB,
    prerequisites   JSONB,
    version         BIGINT DEFAULT 1,        -- per row, for optimistic locking
    updated_at      TIMESTAMPTZ DEFAULT NOW(),
    updated_by      UUID,
    PRIMARY KEY (flag_id, environment)
);

CREATE TABLE env_versions (
    project     TEXT NOT NULL,
    environment TEXT NOT NULL,
    env_version BIGINT NOT NULL,             -- bumped on every change, drives gap detection
    PRIMARY KEY (project, environment)
);

CREATE TABLE flag_outbox (
    outbox_id   BIGSERIAL PRIMARY KEY,
    payload     JSONB NOT NULL,
    created_at  TIMESTAMPTZ DEFAULT NOW(),
    published   BOOLEAN DEFAULT FALSE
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
            <p>Redis holds the serialized snapshot per project and environment. It is deleted when a change is published and rebuilt on the next read, so relays and polling SDKs never read PostgreSQL directly.</p>
            <CodeBlock language="redis" code={`SET flags:proj_checkout:production '{...snapshot...}' EX 300
SET flag_version:proj_checkout:production 42`} />
          </section>
          <section>
            <h3>SDK In-Memory (Atomic Pointer Swap)</h3>
            <p>The store holds one immutable map behind a single reference. An update builds a new map and replaces the reference in one assignment, so readers see either the old snapshot or the new one and never a mix.</p>
            <CodeBlock language="typescript" code={`class FlagStore {
  // In Java declare this reference volatile. In Go use atomic.Pointer.
  private flags: ReadonlyMap<string, FlagDef> = new Map();

  get(key: string): FlagDef | undefined {
    return this.flags.get(key);
  }

  update(next: Map<string, FlagDef>): void {
    this.flags = next; // one assignment swaps the whole snapshot
  }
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
            <p>On startup the SDK uses the disk cache first so it can serve immediately, then fetches from a relay, and falls back to the hardcoded defaults if both are missing. At runtime it uses the stream first, then polling, then the cache. Evaluation never makes a network call in any of these states.</p>
          </section>
          <section>
            <h3>Concurrent Flag Updates</h3>
            <p>Edits use optimistic locking with <code>UPDATE ... WHERE version = $expected</code>. A conflict returns 409 and the UI shows the diff, so two admins cannot silently overwrite each other.</p>
          </section>
          <section>
            <h3>No Dual Write Between PostgreSQL and Kafka</h3>
            <p>If the API wrote to PostgreSQL and then published to Kafka, a crash between the two would commit the change without telling the relays. Instead the flag row, the audit row, and a <code>flag_outbox</code> row commit in one transaction, and a publisher drains the outbox to Kafka with at-least-once delivery. A duplicate event is harmless because relays ignore any <code>env_version</code> they already hold. See the <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">Transactional Outbox Pattern</Link>.</p>
          </section>
          <section>
            <h3>Relay Failure</h3>
            <p>SDKs detect the disconnect, reconnect to another relay with jittered backoff, and send <code>last_seen_version</code>. They receive a full snapshot if they are behind. If all relays are down they poll the API every 30 seconds, and if the API is down they keep using the cached flags.</p>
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
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip the layer and prerequisite depth unless the interview targets staff level.</p>
                <ul className="minute-cut-list">
                  <li>SDK local evaluation in microseconds (8 min)</li>
                  <li>Config push via SSE from the relay (9 min)</li>
                  <li>Disk cache survives a restart or a relay outage (8 min)</li>
                </ul>
              </li>
              <li>Separate the admin plane (flag definitions in PostgreSQL) from the data plane (SDK local evaluation). The relay pushes snapshots, so the hot path never reaches the database.</li>
              <li>Deterministic percentage rollout: <code>murmurhash3(flag_key + &quot;:&quot; + user_id) % 100</code>. Because the increase is monotonic, users never lose access when a rollout grows from 25% to 50%.</li>
              <li>Size the push path, not the evaluations. 100K connections at 10K per relay, and about 75 GB a day of compressed snapshots, is the real cost.</li>
              <li>Explain why the outbox exists. A plain write to PostgreSQL followed by a publish to Kafka can lose the event.</li>
              <li>Experiment layers with independent hash seeds prevent correlated assignment across overlapping experiments.</li>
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
          <p>Feature flags trade evaluation speed and availability against config freshness, with a local SDK snapshot on one side and server-side evaluation on the other.</p>
          <section>
            <h3>Full Snapshot Push vs Delta Updates</h3>
            <p>Both options deliver the same result. The question is whether you pay in bandwidth or in complexity. At 100K SDKs and 50 changes a day, bandwidth is cheap enough that simplicity wins.</p>
            <ContentTable
              headers={["Delivery mode", "Behavior", "Bandwidth and trade-offs"]}
              rows={[
                { mode: "Full Snapshot (this design)", behavior: "Every update: relay sends the complete snapshot of the SDK's project (~50 KB, ~15 KB compressed), and the SDK replaces its entire in-memory map atomically", tradeoffs: "Always consistent, and recovery uses the same code as startup. Worst case (every change reaches every SDK): 100K x 50 KB = 5 GB per change, 250 GB/day raw. Compressed: 100K x 15 KB = 1.5 GB per change, 75 GB/day, about 0.87 MB/sec average" },
                { mode: "Delta Updates", behavior: "Only send the changed flag definition (~1 KB with envelope)", tradeoffs: "100K x 1 KB = 100 MB per change, about 5 GB/day, 50x less than raw snapshots (about 15x less than compressed). Ordering matters: a missed delta leaves state diverged. Needs sequence numbers and gap detection, with a snapshot fallback anyway" },
              ]}
            />
            <p><strong>Recommendation</strong>: use a full snapshot at this scale because simplicity and consistency beat bandwidth. Switch to deltas with <code>env_version</code> gap detection if changes reach thousands a day or the fleet approaches 1M instances.</p>
          </section>
          <section>
            <h3>In-Process SDK vs Remote Evaluation API</h3>
            <p>The in-process SDK wins on latency and availability but exposes the rules to the host. Remote evaluation hides the rules but puts a network hop on every check.</p>
            <ContentTable
              headers={["Evaluation mode", "Latency and availability", "Trade-offs"]}
              rows={[
                { mode: "In-Process SDK (recommended for servers)", behavior: "Latency: a few microseconds. Availability: independent of the flag service, works offline", tradeoffs: "Rules are visible to the host process, and every language needs an SDK" },
                { mode: "Remote Evaluation API", behavior: "Latency: 5-20 ms. Availability: depends on the service", tradeoffs: "Rules stay private, with one implementation. A network failure stops flags from changing, so clients still need defaults" },
              ]}
            />
            <p><strong>Production pattern</strong>: server-side uses an in-process SDK with a secret SDK key. Client-side has the service evaluate for the user and return results only.</p>
          </section>
          <section>
            <h3>Deterministic Hash vs Server-Assigned Cohort</h3>
            <p>A hash needs no storage and is naturally sticky. A stored cohort gives manual control at the price of a lookup.</p>
            <ContentTable
              headers={["Assignment strategy", "Advantages", "Limitations"]}
              rows={[
                { strategy: "Deterministic Hash (MurmurHash3)", advantages: "Stateless, no storage, monotonic rollout", limitations: "Cannot manually override one user except through the allowlist" },
                { strategy: "Server-Assigned Cohort", advantages: "Full control, and assignment stays fixed even if the algorithm changes", limitations: "Requires a lookup and storage per user and flag" },
              ]}
            />
            <p><strong>Recommendation</strong>: use a deterministic hash for most flags, and server-assigned cohorts only for formal experiments that must freeze membership.</p>
          </section>
          <section>
            <h3>Consistency Model: Bounded Eventual Consistency</h3>
            <p>A flag change reaches different SDKs at different times, and the design bounds that window instead of removing it. Connected SDKs converge within seconds, and SDKs on the fallback path within about 30 seconds.</p>
            <ContentTable
              caption="Timeline of a flag change"
              headers={["Time", "Step"]}
              rows={[
                { time: "T+0s", step: 'Admin clicks "Enable flag"' },
                { time: "T+0.1s", step: "API commits flag row, audit row and outbox row in one transaction" },
                { time: "T+0.3s", step: "Publisher clears the Redis key and sends the event to Kafka" },
                { time: "T+0.5s", step: "Relays consume the event and reload the snapshot" },
                { time: "T+1s", step: "Relays push the snapshot over SSE" },
                { time: "T+5s", step: "p99 of connected SDKs have swapped their map" },
                { time: "T+30s", step: "SDKs on the polling fallback have caught up" },
              ]}
            />
            <p><strong>CAP analysis</strong>: this is an AP system by design. During a network partition, SDKs serve stale cached flags (availability over consistency). Flags are NOT a source of truth for critical business logic.</p>
            <p>For the background theory, see <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem and Consistency Models</Link>. Caching of the snapshot in Redis follows the patterns in <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>.</p>
          </section>
        </div>
      ),
    },
  ],
};
