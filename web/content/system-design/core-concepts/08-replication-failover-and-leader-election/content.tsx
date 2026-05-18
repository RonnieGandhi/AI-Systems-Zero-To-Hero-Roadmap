import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";

export const title = "Replication, Failover, and Leader Election";
export const summary = "A candidate who designs only for the happy path has an incomplete architecture. 'What happens when the database primary dies?' is a universal follow-up. desi...";

const tableData_0 = [
  {
    "mode": "**Synchronous**",
    "write_latency": "High (wait for replica ack)",
    "data_loss_risk": "Near zero",
    "use_when": "Financial systems, critical metadata, leader election logs"
  },
  {
    "mode": "**Asynchronous**",
    "write_latency": "Low (ack immediately)",
    "data_loss_risk": "Yes — uncommitted writes on primary loss",
    "use_when": "Social feeds, analytics, cached data"
  },
  {
    "mode": "**Semi-synchronous**",
    "write_latency": "Medium (wait for at least 1 replica)",
    "data_loss_risk": "Low (if at least 1 replica received it)",
    "use_when": "Balanced workloads; MySQL semi-sync replication"
  }
];

const tableData_1 = [
  {
    "topology": "**Single leader**",
    "description": "One primary, N replicas; all writes go to primary",
    "pros": "Simple conflict resolution, strong consistency on primary",
    "cons": "Write bottleneck, failover complexity"
  },
  {
    "topology": "**Multi-leader**",
    "description": "Multiple primaries accept writes; bidirectional replication",
    "pros": "Better write latency across regions, no single point of failure",
    "cons": "Conflict resolution, write conflicts require application logic"
  },
  {
    "topology": "**Leaderless**",
    "description": "Any node can accept reads/writes; quorum-based consistency",
    "pros": "Highest availability, no failover needed",
    "cons": "Quorum coordination, eventual consistency, harder to reason about"
  }
];

const tableData_2 = [
  {
    "mode": "**Manual**",
    "how": "Operator triggers promotion",
    "downtime": "Minutes",
    "when_to_use": "Small teams, infrequent failures"
  },
  {
    "mode": "**Automatic**",
    "how": "System detects + promotes",
    "downtime": "Seconds",
    "when_to_use": "Large clusters, strict SLOs"
  },
  {
    "mode": "**Graceful**",
    "how": "Planned rotation (upgrades, maintenance)",
    "downtime": "Zero (connection draining)",
    "when_to_use": "Deployments, maintenance windows"
  }
];

const tableData_3 = [
  {
    "system": "**Raft**",
    "mechanism": "Leader election with randomized timeouts + RequestVote RPC",
    "notes": "The canonical consensus-based approach"
  },
  {
    "system": "**Paxos**",
    "mechanism": "Multi-Paxos with distinguished proposer",
    "notes": "The theoretical foundation; Raft simplified this"
  },
  {
    "system": "**ZooKeeper**",
    "mechanism": "Ephemeral sequential znodes; lowest sequence number wins",
    "notes": "Used by Kafka, HBase, Hadoop for leader election"
  },
  {
    "system": "**etcd**",
    "mechanism": "Raft-based; lease mechanism",
    "notes": "Kubernetes control plane"
  },
  {
    "system": "**Redis Sentinel**",
    "mechanism": "Sentinel nodes monitor master; quorum-based failover decision",
    "notes": "Specific to Redis replication"
  }
];

const tableData_4 = [
  {
    "trap": "No replication lag discussion",
    "why_it_kills_you": "Ignoring the biggest operational challenge of async replication",
    "how_to_avoid": "Mention read-your-writes and monotonic read guarantees"
  },
  {
    "trap": "No failover plan",
    "why_it_kills_you": "\"The database is highly available\" — but how?",
    "how_to_avoid": "Describe detection + promotion + traffic redirection + split-brain prevention"
  },
  {
    "trap": "Ignoring RPO/RTO",
    "why_it_kills_you": "No quantitative reliability targets",
    "how_to_avoid": "State: \"RPO < 1 second, RTO < 30 seconds\""
  },
  {
    "trap": "Split-brain ignorance",
    "why_it_kills_you": "Two leaders → data corruption",
    "how_to_avoid": "Mention fencing tokens or STONITH"
  },
  {
    "trap": "\"Use ZooKeeper\" without details",
    "why_it_kills_you": "ZooKeeper is a tool, not a design",
    "how_to_avoid": "Explain the leader election mechanism you're implementing on top of it"
  }
];

