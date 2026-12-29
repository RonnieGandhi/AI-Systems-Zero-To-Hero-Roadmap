import type { ConceptContent } from "@/content/content-types";
import { ContentTable, FlowList, Formula, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Gossip Protocol";
export const summary = "Disseminate membership and metadata through bounded peer exchanges, with adaptive suspicion and explicit merge rules; gossip is not consensus or data repair by itself.";

const gossipChoices = [
  {
    Mechanism: "Push update dissemination",
    "Good fit": "Spreading a new membership fact or configuration version quickly.",
    Limit: "Duplicate messages grow near convergence; versions and a dissemination budget stop endless retransmission.",
  },
  {
    Mechanism: "Periodic anti-entropy",
    "Good fit": "Repairing a missed update by comparing peer state digests.",
    Limit: "Background traffic continues after convergence; large state needs summaries and selective exchange.",
  },
  {
    Mechanism: "SWIM-style probing",
    "Good fit": "Scalable process membership with direct and indirect probes and piggybacked updates.",
    Limit: "Suspicion is local evidence, not proof that a process cannot serve requests elsewhere.",
  },
  {
    Mechanism: "Consensus-backed registry",
    "Good fit": "Authoritative configuration, leadership, locks, and fencing decisions.",
    Limit: "A majority must be available for committed writes; this is deliberately not gossip's guarantee.",
  },
];

export const content: ConceptContent = {
  slug: "28-gossip-protocol",
  title,
  summary,
  order: 28,
  sections: [
    {
      type: "section-1",
      title: "1. Spread facts without putting a master on every path",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>Gossip lets each node periodically exchange a bounded amount of state with one or a few peers. Nodes merge received facts by version, then forward them in later rounds. No central broadcaster needs to know or contact every member, and a failed peer changes the dissemination path rather than disabling the protocol.</p>
          <p>Separate three jobs. <strong>Dissemination</strong> spreads a fact, <strong>failure detection</strong> produces suspicion from missing responses, and <strong>anti-entropy</strong> repairs state after messages were missed. They often share packets but have different completion conditions. A node can know that another is suspected while still holding stale application records.</p>
          <p>Gossip is suitable for cluster membership, endpoint metadata, token ownership announcements, and eventually consistent service health. It cannot decide that exactly one leader owns a lease or make two conflicting writes linearizable. Those decisions need an authority and fencing, not merely faster dissemination.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. A useful gossip record can be merged",
      icon: "↗",
      content: (
        <div className="stack-md">
          <FlowList
            items={[
              { title: "Select peers.", children: "Choose randomly or with membership-aware weighting every round, with bounded fanout. Include seed/contact paths for a new node without treating seeds as permanent leaders." },
              { title: "Exchange bounded state.", children: "Send recent updates, digests, or a limited subset rather than the full registry. Piggyback membership changes on probe and acknowledgment messages where supported." },
              { title: "Resolve each fact deterministically.", children: "Compare per-node sequence or incarnation numbers and versions. Equal versions with different values require a real conflict rule; arbitrary last-arrival wins does not converge reliably." },
              { title: "Retain and forward for a budget.", children: "Continue dissemination long enough to survive lost packets and temporarily absent peers, then stop resending ancient updates. Anti-entropy catches long-lived divergence." },
              { title: "Expose convergence state.", children: "Track last-seen versions, suspicion age, unreachable peers, and digest mismatches. A process being alive does not imply that its membership view is current." },
            ]}
          />
          <p>“Latest timestamp wins” depends on clock assumptions and can discard a valid concurrent update. Per-member incarnation numbers handle restarts and refutation; vector versions or application CRDT rules handle concurrent values when preserving causality matters.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Convergence is probabilistic, traffic is continuous",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>In a simple push model where each informed node chooses one random peer per round, the informed population grows rapidly at first and slows as random choices increasingly hit informed nodes. One standard epidemic estimate is:</p>
          <FormulaList
            items={[
              { label: "Approximate dissemination rounds", formula: String.raw`R \approx \log_2 N + \ln N` },
              { label: "N = 1,000", formula: String.raw`R \approx 10.0 + 6.9 \approx 17` },
              { label: "N = 10,000", formula: String.raw`R \approx 13.3 + 9.2 \approx 23` },
            ]}
          />
          <p>At one round per second those examples imply seconds, not an upper-bound latency SLO. Loss, partitions, unequal peer selection, bounded queues, and update generation all change the tail. Larger fanout usually shortens dissemination while increasing duplicate traffic.</p>
          <p>If every node contacts <Formula inline>f</Formula> peers per interval, per-node work is bounded by <Formula inline>f</Formula> and payload size, but cluster-wide messages per interval are <Formula inline>O(Nf)</Formula>. The whole cluster still produces more traffic as it grows. Cap update lists and use digests so packets do not grow with the registry.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. SWIM avoids trusting one failed connection",
      icon: "⌁",
      content: (
        <div className="stack-md">
          <p>A naive heartbeat marks a node dead when one observer times out. SWIM instead probes a random member directly, then asks several peers to probe it indirectly when the direct request fails. This distinguishes some observer-to-target network failures from a broadly unreachable process.</p>
          <p>Failed probes produce a <strong>suspect</strong> announcement, not instantaneous global removal. The suspect timer leaves time for the announcement to spread and for the target to refute it with a higher incarnation number. Confirmed failure is disseminated as another versioned membership fact.</p>
          <p>SWIM and phi accrual are related techniques, not the same mechanism: SWIM defines probing, suspicion, refutation, and infection-style dissemination; phi accrual estimates lateness from heartbeat history. Consul&rsquo;s Serf uses SWIM-family membership, while Cassandra uses phi accrual for conviction alongside gossip.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Phi measures lateness, not business ownership",
      icon: "φ",
      content: (
        <div className="stack-md">
          <Formula>{String.raw`\phi(t)=-\log_{10} P(T_{\mathrm{next heartbeat}}>t)`}</Formula>
          <p>The detector learns a distribution of normal heartbeat inter-arrival times. Given elapsed time <Formula inline>t</Formula>, it estimates how unlikely such a late heartbeat is. A threshold of 8 means the estimated lateness probability is <Formula inline>{String.raw`10^{-8}`}</Formula>; it does not literally prove the process is dead or partitioned.</p>
          <p>Adaptive history helps when ordinary jitter changes, but long GC pauses, CPU starvation, asymmetric routes, and correlated congestion can still cause false suspicion. Keep suspicion separate from destructive action. Removing a route is reversible; deleting data, re-replicating a large range, or revoking ownership needs stronger evidence and explicit policy.</p>
          <p>Cassandra&rsquo;s commonly documented <code>phi_convict_threshold</code> default is 8, but a threshold copied from another system is not an availability target. Tune against measured heartbeat distributions and recovery cost.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Pick the state layer by its correctness boundary",
      icon: "▦",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Mechanism", "Good fit", "Limit"]} rows={gossipChoices} />
          <p>During a partition, both sides can keep exchanging internally consistent but incompatible views. Gossip reconciles them after communication resumes; it does not prevent split brain. A majority-backed registry can also show stale cached routes to clients, so client-side timeouts, health signals, and retries remain necessary.</p>
          <p>Do not put large data records into membership packets. Spread a small version or digest, then use a data repair path such as <Link prefetch={false} href="/system-design/core-concepts/27-merkle-tree" className="content-internal-link">Merkle-tree comparison</Link>. This keeps dissemination bounded and separates “who is here?” from “which records differ?”</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Membership in the repository is not the authority",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>The <Link prefetch={false} href="/system-design/problems/03-key-value-store" className="content-internal-link">Key-Value Store</Link> combines gossip membership with quorums, hinted handoff, and later Merkle repair. No single mechanism provides the whole consistency story. The <Link prefetch={false} href="/system-design/problems/88-service-discovery" className="content-internal-link">Service Discovery design</Link> uses gossip between agents for membership while Raft-backed servers hold the catalog and clients cache routes through registry outages.</p>
          <p>For authoritative registries and leader leases, see <Link prefetch={false} href="/system-design/technologies/coordination-and-discovery" className="content-internal-link">Coordination and Discovery</Link> and the <Link prefetch={false} href="/system-design/playbooks/control-plane-and-fencing" className="content-internal-link">control-plane and fencing playbook</Link>. The <Link prefetch={false} href="/system-design/problems/106-distributed-coordination-zookeeper" className="content-internal-link">ZooKeeper design</Link> is the consensus-backed contrast. <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">Replication, Failover, and Leader Election</Link> explains why detection alone must never grant unfenced ownership.</p>
        </div>
      ),
    },
  ],
};
