import Link from "@/components/link";
import { ContentTable, FlowList } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";

registerCurriculumGuide({
  kind: "playbooks",
  slug: "control-plane-and-fencing",
  title: "Own the Control Plane and Fence the Writer",
  summary: "Elect an owner when order matters, attach an epoch to its work, and reject stale writers at the resource. Reconcile from desired state rather than treating every watch as a complete history.",
  order: 9,
  sections: [
    {
      type: "authority",
      title: "Leadership is an ownership contract, not a health badge",
      icon: "◈",
      content: <div className="stack-md">
        <p>A leader can serialize commands, but a network pause can leave an old leader running after another takes over. The new epoch must travel with the command. A protected store or resource rejects anything from an older epoch, so the former owner cannot keep changing reality.</p>
        <p>Quorum prevents two minorities from committing competing histories when the protocol is implemented correctly. It does not make arbitrary locks safe. A distributed lock still needs owner identity, expiry, and fencing at the downstream resource.</p>
      </div>,
    },
    {
      type: "history",
      title: "Separate the committed fact from the observer's position",
      icon: "🔀",
      content: <div className="stack-md">
        <FlowList items={[
          { title: "Propose a state transition.", children: "The current owner assigns a sequence in its epoch and records the intended change durably." },
          { title: "Reach the commit boundary.", children: "A quorum or durable authority accepts the transition. Only then acknowledge the write." },
          { title: "Replicate a readable position.", children: "Followers and observers catch up independently. A successful write does not mean every replica can already serve it." },
          { title: "Watch, then verify.", children: "A watch is a hint that something changed. Read current state at a freshness barrier when the next decision depends on it." },
          { title: "Fence a takeover.", children: "The replacement increments the epoch, recovers the committed log/snapshot, and rejects older owners before serving writes." },
        ]} />
      </div>,
    },
    {
      type: "reconciliation",
      title: "Level-triggered reconciliation tolerates missed events",
      icon: "⇌",
      content: <div className="stack-md">
        <ContentTable headers={["Control-plane choice", "Why it fits", "What to bound"]} rows={[
          { choice: "Single ordered owner per entity", why: "Price-time matching, per-conversation sequencing, or a symbol book", bound: "Hot entity throughput, failover epoch, and journal replay" },
          { choice: "Consensus-backed metadata", why: "Small critical configuration, membership, and desired state", bound: "Quorum write latency, local-read freshness, metadata size, and watch fan-out" },
          { choice: "Desired-state controller", why: "Kubernetes or deployment reconciliation", bound: "Relist/resync, idempotent updates, queue backoff, and convergence time" },
          { choice: "Nonvoting observers", why: "More local reads without adding quorum members", bound: "Replication lag and whether a read needs sync/leader confirmation" },
        ]} />
        <p>Do not require every controller event to arrive exactly once. Relist and compare desired with actual state, make updates idempotent, and use resource versions to reject stale writes. This is more robust than hoping a watch stream never drops a frame.</p>
      </div>,
    },
    {
      type: "applications",
      title: "Choose ownership at the correctness boundary",
      icon: "⬡",
      content: <div className="stack-md">
        <p><Link prefetch={false} href="/system-design/problems/106-distributed-coordination-zookeeper" className="content-internal-link">ZooKeeper</Link> uses quorum-ordered metadata and sessions. <Link prefetch={false} href="/system-design/problems/107-code-hosting-platform-github" className="content-internal-link">Git hosting</Link> needs fenced per-repository ref updates and freshness-aware reads. <Link prefetch={false} href="/system-design/problems/119-kubernetes-control-plane" className="content-internal-link">Kubernetes</Link> combines strongly consistent objects with eventually converging controllers. <Link prefetch={false} href="/system-design/problems/77-stock-exchange-matching-engine" className="content-internal-link">Matching</Link> serializes per-symbol commands and journals them for recovery.</p>
      </div>,
    },
  ],
});
