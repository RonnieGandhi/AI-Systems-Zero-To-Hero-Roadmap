import { NextResponse } from "next/server";
import { getAllProblems, getAllCoreConcepts, getCategoryLabel } from "@/lib/content";
import { getAllMachineCodingProblems, getAllMachineCodingDesignPatterns } from "@/lib/machine-coding-content";
import { getAllCurriculumGuides } from "@/lib/curriculum-content";
import { getTrackTopics } from "@/lib/track-content";
import { TRACK_SERIES_NAME, TRACKS } from "@/lib/tracks";
import {
  buildProblemSummary,
  extractSearchAliases,
  type SearchDocument,
} from "@/lib/search-index";

export const dynamic = "force-static";

export async function GET() {
  try {
    const hldProblems: SearchDocument[] = getAllProblems().map((item) => ({
      id: `hld-prob-${item.slug}`,
      slug: item.slug,
      title: item.title,
      summary: buildProblemSummary(item.title, item.companies ?? [], "hld"),
      category: getCategoryLabel(item.category) || "System Design",
      type: "hld-problem",
      url: `/system-design/problems/${item.slug}`,
      aliases: extractSearchAliases(item.title, item.slug, item.tags),
      companies: item.companies ?? [],
      tags: item.tags ?? [],
    }));

    const coreConcepts: SearchDocument[] = getAllCoreConcepts().map((item) => ({
      id: `concept-${item.slug}`,
      slug: item.slug,
      title: item.title,
      summary: item.summary || "Core concept notes and interview-focused fundamentals.",
      category: "Core Concept",
      type: "core-concept",
      url: `/system-design/core-concepts/${item.slug}`,
      aliases: extractSearchAliases(item.title, item.slug),
      companies: [],
      tags: [],
    }));

    const curriculumGuides: SearchDocument[] = (["technologies", "playbooks"] as const).flatMap((kind) =>
      getAllCurriculumGuides(kind).map((item) => ({
        id: `${kind}-${item.slug}`,
        slug: item.slug,
        title: item.title,
        summary: item.summary,
        category: kind === "technologies" ? "Technology" : "Pattern",
        type: kind,
        url: `/system-design/${kind}/${item.slug}`,
        aliases: extractSearchAliases(item.title, item.slug),
        companies: [],
        tags: [],
      })),
    );

    const lldProblems: SearchDocument[] = getAllMachineCodingProblems().map((item) => ({
      id: `lld-prob-${item.slug}`,
      slug: item.slug,
      title: item.title,
      summary: buildProblemSummary(item.summary || item.title, item.companies ?? [], "lld"),
      category: item.category || "Machine Coding",
      type: "lld-problem",
      url: `/machine-coding/problems/${item.slug}`,
      aliases: extractSearchAliases(item.title, item.slug, item.tags ?? []),
      companies: item.companies ?? [],
      tags: item.tags ?? [],
    }));

    const designPatterns: SearchDocument[] = getAllMachineCodingDesignPatterns().map((item) => ({
      id: `pattern-${item.slug}`,
      slug: item.slug,
      title: item.title,
      summary:
        item.summary ||
        "Design pattern walkthrough, SOLID principles, and object-oriented structure analysis.",
      category: item.category || "Design Pattern",
      type: "design-pattern",
      url: `/machine-coding/design-patterns/${item.slug}`,
      aliases: extractSearchAliases(item.title, item.slug),
      companies: [],
      tags: [],
    }));

    const trackTopics: SearchDocument[] = TRACKS.flatMap((track) =>
      getTrackTopics(track.key)
        .filter((topic) => topic.hasNotes)
        .map((topic) => ({
          id: `${track.key}-${topic.slug}`,
          slug: topic.slug,
          title: topic.title,
          summary: topic.summary,
          category: track.name,
          type: "track-topic",
          url: `${track.href}/${topic.slug}`,
          aliases: extractSearchAliases(topic.title, topic.slug),
          companies: [],
          tags: [topic.chapterTitle],
        })),
    );

    const trackSheets: SearchDocument[] = TRACKS.map((track) => ({
      id: `sheet-${track.key}`,
      slug: track.key,
      title: track.title,
      summary: track.description,
      category: TRACK_SERIES_NAME,
      type: "sheet",
      url: track.href,
      aliases: [track.name],
      companies: [],
      tags: [],
    }));

    const sheets: SearchDocument[] = [
      {
        id: "sheet-arch25",
        slug: "arch25",
        title: "Arch 25",
        summary: "Crash sheet for broad HLD readiness.",
        category: "System Design",
        type: "sheet",
        url: "/system-design/sheets/arch25",
        aliases: ["arch 25", "architecture 25", "hld 25"],
        companies: [],
        tags: [],
      },
      {
        id: "sheet-arch50",
        slug: "arch50",
        title: "Arch 50",
        summary: "Serious SDE2/Senior prep across core and advanced systems.",
        category: "System Design",
        type: "sheet",
        url: "/system-design/sheets/arch50",
        aliases: ["arch 50", "architecture 50", "hld 50"],
        companies: [],
        tags: [],
      },
      {
        id: "sheet-arch75",
        slug: "arch75",
        title: "Arch 75",
        summary: "Overprepared track with high-signal variants and specialization.",
        category: "System Design",
        type: "sheet",
        url: "/system-design/sheets/arch75",
        aliases: ["arch 75", "architecture 75", "hld 75"],
        companies: [],
        tags: [],
      },
      {
        id: "sheet-archAll",
        slug: "archAll",
        title: "Arch All",
        summary: "Complete list of all available problems.",
        category: "System Design",
        type: "sheet",
        url: "/system-design/sheets/archAll",
        aliases: ["arch all", "architecture all", "hld all"],
        companies: [],
        tags: [],
      },
      {
        id: "sheet-maco30",
        slug: "maco30",
        title: "MaCo 30",
        summary: "Core 30 machine-coding problems — highest ROI for interviews.",
        category: "Machine Coding",
        type: "sheet",
        url: "/machine-coding/sheets/maco30",
        aliases: ["maco 30", "machine coding 30", "lld 30"],
        companies: [],
        tags: [],
      },
      {
        id: "sheet-maco60",
        slug: "maco60",
        title: "MaCo 60",
        summary: "MaCo 30 plus extended coverage across all categories.",
        category: "Machine Coding",
        type: "sheet",
        url: "/machine-coding/sheets/maco60",
        aliases: ["maco 60", "machine coding 60", "lld 60"],
        companies: [],
        tags: [],
      },
      {
        id: "sheet-macoAll",
        slug: "macoAll",
        title: "MaCo All",
        summary: "Complete list of all machine-coding problems.",
        category: "Machine Coding",
        type: "sheet",
        url: "/machine-coding/sheets/macoAll",
        aliases: ["maco all", "machine coding all", "lld all"],
        companies: [],
        tags: [],
      },
    ];

    return NextResponse.json(
      {
        success: true,
        items: [...hldProblems, ...coreConcepts, ...curriculumGuides, ...lldProblems, ...designPatterns, ...trackTopics, ...sheets, ...trackSheets],
      },
      {
        headers: {
          "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800",
        },
      },
    );
  } catch (err: unknown) {
    console.error("Error in global search API:", err);
    return NextResponse.json(
      { success: false, message: "Failed to fetch global search items" },
      { status: 500 },
    );
  }
}
