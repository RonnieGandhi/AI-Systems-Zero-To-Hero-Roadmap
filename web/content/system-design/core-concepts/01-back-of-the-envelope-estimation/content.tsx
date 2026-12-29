import type { ConceptContent } from "@/content/content-types";
import { ContentTable, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Back-of-the-Envelope Estimation";
export const summary = "Turn product behavior into peak request rates, concurrency, working-set size, and network flow. Keep only the calculations that change an architectural decision.";

const quantityRows = [
  {
    Quantity: "Request rate",
    Derivation: "Daily operations / 86,400, then apply an explicit peak factor",
    Decision: "CPU, connection pools, queue ingress, and database operation rates",
  },
  {
    Quantity: "Concurrent work",
    Derivation: "Arrival rate x mean time in the system (Little's law)",
    Decision: "Sockets, worker slots, memory, and timeout behavior",
  },
  {
    Quantity: "Working set",
    Derivation: "Distinct hot objects x bytes per cached object",
    Decision: "Cache RAM and whether a cache can improve the hit rate",
  },
  {
    Quantity: "Network flow",
    Derivation: "Requests per second x response bytes x 8",
    Decision: "NIC and egress budget; CDN, batching, or compression",
  },
  {
    Quantity: "Stored bytes",
    Derivation: "Records x record bytes x retention x replication",
    Decision: "Disk, backup, and recovery capacity",
  },
];

const anchorRows = [
  { Anchor: "1 million operations/day", Value: "about 11.6 average operations/s", Caution: "Average is not peak" },
  { Anchor: "1 GB/s", Value: "8 Gbps, before protocol overhead", Caution: "Networks use bits; payloads use bytes" },
  { Anchor: "Same-datacenter network hop", Value: "often sub-millisecond to a few ms", Caution: "Measure the actual path, including TLS and queues" },
  { Anchor: "Cross-region round trip", Value: "often tens to more than 100 ms", Caution: "A synchronous chain pays this repeatedly" },
  { Anchor: "Application throughput per instance", Value: "no universal QPS constant", Caution: "Benchmark with the real payload and dependency mix" },
];

export const content: ConceptContent = {
  slug: "01-back-of-the-envelope-estimation",
  title,
  summary,
  order: 1,
  sections: [
    {
      type: "section-1",
      title: "1. Calculate constraints, not a node count",
      icon: "🧮",
      content: (
        <div className="stack-md">
          <p>An estimate earns its place by eliminating a design or exposing its first bottleneck. &quot;One million users&quot; is not a load model: a million registered accounts, a million daily viewers, and a million simultaneous connections demand different systems.</p>
          <p>Start with user actions. Write the read and write rates separately, attach bytes to each path, and name the peak assumption. Then convert the result into a constraint such as <strong>19K redirects/s</strong>, <strong>1,000 requests in flight</strong>, or <strong>5 Tbps of media egress</strong>. Only after that should Redis, more instances, or shards appear.</p>
          <ContentTable headers={["Quantity", "Derivation", "Decision"]} rows={quantityRows} />
          <p>Round enough to keep the arithmetic moving, but do not erase an order of magnitude. Record assumptions that need validation: peak-to-average ratio, payload distribution, cache hit rate, and retention. A precise result built on an invented hit rate is worse than a defensible range.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Daily volume and simultaneous work are different clocks",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <p>Daily volume answers how often work arrives. Concurrency answers how much unfinished work the system must hold. Little&apos;s law connects them for a stable system:</p>
          <FormulaList
            items={[
              { label: "Average request rate", formula: String.raw`\lambda_{avg}=\frac{\text{operations per day}}{86{,}400}` },
              { label: "Peak request rate", formula: String.raw`\lambda_{peak}=\lambda_{avg}\times\text{measured or assumed peak factor}` },
              { label: "Mean in-flight work", formula: String.raw`L=\lambda\times W` },
            ]}
          />
          <p>If 20K requests/s each spend an average of 50 ms in the application, the application holds about <strong>20,000 x 0.05 = 1,000 requests</strong>. That informs worker and connection budgets. It does not say 1,000 servers are required.</p>
          <p>Use the same distinction for streaming: registered viewers do not determine bandwidth; concurrent viewers and bitrate do. For a queue, also compute drain time. Arriving at 10K jobs/s while workers complete 8K jobs/s adds 7.2M jobs/hour regardless of how large the queue is.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. URL Shortener: the read ratio changes the design",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>Use the stated assumptions in <Link prefetch={false} href="/system-design/problems/01-url-shortener" className="content-internal-link">URL Shortener</Link>: 100M new mappings/month, a 100:1 read-to-write ratio, and 500 bytes stored per mapping. Approximate a month as 30 days.</p>
          <FormulaList
            items={[
              { label: "Average writes", formula: String.raw`\frac{100\mathrm{M}}{30\times86{,}400}\approx38\ \mathrm{writes/s}` },
              { label: "Average redirects", formula: String.raw`38\times100\approx3{,}800\ \mathrm{reads/s}` },
              { label: "Illustrative 5x peak", formula: String.raw`3{,}800\times5=19{,}000\ \mathrm{reads/s}` },
              { label: "Raw annual growth", formula: String.raw`100\mathrm{M}\times12\times500\ \mathrm{B}=600\ \mathrm{GB}` },
            ]}
          />
          <p>The decision is now clear: optimize a read-heavy lookup, not a massive write pipeline. Five years produces about 3 TB of raw mapping data before indexes, replication, backups, and overhead. Those additions belong in the storage budget; silently multiplying only the final disk number by three does not, because cache replicas and database replicas serve different purposes.</p>
          <p>The arithmetic also warns against premature decomposition. Thirty-eight average writes/s does not justify a write cluster. Peak redirect traffic and its hot-key distribution are the interesting problems.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Cache the distinct hot set, not the entire dataset",
      icon: "🔥",
      content: (
        <div className="stack-md">
          <p>Total storage tells you little about cache RAM. Estimate unique objects requested during the cache&apos;s effective lifetime, then apply a realistic hit-sharing assumption. Repeated reads of one short link need one cached entry, not one entry per read.</p>
          <FormulaList
            items={[
              {
                label: "Cache footprint",
                formula: String.raw`M_{cache}=\text{distinct hot keys}\times(\text{value}+\text{key}+\text{metadata})`,
                note: "Include allocator and object overhead in a production measurement; value size alone understates RAM.",
              },
            ]}
          />
          <p>Suppose 10M distinct mappings from a month are hot. At 500 payload bytes each, their values occupy 5 GB. That is a lower bound, not a promise that 5 GB of Redis is enough. Keys, expiration metadata, allocator fragmentation, replication, and headroom all consume additional memory.</p>
          <p>A small cache can still be effective when popularity is skewed, but the often-quoted 80/20 split is a hypothesis to measure, not a law. Model miss traffic too: <code>origin QPS = request QPS x (1 - hit rate)</code>. A falling hit rate can overload the database before cache CPU looks saturated. The eviction and admission choices are covered in <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Follow bytes on each network path",
      icon: "🌐",
      content: (
        <div className="stack-md">
          <p>Do not attach one &quot;bandwidth&quot; number to the whole diagram. Ingress, service-to-service traffic, cache replication, client egress, and origin misses are separate flows.</p>
          <p>In the <Link prefetch={false} href="/system-design/problems/15-video-streaming-platform" className="content-internal-link">Video Streaming Platform</Link>, an illustrative 1M concurrent viewers at 5 Mbps produce:</p>
          <FormulaList
            items={[
              { label: "Edge egress", formula: String.raw`1\mathrm{M}\times5\ \mathrm{Mbps}=5\ \mathrm{Tbps}=625\ \mathrm{GB/s}` },
              { label: "Origin-bound flow at 5% misses", formula: String.raw`5\ \mathrm{Tbps}\times0.05=250\ \mathrm{Gbps}=31.25\ \mathrm{GB/s}` },
            ]}
          />
          <p>The origin calculation is logical miss traffic before request coalescing or shielding; it is not a measured bill. The edge number argues for distributed delivery, while the miss number sizes the origin path. A 5% hit-rate error matters enormously here.</p>
          <p>Also multiply large responses by fan-out where appropriate. Sending a 2 KB update to 100K sockets creates 200 MB of application egress per event before framing and TLS overhead. Batching ten updates into one response reduces per-request work, not the payload bytes.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Let the arithmetic cross a decision boundary",
      icon: "🧭",
      content: (
        <div className="stack-md">
          <p>Convert each estimate into a falsifiable statement. &quot;Add a cache because traffic is large&quot; is not one. &quot;At 19K peak lookups/s with a repeated hot set, use a cache and cap miss admission so a cold start cannot send the full rate to storage&quot; is.</p>
          <ul className="list-disc pl-5 space-y-2">
            <li><strong>One dependency exceeds its measured budget:</strong> improve its query, batch work, or add capacity. Do not assume a fixed &quot;1,000 QPS per server&quot; rule.</li>
            <li><strong>Reads repeat a bounded working set:</strong> evaluate a cache. Unique scans gain little and can evict useful entries.</li>
            <li><strong>Bytes dominate near users:</strong> evaluate a <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">CDN</Link>. A CDN does not reduce origin bytes for uncacheable, unique responses.</li>
            <li><strong>Arrivals burst but processing can lag:</strong> use a bounded queue. Check that mean service capacity exceeds mean arrivals or the backlog grows forever.</li>
            <li><strong>One primary exceeds write, storage, or recovery limits:</strong> evaluate <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">partitioning</Link>. Include cross-shard transactions and hot keys in the cost.</li>
          </ul>
          <p>Size at a target utilization, not at 100%: <code>instances = peak demand / (benchmarked instance capacity x target utilization)</code>. Then check failure headroom: losing one zone or a share of the fleet must not push survivors past their limit.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Keep the failure case inside the units",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p>Most bad estimates are dimensional errors or hidden synchrony, not weak mental arithmetic.</p>
          <ContentTable headers={["Anchor", "Value", "Caution"]} rows={anchorRows} />
          <ul className="list-disc pl-5 space-y-2">
            <li><strong>Tail latency changes concurrency:</strong> Little&apos;s law uses mean residence time, but a dependency stall can make that mean grow sharply. Recalculate with degraded latency and bounded queues.</li>
            <li><strong>Replicas multiply work:</strong> a primary and two replicas mean three copies of write I/O. They do not triple write capacity.</li>
            <li><strong>Retries create new load:</strong> a failed request retried twice can generate three attempts. Budget retry amplification and use deadlines, jitter, and idempotency.</li>
            <li><strong>Averages hide skew:</strong> evenly spread QPS can still concentrate on one celebrity key, time bucket, or region. Estimate the hot partition separately.</li>
            <li><strong>Compression is not free:</strong> it reduces bytes but consumes CPU and may delay flushing a stream. State which resource you are trading.</li>
          </ul>
          <p>Stop when another decimal place would not change the architecture. The useful output is a short list of constraints, sensitive assumptions, and the first resource expected to saturate.</p>
        </div>
      ),
    },
  ],
};
