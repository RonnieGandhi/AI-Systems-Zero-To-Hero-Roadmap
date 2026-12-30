import type { ConceptContent } from "@/content/content-types";
import { ContentTable, FlowList } from "@/content/components";
import Link from "@/components/link";

export const title = "System Design Interview Patterns";
export const summary = "Turn an open-ended prompt into a defensible architecture: expose the workload's hard invariant, budget the critical paths, compose only the mechanisms the requirements need, and make failure behavior part of the design.";

const problem = (slug: string, label: string) => (
  <Link prefetch={false} href={`/system-design/problems/${slug}`} className="content-internal-link">{label}</Link>
);

const concept = (slug: string, label: string) => (
  <Link prefetch={false} href={`/system-design/core-concepts/${slug}`} className="content-internal-link">{label}</Link>
);

const playbook = (slug: string, label: string) => (
  <Link prefetch={false} href={`/system-design/playbooks/${slug}`} className="content-internal-link">{label}</Link>
);

const pressureRows = [
  {
    pressure: "Live state must reach connected users",
    decision: "Choose the delivery direction, reconnect cursor, and fan-out owner before choosing WebSocket or SSE",
    omit: "No durable queue on every live message unless offline replay requires one",
    application: "Real-Time Chat, Presence, Live Reactions",
  },
  {
    pressure: "Work outlives an HTTP request",
    decision: "Persist a job, return an operation handle, define retries and terminal states",
    omit: "No worker fleet for a fast idempotent lookup or small synchronous write",
    application: "Image Processing, Email Service, Job Scheduler",
  },
  {
    pressure: "Many callers compete for scarce state",
    decision: "Name the invariant and put its check plus mutation in one authoritative operation",
    omit: "No coarse distributed lock around an entire checkout",
    application: "Ticketing, Flash Sale, Payment Gateway",
  },
  {
    pressure: "Reads dwarf writes",
    decision: "Locate the reusable result: CDN, cache, replica, or materialized view",
    omit: "No cache for highly mutable data without a freshness and invalidation contract",
    application: "URL Shortener, News Feed, Instagram",
  },
  {
    pressure: "Writes saturate one key, partition, or node",
    decision: "Partition independent work, batch, or aggregate without breaking the invariant",
    omit: "No blind sharding of one atomic balance or one global rank",
    application: "Analytics, High-Profile Like Count, Metrics",
  },
  {
    pressure: "A large payload crosses the API",
    decision: "Move bytes directly between client and blob storage. Keep metadata and authorization in the service",
    omit: "No proxying a multi-GB upload through stateless application servers",
    application: "Dropbox, Video Streaming, Blob Storage",
  },
];

const pacingRows = [
  { window: "0–5 min", artifact: "Scope and constraints", detail: "Two or three core flows, explicit exclusions, consistency and latency targets" },
  { window: "5–8 min", artifact: "Decision-driving estimates", detail: "Request rates, payload sizes, hot working set, retention, and the bottleneck they select" },
  { window: "8–13 min", artifact: "Entities and API", detail: "Ownership, identifiers, core mutations, idempotency, and pagination or streaming" },
  { window: "13–25 min", artifact: "End-to-end design", detail: "Read, write, asynchronous, and recovery paths with an explicit source of truth" },
  { window: "25–40 min", artifact: "One or two deep dives", detail: "The hardest hotspot or correctness boundary, with alternatives and failure behavior" },
  { window: "40–45 min", artifact: "Close the argument", detail: "Check every requirement against a mechanism. Summarize the cost and next scaling trigger" },
];

