import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList } from "@/content/components";
import Link from "@/components/link";

export const title = "Data Serialization & Schema Evolution";
export const summary = "Treat every event and RPC payload as a long-lived contract. Choose JSON, Protobuf, or Avro deliberately, enforce compatibility in CI, and test rolling deploys plus replay, not just whether today's producer and consumer compile.";

const formatRows = [
  { format: "JSON + JSON Schema/OpenAPI", encoding: "Text field names and values. Schema is optional at runtime", fit: "Public APIs, configuration, debugging, broad language support", cost: "Larger payloads and parsing CPU. Numeric precision, null/absence, duplicate keys, and validation need explicit rules" },
  { format: "Protobuf", encoding: "Binary tags containing field number and wire type", fit: "Typed RPC and high-throughput messages with generated clients", cost: "Requires schema-aware inspection. Field numbers are permanent identities and unknown-field behavior must be tested" },
  { format: "Avro", encoding: "Schema-driven binary values without per-field tags", fit: "Event streams and row-oriented container files with reader/writer schema resolution", cost: "Reader needs the writer schema or registry ID. Defaults, aliases, unions, and resolution rules require discipline" },
  { format: "Parquet", encoding: "Columnar, compressed on-disk file format", fit: "Analytical scans over immutable data-lake datasets", cost: "Not a drop-in RPC/Kafka message format. Schema projection/evolution differs from Avro message resolution" },
];

const compatibilityRows = [
  { mode: "BACKWARD", question: "Can the new reader consume data from the immediately previous writer?", deployment: "Deploy the new consumer before the new producer", safeExample: "In Avro, add a field with a default so old records resolve. In Protobuf, add a new field number" },
  { mode: "FORWARD", question: "Can the immediately previous reader consume data from the new writer?", deployment: "Deploy the new producer before the new consumer", safeExample: "Add a field the old reader can ignore. Never change an existing field's meaning" },
  { mode: "FULL", question: "Do both checks hold against the immediately previous version?", deployment: "Either side can move first for that version pair", safeExample: "Additive optional/defaulted changes with no removal, retype, or required semantic change" },
  { mode: "*_TRANSITIVE", question: "Does the check cover all earlier versions, not just the latest?", deployment: "Needed when consumers replay the full retained history or roll back across several versions", safeExample: "BACKWARD_TRANSITIVE verifies the new reader against every prior schema registered for the subject" },
];

