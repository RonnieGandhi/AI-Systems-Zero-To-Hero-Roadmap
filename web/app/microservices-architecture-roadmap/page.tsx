import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";
import { RoadmapLayout } from "@/components/roadmap-layout";

export const metadata: Metadata = {
  title: "Microservices Architecture Roadmap (2026)",
  description: "A complete learning path for mastering Microservices Architecture. Learn about API Gateways, Service Discovery, Event-Driven Architecture, and Kafka.",
};

export default function MicroservicesArchitectureRoadmapPage() {
  const steps = [
    {
      title: "Monolith vs Microservices",
      description: "Understand the tradeoffs of breaking down a monolithic application. Learn when to use microservices and the operational complexity they introduce.",
      links: [
        { label: "Study the Core Concepts of Distributed Systems", href: "/system-design/core-concepts" },
      ]
    },
    {
      title: "API Gateways and Service Discovery",
      description: "In a microservices ecosystem, clients shouldn't communicate directly with services. Learn how API Gateways, Load Balancers, and Service Registries (like Consul or ZooKeeper) manage traffic.",
      links: [
        { label: "Learn about Network Protocols and Web Services", href: "/tags/web-services" },
      ]
    },
    {
      title: "Event-Driven Architecture & Messaging",
      description: "Synchronous HTTP calls between microservices lead to cascading failures. Learn how to use message brokers like Kafka, RabbitMQ, and SQS for asynchronous event-driven communication.",
      links: [
        { label: "Practice Asynchronous Messaging Architectures", href: "/tags/messaging" },
        { label: "Solve Top 50 Distributed Architecture Problems", href: "/system-design/sheets/arch50" },
      ]
    }
  ];

  return (
    <SiteShell>
      <RoadmapLayout
        title="Microservices Architecture Roadmap"
        subtitle="The definitive guide to designing decoupled, scalable, and resilient microservices systems for top tier tech interviews."
        steps={steps}
      />
    </SiteShell>
  );
}
