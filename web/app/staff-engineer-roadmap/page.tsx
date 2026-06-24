import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";
import { RoadmapLayout } from "@/components/roadmap-layout";

export const metadata: Metadata = {
  title: "Staff Software Engineer Roadmap (2026)",
  description: "A definitive guide to reaching Staff or Principal Engineer. Master extreme scalability, advanced architecture, cross-functional system design, and large-scale distributed systems.",
};

export default function StaffEngineerRoadmapPage() {
  const steps = [
    {
      title: "Deep Distributed Systems Theory",
      description: "Staff engineers don't just build systems; they define the core infrastructure. You must understand deep concepts like vector clocks, consistent hashing variants, Raft consensus, and gossiping protocols.",
      links: [
        { label: "Master Advanced Distributed System Concepts", href: "/system-design/core-concepts" },
      ]
    },
    {
      title: "Tackle the Hardest Architecture Problems",
      description: "At the Staff level, you will be asked to design highly ambiguous systems handling petabytes of data, such as globally distributed databases or ultra-low latency trading platforms.",
      links: [
        { label: "Solve the Top 75 Architecture Problems", href: "/system-design/sheets/arch75" },
        { label: "Explore the Complete HLD Archive", href: "/system-design/sheets/archAll" },
      ]
    },
    {
      title: "Cross-Cutting Technical Concerns",
      description: "You must lead architectural decisions involving observability, security, and developer productivity at scale.",
      links: [
        { label: "Design Observability & DevOps Systems", href: "/tags/observability-devops" },
        { label: "Design Security & Trust Systems", href: "/tags/security-trust" },
      ]
    }
  ];

  return (
    <SiteShell>
      <RoadmapLayout
        title="Staff Engineer Roadmap"
        subtitle="The definitive path to Staff/Principal level. Master extreme scale, deep distributed systems theory, and overarching technical leadership."
        steps={steps}
      />
    </SiteShell>
  );
}
