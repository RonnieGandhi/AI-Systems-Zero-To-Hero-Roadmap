import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1, diagram2 } from "./ascii";

export const title = "Backpressure and Load Shedding";
export const summary = "Every system has a maximum rate of useful work, and an unbounded queue in front of it turns a short overload into a long outage. Bounded queues, backpressure that slows the producer, and load shedding that rejects the least valuable work keep latency and goodput stable, while jittered backoff and retry budgets stop clients from making things worse.";

const tableMechanisms = [
  { mechanism: "**Rate limiting**", decidesOn: "The caller's identity and an agreed quota, whether or not the system is healthy", excessBecomes: "A fast 429 with Retry-After, so the caller learns it used up its own share", livesAt: "Gateway or edge, keyed by API key, user or IP" },
  { mechanism: "**Backpressure**", decidesOn: "The spare capacity of the next stage, signalled as demand, credits or a full buffer", excessBecomes: "Waiting. The producer slows or blocks and nothing is dropped", livesAt: "Between components you control, such as consumer to broker or operator to operator" },
  { mechanism: "**Load shedding**", decidesOn: "The live health of this service, such as in-flight count, queue age or CPU", excessBecomes: "A fast 503 or a dropped item, chosen by priority, so accepted work still finishes in time", livesAt: "Service front door, queue head, or any stage that can refuse cheaply" },
];

const tableSignals = [
  { signal: "**Queue depth**", whatItTellsYou: "How much work is waiting right now", trapToAvoid: "Meaningless without the drain rate. A depth of 100,000 is 20 seconds of work at 5,000 per second and about 33 minutes at 50 per second." },
  { signal: "**Age of the oldest item**", whatItTellsYou: "How long the unluckiest item has waited, which is the delay users feel and, in a FIFO queue, equals depth divided by drain rate", trapToAvoid: "Needs an enqueue timestamp on every item. Alert on it against the latency budget and track it separately from consumer lag." },
  { signal: "**Saturation**", whatItTellsYou: "How full the scarcest resource is, such as a worker pool, connection pool, disk or CPU, and whether work already waits for it", trapToAvoid: "Watch the tightest resource, not average CPU. A connection pool at 100% with CPU at 30% is an overloaded service." },
  { signal: "**p99 latency**", whatItTellsYou: "The tail moves before the average does, so it is the earliest warning that users are queuing", trapToAvoid: "Measure at the caller as well, because server-side timers often start after the item left the queue and hide the wait." },
  { signal: "**Goodput and shed rate**", whatItTellsYou: "Responses delivered inside their deadline, plus how many requests were rejected or retried", trapToAvoid: "Raw throughput can look healthy while goodput is near zero, because the server is finishing work that callers abandoned." },
];

const tableTradeoffs = [
  { benefit: "**Stable latency for accepted work** (a short bounded queue keeps the wait under budget, so p99 stays predictable during overload)", cost: "**Some users are rejected** (shedding turns a slow failure for everyone into a fast failure for some, and the product must accept that)" },
  { benefit: "**Bounded, graceful failure** (memory, threads and queues have hard ceilings, so overload cannot grow into an out-of-memory crash)", cost: "**Limits need tuning** (the bounds depend on measured service time and must be revisited when code, hardware or traffic mix changes)" },
  { benefit: "**Fast recovery** (little backlog exists to drain, so the service is healthy soon after the spike ends)", cost: "**More machinery to test** (priority classes, deadlines and retry budgets must be threaded through every hop and exercised in load tests)" },
];

const tableShedding = [
  { strategy: "**Priority classes**", howItWorks: "Tag each request critical, normal or best effort, and reject the lowest class first as load climbs", bestFor: "Mixed traffic where checkout matters more than prefetch or analytics", watchOut: "Priority inflation, where every team marks its traffic critical. Cap the critical class at a fraction of capacity." },
  { strategy: "**Random early drop**", howItWorks: "Once the queue passes a threshold, drop a growing fraction of arrivals. With a linear ramp from 0% at half full to 100% at full, an 80% full queue drops (0.8 minus 0.5) divided by 0.5, which is 60% of arrivals", bestFor: "Smoothing the cliff between serving everything and rejecting everything", watchOut: "Needs a stable signal, and random drops also hit retried requests" },
  { strategy: "**Newest first (LIFO) under overload**", howItWorks: "Serve the most recent arrival first and let the oldest expire, because their callers have probably timed out already", bestFor: "Interactive requests with short client timeouts", watchOut: "Unfair to old items and wrong for jobs that must eventually run, where you want FIFO plus a bound" },
  { strategy: "**Deadline based drop**", howItWorks: "Carry the caller's remaining time budget with the request and discard anything already past it before doing work", bestFor: "Call chains and fan-out with a hard deadline, such as an ad auction", watchOut: "Every hop must propagate the budget. Pass remaining time, not a wall clock timestamp, so clock skew does not matter." },
  { strategy: "**Brownout**", howItWorks: "Switch off optional features such as recommendations, personalization or expensive facets, and serve cached or stale data", bestFor: "Read heavy products where a thinner response still has value", watchOut: "The degraded path must be built and tested in advance, and the switch must be automatic rather than a runbook step" },
];