export const content: ConceptContent = {
  slug: "36-data-serialization-and-schema-evolution",
  title,
  summary,
  order: 36,
  sections: [
    {
      type: "section-1",
      title: "1. The payload outlives the deployment",
      icon: "🧬",
      content: (
        <div className="stack-md">
          <p>An RPC request may cross two service versions during a rolling deploy. A Kafka record can be replayed months after publication. A snapshot or event-sourced fact may outlive several application rewrites. Serialization is therefore a compatibility problem across time, not only a way to save bytes today.</p>
          <p>Write down the producer, every consumer, retention/replay window, deployment order, and rollback policy. A change that works in one request/response test can fail when an old consumer receives a new event or a new consumer reads retained history. Compatibility must cover both directions and the actual version range.</p>
          <p>A schema registry stores versions and checks declared rules, but it cannot understand business meaning. Changing <code>amount</code> from dollars to cents while keeping an integer type passes many wire checks and corrupts every downstream calculation. Field semantics, units, timezone, nullability, and validation are part of the contract too.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Choose the format for the access path",
      icon: "🧰",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Format", "Encoding", "Best fit", "Costs and traps"]} rows={formatRows} />
          <p>&ldquo;JSON at the edge, binary on the bus&rdquo; is a useful starting point, not a rule. Compressed JSON can narrow the size gap, and low-volume internal tools benefit from readability. Conversely, public high-throughput APIs can use Protobuf when client tooling and debugging are addressed. Measure with representative payloads and compression.</p>
          <p>JSON still needs a schema when correctness matters. Specify integer ranges, decimal representation, timestamps, required keys, enum handling, and whether unknown keys are accepted. A 64-bit identifier represented as a JSON number loses precision in some clients. Encode it as a string when those clients matter. Do not casually serialize currency as binary floating point.</p>
          <p>Binary does not mean safe or automatically faster. Enforce message-size, recursion, collection, and decompression limits, and use generated parsers rather than ad-hoc byte slicing. Schema-aware decode/inspect tooling is necessary operational infrastructure.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Compatibility direction follows reader and writer",
      icon: "↔️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Registry mode", "Question checked", "Deployment implication", "Typical additive change"]} rows={compatibilityRows} />
          <p>Plain <code>BACKWARD</code> checks the new schema against the previous version. It does not guarantee the new consumer can read every older record. Use transitive checks when retained-topic replay, long-lived files, or multi-version rollback requires them. Registry defaults and subject scoping vary by configuration, so state the configured policy rather than reciting a universal default.</p>
          <p>In Avro, the writer schema describes the encoded record and the reader schema describes the consumer&apos;s expectation. Resolution fills missing reader fields from defaults, skips writer fields the reader does not use, and applies aliases where valid. That resolution is why a registry ID or file-header writer schema must remain available.</p>
          <p>Compatibility is not permission to remove fields quickly. Stop writing the old field, continue accepting/reading it while consumers and retained data require it, observe usage, and only then retire reader support. For an immutable event log, the original bytes remain old forever even after every live consumer upgrades.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Protobuf field numbers are permanent",
      icon: "🔢",
      content: (
        <div className="stack-md">
          <CodeBlock language="protobuf" code={`// v1
message OrderEvent {
  int32 order_id = 1;
  string status = 2;
}

// v2: additive binary-wire evolution
message OrderEvent {
  int32 order_id = 1;
  string status = 2;
  optional string customer_email = 3; // new number, absent in v1 records
  reserved 4;                         // removed earlier; never reuse
  reserved "legacy_field";            // protect generated/JSON names too
}`} />
          <p>Renaming a Protobuf field leaves its binary tag unchanged, but can break generated APIs and the JSON mapping. Renumbering it changes the binary identity. After deletion, reserve both number and name so a later field cannot reinterpret old bytes. A new message or new field is usually safer than repurposing an old one.</p>
          <p>Some numeric type changes share a Protobuf wire type. For example <code>int32</code> and <code>int64</code> both use varints, but that is not blanket semantic compatibility. Old readers may truncate large new values, and signed/zigzag or fixed-width encodings differ. Treat every retype as a migration with new fields and explicit conversion.</p>
          <p>Adding an <code>optional</code> field gives presence information. Without presence, proto3 scalar defaults such as zero or empty string can make &ldquo;absent&rdquo; and an explicit default difficult to distinguish. Model that distinction where it affects behavior instead of relying on language defaults accidentally.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Put registry checks in the delivery path",
      icon: "🛂",
      content: (
        <div className="stack-md">
          <FlowList items={[
            { title: "Review the schema like code.", children: "Include semantic notes, units, ownership, compatibility mode, deprecation policy, and test fixtures from old versions." },
            { title: "Check compatibility in CI.", children: "Compare against the intended registry subject/version history before deploy. Producer auto-registration can bypass review. Many production teams disable it and register through controlled delivery." },
            { title: "Publish with a schema identity.", children: "Consumers resolve the writer schema by ID or read it from an Avro container header. Cache resolved schemas, but handle unknown IDs and registry outages explicitly." },
            { title: "Test mixed versions and replay.", children: "Run old consumer/new producer, new consumer/old producer, rollback, and retained-history fixtures. A registry check alone does not test application behavior." },
            { title: "Quarantine semantic failures.", children: "A syntactically valid message with an impossible amount or unknown enum needs an error/repair path. Silently coercing it can corrupt derived state." },
          ]} />
          <p>In the Confluent wire convention, a Kafka value begins with a magic byte and a four-byte schema ID before the serialized payload. That framing is registry/protocol-specific, not intrinsic to Avro or Protobuf. Other registries and wire formats use different identifiers and headers.</p>
          <p>The registry is a dependency. Cache schemas for normal deserialization, size caches, monitor lookup failures, and decide whether publishing should fail closed when registration/validation is unavailable. Never substitute a guessed schema after a lookup failure.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Budget bytes, CPU, and governance together",
      icon: "🧮",
      content: (
        <div className="stack-md">
          <p>For one small fixture, <code>{`{"order_id":12345,"status":"SHIPPED","items":[{"sku":"ABC","qty":2}]}`}</code> is 69 UTF-8 bytes. A straightforward Protobuf message with those fields and nested item is 21 binary bytes. At 100,000 messages/s, the payloads alone are 6.9 MB/s versus 2.1 MB/s. This is an illustration, not a universal ratio: field names, values, varints, schema design, batching, and compression change it.</p>
          <p>Broker/network cost is roughly <code>events/s × encoded bytes × replication/copies</code>. Add consumer decode CPU and garbage collection. A format migration that saves bandwidth but creates two encode/decode conversions at every boundary may make total latency worse. Double serialization, which embeds JSON text inside another JSON string, is a common self-inflicted example.</p>
          <p>Compatibility governance also has a cost: schema ownership, CI checks, fixtures, migration tooling, and consumer communication. It pays off when independent teams or retained events exist. For a single short-lived internal call, an elaborate registry rollout may be unnecessary, but field-number and versioning rules still matter once data persists.</p>
          <p><Link prefetch={false} href="/system-design/core-concepts/32-api-contract-and-integration-design" className="content-internal-link">API Contract Design</Link> covers public evolution and client migration. <Link prefetch={false} href="/system-design/technologies/kafka-as-replayable-log" className="content-internal-link">Kafka as a Replayable Log</Link> supplies the retained-event context in which transitive compatibility matters.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Replay needs semantic migration as well as decoding",
      icon: "🛠️",
      content: (
        <div className="stack-md">
          <p>Event-sourced systems often keep an append-only history whose old event versions must remain readable. An upcaster can transform an old event into the current in-memory representation at read time while leaving stored facts untouched. Persisted event upcasting or a new event version is another option, but requires a deliberate audit and replay policy.</p>
          <p>Unknown enums and meaning changes need explicit behavior. Rejecting every unknown enum can make forward compatibility impossible. Treating it as a normal default can silently execute the wrong business action. Use an unknown/unrecognized branch that preserves data and stops unsupported side effects. Protobuf and Avro enum resolution rules differ, so test generated code rather than assuming parity.</p>
          <ul className="list-disc pl-4 space-y-1">
            <li><strong>Field-number reuse:</strong> old bytes acquire a new meaning. Reserve permanently and keep old-payload regression fixtures.</li>
            <li><strong>Strict JSON validation:</strong> <code>additionalProperties: false</code> rejects newly added fields, undermining forward compatibility unless validators/versioning are coordinated.</li>
            <li><strong>Null versus absent:</strong> define whether null clears a value and absence leaves it unchanged. This matters especially for PATCH and event projections.</li>
            <li><strong>CDC evolution:</strong> Debezium derives event schemas from source DDL. Compatible column additions propagate, but type/default/nullability changes still need downstream semantic review.</li>
          </ul>
          <p>The <Link prefetch={false} href="/system-design/problems/102-cdc-pipeline" className="content-internal-link">CDC Pipeline</Link> and <Link prefetch={false} href="/system-design/problems/32-distributed-message-broker" className="content-internal-link">Distributed Message Broker</Link> apply schema-governed transport. <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing and CQRS</Link> and <Link prefetch={false} href="/system-design/playbooks/ordered-facts-and-derived-views" className="content-internal-link">Ordered Facts and Derived Views</Link> explain why old events remain executable inputs long after deployment.</p>
        </div>
      ),
    },
  ],
};
