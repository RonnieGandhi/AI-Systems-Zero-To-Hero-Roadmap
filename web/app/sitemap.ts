import type { MetadataRoute } from "next";
import { getAllProblems, getAllCoreConcepts } from "@/lib/content";
import { getAllMachineCodingProblems, getAllMachineCodingDesignPatterns } from "@/lib/machine-coding-content";
import { getAllCurriculumGuides } from "@/lib/curriculum-content";
import { getTrackTopics } from "@/lib/track-content";
import { TRACKS } from "@/lib/tracks";

// Articles rewritten in Markdown were last changed then, whatever their original publish date says.
const REWRITTEN = new Date("2026-12-31");
const updated = (isoDate?: string) => (isoDate && new Date(isoDate) > REWRITTEN ? new Date(isoDate) : REWRITTEN);

export default function sitemap(): MetadataRoute.Sitemap {
  const domain = "https://thedesignround.com";

  // Static core routes
  const staticRoutes = [
    "",
    "/prep-plan",
    "/guide",
    "/leaderboard",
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
  ].map((route) => {
    const isLegal = route === "/privacy" || route === "/terms";
    return {
      url: `${domain}${route}`,
      lastModified: new Date(),
      changeFrequency: isLegal ? ("yearly" as const) : ("daily" as const),
      priority: route === "" ? 1.0 : isLegal ? 0.3 : 0.8,
    };
  });

  // AI study sheets rank alongside the other primary sheets.
  const trackHubs = TRACKS.map((track) => ({
    url: `${domain}${track.href}`,
    lastModified: new Date(),
    changeFrequency: "daily" as const,
    priority: 0.95,
  }));

  const tagPages = [...new Set(getAllProblems().flatMap((problem) => problem.tags))].map((tag) => ({
    url: `${domain}/tags/${tag}`,
    lastModified: REWRITTEN,
    changeFrequency: "monthly" as const,
    priority: 0.5,
  }));

  // HLD Problems
  const hldProblems = getAllProblems().map((problem) => ({
    url: `${domain}/system-design/problems/${problem.slug}`,
    lastModified: updated(problem.isoDate),
    changeFrequency: "monthly" as const,
    priority: 0.9,
  }));

  // Core Concepts (System Design Path)
  const coreConceptsSystemDesign = getAllCoreConcepts().map((concept) => ({
    url: `${domain}/system-design/core-concepts/${concept.slug}`,
    lastModified: updated(concept.isoDate),
    changeFrequency: "monthly" as const,
    priority: 0.9,
  }));

  const curriculumGuides = (["technologies", "playbooks"] as const).flatMap((kind) =>
    getAllCurriculumGuides(kind).map((guide) => ({
      url: `${domain}/system-design/${kind}/${guide.slug}`,
      lastModified: REWRITTEN,
      changeFrequency: "monthly" as const,
      priority: 0.8,
    })),
  );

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
        changeFrequency: "weekly" as const,
        priority: 0.9,
      })),
  );

  return [
    ...staticRoutes,
    ...trackHubs,
    ...trackModules,
    ...hldProblems,
    ...coreConceptsSystemDesign,
    ...curriculumGuides,
    ...lldProblems,
    ...lldDesignPatterns,
    ...tagPages,
  ];
}
