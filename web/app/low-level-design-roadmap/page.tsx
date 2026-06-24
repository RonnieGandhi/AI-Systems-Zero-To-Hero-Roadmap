import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";
import { RoadmapLayout } from "@/components/roadmap-layout";

export const metadata: Metadata = {
  title: "Low Level Design (LLD) Roadmap (2026)",
  description: "A complete roadmap for mastering Object Oriented Design and Low-Level Design (LLD) interviews. Practice design patterns, SOLID principles, and machine coding.",
};

export default function LowLevelDesignRoadmapPage() {
  const steps = [
    {
      title: "Master Object-Oriented Principles",
      description: "You cannot write extensible code without understanding the foundations. Learn the SOLID principles (Single Responsibility, Open-Closed, Liskov Substitution, Interface Segregation, Dependency Inversion).",
      links: [
        { label: "Study the Foundational Design Patterns", href: "/machine-coding/design-patterns" },
      ]
    },
    {
      title: "Learn the Gang of Four Design Patterns",
      description: "Design patterns are standard solutions to common software design problems. Mastering Creational, Structural, and Behavioral patterns is essential for the LLD round.",
      links: [
        { label: "Deep Dive into all 23 Design Patterns", href: "/machine-coding/design-patterns" },
      ]
    },
    {
      title: "Practice Machine Coding Problems",
      description: "Theory is not enough. You must practice writing clean, modular, and thread-safe code under a time limit (usually 90-120 minutes).",
      links: [
        { label: "Solve the Top 30 Machine Coding Questions", href: "/machine-coding/sheets/maco30" },
        { label: "Browse the Complete LLD Archive", href: "/machine-coding/sheets/macoAll" },
      ]
    }
  ];

  return (
    <SiteShell>
      <RoadmapLayout
        title="Low-Level Design (LLD) Roadmap"
        subtitle="The ultimate guide to acing the Machine Coding and Object-Oriented Design rounds at top tier tech companies."
        steps={steps}
      />
    </SiteShell>
  );
}
