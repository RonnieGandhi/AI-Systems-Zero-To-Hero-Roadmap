import Link from "@/components/link";
import { ContentTable, FlowList } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";

registerCurriculumGuide({
  kind: "playbooks",
  slug: "safe-commands-and-exclusive-state",
  title: "Make Retries Safe and Scarcity Enforceable",
  summary: "A unique request, an atomic ownership transition, and a durable recovery record solve different parts of a command. Use all three where double booking or duplicate effects matter.",
  order: 2,
  sections: [
    {
      type: "invariants",
      title: "Write the invariant before choosing the lock",
      icon: "◈",
      content: <div className="stack-md">
        <p>One seat cannot have two owners. One normalized pair cannot have two matches. One payment command cannot debit twice. These are different statements from <code>the API should be fast</code>, and they determine which store must arbitrate the operation.</p>
        <p>A TTL lock in Redis can reduce competing work, but it does not by itself prove durable ownership. If the lock expires while the original worker is still running, that worker needs a fencing token or a conditional database transition to prevent it from overwriting the new owner. A unique constraint or conditional update should enforce the final invariant.</p>
      </div>,
    },
    {
      type: "command",
      title: "Give the command a durable identity",
      icon: "◫",
      content: <div className="stack-md">
        <FlowList items={[
          { title: "Validate the caller and payload.", children: "Authenticate, authorize, and check that the command is still applicable to the current resource state." },
          { title: "Reserve the request identity.", children: "Store an owner-scoped idempotency key with a payload hash. Reusing the key for another payload is a conflict, not a second execution." },
          { title: "Transition the authority atomically.", children: "Update the resource, request result, and publication intent in the same transaction where the data model permits it." },
          { title: "Return the recorded outcome.", children: "A retry after a lost response reads the original result instead of repeating the state change." },
          { title: "Complete side effects independently.", children: "A consumer sends notifications or provider calls with a stable event ID and records its own progress. It may retry safely." },
        ]} />
        <p>An idempotency key is not a universal deduplication switch. Its scope, retention, payload comparison, and stored outcome are part of the contract. Keep it longer than the client retry window and do not let a worker that merely received a queue message mark the business command complete.</p>
      </div>,
    },
    {
      type: "ownership",
      title: "Choose the narrowest correct arbitration",
      icon: "⇌",
      content: <div className="stack-md">
        <ContentTable headers={["Mechanism", "Good fit", "Boundary you must still explain"]} rows={[
          { mechanism: "Relational conditional update", fit: "Decrement stock only when available, transition a reservation only from HELD", boundary: "The predicate is evaluated against committed current state; result must be persisted with the command" },
          { mechanism: "Unique constraint", fit: "One normalized match pair, one active booking, one idempotency record", boundary: "The loser gets a conflict or existing result; it must not overwrite the winner" },
          { mechanism: "Single-partition ordered commands", fit: "A symbol order book or per-conversation sequence where order defines correctness", boundary: "Ownership failover needs an epoch/fence; unrelated partitions can process independently" },
          { mechanism: "Redis Lua admission gate", fit: "Cheap preliminary quota or hot-item contention control", boundary: "Durable authority, recovery after Redis loss, and multi-key slot rules remain explicit" },
          { mechanism: "Optimistic version check", fit: "Collaborative edits or configuration changes with low conflict rates", boundary: "The caller must re-read and resolve a version conflict rather than blindly retry" },
        ]} />
      </div>,
    },
    {
      type: "publication",
      title: "Do not turn two writes into a pretend transaction",
      icon: "⛨",
      content: <div className="stack-md">
        <p>A service can commit PostgreSQL and then crash before publishing to Kafka. It can publish and then fail before updating Redis. An outbox committed with the domain change gives a relay a durable publication intent. Consumers still need idempotency because relay retries and rebalancing can duplicate delivery.</p>
        <p>When an external provider is involved, <code>PENDING</code> is a recoverable state. Query or reconcile the provider using the stable command ID rather than charging again because the first response timed out. A timeout says nothing definitive about whether the external effect happened.</p>
      </div>,
    },
    {
      type: "applications",
      title: "Apply the boundary, not a generic locking recipe",
      icon: "⬡",
      content: <div className="stack-md">
        <p>The <Link prefetch={false} href="/system-design/problems/23-ticketing-system" className="content-internal-link">ticketing design</Link> needs an expiring hold plus a conditional booking transition. The <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">payment gateway</Link> needs a durable idempotency record and provider reconciliation. The <Link prefetch={false} href="/system-design/problems/77-stock-exchange-matching-engine" className="content-internal-link">matching engine</Link> benefits from single-writer order per symbol, with fencing during ownership transfer.</p>
        <p>If there is no shared mutable state or externally visible effect, do not add a distributed lock. A simple atomic database operation or stateless computation is easier to reason about and usually faster.</p>
      </div>,
    },
  ],
});
