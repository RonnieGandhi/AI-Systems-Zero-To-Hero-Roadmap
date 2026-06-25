import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Active geofences", calculation: "Given (assumption documented in value)", value: "100M" },
  { metric: "Active devices", calculation: "Given (assumption documented in value)", value: "10M concurrently" },
  { metric: "Location updates / sec", calculation: "From Location updates / day ÷ 86400 (+ peak factor in value)", value: "5M peak" },
  { metric: "Avg geofence polygon vertices", calculation: "Given (typical workload assumption)", value: "6" },
  { metric: "Geofence storage per fence", calculation: "Given", value: "~500 bytes" },
  { metric: "Total geofence data", calculation: "100M × 500B", value: "50 GB" },
  { metric: "Trigger events / sec", calculation: "Given", value: "~50K" },
  { metric: "Event notification delivery", calculation: "Given (assumption documented in value)", value: "< 5 seconds" },
];

const createGeofence = `POST /api/v1/geofences
{
  "name": "Downtown Store #42",
  "type": "polygon",
  "coordinates": [
    {"lat": 37.7749, "lng": -122.4194},
    {"lat": 37.7759, "lng": -122.4184},
    {"lat": 37.7739, "lng": -122.4174},
    {"lat": 37.7729, "lng": -122.4184}
  ],
  "triggers": ["enter", "exit", "dwell"],
  "dwell_time_seconds": 120,
  "metadata": {"store_id": "s-42"},
  "webhook_url": "https://client.example.com/geofence-events"
}
Response: 201 Created { "fence_id": "fence-uuid", "status": "active" }`;

const batchLocation = `POST /api/v1/locations/batch
{
  "device_id": "device-uuid",
  "locations": [
    {"lat": 37.7749, "lng": -122.4194, "accuracy": 10, "timestamp": 1710400000},
    {"lat": 37.7751, "lng": -122.4190, "accuracy": 8, "timestamp": 1710400005}
  ]
}`;

const getEvents = `GET /api/v1/geofences/{fence_id}/events?start=2025-03-14T00:00:00Z&end=2025-03-14T23:59:59Z`;

const activeDevices = `GET /api/v1/geofences/{fence_id}/devices?status=inside
→ { "devices": [...], "count": 42 }`;

const pgSchema = `CREATE TABLE geofences (
    fence_id        UUID PRIMARY KEY,
    app_id          UUID NOT NULL,
    name            VARCHAR(255),
    fence_type      ENUM('polygon', 'circle') NOT NULL,
    geometry        GEOMETRY(Polygon, 4326),
    center_lat      DECIMAL(10,7),
    center_lng      DECIMAL(10,7),
    radius_meters   INT,
    triggers        JSONB,
    dwell_seconds   INT DEFAULT 0,
    metadata        JSONB,
    group_id        UUID,
    webhook_url     TEXT,
    active          BOOLEAN DEFAULT TRUE,
    active_hours    JSONB,
    created_at      TIMESTAMP,
    updated_at      TIMESTAMP
);
CREATE INDEX idx_geometry ON geofences USING GIST(geometry);`;

const clickhouseSchema = `CREATE TABLE geofence_events (
    event_id        UUID,
    fence_id        UUID,
    device_id       UUID,
    app_id          UUID,
    event_type      Enum8('enter'=1, 'exit'=2, 'dwell'=3),
    timestamp       DateTime,
    lat             Float64,
    lng             Float64,
    dwell_seconds   UInt32
) ENGINE = MergeTree()
PARTITION BY toYYYYMM(timestamp)
ORDER BY (app_id, fence_id, timestamp);`;



