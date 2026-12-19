import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FormulaList, FlowList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Auctions / sec", calculation: "Given: 10M/sec x 86,400 s = 864B auctions/day", value: "10M" },
  { metric: "DSPs per auction", calculation: "Given", value: "5 to 20" },
  { metric: "Bid requests / sec (outbound)", calculation: "10M auctions/sec x ~10 DSPs per auction (inside the 5 to 20 range)", value: "100M" },
  { metric: "Server-side auction deadline (p99)", calculation: "Given", value: "< 50ms" },
  { metric: "DSP response window", calculation: "50ms deadline minus 18ms of other hops (5 + 2 + 5 + 1 + 5) leaves 32ms, of which 30ms is allotted", value: "30ms" },
  { metric: "Synchronous latency budget used", calculation: "5 + 2 + 5 + 30 + 1 + 5, which leaves 2ms of headroom", value: "48ms" },
  { metric: "Win notifications / sec", calculation: "10M auctions/sec x ~50% ending in a served winner", value: "5M" },
  { metric: "Outbound bid request bandwidth", calculation: "100M requests/sec x ~1 KB assumed per OpenRTB JSON request = ~100 GB/s, which is ~800 Gbps", value: "~800 Gbps" },
  { metric: "Impressions / day (same flat-rate basis as the log volume)", calculation: "5M wins/sec x 86,400 s", value: "~432B" },
  { metric: "Auction log size / day", calculation: "10M/sec x 86,400 s = 864B auctions x ~1 KB", value: "~864 TB/day" },
];

const ftRows = [
  { technique: "DSP timeout (30ms)", application: "If a DSP does not respond within 30ms, it is excluded from the auction." },
  { technique: "No-bid fallback", application: "Serve a house ad or collapse to an empty slot." },
  { technique: "Kafka RF=3", application: "Auction logs and impression events survive broker failures through replication." },
  { technique: "Redis Cluster", application: "User profiles and budget counters remain available despite node failures." },
  { technique: "Edge redundancy", application: "Deploy multiple edge servers per region with load balancer health checks." },
  { technique: "Budget reconciliation", application: "Daily background reconciliation catches any tracking drift between edge slices and central totals." },
];

