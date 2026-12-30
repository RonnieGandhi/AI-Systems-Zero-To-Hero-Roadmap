import type { MetadataRoute } from "next";
import { getAllProblems, getAllCoreConcepts } from "@/lib/content";
import { getAllMachineCodingProblems, getAllMachineCodingDesignPatterns } from "@/lib/machine-coding-content";
import { getTrackTopics } from "@/lib/track-content";
import { TRACKS } from "@/lib/tracks";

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
    ...TRACKS.map((track) => track.href),
  ].map((route) => {
    const isLegal = route === "/privacy" || route === "/terms";
    return {
      url: `${domain}${route}`,
      lastModified: new Date(),
      changeFrequency: isLegal ? ("yearly" as const) : ("daily" as const),
      priority: route === "" ? 1.0 : isLegal ? 0.3 : 0.8,
    };
  });

  // HLD Problems
  const hldProblems = getAllProblems().map((problem) => ({
    url: `${domain}/system-design/problems/${problem.slug}`,
    lastModified: problem.isoDate ? new Date(problem.isoDate) : new Date(),
    changeFrequency: "monthly" as const,
    priority: 0.9,
  }));

  // Core Concepts (System Design Path)
  const coreConceptsSystemDesign = getAllCoreConcepts().map((concept) => ({
    url: `${domain}/system-design/core-concepts/${concept.slug}`,
    lastModified: concept.isoDate ? new Date(concept.isoDate) : new Date(),
    changeFrequency: "monthly" as const,
    priority: 0.9,
  }));

  // LLD Problems
  const lldProblems = getAllMachineCodingProblems().map((problem) => ({
    url: `${domain}/machine-coding/problems/${problem.slug}`,
    lastModified: problem.isoDate ? new Date(problem.isoDate) : new Date(),
    changeFrequency: "monthly" as const,
    priority: 0.9,
  }));

  // LLD Design Patterns
  const lldDesignPatterns = getAllMachineCodingDesignPatterns().map((pattern) => ({
    url: `${domain}/machine-coding/design-patterns/${pattern.slug}`,
    lastModified: pattern.isoDate ? new Date(pattern.isoDate) : new Date(),
    changeFrequency: "monthly" as const,
    priority: 0.9,
  }));

  const trackModules = TRACKS.flatMap((track) =>
    getTrackTopics(track.key)
      .filter((topic) => topic.hasNotes)
      .map((topic) => ({
        url: `${domain}${track.href}/${topic.slug}`,
        lastModified: new Date(),
        changeFrequency: "monthly" as const,
        priority: 0.8,
      })),
  );

  return [
    ...staticRoutes,
    ...trackModules,
    ...hldProblems,
    ...coreConceptsSystemDesign,
    ...lldProblems,
    ...lldDesignPatterns,
  ];
}
