import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList, Formula, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Backpressure and Load Shedding";
export const summary = "Overload control protects useful throughput: bound every wait, propagate demand to producers that can slow down, and reject expired or low-value work before spending scarce capacity. Queue age, deadlines, and retry budgets matter more than average CPU or raw throughput.";

const tableControls = [
  { control: "Rate limit", basis: "A caller's quota or fairness policy, even while the fleet is healthy", action: "Return 429, preferably with Retry-After; excess demand never enters the service", boundary: "It does not detect an overloaded service. A caller inside quota can still arrive at a saturated dependency." },
  { control: "Backpressure", basis: "Available demand, credits, buffer space, or consumer prefetch", action: "Pause or slow the producer so accepted records are retained", boundary: "It works only when the producer can wait. Public callers and a full network edge eventually need admission control or loss." },
  { control: "Load shedding", basis: "Current in-flight work, queue age, saturation, request priority, and deadline", action: "Reject cheaply, return 503, degrade the response, or discard stale telemetry", boundary: "It deliberately loses some work. The product must define which losses are legal before the incident." },
];

const tableSignals = [
  { signal: "Oldest-item age", use: "The actual wait experienced by the least lucky queued item; compare it directly with the deadline", trap: "Consumer lag alone measures records, not delay. Store enqueue time and sample age at the queue head." },
  { signal: "Queue depth plus drain rate", use: "Estimate wait as depth / drain rate; depth of 100,000 is 20 s at 5,000/s and about 33 min at 50/s", trap: "A depth threshold without a rate is not an SLO. Drain rate itself falls during overload." },
  { signal: "In-flight work and pool saturation", use: "Shows the resource that is actually exhausted: workers, connections, memory, disk, or CPU", trap: "A connection pool at 100% is saturation even when average CPU is 30%." },
  { signal: "Caller-observed p99 and goodput", use: "Counts only responses completed inside their useful deadline", trap: "Server timers often begin after queueing. High completed throughput can be entirely abandoned work." },
  { signal: "Shed and retry rates", use: "Distinguishes offered load from admitted load and reveals amplification", trap: "A falling error rate after recovery is not enough; verify retry queues and backlog age are falling too." },
];

const tableShedding = [
  { policy: "Priority admission", rule: "Reject best-effort work first, then normal work; reserve limited headroom for critical requests", fit: "Checkout ahead of recommendations, direct messages ahead of reaction fan-out", risk: "Priority inflation. Cap critical demand and load-test it independently." },
  { policy: "Deadline expiry", rule: "Propagate remaining budget and discard work whose wait already exceeds it", fit: "Interactive requests, ad auctions, deep call chains", risk: "Every hop must carry the budget. Remaining duration avoids relying on synchronized wall clocks." },
  { policy: "Newest-first under overload", rule: "Serve fresh interactive requests and let old queued requests expire", fit: "Short-client-timeout traffic where an old answer has no value", risk: "It starves old work and is wrong for durable jobs that must eventually complete." },
  { policy: "Random early drop", rule: "Increase drop probability as occupancy rises instead of switching abruptly at 100%", fit: "A smooth admission curve with a stable saturation signal", risk: "Randomness does not encode business value and can repeatedly reject the same caller." },
  { policy: "Brownout", rule: "Disable optional personalization, facets, or freshness and serve a thinner or cached response", fit: "Read-heavy products with a useful degraded experience", risk: "The alternate path consumes engineering and test budget; an untested brownout is not a control." },
];

