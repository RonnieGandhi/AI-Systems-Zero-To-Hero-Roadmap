import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "Data Serialization & Schema Evolution";
export const summary = "Bytes move between services as JSON, Protobuf, or Avro, and backward and forward compatibility rules plus a schema registry let you deploy producers and consumers independently without breaking the pipeline.";

const tableFormats = [
  {
    format: "JSON",
    encoding: "Human-readable UTF-8 text",
    pros: "Universal debugging, schema-less flexibility, and browser-native",
    cons: "Verbose, has no enforced schema, parses slowly, and has float and key ordering ambiguities",
  },
  {
    format: "Protobuf (Protocol Buffers)",
    encoding: "Binary field-tagged wire format",
    pros: "Compact, fast, strong codegen, and gRPC native",
    cons: "Not human-readable, with breaking changes if field numbers are reused",
  },
  {
    format: "Avro",
    encoding: "Binary, with the schema embedded or referenced via a registry ID",
    pros: "Schema in the payload or by registry reference, and excellent for Kafka data lakes",
    cons: "Reader and writer schema resolution rules must be understood",
  },
];

const tableCompatibility = [
  {
    mode: "Backward compatible",
    rule: "New schema can read old data",
    example: "Add an optional field with a default, so old writers omit it and new readers default it",
  },
  {
    mode: "Forward compatible",
    rule: "Old schema can read new data",
    example: "Old readers ignore unknown fields, so new writers can add fields old consumers skip",
  },
  {
    mode: "Full compatible",
    rule: "Both directions",
    example: "Only add optional fields with defaults, and never remove or retype",
  },
];

const tableTradeoffs = [
  {
    benefit: "**Independent deploys** (roll out new producer fields without coordinated consumer releases)",
    cost: "**Governance overhead** (schema registry, compatibility CI checks, and deprecation policies)",
  },
  {
    benefit: "**Compact wire format** (Protobuf and Avro are often several times smaller than JSON on small records, a gap that narrows once JSON is compressed)",
    cost: "**Operational tooling** (you cannot `curl` and read payloads, so you need schema-aware debuggers)",
  },
];

