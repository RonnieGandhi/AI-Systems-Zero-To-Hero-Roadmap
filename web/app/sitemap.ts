import type { MetadataRoute } from "next";
import { getAllProblems, getAllCoreConcepts } from "@/lib/content";
import { getAllMachineCodingProblems, getAllMachineCodingDesignPatterns } from "@/lib/machine-coding-content";

export default function sitemap(): MetadataRoute.Sitemap {
  const domain = "https://thedesignround.com";

  // Static core routes
  const staticRoutes = [
    "",
    "/problems",
    "/core-concepts",
    "/machine-coding",
    "/machine-coding/design-patterns",
    "/sheets/arch25",
    "/sheets/arch50",
    "/sheets/arch75",
    "/sheets/archAll",
    "/system-design/sheets/arch25",
    "/system-design/sheets/arch50",
    "/system-design/sheets/arch75",
    "/system-design/sheets/archAll",
    "/machine-coding/sheets/maco30",
    "/machine-coding/sheets/maco60",
    "/machine-coding/sheets/macoAll",
  ].map((route) => ({
    url: `${domain}${route}`,
    lastModified: new Date(),
    changeFrequency: "daily" as const,
    priority: route === "" ? 1.0 : 0.8,
  }));

  // HLD Problems
  const hldProblems = getAllProblems().map((problem) => ({
    url: `${domain}/problems/${problem.slug}`,
    lastModified: new Date(),
    changeFrequency: "weekly" as const,
    priority: 0.7,
  }));

  // Core Concepts (Direct Path)
  const coreConceptsDirect = getAllCoreConcepts().map((concept) => ({
    url: `${domain}/core-concepts/${concept.slug}`,
    lastModified: new Date(),
    changeFrequency: "weekly" as const,
    priority: 0.6,
  }));

  // Core Concepts (System Design Path)
  const coreConceptsSystemDesign = getAllCoreConcepts().map((concept) => ({
    url: `${domain}/system-design/core-concepts/${concept.slug}`,
    lastModified: new Date(),
    changeFrequency: "weekly" as const,
    priority: 0.6,
  }));

  // LLD Problems
  const lldProblems = getAllMachineCodingProblems().map((problem) => ({
    url: `${domain}/machine-coding/problems/${problem.slug}`,
    lastModified: new Date(),
    changeFrequency: "weekly" as const,
    priority: 0.7,
  }));

  // LLD Design Patterns
  const lldDesignPatterns = getAllMachineCodingDesignPatterns().map((pattern) => ({
    url: `${domain}/machine-coding/design-patterns/${pattern.slug}`,
    lastModified: new Date(),
    changeFrequency: "weekly" as const,
    priority: 0.7,
  }));

  return [
    ...staticRoutes,
    ...hldProblems,
    ...coreConceptsDirect,
    ...coreConceptsSystemDesign,
    ...lldProblems,
    ...lldDesignPatterns,
  ];
}