const tableApplications = [
  { design: <Link prefetch={false} href="/system-design/problems/02-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link>, contract: "Per-key token buckets return 429 with Retry-After. A bounded local fallback protects general reads when Redis fails; payment and auth policy may fail closed.", lesson: "Fairness and overload protection are separate controls." },
  { design: <Link prefetch={false} href="/system-design/problems/16-distributed-stream-processing" className="content-internal-link">Distributed Stream Processing</Link>, contract: "A slow operator stops granting channel credits; upstream operators and eventually sources pause without dropping records.", lesson: "Per-channel credit avoids stalling unrelated streams on one TCP window." },
  { design: <Link prefetch={false} href="/system-design/problems/31-distributed-worker-queue" className="content-internal-link">Distributed Worker Queue</Link>, contract: "Prefetch caps in-flight jobs, lag drives scaling, and broker alarms eventually throttle publishers. Expired leases are released in controlled batches.", lesson: "A stalled consumer can otherwise cause redelivery amplification." },
  { design: <Link prefetch={false} href="/system-design/problems/32-distributed-message-broker" className="content-internal-link">Distributed Message Broker</Link>, contract: "Pull-based fetches let consumers choose their pace; client quotas prevent one tenant from consuming broker bandwidth.", lesson: "The log absorbs lag only until its retention boundary." },
  { design: <Link prefetch={false} href="/system-design/problems/68-flash-sale-system" className="content-internal-link">Flash Sale System</Link>, contract: "A virtual waiting room admits about 10,000 users/s from a 500,000/s burst and reports queue position or sold-out state.", lesson: "A deliberately long user-visible wait is different from an invisible request backlog." },
  { design: <Link prefetch={false} href="/system-design/problems/90-realtime-bidding-system" className="content-internal-link">Real-Time Bidding System</Link>, contract: "A bidder that cannot answer inside its 30 ms DSP timeout returns no-bid; a breaker protects the auction from a repeatedly slow partner.", lesson: "Late output has zero value, so dropping it preserves goodput." },
  { design: <Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">Real-Time Chat</Link>, contract: "Jittered reconnects spread gateway recovery, while priority and digest notifications bound fan-out. Durable history supports resume.", lesson: "Disconnect or defer delivery; never grow an unlimited per-socket queue." },
];

export const content: ConceptContent = {
  slug: "37-backpressure-and-load-shedding",
  title,
  summary,
  order: 37,
  sections: [
    {
      type: "section-1",
      title: "1. Throughput is not goodput once callers give up",
      icon: "📉",
      content: (
        <div className="stack-md">
          <p>A service that completes 1,000 responses/s is not necessarily delivering 1,000 useful responses/s. If callers time out after one second and queued responses arrive after six seconds, the throughput graph can look excellent while goodput is zero. Overload design is the deliberate choice of which work not to do.</p>
          <p>Take a service that can finish 1,000 requests/s, offered 1,100 requests/s, with a one-second client deadline. The backlog grows by 100 requests/s. Its wait is backlog divided by drain rate:</p>
          <FormulaList items={[
            { label: "Backlog growth", formula: String.raw`\lambda-\mu=1{,}100-1{,}000=100\ \text{requests/s}` },
            { label: "Queue wait after t seconds", formula: String.raw`W_q(t)=\frac{100t}{1{,}000}=0.1t\ \text{s}` },
            { label: "Every answer is late", formula: String.raw`W_q=1\ \text{s}\quad\Rightarrow\quad t=10\ \text{s}` },
            { label: "At one minute", formula: String.raw`Q=100\times60=6{,}000,\qquad W_q=6\ \text{s}` },
          ]} />
          <p>A queue capped at 200 requests holds only 0.2 seconds of work. It rejects roughly 100 requests/s immediately and allows the remaining 1,000/s to finish inside their deadline. That is a better product outcome than accepting all work and delivering it uselessly late. It also recovers as soon as the burst ends instead of spending another minute draining abandoned calls.</p>
          <p>The rule is not “short queues are always good.” A durable queue is valuable when work must eventually run and its producer can be slowed. The harmful case is an invisible, unbounded wait in front of a deadline.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Size the wait before choosing the queue length",
      icon: "📐",
      content: (
        <div className="stack-md">
          <p>Little&apos;s law connects arrival rate <Formula inline>{String.raw`\lambda`}</Formula>, mean time in system <Formula inline>{String.raw`W`}</Formula>, and mean occupancy <Formula inline>{String.raw`L`}</Formula>:</p>
          <Formula>{String.raw`L=\lambda W`}</Formula>
          <p>At 2,000 requests/s and 50 ms in system, a service has 100 requests in flight on average. If one instance safely sustains 320 requests/s with 16 concurrent workers, nine instances provide 2,880 requests/s and run demand at about 69% utilization. A 200 ms queue-wait budget at 320 requests/s implies a bound of 64 items per instance, not an arbitrary “large enough” buffer.</p>
          <CodeBlock language="typescript" code={`function admit(req: Request): boolean {
  if (req.remainingBudgetMs <= 0) return false;
  if (inFlight >= MAX_IN_FLIGHT) return false;
  const fill = queue.length / QUEUE_CAPACITY;
  if (req.priority === "besteffort" && fill > 0.5) return false;
  if (req.priority === "normal" && fill > 0.8) return false;
  return fill < 1; // even critical work is rejected at the hard bound
}

function nextUseful(now: number): Request | undefined {
  while (queue.length) {
    const req = queue.shift()!;
    if (now - req.enqueuedAt <= MAX_QUEUE_WAIT_MS) return req;
    reject(req, "deadline_exceeded");
  }
}`} />
          <p>Use both a count and an age bound. Count alone cannot detect a queue that drains slowly; age alone cannot cap memory before a burst. Reject before body parsing, authentication lookups, or database reads whenever possible. A shedding path that costs nearly as much as service is itself an overload vector.</p>
          <p>Bound thread pools, connection pools, asynchronous task buffers, client libraries, and log shippers too. Java&apos;s <code>Executors.newFixedThreadPool</code>, for example, uses an unbounded task queue: the thread count looks controlled while waiting work and memory grow without a practical limit.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Backpressure is a protocol for propagating demand",
      icon: "↩️",
      content: (
        <div className="stack-md">
          <p>Backpressure gives the slower side a way to say how much more it can accept. It travels one hop at a time; drawing a bounded buffer at one stage does nothing if the next stage has an unlimited buffer.</p>
          <ContentTable headers={["Mechanism", "How the receiver sets the pace", "Where it appears"]} rows={[
            { mechanism: "Bounded blocking buffer", pace: "The producer's put blocks when capacity is exhausted", examples: "In-process channels and thread/coroutine pipelines" },
            { mechanism: "Pull consumption", pace: "The consumer asks for another batch only when ready", examples: "Kafka polling, SQS long polling, replica fetches" },
            { mechanism: "Credit or window", pace: "The sender stops when its granted credits reach zero", examples: "Flink channels, RabbitMQ prefetch, TCP receive windows" },
            { mechanism: "Reactive demand", pace: "The subscriber calls request(n); the publisher emits at most n items", examples: "Java Flow, Reactor, RxJava, Akka Streams" },
          ]} />
          <p>The propagation must end at a source with a legal waiting policy. A database cursor, retrying client, or retained log can wait. A public internet crowd cannot be paused, so the edge must eventually turn pressure into admission, a waiting room, or rejection. With a retained log, lag is the pressure signal and retention is the outer bound: if a consumer falls behind beyond retention, required records disappear.</p>
          <p>Two implementation failures matter. First, blocking while holding a lock or thread needed by the downstream consumer can deadlock the pipeline, so waits need timeouts and ownership discipline. Second, a paused queue consumer may stop renewing visibility leases; messages then reappear and create a redelivery storm. Bounded pause duration, controlled lease release, and idempotent consumers are part of the mechanism, not operational afterthoughts.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Shed according to value and remaining usefulness",
      icon: "🚪",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Control", "Decision basis", "What excess demand experiences", "Correctness boundary"]} rows={tableControls} />
          <p>Once admission is necessary, the shedding policy should reflect what a lost request costs and whether a late result still has value. These policies compose: a deadline check can run first, followed by class-based thresholds and an optional brownout.</p>
          <ContentTable headers={["Policy", "Rule", "Good fit", "Limit"]} rows={tableShedding} />
          <p>A payment or ledger write must not be silently discarded. Put it on a durable path, apply backpressure, and return an explicit pending or retryable status with an idempotency key. By contrast, an older vehicle position can often be replaced by the newest one. “Never shed” and “always drop oldest” are both incomplete without that data contract.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Retry amplification can outlive the original spike",
      icon: "🌩️",
      content: (
        <div className="stack-md">
          <p>Timeouts convert a slow dependency into more offered load. Three attempts at each of three call layers can produce up to 27 calls at the bottom. A nominal 1,000 requests/s then becomes as much as 3,000 attempts/s even before considering queued retries.</p>
          <Formula>{String.raw`\mathrm{delay}=\operatorname{random}\left(0,\min(\mathrm{cap},\mathrm{base}\times2^k)\right),\quad \mathrm{base}=100\ \mathrm{ms},\ \mathrm{cap}=10\ \mathrm{s}`}</Formula>
          <p>Full jitter spreads clients that failed together over a window instead of letting them return on the same millisecond. A retry budget caps aggregate extra work: limiting retries to 10% turns 1,000 original calls/s into at most 1,100 attempts/s. Retry at one layer, only on operations that are idempotent or carry an idempotency key, and honor <code>Retry-After</code>.</p>
          <p>Without these controls, a system can become <strong>metastable</strong>: the spike ends, but the queue contains expired work; clients keep retrying it; capacity is spent on answers nobody wants; queue age never falls. Recovery requires shedding hard until age returns under target, dropping expired work at the head, capping retries, and only then restoring admission gradually. Adding capacity alone may never break that loop.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Measure delay where work actually waits",
      icon: "📊",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Signal", "Use it to decide", "Do not assume"]} rows={tableSignals} />
          <p>Average utilization also hides the latency cliff. In the simplified M/M/1 model, mean time in system is the service time divided by <Formula inline>{String.raw`1-\rho`}</Formula>:</p>
          <ContentTable headers={["Utilization", "Mean time / service time"]} rows={[
            { utilization: "50%", time: "2×" },
            { utilization: "80%", time: "5×" },
            { utilization: "90%", time: "10×" },
            { utilization: "95%", time: "20×" },
            { utilization: "99%", time: "100×" },
          ]} />
          <p>A many-worker pool with a shared queue bends later, but still bends sharply near saturation. This is a sizing intuition, not a promise that production arrivals are Poisson. Measure the real service-time distribution and keep headroom for variance, deploys, and one lost zone.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Designs expose different overload contracts",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Applied design", "Control and failure behavior", "Transferable lesson"]} rows={tableApplications} />
          <p>The <Link prefetch={false} href="/system-design/playbooks/durable-work-and-scheduling" className="content-internal-link">durable work playbook</Link> treats retention, leases, and retry-safe execution as one contract. <Link prefetch={false} href="/system-design/technologies/kafka-as-replayable-log" className="content-internal-link">Kafka as a replayable log</Link> supplies buffering rather than infinite capacity, while <Link prefetch={false} href="/system-design/technologies/gateway-and-load-balancing" className="content-internal-link">gateway and load balancing</Link> is where cheap admission and connection limits can live. The <Link prefetch={false} href="/system-design/playbooks/live-state-delivery" className="content-internal-link">live-state delivery playbook</Link> chooses between coalescing, disconnect-and-resume, and deferring to offline delivery.</p>
        </div>
      ),
    },
    {
      type: "section-8",
      title: "8. Recovery capacity and dependency failure are part of the bound",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p>Autoscaling handles sustained demand, not the first seconds of a spike. Suppose demand jumps from 1,000 to 3,000 requests/s and scale-out takes 180 seconds: an unbounded queue accumulates 360,000 requests. If the enlarged fleet has 4,000 requests/s capacity, only 1,000 requests/s remains for draining after serving new demand, so the backlog takes another 360 seconds. Admission limits reject excess during the gap instead.</p>
          <FlowList items={[
            { title: "Load-test admission.", children: "Verify rejection remains cheap and priority thresholds hold when all dependencies are slow, not only at steady state." },
            { title: "Add hysteresis.", children: "Start and stop shedding at different thresholds so the controller does not oscillate between total admission and total refusal." },
            { title: "Protect survivors.", children: "Health checks should remove dead hosts, not merely busy ones; evicting busy hosts transfers their load and can cascade. Cap retries and standby traffic." },
            { title: "Scale the real bottleneck.", children: "Queue age or lag is usually more useful than CPU. Adding workers can otherwise just move saturation into a shared database." },
          ]} />
          <p>For calling-side controls, use <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">timeouts, breakers, retries, and bulkheads</Link>. For queue semantics, continue with <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">message queues</Link>, <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">stream processing</Link>, and <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">idempotent retry handling</Link>. A load balancer distributes demand; it cannot increase aggregate sustainable capacity.</p>
        </div>
      ),
    },
  ],
};