const kafkaEventDesign = `Topic: geofencing_service-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "geofencing_service-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: geofencing_service-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Geofencing Service: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors(["realtime"], []);
export const content: ProblemContent = {
  slug: "55-geofencing-service",
  category: "geo-location",
  difficulty: "medium",
  companies: ["Uber","Lyft","DoorDash","Google"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["06-sql-vs-nosql","05-consistent-hashing","20-stream-processing-basics","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "55-geofencing-service",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design Geofencing Service.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Point-in-polygon tests, Geofence event triggers, R-tree indexing?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
      }
    ],
    "inScope": [
      "Point-in-polygon tests",
      "Geofence event triggers",
      "R-tree indexing",
      "Batch vs streaming detection",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Full payment processing (#24)",
      "Turn-by-turn map rendering (#54)",
      "Driver/rider identity verification and background checks"
    ],
    "assumptions": [
      "Single metro / region unless interviewer asks for multi-city",
      "Mobile clients with intermittent connectivity — server is source of truth",
      "Managed geo + messaging infra (Kafka, Redis, RDS) is acceptable"
    ]
  },
  "probes": [
    {
      "question": "How would you design Point-in-polygon tests?",
      "answer": "Point-in-polygon tests: When designing point-in-polygon tests in geofencing service, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare point-in-polygon tests to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design geofence event triggers?",
      "answer": "geofence event triggers: point-in-polygon or H3 overlap for enter/exit events. Stream locations through geofence index → Kafka.",
      "level": "senior"
    },
    {
      "question": "How would you design R-tree indexing?",
      "answer": "R-tree indexing: When designing r-tree indexing in geofencing service, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare r-tree indexing to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design batch vs streaming detection?",
      "answer": "batch vs streaming detection: When designing batch vs streaming detection in geofencing service, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare batch vs streaming detection to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "Location update ingestion — write QPS to geo-index exceeds single-cell capacity; matching latency degrades. Fix: partition by H3 cell, batch location pings, scale matching service independently from ingestion.",
      "level": "senior"
    },
    {
      "question": "How do you roll out a schema or API change without downtime?",
      "answer": "Expand → dual-write/dual-read → backfill → contract. For geofencing service: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core geofencing service flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
  }
} as any,
  title: "Design a Geofencing Service",
  order: 55,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Create geofences</strong>: Define virtual geographic boundaries with metadata</li>
          <li><strong>Real-time trigger</strong>: Detect enter, exit, or dwell events</li>
          <li><strong>Event notifications</strong>: Fire webhooks/push on geofence triggers</li>
          <li><strong>Bulk management</strong>: Support millions of active geofences</li>
          <li><strong>Geofence types</strong>: Static, dynamic, time-based</li>
          <li><strong>Dwell detection</strong>: Trigger after user stays inside for N seconds</li>
          <li><strong>Geofence groups</strong>: Group by category</li>
          <li><strong>Analytics</strong>: Track entry/exit counts, dwell time</li>
          <li><strong>Multi-tenant</strong>: Support multiple clients</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Geofence check in &lt; 10 ms per device update</li>
          <li><strong>Real-time</strong>: Event triggered within 5 seconds</li>
          <li><strong>Scale</strong>: 100M+ active geofences, 10M+ devices</li>
          <li><strong>Throughput</strong>: 5M location updates/sec at peak</li>
          <li><strong>Accuracy</strong>: Handle geofences as small as 50m radius</li>
          <li><strong>Availability</strong>: 99.99%</li>
          <li><strong>Durability</strong>: No trigger events lost (at-least-once delivery)</li>
          <li><strong>Battery Aware</strong>: Minimize GPS polling frequency</li>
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
            <h3>Spatial Index: Two-Phase Filtering</h3>
            <CodeBlock language="text" code={`Phase 1: Coarse filtering with spatial index (R-tree or Geohash)
  Each geofence has a bounding box → R-tree indexes these
  Query: "Which bounding boxes contain (lat, lng)?"
  Result: ~10-50 candidate geofences (from 100M → 50)
  Time: O(log N)

Phase 2: Precise point-in-polygon test (ray casting)
  For each candidate, ray from point to infinity
  Count intersections with polygon edges
  Odd → inside; Even → outside
  Time: O(V) per polygon (~300 operations → microseconds)

Total: < 1 ms per location update`} />
          </section>
          <section>
            <h3>Geofence Evaluation Engine: Processing 5M Updates/Sec</h3>
            <CodeBlock language="text" code={`Architecture: Flink streaming application

Kafka Topic: location-updates (256 partitions by device_id)

Flink Job:
  1. Consume location updates
  2. Query spatial index (R-tree via sidecar)
  3. Get candidate geofences (10-50)
  4. Point-in-polygon check for each
  5. Compare with previous state (Redis lookup)
  6. If state changed → emit trigger event to Kafka

