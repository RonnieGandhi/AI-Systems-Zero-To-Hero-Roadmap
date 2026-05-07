import type { Metadata } from "next";
import { MachineCodingExplorer } from "@/components/machine-coding-explorer";
import { SiteShell } from "@/components/site-shell";
import { getAllMachineCodingDesignPatterns } from "@/lib/machine-coding-content";

export const metadata: Metadata = {
  title: "Design Patterns – Machine Coding",
  description:
    "Comprehensive design patterns reference for machine coding interviews. Covers SOLID principles, Creational, Structural, and Behavioral patterns with implementation notes.",
};

export default function MachineCodingDesignPatternsPage() {
  return (
    <SiteShell>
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
