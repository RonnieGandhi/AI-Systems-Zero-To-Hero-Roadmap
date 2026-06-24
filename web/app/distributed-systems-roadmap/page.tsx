import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";
import { RoadmapLayout } from "@/components/roadmap-layout";

export const metadata: Metadata = {
  title: "Distributed Systems Roadmap (2026)",
  description: "A complete learning path for mastering distributed systems. Learn about CAP theorem, consensus, replication, sharding, and real-world system architecture.",
};

export default function DistributedSystemsRoadmapPage() {
  const steps = [
    {
      title: "Distributed Systems Theory",
      description: "Distributed systems are bound by the laws of physics and mathematics. You must start by understanding the CAP theorem, PACELC, and the fallacies of distributed computing.",
      links: [
        { label: "Study the Foundational Distributed System Concepts", href: "/system-design/core-concepts" },
      ]
    },
    {
      title: "Data Replication & Consistency",
      description: "How do you keep data in sync across datacenters globally? Learn about strong vs eventual consistency, quorum consensus, and leader election protocols like Paxos and Raft.",
      links: [
        { label: "Practice Database and Storage Architecture", href: "/tags/databases" },
        { label: "Learn About Globally Distributed Caching", href: "/tags/caching" },
      ]
    },
    {
      title: "Real-World Distributed Architectures",
      description: "Apply the theory to design real-world massive-scale systems like global payment gateways, social networks, and live streaming platforms.",
      links: [
        { label: "Solve the Hardest Distributed System Problems", href: "/system-design/sheets/arch75" },
        { label: "Browse the Full Architecture Archive", href: "/system-design/sheets/archAll" },
      ]
    }
  ];

  return (
    <SiteShell>
      <RoadmapLayout
        title="Distributed Systems Roadmap"
        subtitle="The ultimate guide to building resilient, fault-tolerant, and globally scalable software systems."
        steps={steps}
      />
    </SiteShell>
  );
}
