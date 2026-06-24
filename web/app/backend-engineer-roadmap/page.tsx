import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";
import { RoadmapLayout } from "@/components/roadmap-layout";

export const metadata: Metadata = {
  title: "The Ultimate Backend Engineer Roadmap (2026)",
  description: "A complete roadmap to becoming a senior backend engineer. Learn databases, APIs, distributed systems, and low-level system design patterns.",
};

export default function BackendEngineerRoadmapPage() {
  const steps = [
    {
      title: "Backend Fundamentals & APIs",
      description: "A strong backend engineer must master how clients communicate with servers. Understand the differences between REST, GraphQL, gRPC, and WebSockets.",
      links: [
        { label: "Master API Paradigms & Network Protocols", href: "/system-design/core-concepts" },
      ]
    },
    {
      title: "Object-Oriented Design",
      description: "Writing clean, maintainable backend code is essential. Top tier companies test this via Low-Level Design (LLD) interviews.",
      links: [
        { label: "Study the Essential Software Design Patterns", href: "/machine-coding/design-patterns" },
        { label: "Practice Real Backend Machine Coding Problems", href: "/machine-coding/sheets/macoAll" },
      ]
    },
    {
      title: "Scaling & Distributed Systems",
      description: "When your backend hits millions of users, single servers fail. You must learn how to scale horizontally using load balancers, caching, and message queues.",
      links: [
        { label: "Practice Top Architecture Problems", href: "/system-design/sheets/arch50" },
      ]
    }
  ];

  return (
    <SiteShell>
      <RoadmapLayout
        title="Backend Engineer Roadmap"
        subtitle="The structured path from junior to senior backend engineer. Master APIs, system design, and scalable architecture."
        steps={steps}
      />
    </SiteShell>
  );
}
