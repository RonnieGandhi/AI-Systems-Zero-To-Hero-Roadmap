import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Replication, Failover, & Leader Election";
export const summary = "A safe failover joins an acknowledgement policy, an ordered replication history, quorum-based leadership, and fencing. Replication alone neither guarantees recovery nor makes replica reads fresh.";

const acknowledgementRows = [
  {
    Policy: "Asynchronous primary → standby",
    "Before the client ACK": "Primary persists locally. a standby need not have received or applied the change",
    "Failure exposure": "Recently acknowledged changes absent from the promoted standby are lost",
    "Good fit": "Read replicas, derived data, workloads that explicitly accept an RPO",
  },
  {
    Policy: "Synchronous standby",
    "Before the client ACK": "Configured standbys confirm the required durable WAL position, according to engine settings",
    "Failure exposure": "RPO≈0 for the covered commit and failure model. an unavailable required standby can block commits",
    "Good fit": "Ledgers and control state where acknowledged loss is unacceptable",
  },
  {
    Policy: "Replicated state machine",
    "Before the client ACK": "A majority accepts the ordered log entry and it is committed under the protocol",
    "Failure exposure": "Minority cannot commit. progress requires a majority and correct leadership/log rules",
    "Good fit": "etcd, Consul, coordination metadata, per-partition replicated logs",
  },
];

const failoverRows = [
  {
    "Failure window": "Detection",
    "Wrong simplification": "One missed heartbeat means the primary is dead",
    "Engineering response": "Use timeouts beyond normal pauses and network RTT. randomize election timers. avoid simultaneous campaigns",
  },
  {
    "Failure window": "Promotion",
    "Wrong simplification": "The longest-running or lowest-lag-number replica is automatically safe",
    "Engineering response": "Compare durable log positions and eligibility, reconcile history, then publish a new term/epoch",
  },
  {
    "Failure window": "Cutover",
    "Wrong simplification": "Updating DNS completes failover",
    "Engineering response": "Refresh clients/proxies, respect TTLs and pooled connections, warm state, and reject old-owner writes",
  },
  {
    "Failure window": "Return of old primary",
    "Wrong simplification": "It resumes accepting writes after its network recovers",
    "Engineering response": "Observe the newer term, step down, discard/repair divergent uncommitted work, catch up, and rejoin as follower",
  },
];

