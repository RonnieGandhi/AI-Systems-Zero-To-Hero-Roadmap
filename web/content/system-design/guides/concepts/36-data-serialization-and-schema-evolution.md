Serialization turns objects into bytes. The bytes often live much longer than the code that wrote them, and old and new versions of your services read each other's output. The design question is how to change the shape without breaking either.

> **The answer in 30 seconds.** Use JSON for public APIs and anything people read, Protobuf for internal RPC, and Avro or Protobuf with a schema registry for event streams. Make changes additive, never reuse a field number or name for a new meaning, check compatibility in CI, and test old readers on new data and new readers on old data.

## Why it matters

Consider what one payload crosses:

- An RPC call during a rolling deploy goes between two versions of a service.
- A Kafka record can be replayed months after it was written.
- A snapshot or an event-sourced fact can outlive several rewrites.

So a change that passes a request and response test today can still fail when an old consumer gets a new event, or a new consumer reads retained history.

Before changing a schema, write down the producer, every consumer, how long data is retained, the deployment order and the rollback plan. In an interview, this shows up whenever you put events on a queue. The [message broker](/system-design/problems/32-distributed-message-broker) and [CDC Pipeline](/system-design/problems/102-cdc-pipeline) designs both depend on it.

## How it works

### The formats

| Format | On the wire | Good for | Watch out for |
|---|---|---|---|
| JSON, with JSON Schema or OpenAPI | Text with field names, schema optional at runtime | Public APIs, config, debugging | Size, parsing CPU, number precision, null against missing, duplicate keys |
| Protobuf | Binary tags: field number and wire type | Typed RPC and high-volume messages | Needs the schema to inspect, field numbers are permanent |
| Avro | Binary values with no per-field tags | Event streams, row-based container files | The reader must have the writer's schema |
| Parquet | Columnar compressed files | Analytics over a data lake | A file format, not a message format |

**Protobuf** writes `(field number, wire type, value)` for each field present. A reader skips numbers it does not know. Names never appear.

**Avro** writes only values, in schema order. That makes it compact and impossible to decode without the exact writer schema. It comes from a registry ID on each message or from the header of the file.

### A worked size comparison

```json
{"order_id":12345,"status":"SHIPPED","items":[{"sku":"ABC","qty":2}]}
```

That is 69 bytes of UTF-8. The same data as a simple Protobuf message with a nested item is 21 bytes:

```
order_id = 12345     tag 1 byte + varint 2 bytes                3
status = "SHIPPED"   tag + length + 7 characters                9
items[0]             tag + length + sku (5 bytes) + qty (2)     9
                                                               --
                                                               21
```

At 100,000 messages a second, payloads are 6.9 MB/s against 2.1 MB/s. Multiply by every copy the broker and consumers make. Treat this as an illustration, not a ratio to quote: names, values, batching and compression change it, and compression narrows the gap.

### Compatibility has a direction

**Backward compatible** means a new reader can read old data. **Forward compatible** means an old reader can read new data. The direction decides who you deploy first.

| Registry mode | Question it checks | Deploy first |
|---|---|---|
| `BACKWARD` | Can the new schema read data from the previous one? | Consumers |
| `FORWARD` | Can the previous schema read data from the new one? | Producers |
| `FULL` | Both, against the previous version | Either |
| `*_TRANSITIVE` | The same check against **every** earlier version | Needed for replay or multi-step rollback |

Plain `BACKWARD` compares with one previous version only. It does not promise that the new consumer can read a record from three versions ago. If a topic is replayed from the start, or files are kept for years, use the transitive mode. Defaults vary between registry setups, so say which policy you configured.

```board
title: A registry-checked event stream
group green Publish path: producer registry ci
group purple Read path: topic old new

producer [0,0] white: Producer | sends schema ID + bytes
registry [1.5,0] yellow: Schema registry | versions and IDs
ci [3,0] white: CI check | new schema vs history | blocks unsafe change
topic [0,1] purple: Topic | keeps v1 and v2 records
old [1.5,1] blue: Old consumer | skips unknown field
new [1.5,2] blue: New consumer | defaults missing field

ci -> registry: register
producer -> registry: get ID
producer -> topic: publish
topic -> old
topic -> new
old ..> registry: fetch by ID
```

Every consumer above reads the same topic. The old one ignores field 3. The new one fills in a default when it meets a record written before field 3 existed.

### Protobuf rules

