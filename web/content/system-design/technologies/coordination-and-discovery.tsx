import Link from "@/components/link";
import { ContentTable } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";

registerCurriculumGuide({
  kind: "technologies",
  slug: "coordination-and-discovery",
  title: "ZooKeeper and etcd: Small Metadata, Strong Ownership",
  summary: "Use consensus-backed coordination for small critical metadata, leases, membership, and leader election. Keep reads fresh enough for the decision and fence writers at the resource they protect.",
  order: 8,
  sections: [
    {
      type: "fit",
      title: "Keep the coordination domain small and explicit",
      icon: "◈",
      content: <div className="stack-md">
        <p>ZooKeeper and etcd fit configuration, membership, locks, leader election, and desired state. They are not general-purpose blob stores or high-volume event logs. Every replica holding a large metadata tree increases memory, recovery, and watch costs.</p>
        <ContentTable headers={["Mechanism", "Useful responsibility", "Boundary"]} rows={[
          { mechanism: "Versioned write / transaction", use: "Compare-and-set configuration or atomic metadata mutation", boundary: "The expected version is checked at the authority; stale writers fail" },
          { mechanism: "Lease/session-owned ephemeral record", use: "Instance membership or ownership candidacy", boundary: "Expiry ends candidacy, but a paused old owner can still act elsewhere" },
          { mechanism: "Leader-ordered quorum write", use: "One committed history for critical metadata", boundary: "Minority cannot commit; local followers may serve stale reads" },
          { mechanism: "Watch / notification", use: "Wake a controller or predecessor lock waiter", boundary: "Reread at a freshness barrier; a notification is not a complete event history" },
        ]} />
      </div>,
    },
    {
      type: "reads",
      title: "Choose the read freshness the next decision needs",
      icon: "🔀",
      content: <div className="stack-md">
        <p>A follower or observer can answer local reads without enlarging the voting quorum. Those reads may be stale. ZooKeeper&apos;s <code>sync()</code> gives a subsequent read a freshness barrier; etcd&apos;s linearizable read has different default semantics. Do not describe every local read as seeing the latest commit.</p>
        <p>More voters do not increase write throughput; they increase replication and quorum work. Add observers for local read capacity and split independent coordination domains when metadata or write volume requires it.</p>
      </div>,
    },
    {
      type: "fencing",
      title: "A lock is not safe until the resource checks its epoch",
      icon: "⛨",
      content: <div className="stack-md">
        <p>Sequential predecessor locks reduce the herd of contenders. Session expiry deletes an ephemeral ownership record after the session timeout, not at the first transient disconnect. If the protected action matters, attach a fencing token or epoch and have that resource reject older writers.</p>
        <p>The <Link prefetch={false} href="/system-design/playbooks/control-plane-and-fencing" className="content-internal-link">control-plane playbook</Link> gives the ownership model. Apply it in <Link prefetch={false} href="/system-design/problems/106-distributed-coordination-zookeeper" className="content-internal-link">ZooKeeper</Link>, <Link prefetch={false} href="/system-design/problems/88-service-discovery" className="content-internal-link">service discovery</Link>, and <Link prefetch={false} href="/system-design/problems/119-kubernetes-control-plane" className="content-internal-link">Kubernetes</Link>.</p>
      </div>,
    },
    {
      type: "operations",
      title: "Protect the write log and watch fan-out",
      icon: "⊞",
      content: <div className="stack-md">
        <p>Dedicated low-latency disks protect commit fsync. Long GC or network pauses can trigger an election and expire a healthy-looking session, so timeout margins need measurement. Narrow watches and jittered rereads prevent a popular key from creating a notification storm.</p>
        <p>Choose etcd/Raft for greenfield configuration and Kubernetes-style metadata, or ZooKeeper/ZAB when existing clients rely on its hierarchical nodes, sessions, and predecessor-watch model. Both need a recovery runbook for quorum loss, snapshots, and log replay.</p>
      </div>,
    },
  ],
});
