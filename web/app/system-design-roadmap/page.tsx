import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";
import { RoadmapLayout } from "@/components/roadmap-layout";

export const metadata: Metadata = {
  title: "The Complete System Design Roadmap (2026)",
  description: "A comprehensive step-by-step roadmap to mastering system design interviews. Learn core concepts, master low-level machine coding, and practice high-level design problems.",
};

export default function SystemDesignRoadmapPage() {
  const steps = [
    {
      title: "Master the Core Concepts",
      description: "Before designing large-scale systems, you must understand the foundational building blocks. This includes load balancing, caching, databases, and network protocols.",
      links: [
        { label: "Study the 33 Core System Design Concepts", href: "/system-design/core-concepts" },
      ]
    },
    {
      title: "Low-Level Design (Machine Coding)",
      description: "Many top tech companies require a machine coding or object-oriented design round. Learn to use design patterns to write clean, extensible code.",
      links: [
        { label: "Learn the 23 Gang of Four Design Patterns", href: "/machine-coding/design-patterns" },
        { label: "Practice Machine Coding Problems (Top 30)", href: "/machine-coding/sheets/maco30" },
      ]
    },
    {
      title: "High-Level System Design",
      description: "Put the building blocks together to design scalable, distributed systems like Uber, Twitter, and Netflix.",
      links: [
        { label: "Tackle the Top 25 Architecture Problems", href: "/system-design/sheets/arch25" },
        { label: "Explore the Full System Design Archive", href: "/system-design/sheets/archAll" },
      ]
    }
  ];

  return (
    <SiteShell>
      <RoadmapLayout
        title="System Design Roadmap"
        subtitle="The definitive step-by-step guide to clearing the system design interview at top tech companies."
        steps={steps}
      />
    </SiteShell>
  );
}
