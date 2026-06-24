import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";
import { RoadmapLayout } from "@/components/roadmap-layout";

export const metadata: Metadata = {
  title: "The Senior Software Engineer Roadmap (2026)",
  description: "A comprehensive guide to transitioning from mid-level to senior engineer. Master complex distributed systems architecture, advanced system design, and leadership.",
};

export default function SeniorEngineerRoadmapPage() {
  const steps = [
    {
      title: "Advanced System Design Concepts",
      description: "Senior engineers don't just know how to build APIs; they know how to scale them to millions of concurrent users. You must deeply understand consensus algorithms, leader election, and advanced sharding techniques.",
      links: [
        { label: "Deep Dive into Distributed System Concepts", href: "/system-design/core-concepts" },
      ]
    },
    {
      title: "Architecting Distributed Systems",
      description: "The hallmark of a senior engineer is the ability to take ambiguous requirements and architect robust, highly available systems.",
      links: [
        { label: "Solve the Hardest Architecture Problems", href: "/system-design/sheets/arch75" },
        { label: "Master the Complete HLD Archive", href: "/system-design/sheets/archAll" },
      ]
    },
    {
      title: "Extensible Code & Clean Architecture",
      description: "Even at a senior level, code quality matters. You are expected to design systems that other engineers can safely contribute to.",
      links: [
        { label: "Review Advanced Design Patterns", href: "/machine-coding/design-patterns" },
        { label: "Practice Complex Machine Coding", href: "/machine-coding/sheets/maco60" },
      ]
    }
  ];

  return (
    <SiteShell>
      <RoadmapLayout
        title="Senior Engineer Roadmap"
        subtitle="The definitive guide to leveling up. Master the architectural patterns required to pass senior software engineering interviews."
        steps={steps}
      />
    </SiteShell>
  );
}
