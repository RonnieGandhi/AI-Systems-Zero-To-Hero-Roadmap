import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, orderFlowSequenceAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList, Formula, FormulaList } from "@/content/components";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Instruments", calculation: "Given", value: "10,000" },
  { metric: "Orders / sec (peak)", calculation: "Given peak of inbound order messages (new, cancel and amend) that the sequencer logs", value: "1M across all instruments" },
  { metric: "Orders per instrument / sec", calculation: "1M ÷ 10,000 instruments = 100 average, and hot stocks are given separately", value: "100 avg, 10K for hot stocks" },
  { metric: "Trades / sec", calculation: "Given, about 10% of the order rate", value: "100K" },
  { metric: "Cancels / sec", calculation: "Given, 500K ÷ 1M = about half of the inbound messages as a blended figure, while the working assumption is that algos alone cancel about 90% of the orders they send", value: "500K" },
  { metric: "Order book depth", calculation: "Given", value: "~1,000 price levels per side" },
  { metric: "Market data updates / sec", calculation: "Given, 5M ÷ 1M = 5 updates per sequenced event, because one event can update the L1, L2 and L3 feeds and the trade tape", value: "5M" },
  { metric: "WAL write throughput", calculation: "1M events/sec x ~200 bytes", value: "200 MB/sec" },
  { metric: "Instruments per partition", calculation: "10,000 instruments ÷ 64 partitions", value: "~156" },
  { metric: "Events / sec per partition (peak, evenly spread)", calculation: "1M events/sec ÷ 64 partitions", value: "~15.6K" },
  { metric: "Daily trade records", calculation: "Given. Over the 6.5 hour session (23,400 sec) this averages about 21K trades/sec, so the 100K/sec peak is about 4.7x the session average", value: "~500M" },
];

const latencyBudgetRows = [
  { step: "FIX parse + normalize", latency: "~1-2 μs" },
  { step: "Risk checks (shared memory)", latency: "~0.5 μs" },
  { step: "Sequencer (assign + journal append, see note)", latency: "~1-2 μs" },
  { step: "Ring buffer publish + consume", latency: "~0.1 μs" },
  { step: "Matching engine (lookup + match)", latency: "~0.5-1 μs" },
  { step: "Execution report publish", latency: "~0.5-1 μs" },
  { step: "FIX response serialize + send", latency: "~1-2 μs" },
  { step: "Total", latency: "~5-9 μs" },
];

const faultToleranceRows = [
  { concern: "Matching engine crash", solution: "Load the latest 5-minute snapshot and replay the sequencer WAL since it to rebuild the order book deterministically, which recovers in under 1 second" },
  { concern: "Sequencer failure", solution: "A hot standby with a replicated WAL takes over automatically in under 1 sec. Only orders still in flight, about 10μs worth that were never acknowledged, can be lost, and clients resend them with the same ClOrdID so the gateway dedup prevents duplicates" },
  { concern: "Network partition", solution: "Reject orders during the partition, choosing safety over availability during market hours, so the system is CP and not AP" },
  { concern: "Duplicate orders", solution: "Each event has exactly one seq_num, so a replay applies it exactly once, and ClOrdID dedup at the gateway level catches client resends" },
  { concern: "Market data loss", solution: "Clients request a snapshot and subscribe to the stream, detect gaps through seq_num, and re-sync automatically" },
  { concern: "Split-brain", solution: "Fencing token: the new sequencer's epoch_id is embedded in seq_num, so the old sequencer's messages are rejected" },
  { concern: "Clock skew", solution: "PTP (Precision Time Protocol) provides microsecond accuracy, and all servers use GPS-synchronized clocks" },
  { concern: "Data center failover", solution: "An active-passive DC pair with manual failover by ops during market hours, where the DR site replays the WAL" },
  { concern: "Algo gone rogue", solution: "A kill switch per firm, a circuit breaker per instrument (LULD), and an order rate throttle" },
];

const kafkaEventDesign = `topic: market-data-tape
partitions: 64                 # one partition per instrument group
partition_key: symbol          # preserves per-instrument trade ordering
retention: 7 years             # CAT data must be kept at least 6 years (Rule 613), 7 gives margin, confirm with compliance
replication.factor: 3
min.insync.replicas: 2
dead_letter_topic: market-data-tape-dlq

producer:
  source: matching engine write-behind   # never on the hot path, asynchronous after the WAL commit
  event: "{ trade_id, symbol, price, qty, buyer_firm, seller_firm, timestamp_ns }"

consumer_groups:
  clearing: aggregate net positions for T+1 settlement
  surveillance: wash trading from this tape, spoofing and layering from the audit-trail topic (they need order and cancel events)
  drop-copy: real-time trade copy to broker back-office systems
  analytics: ClickHouse market data warehouse

related_topics:
  trade-reports: executed fills for clearing and settlement
  audit-trail: comprehensive event records for regulatory compliance

hot_path: Sequencer + WAL (< 10μs), and Kafka is strictly async downstream
kafka_latency: p99 of 2-5ms is hundreds of times over the whole 10μs budget
tiered_storage: old segments are archived to S3 (Kafka tiered storage, KIP-405)`;