export const content: ProblemContent = {
  slug: "90-realtime-bidding-system",
  quickCard: {
    kind: "hld",
    archetype: "A 50ms hard-deadline ad auction that fans out to 5 to 20 DSPs in parallel, so every hop is budgeted and budget checks stay local to each edge.",
    decisions: [
      { choice: "30ms DSP timeout where no-bid is a valid answer", why: "DSP processing is the largest slice of the 50ms budget (48ms synchronous total), so late bidders are dropped instead of awaited." },
      { choice: "Pre-warmed HTTP/2 connection pools per DSP", why: "A fresh TCP and TLS handshake adds about 20ms, most of the 30ms DSP window, so connections stay open." },
      { choice: "Budget slices held in local Redis on each edge", why: "No cross-server call or lock per bid. Flink broadcasts stop signals about 5 seconds behind and ClickHouse reconciles daily." },
      { choice: "Probabilistic throttling for pacing", why: "Bid only when `random()` is under the participation rate, so spend spreads across the day instead of draining by noon." },
      { choice: "Fire-and-forget Kafka logging off the auction path", why: "The response never waits on broker acknowledgment, yet logs still feed billing, fraud and bid-shading retraining." },
    ],
    numbers: [
      { label: "auctions per second", value: "10M" },
      { label: "outbound bid requests per second", value: "100M" },
      { label: "server-side auction p99", value: "< 50ms" },
      { label: "auction log volume per day", value: "~864 TB/day" },
    ],
    failures: [
      { what: "One slow DSP pushes auction p99 past 50ms", fix: "Per-DSP circuit breaker opens for 60 seconds, then probe traffic uses a reduced 20ms timeout until the DSP recovers." },
      { what: "Pacing bug overspends a campaign", fix: "Hard cap in Redis with atomic decrements, pause the campaign at once, then reconcile from the auction logs." },
      { what: "Kafka auction log consumer lag passes one hour", fix: "Scale consumers, add partitions, and sample logs for non-billing analytics so billing catches up first." },
    ],
    followUps: [
      "Why is a central budget check per bid a bottleneck, and how bounded is the overspend with slicing?",
      "Traffic grows 10x and DSP connection setup climbs. What breaks first and what do you change?",
      "Where does frequency capping run so it never stalls the 50ms path?",
    ],
  },
  category: "data-analytics",
  difficulty: "hard",
  companies: ["Google", "TradeDesk", "Meta", "Yahoo"],
  relatedConcepts: ["31-system-design-interview-patterns", "13-redis-patterns-for-interview-systems", "01-back-of-the-envelope-estimation", "03-network-protocols-http-grpc-websocket-dns", "37-backpressure-and-load-shedding"],
  seniorDepth: {
    slug: "90-realtime-bidding-system",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "Open with the 50ms hard deadline and show the budget line by line: 5ms in, 2ms Redis lookup, 5ms to the DSPs, a 30ms DSP window, 1ms for the auction and 5ms out, which adds to 48ms. Explain the parallel fan-out to 5 to 20 DSPs and why no-bid is a valid answer.",
      arch50:
        "Cover 10M auctions per second and 100M outbound bid requests per second over pre-warmed HTTP/2 pools, local budget slices in Redis with Flink stop signals, and the split between the synchronous auction path and the asynchronous Kafka pipeline.",
      arch75:
        "For staff level, discuss first-price bid shading, pacing by probabilistic throttling, how slicing bounds overspend, frequency caps and fraud filtering on the hot path, and the 864 TB per day auction log.",
    },
    preamble: {
      prompt:
        "Design a real-time bidding (RTB) ad exchange that runs 10M auctions per second with a 50ms server-side deadline. Each auction fans out an OpenRTB bid request to 5 to 20 DSPs, enforces advertiser budgets and frequency caps, and logs about 864 TB of auction data per day.",
      clarifyingQuestions: [
        {
          question: "Is 50ms a hard server-side deadline, and what happens to a DSP that answers late?",
          why: "The page blocks on the ad slot and about 50ms of client render comes on top, so the server path cannot slip. Treating a late DSP as no-bid instead of waiting for it is what lets us fix the DSP window at 30ms.",
        },
        {
          question: "First-price or second-price clearing?",
          why: "Most of the market has moved to first-price, with Google Ad Manager completing its move in 2019. First-price makes DSPs responsible for bid shading and keeps the exchange logic to a sort against the floor. Second-price needs the runner-up bid plus $0.01 recorded for every auction.",
        },
        {
          question: "How do DSPs connect, and how many are queried per auction?",
          why: "At 100M outbound bid requests per second, a fresh TCP plus TLS handshake of about 20ms would consume most of the DSP window. Pre-warmed HTTP/2 pools and per-DSP circuit breakers become part of the design.",
        },
        {
          question: "How exact must budget enforcement be?",
          why: "A contractual overspend tolerance of 2% to 5% allows local budget slices on every edge with asynchronous reconciliation. Zero tolerance would force a central check per bid, which cannot hold at 10M auctions per second.",
        },
      ],
      inScope: [
        "50ms server-side auction with parallel OpenRTB fan-out to 5 to 20 DSPs",
        "Per-hop latency budget, the 30ms DSP window and no-bid handling",
        "Budget enforcement with edge slices and pacing by probabilistic throttling",
        "Frequency capping and real-time fraud filtering on the hot path",
        "First-price vs second-price clearing and why DSPs shade bids",
        "Kafka auction logs, Flink reconciliation and ClickHouse analytics at 864 TB per day",
      ],
      outOfScope: [
        "DSP-internal bid models and campaign management UI (only the 30ms contract with DSPs is in scope)",
        "Client-side ad rendering, which accounts for about 50ms of the 100ms page-to-ad budget used in this article",
        "Publisher ad-tag integration and header-bidding wrappers",
        "Advertiser invoicing and payouts beyond emitting win notifications and auction logs",
      ],
      assumptions: [
        "10M auctions per second, which is 864B auctions per day, with about 10 DSPs queried per auction for 100M outbound bid requests per second",
        "About 5M wins per second, so roughly half of the auctions end in a served winner",
        "50ms server-side p99, about 50ms of client render on top and 99.99% edge availability",
        "About 1 KB per auction record, giving about 864 TB per day, retained 7 days in Kafka and tiered to S3 after 24 hours",
        "Contractual budget overspend tolerance of 2% to 5%",
      ],
    },
    probes: [
      {
        question: "Walk me through the 50ms server-side budget. Where does each millisecond go?",
        answer:
          "The synchronous path spends 5ms on the ad request reaching the edge, 2ms on the Redis user lookup, 5ms sending bid requests, a 30ms DSP window, 1ms on the auction and 5ms returning the markup. That totals 48ms and leaves 2ms of headroom under the 50ms deadline. The DSP window is the only elastic slice, so a DSP that has not answered by 30ms is treated as no-bid instead of awaited. Win notification and Kafka logging are asynchronous and sit off the path. We alert when the auction timeout rate passes 5%, meaning auctions where the 30ms window closed with no DSP response at all, which points at the edge or its network and not at one slow bidder. The 48ms is a sum of per-hop allotments, so the other hops can still have a tail, which is why the SLO is stated at p99.",
        level: "senior",
      },
      {
        question: "Why a 30ms DSP timeout and not the full 50ms, and what do you put in tmax?",
        answer:
          "The other hops already consume 18ms, so a 50ms wait would push the path to 68ms and miss the deadline, while a 40ms window would still reach 58ms. The 30ms window starts when the request reaches the DSP and includes the return trip, so the exchange's collection timer runs 35ms from the moment it sends (the 5ms send leg plus the 30ms window). OpenRTB defines tmax as the time the exchange allows for the bid to be received, including internet latency, so the edge puts tmax of 35 in the request and the DSP treats about 30ms of that as its own budget after the 5ms inbound leg. A DSP bidder needs about 24ms of work (cookie match lookup 2ms, campaign matching 5ms, ML bid prediction 10ms, budget 2ms, frequency 2ms, creative selection 2ms and serialization 1ms), which leaves about 6ms for the response to travel back. The trade-off is a lower fill rate from DSPs that are consistently slower than 30ms. Real exchanges are usually more generous, since Google Authorized Buyers documents a bidder deadline between 80 and 1000ms depending on format and auction type, so present 30ms as a deliberately tight interview budget.",
        level: "senior",
      },
      {
        question: "Why not check the campaign budget centrally on every bid?",
        answer:
          "A central counter or lock costs a network round trip per bid at 10M auctions per second, so it becomes both the latency bottleneck and a single point of failure. Instead each edge receives a budget slice, checks only its local Redis copy and asks for a fresh slice when it runs out, with budgets re-divided every 30 seconds. Flink runs about 5 seconds behind real time and broadcasts stop signals as spend nears the limit, and ClickHouse reconciles against DSP billing reports daily. The price is a bounded overspend, which has to stay inside the contractual 2% to 5% tolerance.",
        level: "senior",
      },
      {
        question: "A $5,000 campaign is spread across 10 edge servers. How bad can overspend get, and how do you bound it?",
        answer:
          "Without coordination all 10 edges would see the full $5,000 allowance, which risks 10x overspend. With slicing an edge can only spend what it holds, so the exposure is limited to the slices already handed out and the spend in flight during the 30-second window. Allocating only 90% of the allowance and keeping 10% as a central reserve absorbs that in-flight spend, and the Flink stop signal arrives about 5 seconds behind real time. For scale, $5,000 spent evenly over a day is about $0.058 per second, so a 30-second window carries about $1.74, which is 0.035% of the budget, and even a 10x burst keeps the in-flight exposure near 0.35%. Expected overspend under normal pacing is therefore a small fraction of 1%, comfortably inside the 2% to 5% contractual tolerance, and production should measure it against that target.",
        level: "staff",
      },
      {
        question: "How does pacing stop a campaign from draining its daily budget by noon?",
        answer:
          "Target spend is daily_budget divided by 24 per hour, and pacing_factor is target spend so far divided by actual spend so far. Between 0.8 and 1.2 the campaign is on pace and bids on every eligible auction. Below 0.8 it is overspending, so participation_rate drops to pacing_factor and it enters fewer auctions, and above 1.2 it is underspending, so any throttle is lifted. Participation is capped at 1.0, so catching up beyond that needs wider targeting or higher bids. The edge applies this as probabilistic throttling, bidding only when random() is below participation_rate, so no per-bid coordination is needed. The flat daily_budget divided by 24 target ignores the daily traffic curve, so production pacers weight the target by forecast traffic. As an illustration of the stakes, a 5% pacing inefficiency on a $100M annual spend is $5M of budget that does not buy its intended inventory.",
        level: "senior",
      },
      {
        question: "Second-price or first-price clearing, and what changes for DSPs and for the exchange?",
        answer:
          "Second-price clears at MIN(winning bid, MAX(second-highest bid + $0.01, floor)), so with bids of $3.20, $2.80, $4.10 and $1.50 and a $1.00 floor, the $4.10 bidder wins and pays $3.21, which rewards truthful bidding. If only one bid clears the floor, the winner pays the floor, and the MIN keeps a tie at the top from charging more than the winning bid. Under first-price, which most exchanges had adopted by the time Google Ad Manager moved in 2019, the same winner pays $4.10, so DSPs run ML bid-shading models to bid the lowest price likely to clear. For the exchange the clearing price, the winner and every DSP response go to the auction-logs topic, which feeds billing settlement and the bid-shading retraining.",
        level: "staff",
      },
      {
        question: "Frequency capping needs a read and a write per user and campaign. Where does it run so it never stalls the path?",
        answer:
          "The check is a read of freq:{user_id}:{campaign_id}:{date} during the 2ms Redis user lookup, so campaigns that reached max_freq (for example 3 impressions per day) are dropped before the bid request is built and no extra hop is added. The INCR happens after the auction as a post-auction step with a 24-hour TTL, so a second auction a moment later already sees the win. The frequency-cap updater consuming the impression-events topic must not increment the same counter a second time. It corrects the counter instead, for example by decrementing for wins that never rendered, so each impression counts once. The trade-off is that two auctions for the same user a few milliseconds apart can both see the old count, so a cap can be exceeded by an impression or two, which is cheaper than stalling the auction.",
        level: "staff",
      },
      {
        question: "Fraud filtering must run before fan-out, yet the budget has only 2ms of headroom. How do you fit it?",
        answer:
          "The real-time tier is limited to in-memory checks, namely IP blocklists, known bot user-agent signatures and invalid traffic (IVT) heuristic scores, and it runs alongside the user lookup so it does not add a separate slice to the 48ms budget. Flink catches click-through rate anomalies, sub-100ms click timing and rapid geographic jumps in near real time, and the daily batch finds click farms and scores publisher traffic quality to adjust floor prices. The trade-off is that sophisticated fraud is only caught after some spend, which is why reconciliation against DSP billing reports matters.",
        level: "staff",
      },
      {
        question: "A DSP starts answering in 35ms for half of its requests. What happens, and how do you protect auction p99?",
        answer:
          "Its late bids are discarded as no-bids at the 30ms window, so auction p99 stays under 50ms and only that DSP's win rate drops. If it keeps timing out or returning HTTP 5xx, the per-DSP circuit breaker opens for 60 seconds so the edge stops sending to it, and probe traffic afterwards uses a reduced 20ms timeout until it recovers. We watch the DSP response rate against the target of more than 80% answering within 30ms, so that a misconfigured or unhealthy DSP is found quickly.",
        level: "senior",
      },
      {
        question: "What breaks first at 10x traffic?",
        answer:
          "Outbound connection capacity breaks first. At 1B outbound bid requests per second, any connection that is not already open adds about 20ms of handshake, because a TCP handshake plus a TLS 1.3 handshake is two round trips of about 10ms each given the 5ms hops, and that wrecks the 30ms DSP window, so each edge needs persistent pre-warmed HTTP/2 pools per DSP and an alert when connection setup latency passes 5ms. Pre-filtering inventory by DSP targeting criteria also prevents unnecessary outbound fan-out, which keeps the average number of DSPs per auction from growing with traffic. The auction log would reach about 8,640 TB per day, so non-billing analytics move to sampled logs while billing keeps the full stream.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Direct Deals Ad Server",
        description:
          "Fixed-price ad slots with no auction. A simple ad server serves pre-configured creatives from a CDN and counts impressions for billing.",
        components: ["Ad server", "Creative CDN", "Basic impression tracking"],
        trigger: "Direct deals leave remnant inventory unsold, and publishers ask for auction-based programmatic revenue.",
      },
      {
        phase: "Phase 2: Single-Region RTB Exchange",
        description:
          "An OpenRTB fan-out to a limited set of DSPs inside the 50ms deadline, with a 30ms DSP window and first-price clearing. User profiles and budget pacing sit in Redis and every auction is logged to Kafka.",
        components: ["Ad request handler (edge)", "DSP connector pools (HTTP/2)", "Redis user profiles and budget counters", "Kafka auction-logs"],
        trigger: "Auction timeout rate stays above 5%, or the central budget check adds measurable latency as auction volume grows.",
      },
      {
        phase: "Phase 3: Programmatic at 10M Auctions per Second",
        description:
          "Edge budget slices with Flink stop signals, per-DSP circuit breakers, frequency capping, three-horizon fraud detection and ML floor price optimization. ClickHouse serves analytics over about 864 TB per day of auction logs.",
        components: ["Edge budget slices (Redis)", "Flink budget and fraud jobs", "Frequency cap service", "ML floor price optimizer", "ClickHouse auction analytics"],
        trigger: "Log volume outgrows broker retention even with tiering to S3 after 24 hours, or DSPs complain about invalid traffic.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Auction latency p99",
          target: "< 50ms server-side",
          rationale: "The page blocks on the ad slot, and the 48ms synchronous budget leaves only 2ms of headroom. A timer hard-caps the DSP wait, but the other five hops each have a latency tail and their p99s do not simply add up, so the target is stated at p99 and any regression in those hops eats the 2ms of headroom first.",
        },
        {
          metric: "DSP response rate",
          target: "> 80% of bid requests answered within 30ms",
          rationale: "No-bid is a valid answer, but low response rates point to misconfigured targeting or an unhealthy DSP and shrink auction competition.",
        },
        {
          metric: "Auction timeout rate (auctions closed by the 30ms cutoff with no DSP response at all)",
          target: "< 5%",
          rationale: "Individual DSPs are allowed to miss the window, which is why the response rate target above is only 80%. When no DSP answers, the cause is usually the edge, its connection pools or its network, so the same 5% threshold triggers alerts and signals that the DSP window or connection pools need attention.",
        },
        {
          metric: "Fill rate",
          target: "No lower than the baseline of about 50% of auctions ending in a served winner (5M wins per 10M auctions per second)",
          rationale: "A drop below this baseline means DSPs are being excluded, floors are too high or the window is too tight, and each point is lost publisher revenue.",
        },
        {
          metric: "Budget overspend",
          target: "Within the 2% to 5% contractual tolerance",
          rationale: "Slicing trades exact enforcement for latency, and the in-flight exposure under normal pacing is a small fraction of 1% (about 0.035% per 30-second window), which leaves the contractual margin untouched.",
        },
        {
          metric: "Auction log completeness",
          target: "Every completed auction appended to Kafka (RF=3), with failed sends retried",
          rationale: "Billing settlement, fraud detection and the append-only audit trail depend on it. The auction response never waits on an acknowledgment, while the producer's background sender retries failed batches, so completeness is enforced off the request path.",
        },
      ],
      incidents: [
        {
          scenario: "One slow DSP degrades auction latency for everyone",
          detection: "Auction p99 climbs toward 50ms while that DSP's responses cluster near the 30ms timeout and its timeout rate rises.",
          mitigation:
            "The per-DSP circuit breaker opens for 60 seconds so the edge stops sending to it, probe traffic then uses a reduced 20ms timeout until the DSP recovers, and its account owner is contacted about capacity or targeting.",
        },
        {
          scenario: "Pacing or slicing bug overspends a campaign",
          detection: "daily_spent passes daily_limit in the Redis budget hash, the Flink spend stream exceeds the 2% to 5% tolerance, or advertisers complain.",
          mitigation:
            "Pause the campaign through POST /api/campaigns/{id}/pause, enforce the hard cap in Redis with atomic decrements, and reconcile from the auction logs against DSP billing reports in ClickHouse.",
        },
        {
          scenario: "Kafka auction-logs consumer lag blocks billing",
          detection: "Consumer lag on auction-logs exceeds one hour, which delays billing settlement and fraud detection.",
          mitigation:
            "Scale the consumers, add partitions, and sample logs for non-billing analytics so that billing settlement catches up first.",
        },
        {
          scenario: "Connection storm after an edge deploy or DSP restart",
          detection: "Connection setup latency passes 5ms and the auction timeout rate rises above 5% right after a rollout.",
          mitigation:
            "Pause the rollout, pre-warm the HTTP/2 pools before the edge takes traffic, and let circuit breakers shed any DSP that cannot reconnect in time.",
        },
      ],
      costDrivers: [
        "Kafka auction log storage at about 864 TB per day, retained 7 days and tiered to S3 after 24 hours.",
        "Outbound bandwidth and connection infrastructure for 100M bid requests per second to DSPs.",
        "Redis Cluster capacity for user profiles, frequency caps and budget slices on the hot path.",
        "Flink and ClickHouse compute for budget tracking, fraud detection and analytics, plus user segment enrichment.",
      ],
      multiRegion:
        "Run an auction engine in every region so latency to users and DSPs stays within the 5ms hops. Budget counters live in regional Redis with cross-region sync for global campaigns, so no bid ever waits on a cross-region call. Auction logs stay in regional Kafka clusters and are aggregated globally for billing and the daily ClickHouse reconciliation.",
    },
  },
  title: "Design a Real-Time Bidding System (Ad Tech)",
  order: 90,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by confirming the 50ms server-side auction deadline and OpenRTB fan-out scope. Ask about first-price vs second-price auction mechanics, budget enforcement, and frequency capping requirements.</p>
          <ul>
            <li>Run a real-time auction within 50ms server-side whenever a user loads a webpage containing ad slots, using OpenRTB fan-out and auction resolution</li>
            <li>Send bid requests to multiple Demand-Side Platforms (DSPs) simultaneously</li>
            <li>Each DSP evaluates the user context and returns a bid price alongside an ad creative</li>
            <li>Select the winning bidder, render the ad creative, and record the impression event</li>
            <li>Support multiple ad formats including display banners, outstream video, native placements, and rich media</li>
            <li>Frequency capping to restrict how many times an individual user sees the same advertisement</li>
            <li>Budget management to halt bidding immediately when an advertiser budget is exhausted</li>
            <li>Win notifications to alert the winning DSP for spend accounting</li>
            <li>Click and conversion tracking with attribution modeling</li>
            <li>Fraud detection to filter bot traffic, invalid clicks, and ad stacking schemes</li>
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
          <p>Interviewers focus primarily on the 50ms p99 auction deadline and sustaining 10M+ auctions/sec throughput. Every millisecond on the critical path is strictly budgeted, so Kafka logging and billing reconciliation must remain decoupled from the synchronous response path.</p>
          <ul>
            <li><strong>Ultra-Low Latency</strong>: The server-side auction path completes in &lt; 50ms p99, and the total page-to-ad-render budget is approximately 100ms once client rendering is included. This is a deliberately tight interview target, because production exchanges often give bidders 100ms or more, so confirm the number with your interviewer</li>
            <li><strong>Massive Throughput</strong>: 10M+ auctions per second globally, translating to 100M+ outbound bid requests per second</li>
            <li><strong>High Availability</strong>: 99.99% uptime because any edge downtime directly discards publisher monetization</li>
            <li><strong>Consistency</strong>: Budget enforcement must prevent overspending beyond a 2% to 5% contractual tolerance window</li>
            <li><strong>Geographic Distribution</strong>: Edge clusters deployed in every major metropolitan market near DSP data centers</li>
            <li><strong>Auditability</strong>: Complete append-only audit trail for every submitted bid, auction outcome, and impression event</li>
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
          <p>Calculate capacity constraints before sizing edge clusters. Auctions per second and DSP fan-out counts determine the sizing of persistent <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">HTTP/2</Link> connection pools, while the strict 30ms DSP timeout drives no-bid fallback rates. The 30ms window is what remains of the 50ms deadline after the other five hops (5ms, 2ms, 5ms, 1ms and 5ms, a total of 18ms), and the full synchronous budget adds up to 48ms. For the estimation method itself, see <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">Back-of-the-Envelope Estimation</Link>.</p>
          <CapacityTable rows={capacityRows} />
          <p className="mt-3">
            Two cautions apply to these figures. The daily totals hold the 10M auctions per second rate flat for 24 hours, so they are an upper bound, because real traffic follows a daily curve. The 800 Gbps outbound figure rests on an assumed 1 KB per request, and it explains why exchanges pre-filter which DSPs see which inventory, compress requests and cap the query rate each DSP accepts, instead of sending every auction to every DSP.
          </p>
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
            <p className="text-sm text-muted">In the interview room, establish the 50ms hard deadline first by budgeting the ad request, Redis lookup, DSP fan-out, auction resolution, and creative markup delivery (5ms, 2ms, 5ms plus a 30ms DSP window, 1ms and 5ms, which total 48ms) before the user scrolls past the ad unit.</p>
          </div>

          <p>
            The architecture divides cleanly into a synchronous low-latency auction path and an asynchronous logging and billing pipeline. When a publisher page triggers an ad slot, the Supply-Side Platform (SSP) edge enriches user context from a local <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis cache cluster</Link>, fans out an OpenRTB bid request to 5 to 20 DSPs in parallel over pre-warmed HTTP/2 connections, executes a first-price auction inside the hard 50ms deadline, and returns the winning creative markup. Each DSP gets a 30ms window and a late answer counts as no-bid.
            Completed auction outcomes stream asynchronously to a <Link prefetch={false} href="/system-design/problems/32-distributed-message-broker" className="content-internal-link">Kafka event log</Link> for billing and fraud analysis, so the user response path never blocks on storage durability.
          </p>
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
          <p>This section explores each major component on the auction path, starting with the auction engine mechanics, proceeding to the strict latency budget breakdown, and examining how distributed edge nodes pace advertiser budgets.</p>
          <section>
            <h3>Auction Engine Mechanics</h3>
            <p>Most of the industry has moved to first-price auctions, with Google Ad Manager completing its move in 2019, so this exchange clears first-price and bid shading becomes the primary operational challenge for DSP algorithms. Second-price is shown first because it is the easier model to reason about.</p>
            <p><strong>Second-Price Auction</strong>: Given bids of $3.10, $2.50, and $1.80, the highest bidder at $3.10 wins and pays $2.51 (the second-highest bid plus one cent, never below the floor and never above the winning bid). This pricing rule encourages bidders to submit their true valuation, since they never pay more than the runner-up forces them to.</p>
            <p><strong>First-Price Auction</strong>: The highest bidder wins and pays their exact bid price ($3.10). DSPs rely on real-time machine learning models to shade their bids down to the minimum price likely to clear the auction, balancing win probability against margin.</p>
          </section>
          <section>
            <h3>Latency Budget Breakdown</h3>
            <p>Examine the millisecond budget line by line. The DSP processing timeout at 30ms is the largest single slice of time and directly dictates the no-bid fallback rate. The other five hops use 18ms, so the synchronous path totals 48ms and keeps 2ms of headroom under the 50ms deadline.</p>
            <p>The server-side deadline is 50ms p99, with a 30ms DSP window and no-bid if exceeded.</p>
            <ContentTable
              headers={["Auction step", "Budget", "Notes"]}
              rows={[
                { "Auction step": "Ad request to SSP edge", budget: "5ms", notes: "" },
                { "Auction step": "User data lookup (Redis)", budget: "2ms", notes: "" },
                { "Auction step": "Bid request to DSPs", budget: "5ms", notes: "Parallel HTTP/2, pre-warmed" },
                { "Auction step": "DSP processing + response", budget: "30ms", notes: "Timeout: no-bid if exceeded" },
                { "Auction step": "Auction logic + winner pick", budget: "1ms", notes: "" },
                { "Auction step": "Ad markup to publisher", budget: "5ms", notes: "" },
                { "Auction step": "Synchronous total", budget: "48ms (5 + 2 + 5 + 30 + 1 + 5)", notes: "2ms headroom" },
                { "Auction step": "Win notification + Kafka log", budget: "async", notes: "Not on critical path" },
                { "Auction step": "Client ad render", budget: "~50ms additional (browser)", notes: "" },
              ]}
            />
          </section>
          <section>
            <h3>Budget Enforcement at Scale</h3>
            <p>Enforcing advertiser budgets across 10M auctions per second requires a tiered architecture with local edge slicing and asynchronous global reconciliation, which balances latency against an agreed overspend tolerance. The hot path never makes a cross-server call, the near real-time tier stops campaigns that approach their limit, and the daily tier settles any remaining drift.</p>
            <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
              <p className="text-sm text-muted">In the room: in production ad tech, advertiser budgets, pacing and most frequency caps live inside each DSP, while an exchange mostly enforces floors, timeouts and per-DSP limits. This article models one platform that owns both sides so the budget design can be discussed end to end, so ask your interviewer which side of the market they want you to build.</p>
            </div>
            <ContentTable
              headers={["Tier", "Mechanism"]}
              rows={[
                { tier: "Tier 1 (hot path, Redis)", mechanism: "Each edge server receives an allocated \"budget slice\" from the central campaign pool. Check local slice only, avoiding cross-server network coordination. When slice is exhausted, request a fresh slice from central store" },
                { tier: "Tier 2 (near real-time, Flink)", mechanism: "Aggregate all win notifications per campaign across Kafka partitions. If spend approaches limit, broadcast a \"stop bidding\" signal to edge caches. Processing latency: ~5 seconds behind real-time" },
                { tier: "Tier 3 (daily reconciliation)", mechanism: "ClickHouse aggregation reconciles edge logs against DSP billing reports" },
              ]}
            />
            <p>Overspend tolerance: ~2% to 5% (industry standard, contractually agreed).</p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>High-throughput event streaming decouples the time-critical auction response loop from offline billing, conversion attribution, and model retraining pipelines. The topic layout below builds on the partitioning and replication model in <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link>, and Flink jobs consume the same topics as described in <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing Basics</Link>.</p>
            <ContentTable
              headers={["Topic", "Partitioning and retention", "Purpose"]}
              rows={[
                { topic: "auction-logs", "Partitioning and retention": "512 partitions (partition by auction_id). Retention: 7 days (~864 TB/day at 10M auctions/sec, tiered to S3 after 24h)", purpose: "Producers: Ad Request Handler after auction completes (< 50ms path). Payload: compact summary (about 1 KB) of the DSPs queried, their bid prices or no-bids, winner and clearing price. Consumers: billing settlement, fraud detection, ML bid-shading retraining" },
                { topic: "impression-events", "Partitioning and retention": "256 partitions (partition by user_id)", purpose: "Events: ad_served, viewable_impression (MRC standard). Consumers: frequency-cap updater (Redis), attribution pipeline" },
                { topic: "win-notifications", "Partitioning and retention": "128 partitions (partition by dsp_id)", purpose: "Consumers: DSP billing adapters, budget decrement workers" },
                { topic: "clicks, conversions", "Partitioning and retention": "Not sized here", purpose: "Carry click and conversion events into the attribution pipeline" },
              ]}
            />
            <p>Auction path: <code>fan-out to DSPs (30ms DSP timeout inside the 50ms deadline) -&gt; collect bids -&gt; return creative to publisher</code>.</p>
            <p>Logging to Kafka is asynchronous fire-and-forget, so the auction response never waits on broker acknowledgment. Replication (RF=3) protects each record once the brokers accept it. Producer <code>send()</code> can still block when its buffer is full or metadata is missing, so set <code>max.block.ms</code> low (or hand records to a bounded local queue that spills to local disk under pressure) so Kafka trouble never stalls an auction.</p>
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
            <h3>OpenRTB Bid Request</h3>
            <p>The SSP edge dispatches this standardized payload in parallel to all eligible DSPs matching the inventory targeting criteria. The <code>tmax</code> field tells each DSP how long the exchange will wait, counted from the moment the exchange sends and including internet latency, so it is 35ms here, which is the 5ms send leg plus the 30ms DSP window that remains of the 50ms deadline after the other hops. The <code>at</code> field is the auction type, where 1 means first-price and 2 means second-price, and OpenRTB defaults to 2 when it is omitted, so this first-price exchange sets it explicitly. In OpenRTB the geo country is a three-letter ISO 3166-1 alpha-3 code, which is why the example uses USA.</p>
            <CodeBlock language="http" code={`POST /bid
Content-Type: application/json

{
  "id": "auction-uuid-123",
  "at": 1,
  "imp": [{
    "id": "1", "banner": {"w": 300, "h": 250}, "bidfloor": 0.50
  }],
  "site": { "domain": "example.com" },
  "user": { "id": "user-cookie-hash", "geo": {"country": "USA"} },
  "device": { "ua": "Mozilla/5.0...", "ip": "203.0.113.42" },
  "tmax": 35
}`} />
          </section>
          <section>
            <h3>Bid Response</h3>
            <p>The DSP returns its seat bid, indicating the price offered, creative markup, and win notice tracking URL, along with the request id it answers. A DSP that does not want to bid answers with HTTP 204 No Content (or an empty seatbid), which is the no-bid this article relies on.</p>
            <CodeBlock language="json" code={`{
  "id": "auction-uuid-123",
  "seatbid": [{ "bid": [{
    "id": "bid-456", "impid": "1", "price": 3.10,
    "adm": "<div>...ad creative HTML...</div>",
    "nurl": "https://dsp.example.com/win?price=\${AUCTION_PRICE}"
  }] }]
}`} />
          </section>
          <section>
            <h3>Internal Operational Endpoints</h3>
            <p>Internal services query campaign budget status, trigger manual or automated campaign pauses, and fetch real-time spend analytics.</p>
            <CodeBlock language="http" code={`GET  /api/campaigns/{id}/budget
POST /api/campaigns/{id}/pause
GET  /api/analytics/spend?campaign={id}&date={date}`} />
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
            <h3>Redis Key-Value Schema (Hot Path)</h3>
            <p>Hot-path lookups for user profile segments, frequency capping counters, and regional budget slice tracking reside entirely in an in-memory <Link prefetch={false} href="/system-design/problems/27-distributed-cache" className="content-internal-link">Redis cluster</Link>, which keeps access sub-millisecond and the user lookup inside its 2ms budget.</p>
            <CodeBlock language="redis" code={`# User profile
HSET user:{cookie_hash} segments "sports,tech" age_range "25-34"
EXPIRE user:{cookie_hash} 2592000

# Frequency cap
INCR freq:{user_id}:{campaign_id}:{date}
EXPIRE freq:{user_id}:{campaign_id}:{date} 86400
# Check: IF counter < max_freq THEN allow bid ELSE suppress

# Budget tracking
HSET budget:{campaign_id} daily_spent 4523.50 daily_limit 5000.00
# Check: IF daily_spent >= daily_limit THEN suppress bid`} />
          </section>
          <section>
            <h3>ClickHouse Analytics Schema</h3>
            <p>ClickHouse ingests auction outcomes from Kafka, supporting column-oriented analytical rollups for spend pacing, fill rate monitoring, and attribution.</p>
            <CodeBlock language="sql" code={`CREATE TABLE auction_logs (
    auction_id UUID,
    timestamp DateTime,
    publisher_id UInt64,
    ad_slot_size String,
    user_id String,
    country LowCardinality(String),
    device_type LowCardinality(String),
    num_bids UInt8,
    winning_dsp LowCardinality(String),
    winning_price Float64,
    second_price Float64,
    floor_price Float64,
    campaign_id UInt64,
    is_click UInt8,
    is_conversion UInt8
) ENGINE = MergeTree()
PARTITION BY toYYYYMMDD(timestamp)
ORDER BY (publisher_id, timestamp);`} />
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
          <ContentTable headers={["Technique", "Application"]} rows={ftRows} />
          <section>
            <h3>DSP Failure Handling</h3>
            <p>If a DSP consistently times out or returns HTTP 5xx responses, an edge <Link prefetch={false} href="/system-design/problems/85-circuit-breaker" className="content-internal-link">circuit breaker</Link> opens and stops dispatching bid requests for 60 seconds before sending test probe traffic. Probe traffic uses a reduced 20ms timeout until the DSP recovers, so a still-slow DSP cannot hold up an auction. The general pattern is covered in <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">Circuit Breaker, Retries and Bulkheads</Link>.</p>
          </section>
          <section>
            <h3>Fraud Detection Pipeline</h3>
            <p>Fraud mitigation operates across three distinct time horizons, which safeguards advertiser budgets without violating latency constraints.</p>
            <p><strong>Real-time (inside the 2ms lookup slice)</strong>: Synchronous IP blocklists, known bot user-agent signatures, and invalid traffic (IVT) heuristic scores filter fraudulent bid opportunities before fan-out. These checks are in-memory and run in the edge handler alongside the 2ms user lookup, so they must not extend the 48ms synchronous path.</p>
            <p><strong>Near real-time (Flink)</strong>: Stream processing detects click-through rate anomalies, sub-100ms click timing patterns indicating automated bots, and rapid geographic jumps.</p>
            <p><strong>Batch (daily)</strong>: Offline analytical pipelines discover distributed click farms and compute publisher traffic quality scores to adjust inventory floor prices.</p>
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
            <h3>How a DSP Bidder Operates (Within the 30ms Window)</h3>
            <p>When the DSP bidder receives an OpenRTB request from the exchange, it executes the following sequential evaluation pipeline before returning its bid. The steps total 24ms, which fits inside the 30ms DSP window and leaves about 6ms for the response to travel back.</p>
            <FlowList items={[
              { title: "Cookie match lookup (2ms).", children: "Map SSP user ID to DSP internal user profile using the table that earlier cookie-sync redirects filled." },
              { title: "Campaign matching (5ms).", children: "Evaluate which active campaigns target this user and placement." },
              { title: "Bid price prediction (10ms).", children: "Run ML inference models to calculate click probability and optimal bid." },
              { title: "Budget check (2ms).", children: "Verify campaign has sufficient remaining spend allowance." },
              { title: "Frequency check (2ms).", children: "Confirm user has not exceeded the campaign impression threshold." },
              { title: "Select creative (2ms).", children: "Pick the highest-performing creative asset for the user and slot format." },
              { title: "Return bid response (1ms).", children: "Serialize JSON payload and return over persistent connection." },
            ]} />
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on the core 50ms latency breakdown, parallel fan-out mechanics, and budget slicing.</p>
                <ul className="minute-cut-list">
                  <li>50ms hard deadline: allocate strict latency budgets across each hop (8 min)</li>
                  <li>Fan-out to 5 to 20 DSPs in parallel over pre-warmed HTTP/2 connections (9 min)</li>
                  <li>No-bid is a valid response: enforce hard timeouts rather than waiting indefinitely (8 min)</li>
                </ul>
              </li>
              <li>State the hard constraint first: 50ms server-side auction p99, where every millisecond on the critical path must be budgeted across the ad request, Redis lookup, fan-out, auction resolution, and markup generation (5ms + 2ms + 5ms + 30ms + 1ms + 5ms = 48ms).</li>
              <li>Walk through the OpenRTB flow. The SSP receives an ad request, fans out in parallel to eligible DSPs with a 30ms timeout each, collects responses, runs a first-price auction, and returns the ad markup within 50ms on the server.</li>
              <li>Detail the Redis hot path, where user segments, frequency caps, and budget checks execute in sub-millisecond latencies with zero database calls during the auction window.</li>
              <li>Explain budget slicing across edge servers, where daily budgets are divided every 30 seconds so edges avoid coordination races and never need a per-bid network call.</li>
              <li>Apply circuit breakers on consistently timing-out DSPs by skipping them, so the auction no longer waits on a bidder that will not answer in time.</li>
              <li>Contrast second-price against first-price auction mechanics and explain why bid-shading machine learning models are critical under first-price rules.</li>
              <li>Highlight the common pitfall of centralized budget checks per bid at auction time, which introduces network latency and creates a severe coordination bottleneck at millions of auctions per second.</li>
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
          <p>Ad exchanges continuously balance publisher revenue maximization against tight client latency budgets, as detailed in the following trade-offs.</p>
          <section>
            <h3>Second-Price Auction: How the Winner Is Selected</h3>
            <p>Second-price (Vickrey) auctions encourage truthful bidding, whereas modern first-price auctions demand sophisticated bid-shading algorithms from DSPs.</p>
            <p>A bid request goes to 5 DSPs. Responses: DSP A: $3.20, DSP B: $2.80, DSP C: no-bid, DSP D: $4.10, DSP E: $1.50.</p>
            <p>In the second-price auction, DSP D wins with its $4.10 bid but pays only $3.21. A single bid above the floor pays the floor, and the MIN caps the price at the winning bid. DSPs are therefore incentivized to bid their true valuation (Vickrey auction).</p>
            <FormulaList items={[
              { label: "Price paid", formula: String.raw`\min(\mathrm{winning\_bid},\ \max(\mathrm{second\_highest} + \$0.01,\ \mathrm{floor\_price}))` },
              { label: "Example", formula: String.raw`\min(\$4.10,\ \max(\$3.20 + \$0.01,\ \$1.00)) = \min(\$4.10,\ \$3.21) = \$3.21` },
            ]} />
            <p>Most exchanges moved to first-price, and Google Ad Manager completed its move in 2019. Under first-price, the winner pays their exact bid ($4.10), prompting DSPs to employ bid-shading ML models.</p>
          </section>
          <section>
            <h3>Budget Pacing: Preventing Exhaustion Before Noon</h3>
            <p>Without active pacing, high-converting morning traffic consumes the entire campaign allowance, leaving evening inventory unmonetized.</p>
            <FormulaList items={[
              { label: "Target hourly spend", formula: String.raw`\mathrm{target\_hourly\_spend} = \mathrm{daily\_budget} / 24`, note: "A flat target ignores the daily traffic curve, so production pacers weight it by forecast traffic." },
              { label: "Pacing factor", formula: String.raw`\mathrm{pacing\_factor} = \mathrm{target\_spend\_so\_far} / \mathrm{actual\_spend\_so\_far}`, note: "With no spend yet the ratio is undefined, so start at participation_rate = 1.0." },
              { label: "Participation rate", formula: String.raw`\mathrm{participation\_rate} = \begin{cases}\mathrm{pacing\_factor}, & \mathrm{pacing\_factor} < 0.8\\1.0, & \mathrm{otherwise}\end{cases}` },
            ]} />
            <ContentTable
              headers={["Pacing factor", "State", "Action"]}
              rows={[
                { "Pacing factor": "> 1.2", state: "Underspending", action: "Lift any throttle (participation is capped at 1.0, so catching up further needs wider targeting or higher bids)" },
                { "Pacing factor": "< 0.8", state: "Overspending", action: "Participate in FEWER auctions" },
                { "Pacing factor": "0.8 to 1.2", state: "On pace", action: "Bid on every eligible auction" },
              ]}
            />
            <p>The implementation uses probabilistic throttling: for each eligible auction, IF <code>random() &lt; participation_rate</code> THEN bid ELSE pass. A campaign that has spent twice its target so far has <code>pacing_factor 0.5</code>, so it bids in 50% of eligible auctions.</p>
            <p>Business impact (illustrative): on a $100M annual spend, a 5% pacing inefficiency is $5M of budget that does not buy its intended inventory.</p>
          </section>
          <section>
            <h3>Budget Race Condition: Budget Slicing Across Edge Clusters</h3>
            <p>Centralized locks cannot sustain 10M queries per second. Slicing budgets regionally eliminates cross-edge coordination during auctions.</p>
            <p>The problem is a campaign budget of $5,000/day across 10 regional edge servers. Without coordination, all 10 edges see the $5,000 allowance, risking 10x overspend.</p>
            <p>The budget slicing solution divides budget across edge servers proportionally every 30 seconds. Each edge manages its own slice locally in in-memory Redis. No network round-trip for budget checks yields sub-millisecond execution, and no inter-edge locks eliminates distributed lock contention.</p>
            <p>Overspend risk is bounded by the 30-second reconciliation window. Mitigation is conservative slicing: allocate 90% of allowance and keep a 10% central reserve.</p>
            <FormulaList items={[
              { label: "Average spend rate", formula: String.raw`\$5{,}000/\mathrm{day} \approx \$0.058/\mathrm{s}` },
              { label: "Exposure per reconciliation window", formula: String.raw`\$0.058/\mathrm{s} \times 30\mathrm{s} \approx \$1.74 = 0.035\%\ \mathrm{of\ the\ budget}`, note: "Approximately 0.35% even at a 10x burst." },
            ]} />
            <p>Expected overspend under normal pacing stays a small fraction of 1%, so measure it against the 2% to 5% tolerance.</p>
          </section>
        </div>
      ),
    },
  ],
};

