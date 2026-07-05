import type { MetadataRoute } from "next";
import { getAllProblems, getAllCoreConcepts } from "@/lib/content";
import { getAllMachineCodingProblems, getAllMachineCodingDesignPatterns } from "@/lib/machine-coding-content";

export default function sitemap(): MetadataRoute.Sitemap {
  const domain = "https://thedesignround.com";

  // Static core routes
  const staticRoutes = [
    "",
    "/prep-plan",
    "/guide",
    "/privacy",
    "/terms",
    "/system-design/core-concepts",
    "/machine-coding/design-patterns",
    "/system-design/sheets/arch25",
    "/system-design/sheets/arch50",
    "/system-design/sheets/arch75",
    "/system-design/sheets/archAll",
    "/machine-coding/sheets/maco30",
    "/machine-coding/sheets/maco60",
    "/machine-coding/sheets/macoAll",
    "/system-design-roadmap",
    "/backend-engineer-roadmap",
    "/senior-engineer-roadmap",
    "/distributed-systems-roadmap",
    "/software-engineering-interview-roadmap",
    "/low-level-design-roadmap",
    "/staff-engineer-roadmap",
    "/database-design-roadmap",
    "/microservices-architecture-roadmap",
  ].map((route) => ({
    url: `${domain}${route}`,
    lastModified: new Date(),
    changeFrequency: "daily" as const,
    priority: route === "" ? 1.0 : route.endsWith("-roadmap") ? 0.9 : 0.8,
  }));

  // HLD Problems
  const hldProblems = getAllProblems().map((problem) => ({
    url: `${domain}/system-design/problems/${problem.slug}`,
    lastModified: problem.isoDate ? new Date(problem.isoDate) : new Date(),
    changeFrequency: "monthly" as const,
    priority: 0.7,
  }));


  // Core Concepts (System Design Path)
  const coreConceptsSystemDesign = getAllCoreConcepts().map((concept) => ({
    url: `${domain}/system-design/core-concepts/${concept.slug}`,
    lastModified: concept.isoDate ? new Date(concept.isoDate) : new Date(),
    changeFrequency: "monthly" as const,
    priority: 0.6,
  }));

  // LLD Problems
  const lldProblems = getAllMachineCodingProblems().map((problem) => ({
    url: `${domain}/machine-coding/problems/${problem.slug}`,
    lastModified: problem.isoDate ? new Date(problem.isoDate) : new Date(),
    changeFrequency: "monthly" as const,
    priority: 0.7,
  }));

  // LLD Design Patterns
  const lldDesignPatterns = getAllMachineCodingDesignPatterns().map((pattern) => ({
    url: `${domain}/machine-coding/design-patterns/${pattern.slug}`,
    lastModified: pattern.isoDate ? new Date(pattern.isoDate) : new Date(),
    changeFrequency: "monthly" as const,
    priority: 0.7,
  }));

  // Company Interview Routes
  const hldCompanies = new Set<string>();
  for (const problem of getAllProblems()) {
    if (problem.companies) {
      for (const c of problem.companies) {
        hldCompanies.add(c.toLowerCase().replace(/\s+/g, "-"));
      }
    }
  }
  
  const lldCompanies = new Set<string>();
  for (const problem of getAllMachineCodingProblems()) {
    if (problem.companies) {
      for (const c of problem.companies) {
        lldCompanies.add(c.toLowerCase().replace(/\s+/g, "-"));
      }
    }
  }

  const hldCompanyRoutes = Array.from(hldCompanies).map((companySlug) => ({
    url: `${domain}/interviews/${companySlug}-system-design`,
    lastModified: new Date(),
    changeFrequency: "weekly" as const,
    priority: 0.8,
  }));
  
  const lldCompanyRoutes = Array.from(lldCompanies).map((companySlug) => ({
    url: `${domain}/interviews/${companySlug}-machine-coding`,
    lastModified: new Date(),
    changeFrequency: "weekly" as const,
    priority: 0.8,
  }));

  return [
    ...staticRoutes,
    ...hldProblems,
    ...coreConceptsSystemDesign,
    ...lldProblems,
    ...lldDesignPatterns,
    ...hldCompanyRoutes,
    ...lldCompanyRoutes,
  ];
}