const tableUsage = [
  {
    system: "Kafka + Confluent Schema Registry",
    format: "Avro with BACKWARD or BACKWARD_TRANSITIVE",
    rationale: "Consumers upgrade first and the registry rejects incompatible schemas, so a new schema can still read older records. Producers can auto-register on publish, though many teams disable that in production and register via CI.",
  },
  {
    system: "gRPC microservices",
    format: "Protobuf .proto contracts",
    rationale: "Codegen in Go, Java, or TS, with breaking changes caught at compile time when field numbers are respected.",
  },
  {
    system: "Public REST APIs",
    format: "JSON with an OpenAPI spec",
    rationale: "Human debuggable, with versioning via a URL prefix or Accept header.",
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
          <p className="text-sm mb-3">Every RPC and event carries a serialization format such as JSON, Protobuf, or Avro. We pick based on schema evolution needs, payload size, and whether consumers can change independently.</p>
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
          <p className="text-sm text-muted mb-2">Pick the format by <strong>consumer diversity</strong> and <strong>volume</strong>. Public APIs use JSON with OpenAPI, while internal high-throughput pipes use Protobuf or Avro with a schema registry. The hard part is not encoding but <strong>schema evolution without breaking old readers</strong>.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📜 Schema contract</p>
              <p className="text-xs mt-1">The agreed shape of data, whether a .proto file, an Avro JSON schema, or an OpenAPI component. It is versioned and reviewed like code.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">⬅️ Backward compat</p>
              <p className="text-xs mt-1">A new consumer reads old data, so it is safe to deploy consumers first.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">➡️ Forward compat</p>
              <p className="text-xs mt-1">An old consumer reads new data, so it is safe to deploy producers first since it ignores unknown fields.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Use Protobuf or Avro for internal services because they are compact, typed, and evolvable, and use JSON at the public API boundary. Forward and backward compatibility rules matter, so never remove a field without a deprecation window and always add optional fields with defaults.</p>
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
          <p className="text-sm mb-2">Serialization format choice affects compatibility, performance, and schema migration, so plan evolution before production traffic. Three lenses:</p>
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
          <p className="text-sm">Walk schema evolution as interview steps. <strong>Step 1 (choose format):</strong> JSON for public APIs and Protobuf or Avro for internal high-throughput. <strong>Step 2 (define schema):</strong> required fields, optional fields, and defaults. <strong>Step 3 (backward compat):</strong> new consumers can read old data, which holds when new fields are optional or have defaults. <strong>Step 4 (forward compat):</strong> old consumers can read new data, which holds when they skip unknown fields and the new schema never removes or retypes a field they rely on. <strong>Step 5 (registry):</strong> the schema registry validates compatibility on publish (the Confluent model).</p>
          <AsciiDiagram diagram={diagram1} />
          <h3>Protobuf safe evolution example</h3>
          <CodeBlock language="text" code={`// v1 original
message OrderEvent {
  int32 order_id = 1;
  string status = 2;
}

// v2 backward and forward compatible add
message OrderEvent {
  int32 order_id = 1;
  string status = 2;
  optional string customer_email = 3;  // new optional field
  reserved 4;                          // example: number of a field removed earlier, never reuse it
  reserved "legacy_field";             // reserve the old name too (keeps JSON and text formats safe)
}`} />

          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say "add optional fields with defaults, never rename in place." An Avro or Protobuf schema registry is the production answer, with JSON schema for public APIs and explicit versioning.</p>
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
          <p className="text-sm mb-2">We compare JSON, Protobuf, and Avro across schema enforcement, size, and evolution rules:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Format comparison</strong>: trade readability against wire efficiency and schema enforcement:</li>
          </ul>
          <ContentTable headers={["Format", "Encoding", "Pros", "Cons"]} rows={tableFormats} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Compatibility modes</strong>: the registry enforces one of these on every schema registration:</li>
          </ul>
          <ContentTable headers={["Mode", "Rule", "Safe Change Example"]} rows={tableCompatibility} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Breaking changes</strong> (avoid): removing a field without marking its number <code>reserved</code>, reusing a removed field number for a new meaning, changing a field number, or changing a type to one with a different wire encoding (for example <code>int32</code> to <code>string</code>). Some numeric retypes such as <code>int32</code> to <code>int64</code> are wire compatible in Protobuf but can truncate values, so treat them as risky. Renaming a Protobuf field is safe on the binary wire (only the number matters) but breaks the JSON mapping and any Avro reader that has no alias.</li>
            <li><strong>Schema registry</strong>: a central store such as the Confluent Schema Registry assigns incrementing integer schema IDs (AWS Glue Schema Registry exists too but identifies versions with UUIDs), runs a compatibility check before accepting, and lets consumers fetch the schema by ID at deserialize time.</li>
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
          <p className="text-sm mb-2">Binary efficiency trades human readability and debugging ease, so we articulate both:</p>
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
          <p className="text-sm mt-3"><strong>JSON at the edge, binary on the bus</strong> is a common pattern: REST and GraphQL APIs expose JSON for client debuggability, while internal Kafka topics use Avro or Protobuf for throughput. <Link prefetch={false} href="/system-design/core-concepts/32-api-contract-and-integration-design" className="content-internal-link">API Contract &amp; Integration Design</Link> governs the JSON surface, while this concept governs the pipeline bytes underneath.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Breaking schema changes, unknown field drops, and double serialization all need mitigations we volunteer:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">💥 Schema Registry Rejection at Deploy</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> An engineer retypes <code>int32 amount</code> to <code>string amount</code>, so the registry rejects it, the producer cannot publish, and the pipeline stalls.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Run a CI compatibility check against the registry, add a new field <code>amount_v2</code> as a string and deprecate the old field, and never change types in place.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🗄️ Tombstone Field Number Reuse</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Field 3 is removed in v2, then an engineer reassigns field 3 to a new meaning in v3, so old data deserializes into the wrong semantics.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Mark Protobuf <code>reserved 3;</code> permanently, use Avro aliases for renames, and document the deprecation in schema comments.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 JSON Hot Path Bottleneck</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A 50K events/sec Kafka topic with JSON payloads spends so much CPU in parse and serialize that it dominates consumer lag.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Migrate to Avro with a schema registry, use Protobuf for gRPC-native services, and keep JSON only on low-volume control planes.</p>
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
              <li><strong>Kafka topic</strong> has multiple consumer teams and retained history (see <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture &amp; Guarantees</Link>).</li>
              <li><strong>Deploy order</strong> cannot be synchronized, so consumers and producers roll independently.</li>
              <li><strong>Payload size</strong> at MB/sec scale, where binary encoding saves broker disk and network.</li>
              <li><strong>Data lake ingestion</strong>, where Avro plus schema evolution feeds Spark or Presto with stable column mapping.</li>
            </ul>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel mt-3">
            <span className="text-sm font-bold text-accent block mb-2">⏭️ JSON is fine when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>Public REST API with human debugging needs (pair with OpenAPI from <Link prefetch={false} href="/system-design/core-concepts/32-api-contract-and-integration-design" className="content-internal-link">API Contract &amp; Integration Design</Link>).</li>
              <li>Low-volume internal APIs where schema flexibility outweighs wire cost.</li>
              <li>Prototyping, where you migrate to Protobuf before production Kafka load.</li>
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
          <p className="text-sm mb-2">Serialization connects to Kafka guarantees, API contracts, and event sourcing. <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture &amp; Guarantees</Link> carries Avro payloads whose first bytes are a magic byte and a 4-byte schema ID in the Confluent wire format, and drives the consumer deserialization flow, <Link prefetch={false} href="/system-design/core-concepts/32-api-contract-and-integration-design" className="content-internal-link">API Contract &amp; Integration Design</Link> covers JSON and OpenAPI versioning, error envelopes, and public API evolution policy, and <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">Network Protocols (HTTP/gRPC)</Link> explains how gRPC uses Protobuf on the wire while REST typically uses JSON. <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing &amp; CQRS</Link> depends on event schema versioning across replayed event logs.</p>
          <p className="text-sm mb-2">On the problem side, the <Link prefetch={false} href="/system-design/problems/32-distributed-message-broker" className="content-internal-link">Distributed Message Broker</Link> enforces schema-governed topic contracts between producer fleets, and the <Link prefetch={false} href="/system-design/problems/102-cdc-pipeline" className="content-internal-link">CDC Pipeline</Link> has Debezium emit Avro or JSON change events backed by a schema registry.</p>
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
          <p className="text-sm">Avro separates the <strong>writer schema</strong> (embedded once in the file header for Avro container files, or referenced by registry ID for Kafka messages) from the <strong>reader schema</strong> (what the consumer expects). On deserialize, Avro resolves differences so that missing fields get defaults, extra fields are skipped, and field aliases map renames. This is why Avro dominates Kafka data lakes, since Spark jobs written against schema v1 still read v5 data when evolution rules were followed.</p>

          <h3>Confluent Schema Registry Compatibility Levels</h3>
          <ContentTable
            headers={["Level", "Rule", "Typical Use"]}
            rows={[
              { level: "BACKWARD", rule: "New schema can read data written by previous schema", use: "Deploy consumers before producers" },
              { level: "FORWARD", rule: "Previous schema can read data written by new schema", use: "Deploy producers before consumers" },
              { level: "FULL", rule: "Both backward and forward", use: "Maximum deploy flexibility" },
              { level: "BACKWARD_TRANSITIVE", rule: "New schema can read ALL prior versions", use: "Consumers may replay the full retained history (plain BACKWARD, the registry default, only checks the previous version)" },
            ]}
          />

          <h3>Protobuf vs JSON Size Example</h3>
          <CodeBlock language="text" code={`// Same logical message:
JSON:   {"order_id":12345,"status":"SHIPPED","items":[{"sku":"ABC","qty":2}]}  69 bytes
Proto:  [field tags + varint encoding]                                         21 bytes

// At 100K events/sec:
JSON:   ~6.9 MB/s wire plus parse CPU
Proto:  ~2.1 MB/s wire plus typically cheaper decode (about 3x smaller here, and the gap narrows once JSON is gzipped)`} />

          <h3>JSON Schema Evolution (Weaker Guarantees)</h3>
          <p className="text-sm">Without a registry, JSON evolution relies on convention: only add optional keys, never remove keys consumers depend on, and handle the difference between an absent key and an explicit <code>null</code> carefully. OpenAPI <code>additionalProperties: false</code> catches unexpected fields in strict mode but breaks forward compatibility. For public APIs (see <Link prefetch={false} href="/system-design/core-concepts/32-api-contract-and-integration-design" className="content-internal-link">API Contract &amp; Integration Design</Link>), version via a <code>/v1/</code> URL prefix when breaking changes are unavoidable.</p>

          <h3>CDC + Schema Registry Pipeline</h3>
          <p className="text-sm">Debezium captures row changes from the Postgres WAL or the MySQL binlog and converts them to Avro with a schema derived from the table DDL. The schema registry stores one schema per table topic. Downstream Spark Structured Streaming reads by schema ID, so column adds in the source DB propagate as compatible schema bumps without stopping the pipeline. This ties directly to the retention and consumer group offset management in <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture &amp; Guarantees</Link>.</p>

          <h3>Interview Checklist</h3>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>Name the format (JSON edge, Avro/Proto bus).</li>
            <li>State compatibility mode (BACKWARD is the registry default, and BACKWARD_TRANSITIVE when consumers may replay old retained data).</li>
            <li>List safe changes: add optional field with default, add new message type.</li>
            <li>List forbidden changes: retype, renumber, delete without reserved.</li>
            <li>Mention schema registry CI gate before production deploy.</li>
          </ol>
        </div>
      ),
    },
  ],
};