export const content: ProblemContent = {
  slug: "77-stock-exchange-matching-engine",
  quickCard: {
    kind: "hld",
    archetype: "A latency-bound order book where one single-writer thread per book, fed by a sequencer that logs to a durable journal first, gives price-time priority in microseconds.",
    decisions: [
      { choice: "Single-threaded matcher per book, books grouped in 64 partitions", why: "No lock contention, deterministic replay, and hot book data stays in L1/L2 cache. One core handles 500K+ ops/sec per instrument." },
      { choice: "Sequencer assigns `seq_num` and writes the WAL before matching", why: "Total order decides cancel vs fill races, and the log drives deterministic replay and the regulatory audit trail." },
      { choice: "Sorted price levels with a FIFO list per level and a hash map by order id", why: "It gives price-time priority and O(1) cancel, which matters because algos cancel 90% of orders." },
      { choice: "Kafka only downstream of the WAL", why: "Kafka p99 of 2-5ms is hundreds of times over the whole 10 μs budget, so clearing, surveillance and analytics consume it asynchronously." },
    ],
    numbers: [
      { label: "peak orders per second", value: "1M" },
      { label: "in-memory match path latency target", value: "< 10 μs" },
      { label: "durable ack with replicated journal", value: "~8 to 32 μs" },
      { label: "matching engine recovery time", value: "< 1 second" },
    ],
    failures: [
      { what: "Matching engine crashes mid-session", fix: "Load the 5-minute snapshot, then replay the WAL since it in `seq_num` order at 10M events/sec to resume in under 1 second." },
      { what: "Two sequencers both believe they lead", fix: "The new sequencer's `epoch_id` is embedded in `seq_num` as a fencing token, so the stale sequencer's messages are rejected." },
      { what: "A rogue algo floods one symbol", fix: "Per-firm kill switch, token-bucket order throttle, and LULD bands that move the instrument to a limit state and then a 5-minute halt." },
    ],
    followUps: [
      "A cancel and a fill arrive at the same instant. Who wins, and how do you show a regulator why?",
      "How do you stop co-located firms from gaining an edge through physical distance to the engine?",
      "What changes if you must survive losing the primary data center during market hours?",
    ],
  },
  category: "fintech-payments",
  difficulty: "hard",
  companies: ["Nasdaq", "NYSE", "Robinhood", "Coinbase", "Goldman Sachs"],
  relatedConcepts: ["07-cap-theorem-and-consistency-models", "08-replication-failover-and-leader-election", "13-redis-patterns-for-interview-systems", "31-system-design-interview-patterns"],
  seniorDepth: {
    slug: "77-stock-exchange-matching-engine",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "State that one thread owns each order book, that the book is a sorted map of price levels with a FIFO list per level, and that a sequencer writes every order to the WAL before matching. Give the target of under 10 μs from order to ack.",
      arch50:
        "Show the capacity math: 1M orders/sec peak, 100 events/sec per instrument on average and 10K/sec on hot stocks, 200 MB/sec of WAL, and 64 partitions that each see about 15.6K events/sec. Explain the lock-free ring buffer between sequencer and matcher, the pre-trade risk checks in shared memory, and why Kafka stays downstream of the WAL.",
      arch75:
        "Cover deterministic replay with 5-minute snapshots, epoch_id fencing tokens, the gap between a 5 to 20 μs NVMe flush and the 1 to 2 μs sequencer budget, multicast market data with gap recovery, LULD circuit breakers, and a regulator-grade audit trail.",
    },
    preamble: {
      prompt:
        "Design a stock exchange matching engine that accepts orders from brokers and algos, matches them by price-time priority across 10,000 instruments at 1M orders/sec, processes each order through the in-memory matching path in under 10 microseconds (a strictly durable acknowledgement that waits for the replicated journal takes roughly 8 to 32 microseconds), publishes market data, and rebuilds its exact state after a crash.",
      clarifyingQuestions: [
        {
          question: "Is matching continuous, or do we also run opening and closing call auctions?",
          why: "Continuous matching keeps a live book and matches on arrival. Auctions batch orders and compute a single uncrossing price, which adds pre-open and auction states to the book state machine.",
        },
        {
          question: "Is the latency target in microseconds or milliseconds at the 99.9th percentile?",
          why: "The 10 microsecond target covers the in-memory path (parse, risk, sequence, match, report) with a local battery-backed journal append, and the replicated journal round trip is on top of it. Microseconds force a single-threaded matcher, a lock-free ring buffer, kernel bypass networking, and a custom sequencer on fast storage. Milliseconds would allow a Kafka-based log and ordinary multi-threaded services.",
        },
        {
          question: "During a network partition, do we reject orders or keep accepting them?",
          why: "Accepting orders on both sides of a partition risks double fills and broken priority, so an exchange chooses consistency and rejects orders. That choice is what makes the sequencer a single writer protected by fencing.",
        },
        {
          question: "How many market data subscribers are there, and which depth do they need (L1, L2 or L3)?",
          why: "5M updates/sec to 10,000 clients over unicast TCP would be 50B packets/sec, so the answer decides between hardware multicast with gap recovery and per-client streams.",
        },
      ],
      inScope: [
        "Price-time priority order book and matching algorithm",
        "Sequencer with a replicated WAL and deterministic replay",
        "Lock-free ring buffer between sequencer and matcher",
        "Pre-trade risk checks, kill switch, and LULD circuit breakers",
        "Market data dissemination with gap recovery",
        "Audit trail and asynchronous feeds for clearing and surveillance",
      ],
      outOfScope: [
        "Retail brokerage app and smart order routing between venues",
        "Clearing and settlement internals beyond the T+1 handoff",
        "SEC and FINRA reporting formats",
        "Blockchain settlement",
      ],
      assumptions: [
        "10,000 instruments, 1M orders/sec peak, 100K trades/sec, 500K cancels/sec, and 5M market data updates/sec",
        "Order-to-ack under 10 μs at p99.9, with a typical budget of 5 to 9 μs per order",
        "64 partitions of about 156 instruments each, so the peak averages about 15.6K events/sec per partition",
        "WAL of 1M events/sec at about 200 bytes each, which is 200 MB/sec",
        "Market hours of 9:30 AM to 4:00 PM ET with 99.99% availability, and an active-passive data center pair",
      ],
    },
    probes: [
      {
        question: "How is price-time priority enforced, and how does an incoming order match?",
        answer:
          "Each side of the book is a sorted map of price levels, and each level is a FIFO list, so the best price fills first and the earliest arrival fills first at the same price. An incoming buy walks the ask side from the best price until it is filled, its limit is reached, or the book is exhausted, and a limit order rests whatever remains on its own side. The arrival order that counts is the sequencer's seq_num rather than a gateway timestamp, which makes priority reproducible. Amending quantity down keeps the queue position, while amending price is a cancel plus a new order that goes to the back of the new level.",
        level: "senior",
      },
      {
        question: "Which data structure would you use for the order book, a tree map or an array of price levels?",
        answer:
          "A tree map keeps memory proportional to the live price levels and costs O(log P) only when a level is inserted or removed, which is about 10 comparisons for roughly 1,000 levels per side. Its weakness is pointer chasing, which hurts L1 and L2 cache locality. A direct array indexed by price ticks gives O(1) access and contiguous memory but wastes gigabytes on sparse books, so it only suits instruments with a narrow, dense price range. Either way the best bid and best ask are cached, a hash map from order id to list node makes cancel O(1), and everything is pre-allocated so the hot path never pays for garbage collection.",
        level: "senior",
      },
      {
        question: "Why is the matcher single-threaded, and how do you resolve a cancel and a fill that arrive together?",
        answer:
          "One thread owns each book, so there are no locks, no contention, and the same input sequence always produces the same output. The two messages are ordered by seq_num, so if the fill's seq_num is lower the order matches and the cancel gets a NACK for being too late, and if the cancel's is lower the order is cancelled and the incoming trade matches the next level. A single core handles 500K+ ops/sec per instrument against a 10K/sec hot stock, which is 50x of headroom. The cost is that one instrument can never be spread across cores, so throughput scales by adding partitions.",
        level: "senior",
      },
      {
        question: "What does the sequencer do, and why does it make replay deterministic?",
        answer:
          "For every inbound message the sequencer assigns the next seq_num, appends it to the WAL, replicates the entry to a hot standby, and only then publishes it to the ring buffer for the matcher. The matcher is a pure function of that ordered stream with no wall clock reads or randomness in the match path, so replaying the log in seq_num order always rebuilds the same book and the same trades. A new sequencer embeds its epoch_id in seq_num as a fencing token, so a stale sequencer after a split-brain has its messages rejected. The trade-off is a single writer per partition, which is why the design relies on a hot standby with automatic failover in under 1 second.",
        level: "staff",
      },
      {
        question: "Where do pre-trade risk checks run, and how do they stay under a microsecond?",
        answer:
          "They run in the gateway layer before the sequencer, against a shared memory segment of atomic counters per firm. Each check is a single atomic read of about 100 ns or less, so the gateway checks (fat-finger, position limit, order rate and kill switch) fit in the roughly 0.5 μs line of the latency budget. Self-trade prevention is applied when the matcher would cross two orders from the same firm, using the cancel newest, cancel oldest or decrement and cancel modes. Every fill updates the firm's net position with an atomic add, so the next order sees the new exposure without a lock. A rejected order gets an immediate NAK and never consumes a seq_num, which keeps the WAL and the matcher free of runaway algo traffic, and the gateway still logs each rejection so the audit trail shows it.",
        level: "senior",
      },
      {
        question: "How do you fan out 5M updates/sec to 10,000 clients without slowing matching?",
        answer:
          "Unicast would mean 5M x 10,000 = 50B packets/sec, which does not scale. The market data publisher takes book deltas off the matcher output and sends each one once to a multicast group, for example one per partition, and the network switches replicate it in hardware. Clients detect gaps from sequential message numbers and recover through a snapshot plus a TCP retransmission server, which keeps recovery load away from the matcher. This path is separate from order ingress, so a slow subscriber can never block matching.",
        level: "staff",
      },
      {
        question: "The matcher crashes at 10:30 AM. How do you recover, and is under 1 second realistic?",
        answer:
          "Start a fresh matcher, load the latest 5-minute snapshot, and replay the WAL events since it in strict seq_num order at about 10M events/sec in memory, which is an aggregate over about 5 to 10 threads replaying independent books in parallel. Spread over 64 partitions, the 1M events/sec peak is about 15.6K events/sec per partition, so 5 minutes is about 4.7M events and replays in about 0.5 seconds. That excludes failure detection and snapshot load, so a warm standby matcher is the usual way to beat one second end to end. Without snapshots, replaying the full 6.5 hour day would be about 365M events per partition and take roughly 37 seconds, which is why the snapshot is mandatory for the 1 second target. After recovery the engine announces its last seq_num so any client that saw a higher one detects the gap and reconnects.",
        level: "staff",
      },
      {
        question: "The WAL must be durable before the ack, yet an NVMe flush takes 5 to 20 μs. How do you present the 10 μs target honestly?",
        answer:
          "The 10 μs figure is a target for the in-memory matching step and the local path around it, not an end to end claim. The gap is real, because the budget gives the sequencer 1 to 2 μs while a blocking NVMe flush costs 5 to 20 μs (Optane 7 to 10 μs). There are two latencies. The in-memory path with a local battery-backed RAM append is about 5 to 9 μs and is what the 10 μs target covers. The strictly durable acknowledgement also waits for the standby to confirm the replicated journal entry, which adds a network round trip of about 3 to 5 μs (an assumption inside one rack with kernel bypass), so it is about 8 to 14 μs with battery-backed RAM and about 12 to 32 μs with plain NVMe. Battery-backed RAM at 0.1 to 0.5 μs closes the gap and is ideal for latency, but it is expensive. The standby replica holds a second copy of every entry, so durability does not rest on a single device.",
        level: "staff",
      },
      {
        question: "Kafka already gives a durable ordered log. Why not use it as the sequencer?",
        answer:
          "Kafka p99 is 2 to 5 ms, which is 200x to 500x the entire 10 μs budget and 1,000x to 5,000x the sequencer's 1 to 2 μs step. Its jitter comes from TCP round trips and broker batching, ISR acknowledgements, and OS page cache flush stalls. The hot path therefore uses a custom sequencer with a local WAL, and Kafka consumes the WAL asynchronously for clearing, surveillance, drop copy and analytics.",
        level: "staff",
      },
      {
        question: "What breaks first at 10x traffic?",
        answer:
          "Not the hot symbol matcher, because 10K orders/sec on one stock becomes 100K/sec, which is still only a fifth of the 500K+ ops/sec a core handles. The first limit is the sequencer's log write, since 10M orders/sec over 64 partitions is about 156K events/sec per partition and a sequencer that blocks on a 5 to 20 μs flush can only do 50K to 200K per second. Across the cluster the WAL also grows from 200 MB/sec to 2 GB/sec. The fix is more partitions, which keeps each at about 15.6K events/sec, or a faster journal such as battery-backed RAM, and market data at 50M updates/sec is the next limit.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Single-instrument prototype",
        description:
          "One in-memory order book with a FIFO list per price level, a FIX gateway, and a synchronous match loop that appends every trade to a log file.",
        components: ["Order book", "FIX parser", "Trade log"],
        trigger: "Order flow grows from one instrument to 10,000 instruments at 1M orders/sec peak, which a single synchronous loop cannot serve, audit or replay.",
      },
      {
        phase: "Phase 2: Sequencer, WAL and partitioned matchers",
        description:
          "64 partitions, each with its own sequencer that assigns seq_num and writes the WAL, a single-threaded matcher per book fed through a lock-free ring buffer, pre-trade risk checks in shared memory, and multicast market data. Replaying the WAL gives deterministic recovery and the audit trail.",
        components: ["Sequencer", "Ring buffers", "WAL replication to a hot standby", "Pre-trade risk in shared memory", "Market data multicast"],
        trigger: "A data center failure during trading hours would halt the market, which regulators and member firms will not accept.",
      },
      {
        phase: "Phase 3: Multi-DC active-passive",
        description:
          "The primary DC matches orders while a DR site receives the replicated WAL and replays it on failover, which ops trigger manually during market hours. Fencing tokens reject the old primary, and a feed handler and an audit archive serve downstream consumers.",
        components: ["Active-passive DC pair", "Fencing tokens", "Feed handler", "Audit archive"],
        trigger: "Order flow nears 10x, where a sequencer blocking on a 5 to 20 μs NVMe flush saturates at 50K to 200K events/sec per partition, which calls for more partitions or a battery-backed RAM journal.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "In-memory path latency p99.9 (excludes the replicated journal round trip)",
          target: "< 10 μs",
          rationale: "The latency budget table sums to about 5 to 9 μs per order, which leaves roughly 1 to 5 μs of headroom under the 10 μs target. The strictly durable acknowledgement adds the standby round trip of about 3 to 5 μs, giving about 8 to 14 μs with a battery-backed RAM journal and about 12 to 32 μs with plain NVMe.",
        },
        {
          metric: "Availability during market hours",
          target: "99.99%",
          rationale: "Over the 6.5 hour session this allows about 2.3 seconds of downtime per trading day, so single failures must recover automatically, and a full data center loss with manual failover is treated as a disaster recovery event.",
        },
        {
          metric: "Sequencer failover and matcher recovery",
          target: "< 1 second",
          rationale: "A hot standby takes over the sequencer in under 1 second, and a matcher reloads its 5-minute snapshot and replays about 4.7M events at 10M events/sec in about 0.5 seconds.",
        },
        {
          metric: "Market data gap rate",
          target: "< 0.001%",
          rationale: "At 5M updates/sec this is about 50 missed updates per second across all feeds, which gap detection and retransmission must repair without touching the matcher.",
        },
        {
          metric: "Replay determinism",
          target: "100% match",
          rationale: "Regulators expect an exchange to reconstruct order and trade history on request, so replaying the WAL must reproduce the same book and the same trades every time.",
        },
      ],
      incidents: [
        {
          scenario: "Matcher crash mid-session",
          detection: "Heartbeat loss from the matcher and a stalled ring buffer consumer on the partition.",
          mitigation:
            "Reload the latest 5-minute snapshot, replay the WAL since it in seq_num order, announce the last processed seq_num so clients can detect gaps, and then resume matching.",
        },
        {
          scenario: "Split-brain sequencers",
          detection: "Two sequencers publish with conflicting epoch_id values for the same partition.",
          mitigation:
            "The fencing token makes the lower epoch's messages get rejected, and matching on the partition halts until the stale sequencer is shut down and the WAL is checked.",
        },
        {
          scenario: "Algo floods one symbol",
          detection: "A firm trips its 5K orders/sec throttle, or one instrument's order rate climbs well beyond the 10K/sec seen on hot stocks while rejects spike.",
          mitigation:
            "Engage the per-firm kill switch, let the token bucket throttle shed the excess, and rely on LULD bands to move the instrument to a limit state and then a 5-minute halt if prices break the band.",
        },
        {
          scenario: "Sequencer WAL latency spike",
          detection: "The sequencer step exceeds its 1 to 2 μs budget and order-to-ack p99.9 approaches 10 μs.",
          mitigation:
            "Fail over to the hot standby, replace the unhealthy log device, and throttle the noisiest firms until latency recovers.",
        },
        {
          scenario: "Market data gaps from a slow subscriber or lost packets",
          detection: "Gap counters on the feed rise above 0.001% of updates, or retransmission requests climb.",
          mitigation:
            "Serve the missing range from the TCP retransmission servers or a fresh snapshot, and keep this path isolated so matching is never blocked.",
        },
      ],
      costDrivers: [
        "Colocation rack space and equal-length fiber to every participant rack.",
        "Log devices for the WAL, where NVMe at a 5 to 20 μs flush is the baseline and battery-backed RAM at 0.1 to 0.5 μs is faster but expensive, at 200 MB/sec of writes.",
        "Multicast network gear that replicates 5M updates/sec in hardware.",
        "PTP and GPS clock infrastructure on every server.",
        "Kafka tiered storage on S3 to retain 7 years of audit data, which at the full 200 MB/sec sequenced stream is about 4.7 TB per 6.5 hour session, about 1.2 PB per year over roughly 252 sessions and about 8 PB over 7 years before compression, plus dedicated hardware for each of the 64 partitions.",
      ],
      multiRegion:
        "Run an active-passive pair of data centers in the same jurisdiction. The primary matches orders while the DR site receives the replicated WAL and replays it on failover, which ops trigger manually during market hours. Active-active is not viable for microsecond matching because cross-region latency is far larger than the 10 μs budget and price-time priority needs a single writer per partition. Epoch_id fencing keeps the old primary from publishing after a failover.",
    },
  },
  title: "Design a Stock Exchange Matching Engine",
  order: 77,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by confirming which order types and market data levels are in scope. Ask about price-time priority, partial fills, and whether cancel-on-disconnect is required for algo traders.</p>
          <ul>
            <li><strong>Order types</strong>: Limit orders, market orders, stop orders, stop-limit orders, IOC, FOK, GTC</li>
            <li><strong>Order matching</strong>: Match buy and sell orders by price-time priority (FIFO within same price)</li>
            <li><strong>Order book</strong>: Maintain real-time order book per instrument (bids and asks sorted by price)</li>
            <li><strong>Trade execution</strong>: Execute matched orders and generate trade records with unique trade IDs</li>
            <li><strong>Order lifecycle</strong>: New, acknowledged, partially filled, filled, cancelled, expired, rejected</li>
            <li><strong>Market data</strong>: Publish real-time L1 (BBO), L2 (depth), L3 (full order book)</li>
            <li><strong>Order modification</strong>: Amend quantity (reduce only) or price (loses time priority on price change)</li>
            <li><strong>Cancel</strong>: Cancel resting orders, with cancel-on-disconnect for algo traders</li>
            <li><strong>Opening/closing auctions</strong>: Batch matching at market open and close (call auction)</li>
            <li><strong>Pre-trade risk checks</strong>: Position limits, order rate limits, fat-finger checks</li>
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
          <p>Your interviewer will care most about microsecond latency and deterministic replay. State price-time priority and WAL durability before they ask, because phantom fills are unacceptable in regulated markets.</p>
          <ul>
            <li><strong>Ultra-Low Latency</strong>: The in-memory matching path takes &lt; 10 microseconds (p99.9). This is a target for that step and does not include the replicated journal round trip, so a strictly durable acknowledgement takes about 8 to 32 microseconds</li>
            <li><strong>Deterministic</strong>: Same input sequence always produces same output (for regulatory replay)</li>
            <li><strong>Throughput</strong>: 1M+ orders/sec across all instruments and 10K+/sec per hot instrument</li>
            <li><strong>Fairness</strong>: Strict price-time priority (FIFO at each price level)</li>
            <li><strong>Durability</strong>: Every order, cancel and amend is persisted to the WAL before it is matched or acknowledged, and every trade is reproduced exactly by replaying that log</li>
            <li><strong>Availability</strong>: 99.99% during market hours (9:30 AM to 4:00 PM ET)</li>
            <li><strong>Consistency</strong>: No phantom fills, no double fills, no lost orders</li>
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
          <p>Run this math before you pick in-memory vs persistent order books. Orders per second per instrument and market data fan-out tell you whether you need per-symbol matching shards. The per-partition rows at the bottom are derived from the 64 partitions used later, and they drive both the recovery math and the 10x analysis.</p>
          <CapacityTable rows={capacityRows} />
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
            <p className="text-sm text-muted">In the room: budget every microsecond on the critical path, because the durable journal before the order ACK is non-negotiable at 1M orders/sec, so say which latency you mean: the 10 μs in-memory path or the roughly 8 to 32 μs durable acknowledgement.</p>
          </div>

          <p>
            Walk your interviewer through the critical path latency budget first. Every microsecond from order receipt to acknowledgement must be accounted for, so I label the matching engine, WAL write, and market data publish as separate hops with explicit budgets. For core WAL durability mechanics, review <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">WAL and Data Durability</Link>, and for leader failover and replication protocols, see <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">Replication, Failover, and Leader Election</Link>. Downstream clearing and ledger integration connect directly with <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger System</Link>.
          </p>
          <AsciiDiagram diagram={architectureAscii} />

          <section>
            <h3>Critical Path Latency Budget</h3>
            <p>
              The table lists the typical cost of each hop in the sequence an order passes through. The seven lines add up to about 4.6 μs at the low end and 8.6 μs at the high end, which the table rounds to 5 to 9 μs, so the 10 μs p99.9 target keeps roughly 1.4 to 5.4 μs of headroom. The risk line is about 0.5 μs because each check is a sub-100ns atomic operation on shared memory.
            </p>
            <ContentTable headers={["Step", "Latency"]} rows={latencyBudgetRows} />
            <p>
              The sequencer line of 1 to 2 μs assumes the WAL append returns in well under a microsecond, which matches battery-backed RAM at 0.1 to 0.5 μs. A blocking NVMe flush costs 5 to 20 μs (see Storage Choice in the trade-offs), so with plain NVMe the sequencer line alone becomes 5 to 20 μs and the total about 9 to 27 μs, which meets the 10 μs target only at the best end of that range.
            </p>
            <p>
              Two more caveats apply. The step list says the sequencer replicates the entry to the standby before it publishes, but a network round trip to a standby costs at least a few microseconds even with kernel bypass inside one rack, and the 1 to 2 μs line does not include it. Awaiting the standby&apos;s acknowledgement is what keeps an acknowledged order from being lost at a failover, and it pushes the high end of the total past 10 μs even with a battery-backed RAM journal. An asynchronous standby keeps the budget only by accepting that acknowledged orders can be lost, which an exchange cannot do, so the honest reading is that 10 μs is a target for the in-memory matching path only, and a strictly durable acknowledgement is about 8 to 14 μs with a battery-backed RAM journal and a standby, or about 12 to 32 μs with plain NVMe (4 to 7 μs of other steps, the 1 to 2 μs or 5 to 20 μs journal write, and a 3 to 5 μs standby round trip). The budget also measures the path inside the exchange gateway boundary, so the NIC, switch and cable time to the client&apos;s port comes on top.
            </p>
          </section>

          <section>
            <h3>Order-to-Trade Flow</h3>
            <p>
              A broker order enters through the FIX gateway and the order router, passes the pre-trade risk checks, and reaches the sequencer, which assigns a seq_num, writes the WAL, replicates the entry, and publishes it to the ring buffer. The matching engine then matches the order and updates the book. The execution report goes straight back to the broker, while the book delta flows asynchronously to the market data publisher for multicast.
            </p>
            <AsciiDiagram diagram={orderFlowSequenceAscii} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>1. Matching Algorithm: Price-Time Priority</h3>
            <p>Price-time priority is the fundamental ordering mechanism for equitable trading execution. The order book is split into Bid and Ask sides, and within the same price level, priority is strictly determined by arrival time. A sorted map of price levels, usually a red-black tree, is the standard answer, so explain why arrival time breaks ties at the same price.</p>
            <p>In the example below, the 100 share bid at 09:30:01.001 fills before the 50 share bid at 09:30:01.005 because both rest at $150.10 and the earlier arrival wins. Every fill prints at the resting order&apos;s price, so an incoming sell for 120 shares with a limit of $150.10 or lower takes 100 shares from the first bid and 20 from the second, both at $150.10.</p>
            <h4>Order Book for AAPL</h4>
            <ContentTable
              headers={["Side", "Price", "Qty", "Time"]}
              rows={[
                { Side: "BUY (Bid)", Price: "$150.10", Qty: "100", Time: "09:30:01.001" },
                { Side: "BUY (Bid)", Price: "$150.10", Qty: "50", Time: "09:30:01.005" },
                { Side: "SELL (Ask)", Price: "$150.15", Qty: "200", Time: "09:30:01.002" },
                { Side: "SELL (Ask)", Price: "$150.20", Qty: "300", Time: "09:30:01.003" },
              ]}
            />
            <h4>Data structure</h4>
            <ul>
              <li><strong>Bids</strong>: sorted map keyed by price (descending), each value a doubly-linked list of orders in FIFO order</li>
              <li><strong>Asks</strong>: sorted map keyed by price (ascending), each value a doubly-linked list of orders in FIFO order</li>
              <li><strong>orders</strong>: <code>HashMap&lt;OrderId, pointer-to-node-in-linked-list&gt;</code></li>
            </ul>
            <p>Cancel by <code>order_id</code> is O(1) (plus O(log P) in the rare case it empties its price level), which is critical since algos cancel 90% of the orders they send.</p>
          </section>

          <section>
            <h3>2. Sequencer: Total Ordering of Events</h3>
            <p>Fairness is paramount. The order that reaches the sequencer first must be processed first, and single-threaded assignment ensures exact sequencing. Each partition has its own sequencer, and an instrument lives in exactly one partition, so the order is total for every instrument.</p>
            <p>Why total ordering? Fairness. The order that arrives first MUST be processed first. All gateways send to the sequencer (single thread, single machine per partition), which handles each incoming order as follows:</p>
            <FlowList items={[
              { title: "Assign the sequence number", children: <><code>seq_num = atomic_counter++</code></> },
              { title: "Append the event", children: <>Append <code>{"{seq_num, order_data}"}</code> to the local journal (battery-backed RAM: ~0.1-0.5 μs, NVMe flush: 5-20 μs).</> },
              { title: "Replicate", children: "Replicate WAL entry to standby server (adds a network round trip if awaited)." },
              { title: "Publish", children: "Publish to ring buffer for matching engine consumption." },
            ]} />
            <ul>
              <li><strong>Throughput</strong>: ~10M seq assignments/sec (the counter alone)</li>
              <li><strong>Latency</strong>: ~1-2 μs per assignment (counter plus a battery-backed RAM append, no standby wait)</li>
            </ul>
            <p>The two figures describe different things. The counter alone can hand out about 10M seq_nums per second, but each order also waits for its WAL write, so one sequencer sustains roughly one order per 1 to 2 μs, or about 0.5M to 1M orders/sec. A partition sees about 15.6K events/sec at the 1M/sec peak, which is only about 1.6% to 3.1% of that ceiling, so each sequencer runs with a very large margin. That ceiling assumes the 1 to 2 μs log append, and a blocking NVMe flush of 5 to 20 μs per event would lower it to 50K to 200K events/sec per partition (see Storage Choice in the trade-offs). Group commit, which flushes a batch of queued events with one NVMe write, raises that ceiling again, at the price of making the first event in each batch wait for the flush.</p>
          </section>

          <section>
            <h3>3. Why Single-Threaded Matching (Not Multi-Threaded)</h3>
            <p>Rather than complex locking or CAS operations inside the hot path, giving each order book to a single thread provides unmatched performance. The 10,000 instruments are grouped into 64 partitions of about 156 instruments, and each partition runs on dedicated hardware where every book is owned by exactly one pinned thread.</p>
            <ol>
              <li><strong>No locking overhead</strong>: Single-threaded = zero lock contention</li>
              <li><strong>Deterministic replay</strong>: The same input always produces the same output</li>
              <li><strong>CPU cache efficiency</strong>: Hot order book data fits in L1/L2 cache</li>
              <li><strong>Good enough throughput</strong>: Single core processes 500K+ ops/sec per instrument</li>
            </ol>
            <h4>Per-instrument parallelism</h4>
            <ul>
              <li>10,000 instruments across 64 partitions (about 156 instruments each)</li>
              <li>Each partition on dedicated hardware</li>
              <li><strong>Core pinning</strong>: Thread for AAPL always runs on core 4 (no context switches)</li>
            </ul>
            <p>The headroom is large. A hot stock sends about 10K orders/sec while one core handles 500K+ ops/sec per instrument, which is about 50x of margin, so the matcher is never the first thing to saturate.</p>
          </section>

          <section>
            <h3>4. Pre-Trade Risk Engine: Sub-Microsecond Checks</h3>
            <p>Shared memory allows non-blocking, sub-100ns checks across gateway threads. An order that fails any check gets an immediate NAK and never reaches the sequencer, so it consumes no seq_num.</p>
            <ul>
              <li><strong>Fat-Finger Detection</strong>: reject the order when its price is more than 2x the last traded price or its quantity is over 100K</li>
              <li><strong>Position Limit</strong>: net exposure tracker updated on every fill, validated on new orders</li>
              <li><strong>Order Rate Throttle</strong>: token bucket per firm, limited to 5K orders/sec per firm, to prevent DDoS spikes</li>
              <li><strong>Self-Trade Prevention (STP)</strong>: automatically skips or cancels matched same-firm orders, which the matcher applies at the moment two orders would cross because it needs the book</li>
              <li><strong>Kill Switch</strong>: operational switch to halt all trading for an individual firm</li>
            </ul>
          </section>

          <section>
            <h3>5. Deterministic Order Book Recovery</h3>
            <p>If the engine crashes, we reboot from the last snapshot and replay the sequenced WAL. Pure in-memory replay hits up to 10M events/second, and the under 1 second target depends on the snapshot, as the numbers in step 3 and step 5 show.</p>
            <p>Matching engine crashes at 10:30:15 AM. How to recover?</p>
            <p><strong>1. Sequencer WAL contains</strong>: every order, cancel, and amend event with <code>seq_num</code>. WAL persisted to a local journal (NVMe SSD or battery-backed RAM) + replicated to standby server.</p>
            <h4>2. Recovery process</h4>
            <FlowList items={[
              { title: "Start fresh", children: "Start fresh matching engine with empty order books." },
              { title: "Replay", children: "Replay ALL events from WAL starting from market open (9:30:00 AM)." },
              { title: "Preserve order", children: <>Each event replayed in strict <code>seq_num</code> order.</> },
              { title: "Reproduce state", children: "The same events produce the same state (deterministic guarantee)." },
              { title: "Finish reconstruction", children: "Order book fully reconstructed to exact pre-crash state." },
            ]} />
            <h4>3. Recovery time</h4>
            <p>Replay speed: 10M events/sec (pure in-memory, no I/O, no network, aggregate over the partition&apos;s cores, since one thread replays only about 1-2M events/sec).</p>
            <FormulaList items={[
              { label: "Light load: 1 hour at 1K events/sec on one partition", formula: String.raw`3.6\mathrm{M\ events} \div 10\mathrm{M/sec} = 0.36\ \mathrm{seconds} < 1\ \mathrm{second}` },
              { label: "Peak load per partition", formula: String.raw`1\mathrm{M} \div 64 \approx 15.6\mathrm{K\ events/sec}` },
              { label: "1 hour at peak load", formula: String.raw`\approx 56\mathrm{M\ events} \Rightarrow \text{full replay takes about }5.6\ \mathrm{seconds}` },
              { label: "Full 6.5 hour day (23,400 sec)", formula: String.raw`\approx 365\mathrm{M\ events} \Rightarrow \text{full replay takes about }37\ \mathrm{seconds}` },
              { label: "Last 5 minutes (300 sec)", formula: String.raw`\approx 4.7\mathrm{M\ events} \Rightarrow \text{snapshot replay takes about }0.47\ \mathrm{seconds}` },
            ]} />
            <h4>4. Gap detection</h4>
            <p>After recovery, matching engine announces its last processed <code>seq_num</code>. If any client&apos;s last seen <code>seq_num</code> is greater than the engine&apos;s, the client detects a gap and reconnects.</p>
            <h4>5. Snapshot optimization</h4>
            <p>Periodically (every 5 minutes): snapshot entire order book state to disk. On recovery: load snapshot + replay only events SINCE snapshot. This reduces replay from 6.5 hours (full day) to &lt; 5 minutes of events. This is what keeps recovery under 1 second at peak load.</p>
            <p>The 10M events/sec replay speed is an aggregate across the partition&apos;s cores. A single thread replays roughly 1 to 2M events/sec, which matches the 0.5 to 1 μs match step in the latency budget, so the 4.7M events since a snapshot would take about 2.4 to 4.7 seconds on one thread. The under 1 second target therefore needs the independent books of a partition replayed by about 5 to 10 threads in parallel. The figure also covers replay only, because failure detection, process start and snapshot load come on top, which is why many designs keep a warm standby matcher consuming the same sequenced stream so that a takeover does not wait for a replay at all.</p>
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Kafka sits strictly downstream of the sequencer WAL. The matching engine publishes to it after the WAL commit, so clearing, surveillance, drop copy and analytics consume the stream without touching the critical path.</p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
            <h3>FIX Protocol (Institutional and Algo)</h3>
            <p>The standard protocol for low-latency institutional trading. Text-tag value pairs parsed at the gateway, or optimized via Simple Binary Encoding (SBE).</p>
            <p>FIX 4.4 / 5.0 is an ASCII tag-value protocol, and Simple Binary Encoding (SBE) is the binary encoding that removes most of the text parsing cost.</p>
            <ContentTable
              headers={["Message", "Fields"]}
              rows={[
                { Message: "New Order", Fields: "MsgType=D, ClOrdID, Symbol, Side, OrdType, Price, OrderQty, TimeInForce" },
                { Message: "Cancel", Fields: "MsgType=F, OrigClOrdID" },
                { Message: "Execution Report", Fields: "MsgType=8, ExecType=0 (New), F (Fill), 4 (Cancelled), 8 (Rejected)" },
              ]}
            />
          </section>

          <section>
            <h3>REST/WebSocket (Retail)</h3>
            <p>Gateways transform JSON/HTTP requests into the internal binary format before sending to the sequencer.</p>
            <CodeBlock language="http" code={`POST /api/v1/orders
Content-Type: application/json

{ "instrument": "AAPL", "side": "buy", "type": "limit", "price": 150.10, "quantity": 100 }

HTTP/1.1 201 Created
{ "order_id": "ord-uuid", "status": "new", "seq_num": 4523781 }

DELETE /api/v1/orders/{order_id}

HTTP/1.1 200 OK
{ "status": "cancelled", "remaining_qty": 50 }

GET /api/v1/orderbook/AAPL?depth=10

HTTP/1.1 200 OK
{ "bids": [...], "asks": [...], "last_trade": {"price":150.10,"qty":100} }`} />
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
            <h3>1. In-Memory Order Book (per instrument, hot path)</h3>
            <p>Must be fully pre-allocated to avoid Garbage Collection (GC) pauses or memory allocation overhead on the hot path.</p>
            <CodeBlock language="cpp" code={`OrderBook {
  bids: TreeMap<PriceTicks, DoublyLinkedList<Order>>   // price DESC
  asks: TreeMap<PriceTicks, DoublyLinkedList<Order>>    // price ASC
  best_bid / best_ask: PriceTicks   // cached
  orders: HashMap<OrderId, NodePointer>   // O(1) cancel
  stop_buys / stop_sells: TreeMap<TriggerPrice, List<StopOrder>>
  last_trade_price: PriceTicks
  state: ENUM(pre_open, auction, continuous, halted, closed)
}

Order {
  order_id: UUID, firm_id: String, side: BUY | SELL
  price: PriceTicks (integer, e.g. 15010 = $150.10)
  remaining_qty: int, original_qty: int
  time_in_force: DAY | GTC | IOC | FOK
  seq_num: long, timestamp_ns: long
}`} />
          </section>

          <section>
            <h3>2. PostgreSQL: Durable Store (async write-behind)</h3>
            <p>PostgreSQL partitions the trades and orders tables daily to handle high-write volumes without index fragmentation.</p>
            <CodeBlock language="sql" code={`-- PostgreSQL requires the partition key (created_at) inside every primary key and unique constraint
CREATE TABLE orders (
    order_id UUID NOT NULL, instrument VARCHAR(10),
    firm_id VARCHAR(20), side TEXT CHECK (side IN ('buy','sell')),
    order_type TEXT CHECK (order_type IN ('limit','market','stop','stop_limit','ioc','fok')),
    price BIGINT, original_qty INT, filled_qty INT,
    status TEXT CHECK (status IN ('new','partial','filled','cancelled','expired','rejected')),
    seq_num BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (order_id, created_at),
    UNIQUE (seq_num, created_at)
) PARTITION BY RANGE (created_at);

CREATE TABLE trades (
    trade_id UUID NOT NULL, order_id_buy UUID NOT NULL, order_id_sell UUID NOT NULL,
    instrument VARCHAR(10), price BIGINT, quantity INT,
    seq_num BIGINT NOT NULL, created_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (trade_id, created_at),
    UNIQUE (seq_num, created_at)
) PARTITION BY RANGE (created_at);`} />
          </section>

          <section>
            <h3>3. Shared Memory: Risk Engine State</h3>
            <p>Ensures Gateway threads access current position thresholds in lock-free, sub-100ns operations.</p>
            <CodeBlock language="cpp" code={`struct FirmRiskState {
  char firm_id[20];
  std::atomic<long> position[10000];     // net shares per instrument (+buy, -sell)
  std::atomic<long> order_count_window;  // order counter in current second
  std::atomic<bool> kill_switch;         // emergency halt flag
  long max_position;                      // configured net threshold
  int max_order_rate;                     // max orders/sec limit
};
// Shared memory segment mapped across all Gateway process memory layouts.
// Updated on every fill (atomic add). Checked on new orders (atomic read).`} />
          </section>

          <section>
            <h3>4. Kafka: Async Downstream Fan-out</h3>
            <p>Used strictly for non-blocking downstream processes. Kafka is never on the critical transaction path. The full topic configuration is in the Event Bus Design above, and these are the topics and their consumers.</p>
            <CodeBlock language="yaml" code={`topics:
  market-data-tape: executed trades, for analytics and trade surveillance   # same topic as the Event Bus Design
  trade-reports: executed fills for clearing, settlement and drop copy
  audit-trail: every sequenced order, cancel and amend, for CAT reporting and order level surveillance
retention: 7 years
storage: recent segments in Kafka, archived segments in S3 (tiered storage)`} />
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
          <p>
            An exchange chooses consistency over availability, as described in <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem and Consistency Models</Link>, so every failure below ends in a takeover, a replay or a rejected order, and never in a double fill. The WAL replay that rebuilds the book is the same idea as <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing and CQRS</Link>, with the sequenced log as the source of truth.
          </p>
          <ContentTable headers={["Concern", "Solution"]} rows={faultToleranceRows} />

          <section>
            <h3>Specific recovery detail: Deterministic Replay Guarantee</h3>
            <p>Deterministic replay is non-negotiable because exchanges must be able to show how any order or trade came about. SEC Rule 613 (the Consolidated Audit Trail) requires every order event to be reported to a central repository, and it does not itself require an exchange to replay its engine, so the replayable WAL is the exchange&apos;s own way to produce and verify those reports. A regulator can ask, &quot;What was the exact order book state at 10:15:23.456789 AM?&quot;, and the answer comes from replaying the WAL to that exact seq_num.</p>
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
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>One matcher thread per symbol: no lock contention (6 min)</li>
                  <li>Price-time priority with in-memory order book (7 min)</li>
                  <li>WAL fsync before order ACK (6 min)</li>
                  <li>Market data fan-out via multicast/WebSocket (6 min)</li>
                </ul>
              </li>
              <li>Lead with the latency requirement of a single-digit microsecond in-memory matching path (with the replicated journal acknowledgement stated separately at about 8 to 32 μs), because it dictates a single-threaded, lock-free architecture.</li>
              <li>Walk through the order path: the gateway hands the order to the pre-trade risk checks, the sequencer then assigns a seq_num and appends it to the WAL, and only after that does the single-threaded matching engine match it and the ACK go back to the client.</li>
              <li>Explain price-time priority matching: best price first, then FIFO at each level, implemented as a sorted book per instrument.</li>
              <li>Cover the WAL as the source of truth: every event gets a monotonic seq_num for deterministic replay and regulatory audit (SEC CAT).</li>
              <li>Mention why Kafka is wrong for the hot path (2-5 ms p99) but right for async downstream market data and clearing feeds.</li>
              <li>Discuss pre-trade risk gates (15c3-5): max order size, fat-finger collars, and self-trade prevention before the order hits the book.</li>
              <li>Common pitfall: multi-threaded matching with locks, because cancel/fill race conditions produce ambiguous state that regulators cannot reconstruct.</li>
            </ul>
          </section>
          <section>
            <h3>1. Regulatory Compliance</h3>
            <ul>
              <li><strong>SEC Rule 613 (CAT)</strong>: Every order event (new, modify, cancel, execution) is reported to a central repository with a timestamp of at least millisecond granularity, or finer when the system records finer, with broker-dealer business clocks synchronized to within 50 milliseconds of NIST time, and the central repository retains the data for at least six years. An exchange that logs every sequenced event with its own nanosecond clock produces these reports as a by-product.</li>
              <li><strong>Reg NMS</strong>: The Order Protection Rule (Rule 611) forbids trading through a better priced protected quotation on another venue, so an order that would do so is routed to the venue showing the National Best Bid/Offer (NBBO) or repriced.</li>
              <li><strong>MiFID II (EU)</strong>: Requires clocks to stay within 100μs of UTC, with timestamps at 1μs granularity or better, for venues whose gateway-to-gateway latency is under 1 millisecond and for firms using high-frequency algorithmic trading. Other activity has looser limits.</li>
              <li><strong>Market Access Rule (15c3-5)</strong>: Brokers must have financial and regulatory pre-trade risk gates in place before orders reach the book.</li>
            </ul>
          </section>

          <section>
            <h3>2. Co-Location and Fairness</h3>
            <p>High-Frequency Trading (HFT) firms co-locate their servers inside the exchange’s physical data center (e.g., Mahwah for NYSE). The exchange provides <strong>equal-length fiber cables</strong> to all racks to neutralize the physical speed-of-light advantage. Some venues (like IEX) introduce a 350-microsecond coiled fiber &ldquo;speed bump&rdquo; to neutralize latency arbitrage.</p>
          </section>

          <section>
            <h3>3. Dark Pools</h3>
            <p>Off-exchange venues with zero pre-trade transparency. Matching operates via a midpoint priority model (matching bids and asks at the mid of the public NBBO) to prevent market impact for massive block trades.</p>
          </section>

          <section>
            <h3>4. Multi-Asset Class Support</h3>
            <p>Equities run on standard Price-Time priority. Options include expiry, strike price, put/call tags, and complex multi-leg combinations. Futures require real-time margin adjustments and daily mark-to-market. The infrastructure keeps gateways and sequencers uniform, but runs dedicated, specialized matching logic containers per asset class.</p>
          </section>

          <section>
            <h3>5. Market Making and Liquidity Programs</h3>
            <p>Designated Market Makers (DMMs) receive trading fee rebates in exchange for maintaining continuous, two-sided bid/ask quotes within spread limits. Takers pay an access fee that funds the rebates, and both are fractions of a cent per share. The Reg NMS access fee cap was $0.003 per share and the SEC has amended Rule 610 to lower it to $0.001 for stocks priced at $1 or more, with compliance dates and temporary exemptions that have moved, so check the current cap before quoting a figure.</p>
          </section>

          <section>
            <h3>6. Monitoring & Alerting</h3>
            <p>Systems continuously track latency percentiles (p50, p99, p99.9, p99.99) for order-to-ACK times, where p99.9 is the one the 10 μs in-memory path target applies to, and the durable acknowledgement is tracked as its own series. CPU core usage is pinned and kept under 30% to prevent dynamic frequency/thermal throttling, which would introduce microsecond jitter.</p>
          </section>

          <section>
            <h3>7. End-of-Day and Corporate Actions</h3>
            <p>At 4:00 PM, all resting DAY orders are systematically cancelled. Overnight corporate actions (stock splits, ex-dividend price reductions) are processed while matching engines are offline between the closing and opening auctions.</p>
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
            <h3>1. The LMAX Disruptor Pattern</h3>
            <p>Matching engines trade in-memory speed against durability, balancing WAL fsync latency against sub-microsecond matching. The LMAX Disruptor is the industry benchmark for trading architecture. Rather than multi-threaded queues with locks, LMAX utilizes a lock-free, single-threaded consumer spinning over a pre-allocated ring buffer.</p>
            <p><strong>Pre-allocated ring buffer</strong>: Circular array of size 2^N (allows fast bitwise masking).</p>
            <Formula>{String.raw`\mathrm{Slot\ index} = \mathrm{seq\_num}\ \&\ (\mathrm{buffer\_size} - 1)`}</Formula>
            <p>Bitwise masking instead of modulo.</p>
            <h4>Consumer features</h4>
            <ul>
              <li><strong>Cache-line padding</strong>: prevents false sharing between thread cores</li>
              <li><strong>Zero-allocation hot path</strong>: pre-instantiated event objects, no runtime GC</li>
              <li><strong>Busy-spin wait</strong>: never yields to the OS scheduler, avoiding context switch lag</li>
              <li>sub-1μs delivery time in Java/C++</li>
            </ul>
          </section>

          <section>
            <h3>2. Why Not Kafka for Order Sequencing?</h3>
            <p>Kafka is designed for high throughput and durability, but its 2-5ms p99 latency profile is 200x to 500x the whole &lt;10μs budget of a matching engine critical path, and 1,000x to 5,000x the 1-2 μs sequencer step. For the broker internals behind that latency, see <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link>.</p>
            <ol>
              <li>TCP round-trip and broker batching delay.</li>
              <li>ISR (in-sync replicas) acknowledgments from the other brokers when <code>acks=all</code>.</li>
              <li>OS page cache flush cycles causing latency stalls.</li>
            </ol>
            <p><strong>Strategy</strong>: Use a custom Sequencer with a local journal (NVMe or battery-backed RAM) for the hot path. Use Kafka only for async downstream.</p>
          </section>

          <section>
            <h3>3. Circuit Breakers: LULD Mechanics</h3>
            <p>A rogue algorithm or flash crash can wipe out billions. Limit Up-Limit Down (LULD) price bands protect market stability.</p>
            <p>The US LULD plan sets the bands around a reference price, which is the average price of eligible trades over the previous five minutes. A Tier 1 stock priced above $3.00 gets a 5% band, and the band is a limit on where trades may happen and quotes may rest, so the engine prevents trades outside it. The limit state starts when the national best offer touches the lower band or the national best bid touches the upper band, not after a trade prints outside the band.</p>
            <CodeBlock language="python" code={`def on_quote_update(nbbo):
    # Reference price = mean of eligible trades over the prior 5 minutes
    # Band width: e.g. 5% for Tier 1 stocks above $3.00
    upper_band = reference_price * (1 + band_width)
    lower_band = reference_price * (1 - band_width)

    if nbbo.bid == upper_band or nbbo.offer == lower_band:
        set_instrument_state(LIMIT_STATE)
        start_timer(15_seconds)  # Pause if still in the limit state after 15 seconds

def on_timer_expire():
    if still_in_limit_state:
        set_instrument_state(HALTED)
        start_timer(5_minutes)  # 5-minute trading pause`} />
          </section>

          <section>
            <h3>4. Market Order Edge Case: Sweeping the Book</h3>
            <p>A thin order book combined with an aggressive market order can lead to disastrous execution prices (e.g. paying $200/share instead of $150).</p>
            <ul>
              <li><strong>Market Order Collar</strong>: Execution halts if the filled price deviates by more than a set percentage (5% in this example, and each venue picks its own) from the NBBO midpoint.</li>
              <li><strong>Synthetic Limit Conversion</strong>: The exchange converts market orders internally to aggressive limit orders capped at the collar boundary.</li>
              <li><strong>Notional Value Cap</strong>: Restricts market orders above a notional limit ($1M in this example), requiring explicit limit parameters.</li>
            </ul>
          </section>

          <section>
            <h3>5. Order Cancel and Amend Race Conditions</h3>
            <p>In a multi-threaded system, an incoming Cancel request and a matching execution Fill trigger complex race conditions. Single-threaded serialization resolves this cleanly.</p>
            <h4>Race 1: Cancel arrives while Fill is executing</h4>
            <ul>
              <li>Because sequencer enforces <code>seq_num</code> total ordering, whichever event receives the <code>seq_num</code> first wins.</li>
              <li>If Fill <code>seq_num</code> &lt; Cancel <code>seq_num</code>: order is matched, and Cancel gets a NACK (too late to cancel).</li>
              <li>If Cancel <code>seq_num</code> &lt; Fill <code>seq_num</code>: order is canceled, and incoming trade matches against the next level.</li>
            </ul>
            <h4>Amend Price</h4>
            <ul>
              <li>Amending price always results in: Cancel old order + insert new order at new price.</li>
              <li>This loses time priority.</li>
              <li>Amending quantity down maintains the existing queue priority.</li>
            </ul>
          </section>

          <section>
            <h3>6. Self-Trade Prevention (STP) Modes</h3>
            <p>Algorithmic firms have hundreds of bots crossing bids/asks. Matching same-firm orders represents illegal wash trading.</p>
            <ul>
              <li><strong>Cancel Newest (CN)</strong>: The incoming order is instantly cancelled.</li>
              <li><strong>Cancel Oldest (CO)</strong>: The resting order in the book is cancelled.</li>
              <li><strong>Decrement and Cancel (DC)</strong>: Reduces both order quantities by the overlapping size, preserving priority on the remainder.</li>
            </ul>
          </section>

          <section>
            <h3>7. Market Data Distribution: Multicast UDP vs TCP</h3>
            <p>Distributing 5M updates/second to 10K clients requires optimized network routing.</p>
            <h4>TCP Unicast</h4>
            <Formula>{String.raw`5\mathrm{M\ updates} \times 10{,}000\ \mathrm{clients} = 50\mathrm{B\ packets/sec}`}</Formula>
            <p>Overwhelming, doesn&apos;t scale.</p>
            <h4>Multicast UDP</h4>
            <ul>
              <li>Exchange publishes 1 packet to a multicast group (e.g. 224.1.1.1 per partition).</li>
              <li>Network switches replicate the packet at the hardware layer.</li>
              <li>Clients detect gaps using sequential ITCH/SBE message numbers.</li>
              <li>Missed packets are recovered out-of-band via TCP retransmission servers.</li>
            </ul>
          </section>

          <section>
            <h3>8. Why Java/C++ (Not Go/Rust/Python) for the Engine</h3>
            <ul>
              <li><strong>Python</strong>: The GIL, dynamic memory allocation and interpreter overhead make it orders of magnitude too slow for a single-digit microsecond path.</li>
              <li><strong>Go</strong>: The garbage collector is always on, and even though its pauses are usually well under a millisecond they still add tail-latency jitter that a 10 μs p99.9 target cannot absorb.</li>
              <li><strong>Rust</strong>: Offers microsecond speed and memory safety, but suffers from a smaller pool of battle-tested financial libraries and HFT engineering talent.</li>
              <li><strong>C++</strong>: The absolute standard. Provides kernel bypass (DPDK, Solarflare OpenOnload), manual struct cache alignment, and placement-new memory pools.</li>
              <li><strong>Java</strong>: Utilized in custom environments (LMAX) with off-heap buffers and zero-allocation codebases that avoid GC pauses in the hot path, and sometimes a low-pause JVM such as Azul Zing.</li>
            </ul>
          </section>

          <section>
            <h3>9. Clearing and Settlement: T+1</h3>
            <p>Clearing aggregates all executed trades from Kafka asynchronously, calculating net settlement positions at the end of the day. Because clearing occurs overnight, it resides entirely outside the microsecond critical path.</p>
          </section>

          <section>
            <h3>10. Order Book Data Structure: TreeMap vs Array</h3>
            <ul>
              <li><strong>TreeMap (Red-Black Tree)</strong>: Offers O(log P) inserts for new price levels. Poor L1/L2 cache locality due to pointer chasing. Best for general instruments.</li>
              <li><strong>Direct Array</strong>: Direct index mapping (<code>Array[price_in_cents]</code>). Provides absolute O(1) performance and contiguous cache alignment, but wastes gigabytes of memory on sparse order books.</li>
            </ul>
          </section>

          <section>
            <h3>11. Storage Choice: NVMe WAL vs Battery-Backed RAM</h3>
            <p>The WAL device decides whether the sequencer fits its 1 to 2 μs budget. A blocking fsync on plain NVMe costs 5 to 20 μs, which alone is half of the 10 μs target at best and twice it at worst, so the 1 to 2 μs sequencer line in the latency budget is reachable only with a faster journal such as battery-backed RAM, or by taking the best case of the NVMe range. The standby replica keeps a second copy of every entry in either case.</p>
            <ContentTable
              headers={["Storage", "fsync latency", "Assessment"]}
              rows={[
                { Storage: "SATA SSD", "fsync latency": "50-200 μs", Assessment: "Unusable." },
                { Storage: "NVMe SSD", "fsync latency": "5-20 μs", Assessment: "Intel Optane: 7-10 μs, but Intel has wound down that product line. It remains a good baseline." },
                { Storage: "Battery-Backed RAM (BBRAM)", "fsync latency": "0.1-0.5 μs", Assessment: "Ideal, ultra-low latency, expensive." },
              ]}
            />
            <p>These are typical orders of magnitude and not guarantees. Real flush latency depends on the drive, its power-loss protection, the filesystem and queue depth, so measure the actual device before relying on a figure.</p>
          </section>
        </div>
      ),
    },
  ],
};