Scaling: Partition by geohash region, each worker loads only its region's fences`} />
          </section>
          <section>
            <h3>Dwell Detection: Preventing False Triggers</h3>
            <CodeBlock language="text" code={`On ENTER: Start a dwell timer (e.g., 60 seconds)
  SET dwell_timer:{device}:{fence} 1 EX 60

On each update inside: check if timer expired → trigger DWELL event
On EXIT before expiry: delete timer → pass-through ignored

GPS Jitter handling: Hysteresis buffer
  Enter threshold: > 10m inside boundary
  Exit threshold: > 10m outside boundary
  Dead zone: within 10m → maintain current state`} />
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
          <section><h3>Create Geofence</h3><CodeBlock language="http" code={createGeofence} /></section>
          <section><h3>Batch Location Update</h3><CodeBlock language="http" code={batchLocation} /></section>
          <section><h3>Get Geofence Events</h3><CodeBlock language="http" code={getEvents} /></section>
          <section><h3>Query Active Devices</h3><CodeBlock language="http" code={activeDevices} /></section>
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
          <section><h3>PostgreSQL + PostGIS — Geofence Definitions</h3><CodeBlock language="sql" code={pgSchema} /></section>
          <section>
            <h3>Redis: Device State + Dwell Timers</h3>
            <CodeBlock language="text" code={`device_fence:{device_id}:{fence_id} → Hash { state, entered_at }
dwell_timer:{device_id}:{fence_id} → "1" (TTL: dwell_seconds)
device_loc:{device_id} → Hash { lat, lng, accuracy, timestamp }
fence_device_count:{fence_id} → INT`} />
          </section>
          <section><h3>ClickHouse — Event Analytics</h3><CodeBlock language="sql" code={clickhouseSchema} /></section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <ContentTable
          headers={["Concern", "Solution"]}
          rows={[
            { concern: "Evaluation engine failure", solution: "Flink checkpointing; consumer group rebalance" },
            { concern: "Spatial index crash", solution: "Rebuild from PostGIS (2-3 min for 100M fences); replicas serve during rebuild" },
            { concern: "Redis state loss", solution: "Redis Cluster with AOF persistence" },
            { concern: "Webhook delivery failure", solution: "Exponential backoff retry (max 5); DLQ" },
            { concern: "Duplicate triggers", solution: "Idempotent processing: dedup by (device, fence, type, 5-min window)" },
            { concern: "GPS accuracy poor", solution: "Ignore updates with accuracy > 100m" },
          ]}
        />
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Battery Optimization: Adaptive Location Frequency</h3>
            <CodeBlock language="text" code={`Far from geofence (>5km): update every 5 min (cell tower) → negligible battery
Approaching (1-5km): update every 60 sec (WiFi-assisted) → ~1%/hr
Near boundary (<1km): update every 10 sec (GPS) → ~3%/hr
Inside fence (dwell): update every 30 sec → ~2%/hr`} />
          </section>
          <section>
            <h3>Client-Side vs Server-Side vs Hybrid</h3>
            <CodeBlock language="text" code={`Hybrid Approach ⭐:
  1. Server manages all 100M geofences
  2. For each device, server identifies 20 nearest fences
  3. Push these 20 to client's native geofencing API
  4. Client triggers instantly (offline-capable)
  5. Client also sends location updates for fences beyond the 20`} />
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Frame as point-in-polygon or radius check against geofence definitions — batch pre-filter before exact geometry.</li>
              <li>Explain geohash grid indexing to narrow candidate fences before precise intersection test.</li>
              <li>Cover event-driven triggers: location update → match fences → publish enter/exit events to a queue.</li>
              <li>Discuss sync inline evaluation (low latency, limited fences) vs async (millions of fences, seconds delay).</li>
              <li>Mention fence versioning when businesses update boundaries — in-flight trips need consistent fence set.</li>
              <li>Common pitfall: brute-force checking every fence globally — spatial index is non-negotiable at scale.</li>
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
            <h3>R-tree vs Geohash Grid vs Quadtree</h3>
            <ContentTable
              headers={["Index", "Characteristics", "Memory", "Best For"]}
              rows={[
                { index: "R-tree ⭐", chars: "Balanced tree of bounding rectangles, great for overlapping polygons", memory: "10 GB for 100M", best: "General purpose, PostGIS" },
                { index: "Geohash Grid", chars: "Divide world into grid cells, simpler, works with Redis", memory: "Depends on precision", best: "Distributed cache, simpler deployments" },
                { index: "Quadtree", chars: "Recursive subdivision, adapts to density", memory: "Dynamic", best: "Non-uniform distribution (dense + sparse)" },
              ]}
            />
          </section>
          <section>
            <h3>In-Line vs Async Evaluation</h3>
            <CodeBlock language="text" code={`In-Line: Synchronous check in request path → lowest latency but can't handle 5M/sec
Async (Kafka + Flink) ⭐: Decouple ingestion from evaluation → handles 5M/sec easily
  For safety-critical: use in-line path for high-priority fences`} />
          </section>
        </div>
      ),
    },
  ],
};
