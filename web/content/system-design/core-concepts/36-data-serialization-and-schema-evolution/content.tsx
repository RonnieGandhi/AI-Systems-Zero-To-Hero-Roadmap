import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Data Serialization & Schema Evolution";
export const summary = "How bytes move between services — JSON, Protobuf, Avro — and how backward/forward compatibility rules plus a schema registry let you deploy producers and consumers independently without breaking the pipeline.";

const tableFormats = [
  {
    format: "JSON",
    encoding: "Human-readable text; UTF-8",
    pros: "Universal debugging; schema-less flexibility; browser-native",
    cons: "Verbose; no enforced schema; slow parse; float/key ordering ambiguities",
  },
  {
    format: "Protobuf (Protocol Buffers)",
    encoding: "Binary; field-tagged wire format",
    pros: "Compact; fast; strong codegen; gRPC native",
    cons: "Not human-readable; breaking changes if field numbers reused",
  },
  {
    format: "Avro",
    encoding: "Binary; schema embedded or via registry ID",
    pros: "Schema-in-payload or registry ref; excellent for Kafka data lakes",
    cons: "Reader/writer schema resolution rules must be understood",
  },
];

const tableCompatibility = [
  {
    mode: "Backward compatible",
    rule: "New schema can read old data",
    example: "Add optional field with default — old writers omit it, new readers default it",
  },
  {
    mode: "Forward compatible",
    rule: "Old schema can read new data",
    example: "Old reader ignores unknown fields — new writers add fields old consumers skip",
  },
  {
    mode: "Full compatible",
    rule: "Both directions",
    example: "Only add optional fields with defaults; never remove or retype",
  },
];

const tableTradeoffs = [
  {
    benefit: "**Independent deploys** — roll out new producer fields without coordinated consumer releases",
    cost: "**Governance overhead** — schema registry, compatibility CI checks, and deprecation policies",
  },
  {
    benefit: "**Compact wire format** — Protobuf/Avro cut bandwidth and storage 3–10× vs JSON on high-volume Kafka topics",
    cost: "**Operational tooling** — cannot `curl` and read payloads; need schema-aware debuggers",
  },
];

const tableUsage = [
  {
    system: "Kafka + Confluent Schema Registry",
    format: "Avro with BACKWARD_TRANSITIVE",
    rationale: "Consumers always read latest registered schema; producers auto-register on publish.",
  },
  {
    system: "gRPC microservices",
    format: "Protobuf .proto contracts",
    rationale: "Codegen in Go/Java/TS; breaking changes caught at compile time if field numbers respected.",
  },
  {
    system: "Public REST APIs",
    format: "JSON + OpenAPI spec",
    rationale: "Human debuggable; versioning via URL prefix or Accept header (concept #32).",
  },
];

