import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";

export const title = "Back-of-the-Envelope Estimation";
export const summary = "evaluators do NOT need exact numbers. They need proof you can connect product scale to system constraints without pausing. A candidate who says 'let me estim...";

const tableData_0 = [
  {
    "metric": "Seconds in a day",
    "value": "86,400",
    "why_it_matters": "QPS conversion"
  },
  {
    "metric": "Seconds in a month",
    "value": "~2.6M",
    "why_it_matters": "Monthly traffic estimates"
  },
  {
    "metric": "1 KB = 10³ bytes",
    "value": "1,024",
    "why_it_matters": "Don't confuse bits and bytes"
  },
  {
    "metric": "1 MB = 10⁶ bytes",
    "value": "≈ 1 million",
    "why_it_matters": "Media sizing"
  },
  {
    "metric": "1 GB = 10⁹ bytes",
    "value": "≈ 1 billion",
    "why_it_matters": "Storage volumes"
  },
  {
    "metric": "Compression ratio (text)",
    "value": "3×–10×",
    "why_it_matters": "Gzip/brotli savings"
  },
  {
    "metric": "Replication factor (default)",
    "value": "3",
    "why_it_matters": "Hadoop/Zookeeper/Kafka convention"
  },
  {
    "metric": "Cache hit save",
    "value": "~10× latency + DB offload",
    "why_it_matters": "Justifies cache sizing"
  },
  {
    "metric": "CDN hit save",
    "value": "RTT from 200 ms → 20 ms",
    "why_it_matters": "Justifies edge expansion"
  }
];

const tableData_1 = [
  {
    "trap": "Mixing bits and bytes",
    "why_it_kills_you": "8× error instantly wrong",
    "how_to_avoid": "Always state your units, convert to bytes"
  },
  {
    "trap": "Forgetting peak multiplier",
    "why_it_kills_you": "Designing for average load guarantees failure",
    "how_to_avoid": "Always state avg AND peak"
  },
  {
    "trap": "Ignoring replication",
    "why_it_kills_you": "Storage estimate wrong by 3×",
    "how_to_avoid": "Explicitly multiply by replication factor"
  },
  {
    "trap": "Using DAU without request volume",
    "why_it_kills_you": "1 DAU ≠ 1 request",
    "how_to_avoid": "Multiply by requests-per-user-per-day"
  },
  {
    "trap": "No headroom",
    "why_it_kills_you": "Production runs at 40–70% capacity",
    "how_to_avoid": "Say \"I'm adding 40% headroom\""
  },
  {
    "trap": "Estimating without stating assumptions",
    "why_it_kills_you": "Numbers are unfalsifiable",
    "how_to_avoid": "Lead with \"Assuming DAU = X, reads/user/day = Y...\""
  }
];