const tableUsage = [
  { problem: <Link prefetch={false} href="/system-design/problems/02-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link>, mechanismUsed: "Per-key token bucket returns 429 with Retry-After. If Redis fails, auth and payment endpoints fail closed, while general reads fall back to a bounded local ceiling such as 100 requests per second per gateway node", whyItFits: "Rate limiting is policy per caller. The bounded fallback keeps a limiter outage from becoming a downstream overload." },
  { problem: <Link prefetch={false} href="/system-design/problems/16-distributed-stream-processing" className="content-internal-link">Distributed Stream Processing (Apache Flink)</Link>, mechanismUsed: "Credit-based flow control between operators", whyItFits: "A slow window operator stops granting credits, so upstream pauses without dropping records and the bottleneck shows up as backpressure on the sources." },
  { problem: <Link prefetch={false} href="/system-design/problems/31-distributed-worker-queue" className="content-internal-link">Distributed Worker Queue (RabbitMQ / SQS)</Link>, mechanismUsed: "Prefetch limits, socket throttling, broker memory and disk alarms, priority sub-queues and lag-based autoscaling", whyItFits: "A layered response. Prefetch caps in-flight work first, blocking publishers is the last resort, and low priority work moves to separate queues instead of dropping critical tasks." },
  { problem: <Link prefetch={false} href="/system-design/problems/32-distributed-message-broker" className="content-internal-link">Distributed Message Broker (Kafka-style)</Link>, mechanismUsed: "Pull-based fetch plus per-client quotas", whyItFits: "Consumers set their own pace, so a slow one just lags, and quotas stop one noisy client from exhausting broker bandwidth." },
  { problem: <Link prefetch={false} href="/system-design/problems/68-flash-sale-system" className="content-internal-link">Flash Sale System</Link>, mechanismUsed: "Virtual queue that admits about 10,000 users per second out of a 500,000 per second burst", whyItFits: "Admission control sits in front of the tiers that cannot take the burst, and FIFO order keeps it fair." },
  { problem: <Link prefetch={false} href="/system-design/problems/90-realtime-bidding-system" className="content-internal-link">Real-Time Bidding System (Ad Tech)</Link>, mechanismUsed: "A 30 ms DSP timeout where no-bid is a valid answer, plus a per-DSP circuit breaker", whyItFits: "Deadline based shedding at the fan-out. A late bidder is dropped instead of awaited, so one slow DSP cannot break the 50 ms budget." },
  { problem: <Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">Real-Time Chat Application (WhatsApp / Slack)</Link>, mechanismUsed: "Reconnect with exponential backoff and jitter, digest notifications, direct messages ahead of group alerts, and Kafka buffering for large group fan-out", whyItFits: "Spreads the reconnect wave after a gateway crash and sheds by priority during a notification storm." },
  { problem: <Link prefetch={false} href="/system-design/problems/38-user-analytics-pipeline" className="content-internal-link">User Analytics Pipeline (like Google Analytics)</Link>, mechanismUsed: "Collectors append to Kafka as a durable buffer, client SDKs buffer and retry, and oldest-message age is monitored", whyItFits: "The log absorbs spikes and lag shows when consumers fall behind, with retention as the outer bound." },
];

const tableDecision = [
  { whenYouSee: "A public API with many tenants and a fairness or quota requirement", reachFor: "**Rate limiting** per API key, with 429 and Retry-After", because: "The limit is a policy about each caller and must hold even when the system is healthy." },
  { whenYouSee: "An internal producer you control feeds a slower consumer and data must not be lost", reachFor: "**Backpressure** through pull, credits or a bounded blocking buffer", because: "Slowing the producer is cheaper than dropping data or growing memory." },
  { whenYouSee: "Bursts shorter than the latency budget, with average load below capacity", reachFor: "A **small bounded queue** sized as service rate times the wait budget", because: "The queue absorbs the burst and the bound stops it from turning into latency." },
  { whenYouSee: "Uncontrolled inbound traffic above capacity, with requests of unequal value", reachFor: "**Load shedding** by priority class at the front door", because: "Rejecting the lowest value work first keeps critical paths such as checkout inside their deadline." },
  { whenYouSee: "Late answers are worthless, as in interactive calls and auctions", reachFor: "**Deadlines and newest first** shedding", because: "Capacity should not be spent on work whose caller has already given up." },
  { whenYouSee: "A large crowd arrives at once and users will accept waiting for a turn", reachFor: "A **virtual waiting room** with a fixed admission rate", because: "It meters entry at a rate the backend can sustain and shows each user their position." },
  { whenYouSee: "Optional features are expensive and the core path is cheap", reachFor: "A **brownout** that switches features off", because: "It frees capacity without turning users away." },
  { whenYouSee: "A durable, replayable log with consumers that may fall behind", reachFor: "**Let the log buffer**, and alert on age and retention headroom", because: "Lag is cheap until it outruns retention, so the real bound is the retention window." },
  { whenYouSee: "One slow dependency is soaking up threads or connections", reachFor: "Timeouts, a **circuit breaker and bulkheads**", because: "They stop waiting on something that cannot answer and cap what it can consume." },
  { whenYouSee: "Demand is growing steadily rather than spiking", reachFor: "**Autoscaling** and capacity planning, with shedding as the bridge", because: "Scale-out takes minutes, so shedding covers the gap." },
];

const tableUtilization = [
  { utilization: "50%", arithmetic: "1 / 0.50 = 2", meanTimeInSystem: "2 times the service time" },
  { utilization: "80%", arithmetic: "1 / 0.20 = 5", meanTimeInSystem: "5 times the service time" },
  { utilization: "90%", arithmetic: "1 / 0.10 = 10", meanTimeInSystem: "10 times the service time" },
  { utilization: "95%", arithmetic: "1 / 0.05 = 20", meanTimeInSystem: "20 times the service time" },
  { utilization: "99%", arithmetic: "1 / 0.01 = 100", meanTimeInSystem: "100 times the service time" },
];

const tablePropagation = [
  { mechanism: "**Bounded blocking buffer**", howTheConsumerSetsThePace: "The producer's put call blocks when the buffer is full, so the producer thread simply stops", whereYouSeeIt: "In-process pipelines and bounded channels between threads or coroutines" },
  { mechanism: "**Pull based consumption**", howTheConsumerSetsThePace: "The consumer asks for the next batch only when it has room", whereYouSeeIt: "Kafka consumers polling, SQS long polling, and follower fetches in a Kafka-style broker" },
  { mechanism: "**Credit or window**", howTheConsumerSetsThePace: "The receiver grants a number of credits and the sender must stop at zero", whereYouSeeIt: "Flink credit-based flow control, the RabbitMQ consumer prefetch window, TCP receive windows" },
  { mechanism: "**Reactive Streams demand**", howTheConsumerSetsThePace: "The subscriber calls request(n) and the publisher may emit at most n items before the next request", whereYouSeeIt: "Java's Flow API, Project Reactor, RxJava and Akka Streams" },
];

export const content: ConceptContent = {
  slug: "37-backpressure-and-load-shedding",
  title,
  summary,
  order: 37,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-3">Every service has a maximum rate of useful work. When demand stays above it, something must give, and the design choice is whether the system decides what gives or lets memory, threads and timeouts decide by accident.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">A family of overload controls. Bounded queues cap how much work waits, backpressure lets a slow consumer slow its producer, and load shedding rejects or degrades the least valuable work so the rest still finishes in time.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Keep latency and goodput (answers delivered inside their deadline) stable when demand exceeds capacity, and stop overload from becoming a crash, a cascade or a retry storm.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Public API gateways, worker queues, stream pipelines, flash sales, chat gateways, ad auctions, and any service whose callers retry on timeout.</p>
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
          <p className="text-sm text-muted mb-2">A queue only helps when arrivals are below capacity on average. It smooths bursts, but under sustained overload it just adds waiting time. So the design question is always what happens at the bound, and there are only three answers: wait, slow the sender, or drop.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📐 Little&apos;s law</p>
              <p className="text-xs mt-1">L = λ × W. The average number of items in a system equals the arrival rate times the average time each item spends there. Cap the wait and you cap the queue, and the reverse holds too.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🚧 Bound everything</p>
              <p className="text-xs mt-1">Queues, thread pools, connection pools and in-flight calls all get a hard limit. A bound turns slow decay into a fast, explicit rejection that callers can handle.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📣 Signal the sender</p>
              <p className="text-xs mt-1">If you control the sender, push back with demand or credits so it slows down. If you do not, as with the public internet, shed load at the door.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say that an unbounded queue turns a short overload into a long outage, because the queue hides the problem until every request is slower than its timeout. Then name the three levers: bound the queue, push back on producers you control, and shed what you cannot serve. Expect &quot;what do you drop and who decides&quot;, and answer lowest priority first, newest or already expired first, rejected at the front door where rejection is cheap.</p>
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
          <p className="text-sm mb-2">Overload is a rate problem, and a queue only moves the pain later in time. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Traffic can exceed capacity, even briefly. That covers public APIs, flash sales, fan-out to slow partners, consumers that fall behind, and any caller that retries on timeout.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Runaway queues and out-of-memory crashes, work finished after the client gave up, retry storms, cascading failures into dependencies, and an outage that outlives the spike.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">A predictable p99 for accepted work, goodput over raw throughput, and fast recovery once demand falls.</p>
            </div>
          </div>
          <h3>How a 10% overload becomes a total outage</h3>
          <p className="text-sm">A FIFO queue with client timeouts collapses even when demand exceeds capacity by only a little. The arithmetic below uses a service that finishes 1,000 requests per second and clients that give up after 1 second.</p>
          <CodeBlock language="text" code={`Capacity 1,000 per second, arrivals 1,100 per second, unbounded FIFO queue, client timeout 1 s

  queue growth      = 1,100 - 1,000 = 100 items per second
  wait after t sec  = (100 x t items) / (1,000 items per second) = 0.1 x t seconds
  wait reaches 1 s  = t = 1 / 0.1 = 10 seconds
  wait at t = 60 s  = 0.1 x 60 = 6 seconds, with 100 x 60 = 6,000 items queued

From t = 10 s on, every response is finished after its caller has already timed out.
The server is 100% busy and goodput is close to zero, caused by a 10% overload.

Same load with the queue bounded at 200 items (0.2 s of work at 1,000 per second):
  about 100 requests per second are rejected immediately
  the other 1,000 per second wait at most 0.2 s and succeed`} />
          <p className="text-sm">Retries make the unbounded case worse, because every timed-out caller sends the request again and offered load rises above 1,100 per second just when the system is least able to cope. Rejecting 10% of requests quickly beats serving 100% of them slowly and uselessly.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Architecture & Data Flow",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <p className="text-sm">Walk one request through the layers as interview steps. <strong>Step 1 (edge):</strong> rate limit per API key and answer callers over quota with 429 and Retry-After. <strong>Step 2 (admission):</strong> check the in-flight cap, the remaining deadline and the priority class, and reject with a fast 503 when overloaded. <strong>Step 3 (queue):</strong> admitted work waits in a bounded queue sized from service rate times the wait budget, and items past their wait limit are dropped at the head. <strong>Step 4 (workers):</strong> workers pull when ready, with a prefetch or credit window that caps in-flight work. <strong>Step 5 (dependencies):</strong> timeouts, breakers and bulkheads stop a slow dependency from holding every worker. <strong>Step 6 (signals):</strong> queue age, saturation and p99 drive alerts and autoscaling, and callers back off with jitter.</p>
          <AsciiDiagram diagram={diagram1} />
          <h3>Sizing a service and its queue with Little&apos;s law</h3>
          <p className="text-sm">Two measurements, the arrival rate and the service time, give three design numbers. They are the concurrency you must support, the instances to run at a safe utilization, and the queue bound that keeps the wait inside the budget.</p>
          <CodeBlock language="text" code={`Inputs: 2,000 requests per second, 50 ms (0.05 s) service time, 16 workers per instance

Step 1  concurrency needed (L = arrival rate x time in system)
  L = 2,000 x 0.05 = 100 requests in flight on average

Step 2  instances
  one instance serves 16 / 0.05 = 320 requests per second
  at 100% utilization: 100 / 16 = 6.25, so 7 instances (no headroom, never plan this)
  at a 70% target:     100 / 0.7 = 143 workers, 143 / 16 = 8.9, so 9 instances
  check: 9 x 320 = 2,880 per second capacity, and 2,000 / 2,880 = 69% utilization

Step 3  queue bound from the wait budget (the same law applied to the queue)
  wait budget = 200 ms
  queue bound = 320 per second x 0.2 s = 64 items per instance
  worst case latency = 0.2 s waiting + 0.05 s service = 250 ms`} />
          <h3>Admission control skeleton</h3>
          <CodeBlock language="typescript" code={`type Priority = "critical" | "normal" | "besteffort";

function admit(req: Request): "accept" | "reject" {
  if (req.remainingBudgetMs <= 0) return "reject";       // too late to finish, do not start
  if (inFlight >= MAX_IN_FLIGHT) return "reject";        // concurrency cap from Little's law
  const fill = queue.length / QUEUE_CAPACITY;
  if (req.priority === "besteffort" && fill > 0.5) return "reject";
  if (req.priority === "normal" && fill > 0.8) return "reject";
  if (fill >= 1) return "reject";                        // critical is rejected only when full
  return "accept";
}

function dequeue(now: number): Request | undefined {
  while (queue.length > 0) {
    const req = queue.shift()!;
    if (now - req.enqueuedAt <= MAX_QUEUE_WAIT_MS) return req;   // still worth doing
    reject(req, "expired in queue");                              // its caller has likely given up
  }
  return undefined;
}`} />
          <p className="text-sm">Rejection happens before any parsing, auth lookup or database call. A rejection must cost far less than serving the request, or the shedding path becomes the overload.</p>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Draw the layers in order and say what each one refuses and why. Give the one number that proves you sized it: concurrency equals rate times latency, so 2,000 per second at 50 ms is 100 requests in flight. Then say the queue is deliberately short, 64 items or 200 ms, because its job is to absorb bursts and not to hold a backlog.</p>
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
          <p className="text-sm mb-2">Three mechanisms get confused, so we separate what each one decides on and what happens to the excess work:</p>
          <ContentTable headers={["Mechanism", "Decides on", "Excess becomes", "Lives at"]} rows={tableMechanisms} />
          <p className="text-sm mt-3">The status codes differ too. A 429 says this caller exceeded its own share, while a 503 says the service is overloaded for everyone. Both can carry Retry-After so that well-behaved clients wait before retrying. Four rules decide where the bound goes:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Bound by time as well as count</strong>: size the count from rate times wait budget (64 items above) and also drop items that have waited too long even when the queue is not full, so a slow drain cannot hide old work.</li>
            <li><strong>Put the first bound at the front door</strong>: rejection is cheapest before any parsing, auth or database work has been spent. Each later stage then gets its own bound so a slow stage cannot absorb all memory.</li>
            <li><strong>Keep queues short</strong>: a queue exists to absorb bursts shorter than the latency budget. A deep queue under sustained load is only added latency.</li>
            <li><strong>Decide what happens when full</strong>: block the producer when you control it, reject the newest arrival to fail fast, or drop the oldest when freshness beats completeness, as with telemetry and presence updates.</li>
          </ul>
          <p className="text-sm mt-3">Signals tell you when to act, and any single one can mislead, so watch them together:</p>
          <ContentTable headers={["Signal", "What it tells you", "Trap to avoid"]} rows={tableSignals} />
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Bounds and shedding trade a few fast rejections for stable service, so we state both:</p>
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
          <p className="text-sm mt-3">The shedding strategies are not exclusive. A typical service combines priority classes with a deadline check, and adds newest first when the queue is deep and the traffic is interactive:</p>
          <ContentTable headers={["Strategy", "How it works", "Best for", "Watch out"]} rows={tableShedding} />
          <p className="text-sm mt-3">Choose by asking what a lost request costs. A dropped analytics event, a skipped recommendation and a rejected checkout are very different losses, so the priority map is a product decision that should be written down before the incident, not improvised during it.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Retry storms, slow autoscaling, late rejection and hidden buffers are the usual failures, so we volunteer them with mitigations:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🌩️ The Retry Storm</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A dependency slows down, callers time out after 1 second and retry at once, up to 3 attempts each. Offered load climbs toward 3 times normal just when capacity is lowest. When callers sit several layers deep the multiplication compounds, since 3 layers with 3 attempts each can send up to 27 calls to the bottom service. Queued work from callers that already gave up keeps the service busy after the original trigger is gone.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Exponential backoff with full jitter, a retry budget of about 10% extra load, retries at one layer only, deadlines so abandoned work is dropped, and Retry-After honored. The schedule and the arithmetic are in the deep dive.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">⏳ The Autoscaler Arrives After the Spike</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Scale-out takes minutes. The metric must be scraped and averaged, a decision made, an instance booted, and caches and connections warmed. A flash crowd arrives in seconds, so the gap is covered only by whatever bounds and shedding already exist. Adding workers can also just move the bottleneck to the database they call.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Shed during the gap, keep headroom for known events, scale on queue age or consumer lag instead of CPU, schedule capacity ahead of a planned sale, and cap scale-out at what the downstream can absorb.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🪫 Rejection That Costs as Much as Service</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> The service parses the body, authenticates and reads the database before deciding it is overloaded, so the rejection path burns the same resources as the success path. A shedding threshold that flaps on and off makes latency oscillate. A load balancer that ejects overloaded hosts also pushes their share onto the survivors, which then tip over.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Decide at the front door from cheap signals such as in-flight count and queue age. Add hysteresis so shedding starts at one threshold and stops at a lower one. Use health checks for dead hosts, not busy ones, and spread load with least connections or power of two choices.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🕳️ Hidden Unbounded Buffers</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> The bound you drew is not the only queue. Thread pool executors, async runtimes, client libraries and log shippers often default to unbounded or very large buffers. The Java factory <code>Executors.newFixedThreadPool</code> is a common case. Its Javadoc says the pool works off a shared unbounded queue, so at most the configured number of threads run while extra tasks wait in a queue with no practical limit, and the pool looks capped while memory grows. Its sibling <code>newCachedThreadPool</code> fails the other way, creating new threads whenever none is free.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Audit every hop for its queue and its limit, build pools with an explicit bounded queue and a rejection policy, and alert on memory and queue age, not only on error rate.</p>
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
          <p className="text-sm mb-2">Rate limiters, worker queues, stream pipelines, flash sales and ad auctions all lean on these controls, each with the mechanism that fits its traffic:</p>
          <ContentTable headers={["Problem", "Mechanism used", "Why it fits"]} rows={tableUsage} />
          <p className="text-sm mt-3">The pattern across the rows is that systems you control internally use backpressure, systems exposed to uncontrolled traffic use rate limits and shedding, and the boundary between the two is where a queue or a waiting room sits. The flash sale queue is a deliberately long queue. Each waiting entry is a small record in a Redis sorted set and users see their position, so nothing times out silently. With 1,000,000 waiting users admitted at 10,000 per second, the last user waits about 1,000,000 / 10,000 = 100 seconds, and a SOLD_OUT broadcast ends the wait early.</p>
        </div>
      ),
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Pick the mechanism from the traffic you are facing, then confirm it with the signals:</p>
          <ContentTable headers={["When you see", "Reach for", "Because"]} rows={tableDecision} />
          <div className="p-4 rounded-xl border border-line bg-panel mt-3">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Likely follow-ups and crisp answers:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li><strong>What do you drop, and who decides?</strong> The lowest priority class first, then the newest or already expired items. Product agrees the priority map, and critical traffic is rejected only when the queue is full.</li>
              <li><strong>How long should the queue be?</strong> Service rate times the wait budget. At 320 per second and a 200 ms budget that is 64 items, and anything longer only adds latency.</li>
              <li><strong>Won&apos;t clients just retry?</strong> They will, so the 503 carries Retry-After, clients use jittered backoff with a retry budget, and the server drops requests whose deadline has passed.</li>
              <li><strong>Why not just autoscale?</strong> Scale-out takes minutes and spikes take seconds, so bounds and shedding cover the gap while autoscaling handles sustained growth.</li>
            </ul>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel mt-3">
            <span className="text-sm font-bold text-accent block mb-2">⏭️ Classic mistakes and when to skip the machinery:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>An unbounded queue in front of a client timeout, so the server works on requests nobody is waiting for.</li>
              <li>Retries without jitter or a budget, which multiply load at the worst moment.</li>
              <li>Shedding after the expensive work instead of at the front door, or watching only average CPU or queue depth instead of queue age, saturation and p99.</li>
              <li>Treating Kafka lag as free forever, when lag that outruns retention means the consumer loses data.</li>
              <li>Never shed work that must not be lost, such as a payment or a ledger write. Use a durable queue with backpressure, return a clear status, and let idempotent retries finish the job. Skip the machinery entirely when load is naturally bounded, as with a batch job at fixed concurrency.</li>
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
          <p className="text-sm mb-2">Backpressure and load shedding sit on top of the resilience and messaging concepts. <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">Circuit Breakers, Retries, &amp; Bulkheads</Link> covers the calling side, where timeouts bound the wait, retries with jitter handle transients, breakers stop calls to a dead dependency and bulkheads cap what one dependency can consume, while this page covers the receiving side, which is how much work a service accepts and what it refuses. <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues Fundamentals</Link> supplies the queue itself, with visibility timeouts and consumer lag, and lag is the signal that pushback is needed. <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing Basics</Link> covers the stateful, windowed operators that become the slow stage in a pipeline, which is where backpressure has to start, and <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link> explains why pull-based consumption makes slow consumers lag instead of overwhelming brokers, with retention as the bound on how far lag can grow. <Link prefetch={false} href="/system-design/core-concepts/14-load-balancing-algorithms" className="content-internal-link">Load Balancing Algorithms</Link> spreads load without reducing it, so a balancer cannot fix aggregate overload, and retries are only safe when paired with <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency &amp; Exactly-Once Effects</Link>.</p>
          <p className="text-sm mb-2">On the problem side, the <Link prefetch={false} href="/system-design/problems/02-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> enforces per-caller quotas and falls back to a bounded local ceiling when Redis fails, <Link prefetch={false} href="/system-design/problems/16-distributed-stream-processing" className="content-internal-link">Distributed Stream Processing (Apache Flink)</Link> uses credit-based flow control so a slow window operator pauses its sources, the <Link prefetch={false} href="/system-design/problems/31-distributed-worker-queue" className="content-internal-link">Distributed Worker Queue (RabbitMQ / SQS)</Link> layers prefetch limits, broker alarms and lag-based autoscaling, and the <Link prefetch={false} href="/system-design/problems/32-distributed-message-broker" className="content-internal-link">Distributed Message Broker (Kafka-style)</Link> relies on pull-based fetch and client quotas. The <Link prefetch={false} href="/system-design/problems/68-flash-sale-system" className="content-internal-link">Flash Sale System</Link> admits a 500,000 per second burst at 10,000 per second through a virtual queue, the <Link prefetch={false} href="/system-design/problems/90-realtime-bidding-system" className="content-internal-link">Real-Time Bidding System (Ad Tech)</Link> drops late bidders at a 30 ms timeout, the <Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">Real-Time Chat Application (WhatsApp / Slack)</Link> spreads reconnect waves with jittered backoff and prioritizes direct messages during notification storms, and the <Link prefetch={false} href="/system-design/problems/38-user-analytics-pipeline" className="content-internal-link">User Analytics Pipeline (like Google Analytics)</Link> buffers spikes in Kafka and watches oldest-message age.</p>
        </div>
      ),
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Little&apos;s Law and the Utilization Hockey Stick</h3>
          <p className="text-sm">Little&apos;s law says that over a long run in a stable system, the average number of items inside equals the arrival rate times the average time each one spends inside. It assumes nothing about arrival patterns or service order, which is why it works as a sizing tool. Applied to the whole system it gives concurrency, applied to the queue alone it gives the queue bound, and applied to monitoring it explains why the age of the oldest item equals depth divided by drain rate.</p>
          <p className="text-sm">Latency also bends sharply as utilization approaches 100%. For a single server with random arrivals and random service times, the textbook M/M/1 model, the mean time in system is the average service time divided by (1 minus utilization):</p>
          <ContentTable headers={["Utilization", "Arithmetic", "Mean time in system"]} rows={tableUtilization} />
          <p className="text-sm">A pool of many workers sharing one queue rises less steeply at the same utilization, but it follows the same hockey stick, only closer to 100%. That is why the sizing example targets about 70% at peak and why the last few percent of capacity are not worth chasing.</p>
          <h3>How Backpressure Propagates</h3>
          <p className="text-sm">Backpressure travels upstream one hop at a time, and each hop needs a way for the slower side to set the pace:</p>
          <ContentTable headers={["Mechanism", "How the consumer sets the pace", "Where you see it"]} rows={tablePropagation} />
          <AsciiDiagram diagram={diagram2} />
          <p className="text-sm">Backpressure is only as good as the place where it ends. It climbs upstream until it reaches a source that can wait, such as a durable log, a retrying client or a database cursor, or a source that cannot, such as the public internet. At the edge you cannot pause users, so the last hop must turn backpressure into a bounded wait, a waiting room or shedding. TCP gives a window per connection, but a zero window stalls everything multiplexed on that connection, which is why Flink adds per-channel credits on top. With a Kafka-style log the buffer is the log itself, so lag is the backpressure signal and retention is the bound.</p>
          <p className="text-sm">Two hazards deserve a mention. A stage that blocks on a full downstream buffer while holding a lock or thread the consumer needs creates a deadlock, so keep blocking waits bounded by timeouts. A stalled consumer also stops acknowledging, so visibility timeouts expire and messages return in a redelivery storm, which is why the <Link prefetch={false} href="/system-design/problems/31-distributed-worker-queue" className="content-internal-link">Distributed Worker Queue (RabbitMQ / SQS)</Link> problem suggests releasing expired leases in controlled batches.</p>
          <h3>Retry Budgets and Jittered Backoff</h3>
          <p className="text-sm">Retries are load, so every retry policy needs a schedule that spreads attempts and a budget that caps the total. Full jitter picks a random delay between zero and an exponentially growing ceiling:</p>
          <CodeBlock language="text" code={`delay = random(0, min(cap, base x 2^k))     base = 100 ms, cap = 10 s, k = retry number from 0

 k   ceiling                       mean delay (half the ceiling)
 0   100 ms                        50 ms
 1   200 ms                        100 ms
 2   400 ms                        200 ms
 3   800 ms                        400 ms
 4   1,600 ms                      800 ms
 5   3,200 ms                      1,600 ms
 6   6,400 ms                      3,200 ms
 7   12,800 ms, capped to 10 s     5,000 ms

Why jitter: 1,000 clients that failed together retry inside the first 100 ms window,
so about 1,000 / 100 = 10 retries per millisecond instead of one synchronized spike.
Without jitter all 1,000 retry at 100 ms, then 300 ms, then 700 ms after the failure, in waves.`} />
          <p className="text-sm">A retry budget caps the total. In one common token form, each first attempt earns a fraction of a retry token, each retry spends one, and when the tokens run out the client fails fast instead of retrying. The numbers show why it matters:</p>
          <CodeBlock language="text" code={`Offered load 1,000 requests per second, dependency failing, up to 3 attempts per request

  no budget:     1,000 x 3 = 3,000 attempts per second hitting the failing service
  10% budget:    at most 1,000 x 0.10 = 100 retries per second, so 1,100 attempts per second (1.1x)
  3 layers x 3:  3 x 3 x 3 = 27 calls at the bottom for one user action, if every layer retries`} />
          <p className="text-sm">Retry only idempotent or keyed operations, retry at a single layer, and honor Retry-After. Real systems implement the idea in different ways. Envoy can cap concurrent retries as a percentage of active plus pending requests (20 percent by default), and gRPC has built-in retry throttling with a token bucket where each failure removes a token, each success adds back a fraction, and retries pause while the bucket is at or below half full.</p>
          <h3>Autoscaling Lag in Numbers</h3>
          <p className="text-sm">Take a service with capacity for 1,000 requests per second that sees demand jump to 3,000. Assume the autoscaler needs 180 seconds to add capacity, made of a 60 second metric window, 30 seconds for the decision and cooldown, and 90 seconds to boot and warm up. Those timings are assumptions, and real values vary widely.</p>
          <CodeBlock language="text" code={`excess demand during the gap = (3,000 - 1,000) x 180 s = 360,000 requests
after scale-out to 4,000 per second, the backlog drains at 4,000 - 3,000 = 1,000 per second
drain time = 360,000 / 1,000 = 360 more seconds, if the backlog was queued instead of shed

with a bounded queue the backlog never forms:
  about 3,000 - 1,000 = 2,000 requests per second are rejected during the gap
  the 1,000 per second that are served stay fast`} />
          <p className="text-sm">Autoscaling sizes the steady state, and bounds plus shedding cover the minutes it takes to react.</p>
          <h3>Metastable Overload</h3>
          <p className="text-sm">Some systems stay overloaded after the trigger is gone. A spike fills the queue, timed-out callers retry, the queue holds work nobody wants, and the service spends all its capacity on that work, so it never recovers by itself. Recovery means breaking the loop by shedding hard until queue age is back under target, dropping expired work at the head, capping retries, and only then lifting the shedding gradually. This is the strongest argument for combining deadlines, bounded queues and retry budgets.</p>
        </div>
      ),
    },
  ],
};
