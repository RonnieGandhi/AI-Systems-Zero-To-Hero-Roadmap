import type { Metadata } from "next";
import { MachineCodingExplorer } from "@/components/machine-coding-explorer";
import { SiteShell } from "@/components/site-shell";
import { StructuredData } from "@/components/structured-data";
import { getAllMachineCodingDesignPatterns } from "@/lib/machine-coding-content";

export const metadata: Metadata = {
  title: "Design Patterns – Machine Coding",
  alternates: { canonical: "https://thedesignround.com/machine-coding/design-patterns" },
  description:
    "Comprehensive design patterns reference for machine coding interviews. Covers SOLID principles, Creational, Structural, and Behavioral patterns with implementation notes.",
};

export default function MachineCodingDesignPatternsPage() {
  const collectionSchema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "name": "Design Patterns – Machine Coding",
    "url": "https://thedesignround.com/machine-coding/design-patterns"
  };

  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      {
        "@type": "ListItem",
        "position": 1,
        "name": "Home",
        "item": "https://thedesignround.com"
      },
      {
        "@type": "ListItem",
        "position": 2,
        "name": "Machine Coding",
        "item": "https://thedesignround.com/machine-coding/sheets/maco30"
      },
      {
        "@type": "ListItem",
        "position": 3,
        "name": "Design Patterns",
        "item": "https://thedesignround.com/machine-coding/design-patterns"
      }
    ]
  };

  return (
    <SiteShell>
      <StructuredData data={collectionSchema} />
      <StructuredData data={breadcrumbSchema} />
      <MachineCodingExplorer
        items={getAllMachineCodingDesignPatterns()}
        title="Design Patterns"
        subtitle=""
        hrefBase="/machine-coding/design-patterns"
        storageKeyPrefix="machine-coding-patterns"
      />
    </SiteShell>
  );
}