```protobuf
// v1
message OrderEvent {
  int32 order_id = 1;
  string status = 2;
}

// v2: additive change
message OrderEvent {
  int32 order_id = 1;
  string status = 2;
  optional string customer_email = 3;  // new number, absent in old records
  reserved 4;                          // was removed earlier, never reuse
  reserved "legacy_field";             // protects generated and JSON names
}
```

- **The number is the identity.** Renaming keeps the binary format but breaks generated code and the JSON mapping. Renumbering breaks the binary format.
- **Reserve on delete**, both number and name, so a later field cannot reinterpret old bytes.
- **Retyping is a migration.** `int32` and `int64` share the varint wire type, yet an old reader can truncate a large new value. Zigzag and fixed-width types encode differently. Add a new field and convert explicitly.
- **Presence matters.** Without `optional`, a proto3 scalar that is absent looks the same as zero or an empty string. Use `optional` where "not sent" and "sent as zero" mean different things.

### Avro rules

Avro resolves two schemas: the **writer** schema that describes the bytes and the **reader** schema your code expects. It skips writer fields the reader lacks, fills reader fields the writer lacks from **defaults**, and applies aliases for renames. So a new field needs a default:

```json
{"name": "customer_email", "type": ["null", "string"], "default": null}
```

Unions, enums and aliases have their own resolution rules, so test them. Schema resolution is also why the writer schema must stay available for as long as the data does.

### Put the check in the delivery path

1. **Review schemas like code**, with units, meaning, owner, compatibility mode, deprecation plan and sample payloads from old versions.
2. **Check compatibility in CI** against the registered history. Letting producers auto-register schemas skips review, so many teams turn it off.
3. **Publish with a schema identity.** In the Confluent convention, a Kafka value starts with a magic byte and a 4 byte schema ID (Protobuf adds message indexes). Other registries use other framing. It is not part of Avro or Protobuf themselves.
4. **Test mixed versions**: old consumer with new producer, new with old, rollback, and replay of old fixtures.
5. **Quarantine bad meaning.** A message that decodes fine and holds an impossible amount needs an error path, not silent coercion.

The registry is a dependency. Cache schemas with a bounded cache, monitor lookup failures, and decide whether publishing stops when registration is unavailable. Never guess a schema after a failed lookup.

## Choosing and trade-offs

**My advice:** JSON at the public edge, binary with schemas between services and on the event bus. It is a starting point. A low-volume internal tool is better off readable, and a public high-throughput API can use Protobuf if you also give clients good tooling.

| Choice | You gain | You give up |
|---|---|---|
| JSON | Readable, universal | Size, CPU, weak typing |
| Protobuf | Small, typed, generated clients | Schema needed to read anything |
| Avro with registry | Compact, strong evolution rules | Registry dependency, resolution rules to learn |
| Parquet | Fast column scans | Not usable per message |

**JSON still needs a contract.** State integer ranges, decimal format, timestamp format, required keys, enum handling and whether unknown keys are allowed. Many clients lose precision on integers above 2^53, so send 64 bit IDs as strings. Do not send money as binary floating point.

**Binary does not mean safe or fast.** Limit message size, nesting depth, collection length and decompressed size. Use generated parsers. Budget CPU and garbage collection too: converting between formats at every hop can cost more than the bytes saved. Embedding a JSON string inside another JSON document is a common self-inflicted waste.

**Schema discipline has a cost**: ownership, CI checks, fixtures, migrations and telling consumers. It pays off once separate teams or retained data exist. A short-lived internal call may not need a registry, but field number rules apply as soon as anything is stored.

For public API versioning and client migration, see [API contract design](/system-design/core-concepts/32-api-contract-and-integration-design). For why retention forces transitive checks, see [Kafka as a replayable log](/system-design/technologies/kafka-as-replayable-log).

## Failure modes

| What breaks | What happens | Prevention |
|---|---|---|
| Field number reused | Old bytes get a new meaning, silently | `reserved`, plus old-payload tests |
| Meaning changed, type kept | Dollars become cents, every total is wrong | A new field with a new name |
| Unknown enum value | Old code crashes or takes the wrong branch | An explicit "unrecognised" branch |
| Strict JSON validation | `additionalProperties: false` rejects a new field | Be lenient on unknown fields, or coordinate versions |
| Null against absent | A partial update wipes a value | Define that null clears and absent leaves unchanged |
| Source table changes under CDC | Downstream jobs break after a column change | Review type, default and nullability changes before the DDL ships |

A registry checks structure. It cannot understand meaning. Changing `amount` from dollars to cents while keeping an integer passes every check.