export const content: ConceptContent = {
  slug: "01-back-of-the-envelope-estimation",
  title,
  summary,
  order: 1,
  sections: [
    {
      type: "section-1",
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>evaluators do NOT need exact numbers. They need proof you can connect product scale to system constraints without pausing. A candidate who says "let me estimate" and produces defensible numbers in 2 minutes signals engineering maturity. A candidate who skips estimation signals they might draw a whiteboard sketch with no grounding in reality.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <h3>Step 1 — State assumptions (15 sec)</h3>
          <p>Pick a DAU, request volume, read:write ratio, and object size. Anchor in reality:</p>
          <ul>
  <li>URL Shortener: 100M DAU, 100:1 read:write, URL ~100 bytes</li>
  <li>Chat: 500M DAU, 50 msgs/user/day, 1:1 read:write, msg ~100 bytes</li>
  <li>YouTube: 200M DAU, 5 views/user/day, video average 50 MB</li>
</ul>
          <h3>Step 2 — Compute QPS (30 sec)</h3>
          <CodeBlock language="text" code={"Avg QPS = (DAU × requests per user per day) / 86,400\nPeak QPS = Avg QPS × peak multiplier (3× to 10× depending on the system)"} />
          <ul>
  <li>URL Shortener writes: \<code>100M users × 1 write/day / 86,400\</code> ≈ 1,157 write QPS. Peak ≈ 3,500.</li>
  <li>URL Shortener reads: \<code>1,157 × 100\</code> ≈ 115K avg QPS. Peak ≈ 350K–1M.</li>
  <li>A read-heavy system at 1M peak QPS immediately justifies CDN + cache. You don't need to be told this — the numbers tell you.</li>
</ul>
          <h3>Step 3 — Estimate storage (30 sec)</h3>
          <CodeBlock language="text" code={"Daily storage = writes/day × bytes per write × replication factor\nYearly storage = daily storage × 365"} />
          <p>Always state your replication factor (typically 3× for durability).</p>
          <h3>Step 4 — Estimate bandwidth (30 sec)</h3>
          <CodeBlock language="text" code={"Egress = read QPS × response size\nIngress = write QPS × payload size"} />
          <h3>Step 5 — Apply headroom (15 sec)</h3>
          <p>Add 30–50% safety margin. Explicitly say: "I'm adding 40% headroom for unexpected spikes and operational overhead."</p>
          <h3>Numbers to Memorize (Approximate Anchors)</h3>
          <ContentTable headers={["Metric","Value","Why it matters"]} rows={tableData_0} />
          <h3>Worked Example: Twitter Timeline (30 seconds)</h3>
          <p>Assumptions: 300M DAU, each user loads feed 30×/day, average 20 tweets, each tweet 2 KB.</p>
          <CodeBlock language="text" code={"Read QPS = 300M × 30 / 86,400 ≈ 104K avg, peak ≈ 500K\nEg. bandwidth = 500K × 20 tweets × 2 KB ≈ 20 GB/s"} />
          <p><strong>What this tells you</strong>: A 20 GB/s egress cannot possibly come from a single datacenter. You need CDN at edge. You need precomputed timelines (not fanout-on-read). The estimate DRIVES the architecture decision.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_1} />
        </div>
      ),
    },
    {
      type: "section-4",
      title: "3. Practical Real-World Implementations",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Every capacity-heavy problem needs estimation. Here are the ones where the estimate directly drives the architecture choice:</p>
          <ul>
  <li><strong>URL Shortener</strong> (Problem 1): 100:1 read:write {"\u2192"} justifies massive cache layer</li>
  <li><strong>CDN</strong> (Problem 18): edge hit ratios, origin bandwidth, PoP count {"\u2192"} all driven by traffic estimates</li>
  <li><strong>YouTube</strong> (Problem 17): video ingest bandwidth {"\u2192"} justifies chunked upload + transcoding pipeline</li>
  <li><strong>Dropbox</strong> (Problem 19): delta sync bandwidth {"\u2192"} justifies chunk-based diff instead of full-file transfer</li>
  <li><strong>Blob Storage S3</strong> (Problem 15 Batch 2): object count and access frequency {"\u2192"} justifies tiering decisions</li>
  <li><strong>Uber</strong> (Problem 14): location updates/sec {"\u2192"} drives geospatial index choice and partitioning</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Takeaways & Core Concepts Summary",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <ul>
  <li><strong>86,400 seconds/day</strong> — burn this into memory</li>
  <li>Always state: DAU {"\u2192"} requests/user/day {"\u2192"} avg QPS {"\u2192"} peak QPS</li>
  <li>Always multiply storage by replication factor (3×)</li>
  <li>Always add 30–50% headroom and say you're doing it</li>
  <li>Estimate drives architecture: 1M peak read QPS {"\u2192"} you owe the evaluator a CDN + cache plan</li>
  <li>The estimate is not the answer — the <strong>architecture decision it forces</strong> is the answer</li>
</ul>
        </div>
      ),
    },
  ],
};
