import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";
import { RoadmapLayout } from "@/components/roadmap-layout";

export const metadata: Metadata = {
  title: "Software Engineering Interview Roadmap (2026)",
  description: "The ultimate guide to passing software engineering interviews at FAANG and top tech companies. Master core concepts, low-level design, and system design.",
};

export default function SoftwareEngineeringRoadmapPage() {
  const steps = [
    {
      title: "Master Core Computer Science Concepts",
      description: "Before diving into complex designs, you must have a solid grasp of how computers and networks communicate. Understand load balancers, caching strategies, database indexing, and API paradigms.",
      links: [
        { label: "Study all 36 Core Concepts for Interviews", href: "/system-design/core-concepts" },
        { label: "Prep Plan (curated paths)", href: "/prep-plan" },
      ]
    },
    {
      title: "Low-Level Design & Machine Coding",
      description: "Almost all top companies (Amazon, Uber, Flipkart) test your ability to write clean, extensible, and modular code. You must know design patterns and SOLID principles.",
      links: [
        { label: "Learn the Essential Design Patterns", href: "/machine-coding/design-patterns" },
        { label: "Practice Top 30 Machine Coding Problems", href: "/machine-coding/sheets/maco30" },
      ]
    },
    {
      title: "High-Level System Design",
      description: "The system design round separates the juniors from the seniors. Learn how to design highly scalable distributed systems like Netflix, Twitter, and URL Shorteners.",
      links: [
        { label: "Tackle the Top 50 Architecture Problems", href: "/system-design/sheets/arch50" },
        { label: "Explore the Full System Design Archive", href: "/system-design/sheets/archAll" },
      ]
    }
  ];

  return (
    <SiteShell>
      <RoadmapLayout
        title="Software Engineering Interview Roadmap"
        subtitle="The definitive A-Z guide to clearing SWE interviews at top tier tech companies. From core foundations to distributed systems."
        steps={steps}
      />
    </SiteShell>
  );
}