**Unknown enums** need care. Rejecting every one kills forward compatibility. Treating it as the normal default may run the wrong business action. Keep the data, mark it unrecognised and skip the side effect you do not understand. Protobuf and Avro resolve enums differently, so test the generated code.

**Removing a field takes time.** Stop writing it, keep reading it while consumers or retained data need it, watch usage, and only then drop support. In an immutable log the old bytes stay old forever.

**Event sourcing** needs more than decoding. An **upcaster** converts an old event to the current in-memory shape at read time and leaves the stored fact alone. Rewriting stored events is possible but needs an audit trail and a replay plan. See [event sourcing and CQRS](/system-design/core-concepts/19-event-sourcing-and-cqrs), [ordered facts and derived views](/system-design/playbooks/ordered-facts-and-derived-views) and the [event sourcing system](/system-design/problems/34-event-sourcing-system) design.

Tools such as Debezium derive event schemas from the source database, so a schema migration is also an event contract change.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Protobuf is backward compatible" | Additive changes with new numbers are, reuse and retyping are not |
| "The registry keeps us safe" | It checks structure, tests and review check meaning |
| "Deploy everything together" | Rolling deploys and replay mean versions always coexist |
| "Binary is faster" | Measure size, CPU and conversions on real payloads |
| "Just remove the old field" | Stop writing, keep reading until retention passes |
| "Upgrade consumers first, always" | That is the backward rule, forward compatibility reverses it |

## 60-second recall

- **Time:** bytes outlive the code that wrote them.
- **Backward:** new reader, old data, upgrade consumers first.
- **Forward:** old reader, new data, upgrade producers first.
- **Transitive:** required for replay.
- **Protobuf:** numbers are permanent, reserve on delete.
- **Avro:** needs the writer schema, new fields need defaults.
- **Line to remember:** add, do not repurpose.

:::depth Senior | Renaming a field without breaking anyone | A rename is four releases, not one.
You want `user_name` to become `display_name` in events on a topic with 30 days of retention.

| Release | Producer writes | Consumers read |
|---|---|---|
| 1 | old only | new if present, else old |
| 2 | old and new | new if present, else old |
| 3 | new only | new if present, else old |
| 4 | new only | new only |

Release 1 ships to every consumer before anyone writes the new field. Release 3 cannot happen while any consumer still reads only the old field, so you need a list of consumers and evidence, not hope. Release 4 waits until the last record containing only the old field has expired, so at least 30 days after release 2 stopped producing them. With permanent history or replay from object storage, release 4 never happens, and the fallback stays or moves into an upcaster.

In Protobuf, the new name gets a new number, and the old number and name are reserved at the end. Each step is separately reversible, which is the reason for the slow pace: at release 3 you can return to release 2 without losing data.
:::

:::depth Senior | A poison message after a bad deploy | One undecodable record can stall a whole partition.
A producer ships an unregistered change. A consumer throws on the record, does not commit the offset, restarts and reads it again. The partition is stuck and lag grows behind one message.

Pick the policy before it happens:

| Policy | Fits | Cost |
|---|---|---|
| Stop and page | Ledgers, ordered state | Everything behind it waits |
| Send to a dead-letter topic, continue | Independent events | Order for that key is broken |
| Park the key, continue other keys | Ordered per entity | Needs a parked-key store and replay tool |

If you dead-letter an "order created" event and then apply "order shipped", your view is wrong. Parking the key holds later events for that order and lets the rest of the partition move.

Store the raw bytes, schema ID, offset and error with each parked record, or you cannot replay it after the fix. Alert on the first one. A dead-letter topic nobody reads is just slower data loss.
:::

:::depth Staff | Running a registry as critical infrastructure | A lookup outage can stop publishing across every team.
Producers need an ID for their schema. Consumers need the schema for any ID they have not seen. Both cache, so a short registry outage is invisible to running instances and fatal to restarting ones: a deploy or autoscale during the outage starts with empty caches.

Reduce the blast radius. Run read replicas near consumers. Warm caches at startup from the list of subjects a service uses. Register in the deploy pipeline so production producers only look up IDs, never create them. Back up the registry storage, because retained data is unreadable without it, and restore it with the **same IDs**. A rebuild that renumbers schemas corrupts every existing record's meaning.

That last point matters for disaster recovery and multi-region replication. If two regions assign IDs independently, ID 42 can mean different schemas in each, and mirrored messages decode wrongly or fail. Choose one authoritative registry that others copy from, or give each region a separate ID range or namespace.
:::