export const content: ConceptContent = {
  slug: "08-replication-failover-and-leader-election",
  title,
  summary,
  order: 8,
  sections: [
    {
      type: "section-1",
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>A candidate who designs only for the happy path has an incomplete architecture. "What happens when the database primary dies?" is a universal follow-up. designing at scale requires analyzing: do you understand replication lag, failover safety, leader election, and the split-brain problem? These aren't edge cases — they're the defining challenges of distributed systems.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <h3>Why Replicate?</h3>
          <ol>
  <li><strong>Durability</strong>: If one node's disk fails, data survives on replicas</li>
  <li><strong>Availability</strong>: If one node goes down, reads can be served from others</li>
  <li><strong>Read scaling</strong>: Distribute read load across replicas</li>
  <li><strong>Locality</strong>: Place copies near users in different regions</li>
</ol>
          <h3>Replication Modes Comparison</h3>
          <ContentTable headers={["Mode","Write Latency","Data Loss Risk","Use When"]} rows={tableData_0} />
          <h3>The Replication Lag Problem</h3>
          <p>With asynchronous replication, replicas are always slightly behind. This creates:</p>
          <ol>
  <li><strong>Stale reads</strong>: User writes data, immediately reads from replica {"\u2192"} doesn't see their own write</li>
</ol>
          <ul>
  <li><strong>Fix</strong>: Read-your-writes — route user to primary for X seconds after their write</li>
</ul>
          <ol>
  <li><strong>Causal inconsistency</strong>: User sees comment "B" but not comment "A" that "B" replies to</li>
</ol>
          <ul>
  <li><strong>Fix</strong>: Monotonic reads — always read from same replica for a session</li>
</ul>
          <ol>
  <li><strong>Replication lag for analytics</strong>: Reports show slightly outdated numbers</li>
</ol>
          <ul>
  <li><strong>Fix</strong>: Accept staleness; or use synchronous replication for critical metrics</li>
</ul>
          <h3>Replication Topologies</h3>
          <ContentTable headers={["Topology","Description","Pros","Cons"]} rows={tableData_1} />
          <h3>Failover: What Happens When the Leader Dies</h3>
          <h3>The Failover Sequence</h3>
          <ol>
  <li><strong>Detect failure</strong>: Heartbeat times out; health checks fail; gossip protocol declares node suspect</li>
  <li><strong>Elect new leader</strong>: Consensus protocol (Raft/Paxos) or coordination service (ZooKeeper/etcd) selects</li>
  <li><strong>Promote replica</strong>: Apply pending replication logs; ensure it's caught up</li>
  <li><strong>Redirect traffic</strong>: Update load balancer, DNS, or client-side routing</li>
  <li><strong>Prevent split-brain</strong>: Old primary, if it comes back, must be fenced (fencing token, STONITH)</li>
</ol>
          <h3>Failover Modes</h3>
          <ContentTable headers={["Mode","How","Downtime","When to Use"]} rows={tableData_2} />
          <h3>The Split-Brain Problem</h3>
          <p>Split-brain occurs when the old primary is still alive but disconnected (network partition). Both the old and new primary accept writes {"\u2192"} data divergence.</p>
          <p><strong>Prevention techniques</strong>:</p>
          <ol>
  <li><strong>Fencing tokens</strong>: Every write includes a monotonically increasing token. The storage layer rejects writes with stale tokens.</li>
  <li><strong>STONITH</strong> (Shoot The Other Node In The Head): The cluster physically powers off the old primary before promoting a new one.</li>
  <li><strong>Quorum-based</strong>: A leader must have majority votes to accept writes. The old leader, isolated, has a minority.</li>
  <li><strong>Lease-based</strong>: Leader holds a time-limited lease. If lease expires, it voluntarily steps down.</li>
</ol>
          <h3>Leader Election</h3>
          <h3>Requirements</h3>
          <ol>
  <li><strong>Safety</strong>: At most ONE leader at any time (no split-brain)</li>
  <li><strong>Liveness</strong>: Eventually a leader is elected (system makes progress)</li>
  <li><strong>Fault tolerance</strong>: Election works despite node failures</li>
</ol>
          <h3>Common Implementations</h3>
          <ContentTable headers={["System","Mechanism","Notes"]} rows={tableData_3} />
          <h3>Leader Election Pitfalls</h3>
          <ol>
  <li><strong>Clock skew</strong>: If leader uses wall-clock time for leases, clock drift can cause overlapping leaders. Use monotonic logical clocks.</li>
  <li><strong>Network asymmetry</strong>: One-way network failure {"\u2192"} leader can talk to some nodes but not others {"\u2192"} partial split-brain</li>
  <li><strong>Election storms</strong>: All nodes try to become leader simultaneously {"\u2192"} use randomized backoff</li>
  <li><strong>Zombie leader</strong>: Old leader awakens after network repair {"\u2192"} must be fenced</li>
</ol>
          <h3>How to Discuss Replication in production environments</h3>
          <ol>
  <li><strong>State your replication factor</strong>: "We replicate data 3× for durability (RPO) and availability (RTO)."</li>
  <li><strong>Declare your consistency trade-off</strong>: "Write path is synchronous to 2 replicas (semi-sync); read path serves from any replica with causal consistency."</li>
  <li><strong>Describe failover behavior</strong>: "If the primary fails, the Raft-based coordinator promotes a synced-up replica within 1–3 seconds. During failover, writes are queued and replayed."</li>
  <li><strong>Mention split-brain prevention</strong>: "We use fencing tokens to prevent the old primary from accepting writes after failover."</li>
  <li><strong>Discuss client impact</strong>: "Clients experience a brief write unavailability (1–3s) during failover, but reads continue from replicas."</li>
</ol>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_4} />
        </div>
      ),
    },
    {
      type: "section-4",
      title: "3. Practical Real-World Implementations",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <ul>
  <li><strong>KV Store</strong> (Problem 10): WAL, replication, leader election, quorum reads/writes</li>
  <li><strong>Kafka</strong> (Problem 5): ISR replication, partition leader election, log replication</li>
  <li><strong>Chat</strong> (Problem 7): Message replication across regions, failover for WebSocket servers</li>
  <li><strong>Search Engine</strong> (Problem 11): Index replication, primary shard failover</li>
  <li><strong>Distributed Cache</strong> (Problem 3): Replica placement, cache node failure, data loss window</li>
  <li><strong>CDN</strong> (Problem 18): Edge PoP replication, origin failover</li>
  <li><strong>Distributed Consensus</strong> (Problem 30): This IS about replication, failover, and leader election — the deep theory</li>
  <li><strong>Payment</strong> (Problem 16): Synchronous replication for ledger durability</li>
  <li><strong>Blob Storage S3</strong> (Problem 15 Batch 2): Replication across AZs, erasure coding as alternative</li>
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
  <li>Replication: sync (no loss, slow) vs async (fast, loss window) vs semi-sync (balanced)</li>
  <li>Single leader: simple, write bottleneck, failover needed</li>
  <li>Multi-leader: regional writes, conflicts, application-level resolution</li>
  <li>Leaderless: highest availability, quorum-based, eventual consistency</li>
  <li>Failover sequence: detect {"\u2192"} elect {"\u2192"} promote {"\u2192"} redirect {"\u2192"} fence</li>
  <li>Split-brain prevention: fencing tokens, STONITH, quorum, leases</li>
  <li>RPO = how much data you lose; RTO = how long to recover</li>
  <li>Always mention: "We handle split-brain via [fencing tokens / quorum]"</li>
</ul>
        </div>
      ),
    },
  ],
};