export const content: ConceptContent = {
  slug: "08-replication-failover-and-leader-election",
  title,
  summary,
  order: 8,
  sections: [
    {
      type: "section-1",
      title: "1. Replication copies history. failover changes who owns it",
      icon: "🧬",
      content: (
        <div className="stack-md">
          <p>Do not draw a primary and two replicas without specifying what travels between them. Physical replication ships WAL or log entries and reproduces engine state. logical replication decodes selected row changes and is useful for migrations, selective subscribers, and heterogeneous consumers. Read replicas add query capacity, but they are not automatically promotable or equivalently durable.</p>
          <p>A single-leader database gives each key one write serialization point. The leader appends the mutation to its <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">WAL</Link>, replicas receive and apply that history, and the acknowledgement rule determines how much of it must survive elsewhere before the client hears success. A multi-leader or leaderless design additionally needs conflict resolution and per-key consistency rules. calling every replica a &ldquo;master&rdquo. does not supply them.</p>
          <p>Failover is a distributed-state transition, not a process restart. The system must detect loss of useful leadership, choose an eligible replacement, establish a new epoch, redirect clients, and stop the previous owner from writing. Each step can fail independently.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. The ACK line is the recovery point",
      icon: "📉",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Policy", "Before the client ACK", "Failure exposure", "Good fit"]} rows={acknowledgementRows} />
          <p>With asynchronous replication, an upper bound on current data loss exists only while replication lag itself is bounded and measured. If the last durable primary position is <code>L</code> and the best eligible standby has applied <code>A</code>, the exposed history is <code>L-A</code>, not a reassuring average lag in seconds.</p>
          <p>Synchronous replication can deliver RPO=0 for its configured failures, but read the exact engine semantics: received, flushed, and applied are different standby acknowledgements. Correlated zone loss, a replica that was removed from the synchronous set, or a later backup restore changes the failure model. Also, promoting a zero-loss standby does not guarantee zero downtime.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger</Link> keeps posting in one primary region with a synchronous standby and sends asynchronous copies elsewhere for statements and analytics. That is a deliberate split: the acknowledged posting has a tight RPO, while a derived read is allowed to lag.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Majority works because majorities intersect",
      icon: "🗳️",
      content: (
        <div className="stack-md">
          <FormulaList items={[
            { label: "Voting quorum", formula: String.raw`q=\left\lfloor\frac{N}{2}\right\rfloor+1` },
            { label: "Crash failures tolerated", formula: String.raw`f=\left\lceil\frac{N}{2}\right\rceil-1,\qquad N=2f+1` },
          ]} />
          <p>Any two majorities share at least one member. A candidate must obtain a majority vote, and a committed entry must be accepted by a majority, so a later election can learn about earlier committed history. The protocol must still prevent a stale candidate from winning: Raft&apos;s RequestVote includes term and log recency, and a voter grants at most one vote per term.</p>
          <p>Five members require three and tolerate two failures. four also require three and tolerate only one. Adding a fourth voter increases coordination without improving failure tolerance. Spread members across independent failure domains: five nodes on one power supply are one failure domain, not a resilient quorum.</p>
          <p>During a 3/2 network split, only the three-member side can elect and commit. The minority may expose stale reads if its API permits them, but it must not advance the authoritative log. The <Link prefetch={false} href="/system-design/problems/119-kubernetes-control-plane" className="content-internal-link">Kubernetes Control Plane</Link> uses a 2+2+1 etcd layout across three zones: losing either two-member zone leaves three voters.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Raft elects a leader, then repairs a prefix-compatible log",
      icon: "🪵",
      content: (
        <div className="stack-md">
          <FlowList items={[
            { title: "Time out.", children: "A follower that receives no valid leader communication for a randomized election timeout becomes a candidate, increments its term, and votes for itself." },
            { title: "Compare logs.", children: "Peers vote only if the candidate is eligible and its last log term/index is at least as up to date as theirs under Raft's comparison. A majority elects one leader for that term." },
            { title: "Establish authority.", children: "The new leader sends AppendEntries heartbeats. A leader or candidate observing a higher term reverts to follower. an isolated leader must not continue quorum-backed commits." },
            { title: "Reconcile history.", children: "AppendEntries carries prev_log_index and prev_log_term. On mismatch, the leader moves backward and replaces conflicting uncommitted follower suffixes before normal replication proceeds." },
            { title: "Serve fresh reads deliberately.", children: "A committed write does not make every follower immediately current. Linearizable reads need a protocol such as leader ReadIndex or a follower catch-up check. plain follower reads can be stale." },
          ]} />
          <p>A leader normally commits entries from its current term by counting replicas and advances earlier-term entries indirectly through that commit. This detail prevents an old-term entry that happens to sit on a majority from being mistaken for safely committed under every possible subsequent history.</p>
          <p>Paxos-family protocols provide quorum agreement without requiring Raft&apos;s exact leader/log design. ZooKeeper uses ZAB for leader-based atomic broadcast. They are not interchangeable names for &ldquo;three nodes.&rdquo. The <Link prefetch={false} href="/system-design/problems/84-distributed-consensus-raft-paxos" className="content-internal-link">Distributed Consensus</Link> design covers the state machine. ordinary database HA can often use a mature failover manager instead of implementing consensus.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. A lease without fencing is only a hint",
      icon: "⛔",
      content: (
        <div className="stack-md">
          <p>A quorum can elect one leader while an old leader is paused, isolated, or still holding client connections. Leases and heartbeats reduce accidental overlap, but a GC pause can outlast a TTL. The final write must therefore carry an epoch that the resource can check.</p>
          <CodeBlock language="text" code={`coordination store: grant owner=A, fencing_token=41
coordination store: grant owner=B, fencing_token=42  # A's lease expired

A -> storage: write(record, token=41)  # reject: highest seen token is 42
B -> storage: write(record, token=42)  # accept and retain token 42`} />
          <p>The token must be monotonically increasing and validated by the system whose state is being protected. A lock service merely handing out tokens while the storage accepts every write does not fence anything. For cache rebuild deduplication, losing an advisory lock is usually harmless. for ledger mutation or exclusive job ownership, it is not.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/29-distributed-lock-manager" className="content-internal-link">Distributed Lock Manager</Link> makes this distinction explicit. <Link prefetch={false} href="/system-design/problems/106-distributed-coordination-zookeeper" className="content-internal-link">ZooKeeper Coordination</Link> provides ordered ownership primitives. protecting an external resource still requires the consumer&apos;s fencing behavior.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Replica reads need a position, not a hope",
      icon: "🔭",
      content: (
        <div className="stack-md">
          <p>Read scaling introduces a second contract. A user writes at primary LSN 900 and immediately reads a replica at LSN 850: the mutation disappears. Cache or return the user&apos;s own result, route that session to the primary, or make the replica wait until its replay position reaches 900. Keep the position in the write response so this does not depend on timing guesses.</p>
          <p>Monitor bytes/entries behind, oldest unapplied timestamp, apply throughput, and replication-slot retention separately. A standby that is receiving WAL but cannot apply it is still stale. A disconnected standby may also force the primary to retain unbounded WAL unless retention and rebuild policy are explicit.</p>
          <p>Non-voting observers or asynchronous read replicas scale reads without enlarging the voting quorum. Adding voting members can make commits slower and does not proportionally increase write throughput, because one leader still serializes log proposals.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Measure failover as a sequence of loss windows",
      icon: "🧪",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Failure window", "Wrong simplification", "Engineering response"]} rows={failoverRows} />
          <p><strong>RTO</strong> is the sum of detection, election/promotion, routing convergence, and any required catch-up or warm-up. Aggressive timers shorten one term but create flapping elections during routine pauses. Pre-vote, jitter, conservative timeouts, and an already-warm standby reduce churn without pretending failure detection is instantaneous.</p>
          <p>Exercise the ugly cases: isolate an old leader while clients can still reach it. pause a lock holder beyond its lease. kill the coordinator after a client commit. fill a replica&apos;s disk. and reintroduce a node with divergent uncommitted history. Verify both acknowledged-data survival and the absence of writes from stale owners.</p>
          <p>Replication protects availability and recovery, not every disaster. Backups and restore drills cover logical corruption that faithfully replicated to every copy. <Link prefetch={false} href="/system-design/core-concepts/38-multi-region-and-disaster-recovery" className="content-internal-link">Multi-Region and Disaster Recovery</Link> addresses regional loss and its separate RPO/RTO.</p>
        </div>
      ),
    },
  ],
};
