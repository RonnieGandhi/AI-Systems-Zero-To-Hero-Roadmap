import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";
import { RoadmapLayout } from "@/components/roadmap-layout";

export const metadata: Metadata = {
  title: "Database Design Interview Roadmap (2026)",
  description: "A complete roadmap for database design interviews. Master SQL vs NoSQL, database sharding, replication, indexing, and distributed storage systems.",
};

export default function DatabaseDesignRoadmapPage() {
  const steps = [
    {
      title: "Core Database Concepts",
      description: "Understand the fundamental differences between relational databases (PostgreSQL, MySQL), NoSQL stores (Cassandra, MongoDB), and Key-Value stores (Redis, DynamoDB).",
      links: [
        { label: "Study Database and Storage Core Concepts", href: "/system-design/core-concepts" },
      ]
    },
    {
      title: "Data Replication and Partitioning",
      description: "When your data exceeds the capacity of a single node, you must shard it. Learn consistent hashing, master-slave replication, leaderless replication, and quorum consensus.",
      links: [
        { label: "Practice Database Design Architecture Problems", href: "/tags/storage" },
      ]
    },
    {
      title: "Caching and Fast Retrieval",
      description: "Databases are often the bottleneck in distributed systems. Learn how to use in-memory caches, CDN layers, and materialized views to speed up read-heavy applications.",
      links: [
        { label: "Learn Global Caching Strategies", href: "/tags/caching" },
        { label: "Browse the Complete HLD Archive", href: "/system-design/sheets/archAll" },
      ]
    }
  ];

  return (
    <SiteShell>
      <RoadmapLayout
        title="Database Design Roadmap"
        subtitle="Master the backbone of every distributed system. A complete guide to database modeling, sharding, and replication for system design interviews."
        steps={steps}
      />
    </SiteShell>
  );
}