export const content: ConceptContent = {
  slug: "36-data-serialization-and-schema-evolution",
  title,
  summary,
  order: 36,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-3">Every RPC and event carries a serialization format — JSON, Protobuf, Avro. We pick based on schema evolution needs, payload size, and whether consumers can change independently.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">The process of converting in-memory data structures into bytes for network transmission or disk storage, governed by an explicit or implicit schema that defines field names, types, and evolution rules.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Enable reliable inter-service communication and durable event logs where producers and consumers may run different code versions simultaneously during rolling deploys.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Kafka event payloads, gRPC service contracts, API request/response bodies, database CDC streams, and cross-team integration boundaries.</p>
            </div>
          </div>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Mental Model",
      icon: "🧠",
      content: (
        <div className="stack-md">
          <p className="text-sm text-muted mb-2">Pick format by <strong>consumer diversity</strong> and <strong>volume</strong>. Public APIs → JSON + OpenAPI. Internal high-throughput pipes → Protobuf or Avro + schema registry. The hard part is not encoding — it is <strong>schema evolution without breaking old readers</strong>.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📜 Schema contract</p>
              <p className="text-xs mt-1">The agreed shape of data — .proto file, Avro JSON schema, or OpenAPI component. Versioned and reviewed like code.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">⬅️ Backward compat</p>
              <p className="text-xs mt-1">New consumer reads old data — safe to deploy consumers first.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">➡️ Forward compat</p>
              <p className="text-xs mt-1">Old consumer reads new data — safe to deploy producers first (ignores unknown fields).</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Protobuf/Avro for internal services (compact, typed, evolvable); JSON at the public API boundary. Forward and backward compatibility rules matter — never remove a field without a deprecation window; add optional fields with defaults.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Why It Matters in HLD",
      icon: "🎯",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Serialization format choice affects compatibility, performance, and schema migration — plan evolution before production traffic. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Multiple teams own producers/consumers, Kafka topics retain data for days, or gRPC services deploy independently on rolling schedules.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Coordinated big-bang deploys, deserialization crashes on unknown fields, and silent data corruption from type mismatches.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Wire efficiency at Kafka scale, compile-time contract safety (Protobuf), and auditability of schema change history.</p>
            </div>
          </div>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Architecture & Data Flow",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <p className="text-sm">Walk schema evolution as interview steps. <strong>Step 1 — Choose format:</strong> JSON for public APIs, Protobuf/Avro for internal high-throughput. <strong>Step 2 — Define schema:</strong> required fields, optional fields, defaults. <strong>Step 3 — Forward compat:</strong> new consumers read old data (add optional fields). <strong>Step 4 — Backward compat:</strong> old consumers read new data (never remove required fields). <strong>Step 5 — Registry:</strong> schema registry validates compatibility on publish (Confluent model).</p>
          <AsciiDiagram diagram={diagram1} />
          <h3>Protobuf safe evolution example</h3>
          <CodeBlock language="protobuf" code={`// v1 — original
message OrderEvent {
  int32 order_id = 1;
  string status = 2;
}

// v2 — backward + forward compatible add
message OrderEvent {
  int32 order_id = 1;
  string status = 2;
  optional string customer_email = 3;  // new optional field
  reserved 4;                          // never reuse removed field numbers
  reserved "legacy_field";
}`} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say "add optional fields with defaults, never rename in place" — Avro/Protobuf schema registry is the production answer; JSON schema for public APIs with explicit versioning.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">JSON vs Protobuf vs Avro — schema enforcement, size, and evolution rules we compare:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Format comparison</strong> — trade readability against wire efficiency and schema enforcement:</li>
          </ul>
          <ContentTable headers={["Format", "Encoding", "Pros", "Cons"]} rows={tableFormats} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Compatibility modes</strong> — registry enforces one of these on every schema registration:</li>
          </ul>
          <ContentTable headers={["Mode", "Rule", "Safe Change Example"]} rows={tableCompatibility} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Breaking changes</strong> (avoid): remove field without <code>reserved</code>, change field type, rename field number, change field number assignment.</li>
            <li><strong>Schema registry</strong>: central store (Confluent, AWS Glue); assigns monotonic schema IDs; runs compatibility check before accept; consumers fetch schema by ID at deserialize time.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Binary efficiency trades human readability and debugging ease — we articulate both:</p>
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
          <p className="text-sm mt-3"><strong>JSON at the edge, binary on the bus</strong> is a common pattern: REST/GraphQL APIs expose JSON for client debuggability; internal Kafka topics use Avro/Protobuf for throughput. Concept <strong>#32 API Contract</strong> governs the JSON surface; this concept governs the pipeline bytes underneath.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Breaking schema changes, unknown field drops, and double serialization — we volunteer:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">💥 Schema Registry Rejection at Deploy</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Engineer retypes <code>int32 amount</code> to <code>string amount</code> — registry rejects; producer cannot publish; pipeline stalls.</p>
            <p className="text-xs"><strong>Mitigation:</strong> CI compatibility check against registry; add new field <code>amount_v2</code> as string, deprecate old field; never change types in place.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🗄️ Tombstone Field Number Reuse</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Field 3 removed in v2; engineer reassigns field 3 to a new meaning in v3 — old data deserializes into wrong semantics.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Protobuf <code>reserved 3;</code> permanently; Avro aliases for renames; document deprecation in schema comments.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 JSON Hot Path Bottleneck</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> 50K events/sec Kafka topic with JSON payloads — CPU spent in parse/serialize dominates consumer lag.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Migrate to Avro with schema registry; or Protobuf for gRPC-native services; keep JSON only on low-volume control planes.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-8",
      title: "8. Common HLD Usage",
      icon: "💼",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Kafka CDC pipelines, gRPC services, and event sourcing depend on schema evolution:</p>
          <ContentTable headers={["Production System", "Format", "Rationale"]} rows={tableUsage} />
        </div>
      ),
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Discuss serialization when multiple services share an event stream or API over time:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Use schema registry + Avro/Protobuf when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li><strong>Kafka topic</strong> has multiple consumer teams and retained history (concept <strong>#18</strong>).</li>
              <li><strong>Deploy order</strong> cannot be synchronized — consumers and producers roll independently.</li>
              <li><strong>Payload size</strong> at MB/sec scale — binary encoding saves broker disk and network.</li>
              <li><strong>Data lake ingestion</strong> — Avro + schema evolution feeds Spark/Presto with stable column mapping.</li>
            </ul>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel mt-3">
            <span className="text-sm font-bold text-accent block mb-2">⏭️ JSON is fine when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>Public REST API with human debugging needs (pair with OpenAPI — concept <strong>#32</strong>).</li>
              <li>Low-volume internal APIs where schema flexibility outweighs wire cost.</li>
              <li>Prototyping — migrate to Protobuf before production Kafka load.</li>
            </ul>
          </div>
        </div>
      ),
    },
    {
      type: "section-10",
      title: "10. Related Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Serialization connects to Kafka guarantees, API contracts, and event sourcing:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>#18 Kafka Architecture &amp; Guarantees</strong> — Avro payloads, schema ID in message header, consumer deserialization flow.</li>
            <li><strong>#32 API Contract &amp; Integration Design</strong> — JSON/OpenAPI versioning, error envelopes, and public API evolution policy.</li>
            <li><strong>#03 Network Protocols (HTTP/gRPC)</strong> — gRPC uses Protobuf on the wire; REST typically uses JSON.</li>
            <li><strong>#19 Event Sourcing &amp; CQRS</strong> — event schema versioning across replayed event logs.</li>
            <li><strong>#32 Distributed Message Broker</strong> (problem) — schema-governed topic contracts between producer fleets.</li>
            <li><strong>#102 CDC Pipeline</strong> (problem) — Debezium emits Avro/JSON change events with schema registry.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Avro Reader/Writer Schema Resolution</h3>
          <p className="text-sm">Avro separates <strong>writer schema</strong> (embedded in each message or referenced by ID) from <strong>reader schema</strong> (what the consumer expects). On deserialize, Avro resolves differences: missing fields get defaults; extra fields are skipped; field aliases map renames. This is why Avro dominates Kafka data lakes — Spark jobs written against schema v1 still read v5 data if evolution rules were followed.</p>

          <h3>Confluent Schema Registry Compatibility Levels</h3>
          <ContentTable
            headers={["Level", "Rule", "Typical Use"]}
            rows={[
              { level: "BACKWARD", rule: "New schema can read data written by previous schema", use: "Deploy consumers before producers" },
              { level: "FORWARD", rule: "Previous schema can read data written by new schema", use: "Deploy producers before consumers" },
              { level: "FULL", rule: "Both backward and forward", use: "Maximum deploy flexibility" },
              { level: "BACKWARD_TRANSITIVE", rule: "New schema can read ALL prior versions", use: "Kafka default for most teams" },
            ]}
          />

          <h3>Protobuf vs JSON Size Example</h3>
          <CodeBlock language="text" code={`// Same logical message:
JSON:   {"order_id":12345,"status":"SHIPPED","items":[{"sku":"ABC","qty":2}]}  → ~72 bytes
Proto:  [field tags + varint encoding]                                         → ~18 bytes

// At 100K events/sec:
JSON:   ~7.2 MB/s wire + parse CPU
Proto:  ~1.8 MB/s wire + faster zero-copy decode`} />

          <h3>JSON Schema Evolution (Weaker Guarantees)</h3>
          <p className="text-sm">Without a registry, JSON evolution relies on convention: only add optional keys, never remove keys consumers depend on, use <code>null</code> for absent vs missing distinction carefully. OpenAPI <code>additionalProperties: false</code> catches unexpected fields in strict mode but breaks forward compatibility. For public APIs (concept <strong>#32</strong>), version via <code>/v1/</code> URL prefix when breaking changes are unavoidable.</p>

          <h3>CDC + Schema Registry Pipeline</h3>
          <p className="text-sm">Debezium captures row changes from Postgres/MySQL WAL, converts to Avro with a schema derived from table DDL. Schema registry stores one schema per table topic. Downstream Spark Structured Streaming reads by schema ID — column adds in the source DB propagate as compatible schema bumps without stopping the pipeline. Ties directly to concept <strong>#18</strong> retention and consumer group offset management.</p>

          <h3>Interview Checklist</h3>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>Name the format (JSON edge, Avro/Proto bus).</li>
            <li>State compatibility mode (usually BACKWARD_TRANSITIVE for Kafka).</li>
            <li>List safe changes: add optional field with default, add new message type.</li>
            <li>List forbidden changes: retype, renumber, delete without reserved.</li>
            <li>Mention schema registry CI gate before production deploy.</li>
          </ol>
        </div>
      ),
    },
  ],
};