export const content: ConceptContent = {
  slug: "31-system-design-interview-patterns",
  title,
  summary,
  order: 31,
  sections: [
    {
      type: "section-1",
      title: "1. Recognize pressure, not a product category",
      icon: "🧭",
      content: (
        <div className="stack-md">
          <p>A feed, an auction, and a payment checkout are not three architectures to memorize. Each is a small set of pressures: hot reads, live delivery, exclusive state, delayed work, or large bytes. Start with those pressures and the correctness rule the product cannot violate. Technology selection comes after.</p>
          <p>The reusable unit is a <strong>mechanism with a boundary</strong>. &ldquo;Cache the hot lookup&rdquo; is incomplete until you name its authority and staleness. &ldquo;Use a queue&rdquo; is incomplete until you specify persistence, retries, and where completion is recorded. A pattern is useful only when you can explain what breaks without it.</p>
          <p>Use the catalog as contrasting cases rather than templates. {problem("01-url-shortener", "URL Shortener")} centers on a small, cacheable mapping. {problem("23-ticketing-system", "Ticketing")} centers on an atomic reservation. {problem("15-video-streaming-platform", "Video Streaming")} separates large media bytes from metadata and processing. Copying boxes between them hides the actual decision.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Write the invariant before the diagram",
      icon: "📌",
      content: (
        <div className="stack-md">
          <p>Functional requirements name user-visible operations. An invariant states what remains true under concurrency and failure. Examples: a seat has at most one confirmed owner. A charge key produces at most one ledger entry. A reconnecting chat client can recover messages after its cursor. A completed upload is visible only after validation.</p>
          <FlowList items={[
            { title: "Identify the authority.", children: "Which store or ordered log decides the accepted state? A cache, search index, dashboard, and client echo are derived views." },
            { title: "Place the atomic boundary.", children: "Keep a conditional update and its state transition together. A lock in one system does not automatically protect a write in another." },
            { title: "Define duplicate behavior.", children: "A timeout is not proof of failure. Give mutations a stable operation identity and return the prior result on replay." },
            { title: "Define recovery.", children: "Explain whether lost derived state is rebuilt, an interrupted job resumes, or a user must reconcile an unknown outcome." },
          ]} />
          <p>{playbook("safe-commands-and-exclusive-state", "Safe Commands and Exclusive State")} and {concept("34-idempotency-and-exactly-once-effects", "Idempotency and Exactly-Once Effects")} develop the mutation boundary. {playbook("ordered-facts-and-derived-views", "Ordered Facts and Derived Views")} covers rebuilding read models without treating them as truth.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Match mechanisms to the measured pressure",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Pressure", "Decision to make", "Do not add automatically", "Catalog examples"]} rows={pressureRows} />
          <p>Two mechanisms can be correct alone and wrong together. A cache in front of authoritative inventory does not serialize purchases. Pub/Sub in front of chat storage does not recover a disconnected client. A workflow retry without a stable activity key repeats the external side effect. Compose mechanisms at their handoffs, not just on the whiteboard.</p>
          <p>Large uploads need a completion path: authorize a short-lived direct upload, validate object metadata and checksum on completion, then transition the metadata record to visible. Lifecycle rules remove abandoned multipart parts. {playbook("large-payload-lifecycle", "Large Payload Lifecycle")} makes that distinction concrete.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Let arithmetic remove options",
      icon: "🧮",
      content: (
        <div className="stack-md">
          <p>Estimate only quantities that change a component or its configuration. For one million redirects per day, average traffic is about <strong>12 requests/s</strong>. Even a generous 100× peak is about 1,200 requests/s. That supports a modest service plus a cache, not a fleet of shards justified by the word &ldquo;million.&rdquo; A viral mapping is a hot-key problem, not automatically a cluster-wide capacity problem.</p>
          <p>For a 5 GB video, the important calculation is bytes through the application tier and upload duration, not request count. Direct multipart upload removes that bandwidth from the API and permits independent part retries. For one million concurrent connections, estimate gateway memory and fan-out per event. Average HTTP QPS says almost nothing about that bottleneck.</p>
          <ul className="list-disc pl-4 space-y-1">
            <li><strong>Read path:</strong> peak QPS × miss rate × authoritative-store cost. The miss rate determines whether the database survives cache loss.</li>
            <li><strong>Write path:</strong> events/s × bytes/event × retention. Add replication and index overhead before choosing storage.</li>
            <li><strong>Contention:</strong> operations targeting the same seat, SKU, account, or room. Aggregate QPS can be low while one key is overloaded.</li>
            <li><strong>Async path:</strong> arrival rate × service time / worker parallelism. If arrivals exceed service capacity, lag grows until backpressure or more capacity changes it.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Draw one coherent request at a time",
      icon: "✏️",
      content: (
        <div className="stack-md">
          <p>Start with the client, application boundary, and authoritative store. Trace the primary read or write completely. Add a second flow only for a requirement the first cannot satisfy: live delivery, background processing, replay, or large-object transfer. Every box should own a named responsibility. Every arrow should say what operation crosses it.</p>
          <p>A live auction illustrates composition without unnecessary boxes. The authoritative bid update checks <code>new_bid &gt;= current_bid + tick</code> and writes the accepted bid. An ordered auction event feeds connected-client fan-out and derived history. Catalog pages can come from a CDN. Settlement begins only after the close transition and uses idempotent payment commands. Redis may accelerate the hot decision, but it is not automatically the durable auction ledger.</p>
          <p>When the interviewer narrows the problem, redraw the relevant boundary rather than adding more logos. {problem("90-realtime-bidding-system", "Real-Time Bidding")} exercises live fan-out and ordered auction state. {problem("24-payment-gateway", "Payment Gateway")} exercises durable, retry-safe external effects. {playbook("live-state-delivery", "Live State Delivery")} separates ephemeral connections from recoverable history.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Make degradation a designed response",
      icon: "🧯",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-2">
            <li><strong>Cache or replica unavailable:</strong> bound and coalesce authoritative reads. Shed nonessential traffic instead of allowing a synchronized miss storm. State whether stale reads are acceptable.</li>
            <li><strong>Connection gateway unavailable:</strong> clients reconnect with jitter and a cursor. Regional connection state can be rebuilt. Missed durable messages must be fetched from history.</li>
            <li><strong>Worker or broker failure:</strong> redelivery is expected. Make the job handler idempotent, bound retries, route poison work aside, and expose lag rather than pretending execution is exactly once.</li>
            <li><strong>Contention spike:</strong> narrow serialization to the contended entity. Preallocated per-shard stock requires an allocation and reconciliation protocol. It cannot independently enforce one exact global count.</li>
            <li><strong>Partial workflow failure:</strong> resume from persisted state or compensate a completed step. A compensation is another retry-safe operation, not a distributed rollback.</li>
          </ul>
          <p>Mention the user-visible result: delayed processing, stale catalog, rejected purchase, or queued retry. &ldquo;The system is highly available&rdquo; says nothing unless you identify which operation continues and which guarantee is relaxed.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Spend 45 minutes on decisions",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Window", "Artifact", "What good looks like"]} rows={pacingRows} />
          <p>This is a budget, not a script. If the interviewer starts with flash-sale contention, move directly to the reservation invariant and hot-key behavior while keeping scope explicit. Do not spend ten minutes enumerating CRUD endpoints, and do not save the only difficult design question for the final minute.</p>
          <p>Close by checking claims against requirements: the latency target has a path, the durability target has an authority, the scale target has a sizing argument, and each important dependency has a failure response. One justified simplification is stronger than three unexplained managed services.</p>
        </div>
      ),
    },
    {
      type: "section-8",
      title: "8. Practice by contrasting designs",
      icon: "🔁",
      content: (
        <div className="stack-md">
          <p>Read {problem("06-news-feed-system", "News Feed")} against {problem("08-twitter-timeline", "Twitter Timeline")} to see how fan-out and celebrity hotspots change materialization. Compare {problem("07-real-time-chat", "Real-Time Chat")} with {problem("50-user-presence-system", "User Presence")}: durable chat history and ephemeral presence need different loss and reconnect semantics.</p>
          <p>Then explain one design aloud in five minutes, draw it from memory, and spend ten minutes defending a single bottleneck. Record assumptions you forgot to state. Reading more architectures without making those decisions yourself mostly improves recognition, not design judgment.</p>
          <p>Use {concept("03-network-protocols-http-grpc-websocket-dns", "Network Protocols")} for transport boundaries, {concept("12-caching-patterns-and-invalidation", "Caching and Invalidation")} for derived read state, and {concept("11-distributed-transactions-2pc-vs-saga", "Distributed Transactions")} for multi-step completion. The playbooks connect these primitives to recurring catalog decisions rather than adding another list of patterns to memorize.</p>
        </div>
      ),
    },
  ],
};
