import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";
import { RoadmapLayout } from "@/components/roadmap-layout";

export const metadata: Metadata = {
  title: "The Complete System Design Roadmap (2026)",
  description:
    "A step-by-step roadmap to mastering system design interviews: 36 core concepts, Arch 25/50/75 problem sheets, and 116+ HLD walkthroughs with staff-level depth.",
  alternates: {
    canonical: "https://thedesignround.com/system-design-roadmap",
  },
};

export default function SystemDesignRoadmapPage() {
  const steps = [
    {
      title: "Prep Plan — Learning Path",
      description:
        "New to the library? Read the 20-minute article protocol, foundation concepts, and sheet progression before diving into individual problems.",
      links: [
        { label: "Prep Plan (curated paths)", href: "/prep-plan" },
        { label: "Study Guide — frameworks & time budgets", href: "/guide" },
      ],
    },
    {
      title: "Master the Core Concepts",
      description:
        "Before designing large-scale systems, understand estimation, scaling, caching, Kafka, and interview patterns. Start with estimation, scaling, consistent hashing, caching and interview patterns.",
      links: [
        { label: "Study all 36 Core System Design Concepts", href: "/system-design/core-concepts" },
        { label: "Interview Patterns and 45-minute pacing", href: "/system-design/core-concepts/31-system-design-interview-patterns" },
      ],
    },
    {
      title: "Low-Level Design (Machine Coding)",
      description:
        "Many top tech companies require a machine coding or object-oriented design round. Learn design patterns and practice clean, extensible code.",
      links: [
        { label: "Learn Gang of Four Design Patterns", href: "/machine-coding/design-patterns" },
        { label: "Practice Machine Coding Problems (MaCo 30)", href: "/machine-coding/sheets/maco30" },
      ],
    },
    {
      title: "High-Level System Design — Arch Sheets",
      description:
        "Progress Arch 25 → Arch 50 → Arch 75. Each sheet builds on the last with deeper infra, variants, and specialization (AI, fintech, geo).",
      links: [
        { label: "Arch 25 — highest-frequency 25 problems", href: "/system-design/sheets/arch25" },
        { label: "Arch 50 — senior-level depth", href: "/system-design/sheets/arch50" },
        { label: "Arch 75 — overprepared track", href: "/system-design/sheets/arch75" },
        { label: "Arch All — complete archive", href: "/system-design/sheets/archAll" },
      ],
    },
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
