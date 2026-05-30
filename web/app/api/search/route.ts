import { NextResponse } from "next/server";
import { getAllProblems, getAllCoreConcepts, getCategoryLabel } from "@/lib/content";
import { getAllMachineCodingProblems, getAllMachineCodingDesignPatterns } from "@/lib/machine-coding-content";
import {
  buildProblemSummary,
  extractSearchAliases,
  type SearchDocument,
} from "@/lib/search-index";

export async function GET() {
  try {
    const hldProblems: SearchDocument[] = getAllProblems().map((item) => ({
      id: `hld-prob-${item.slug}`,
      slug: item.slug,
      title: item.title,
      summary: buildProblemSummary(item.title, item.companies ?? [], "hld"),
      category: getCategoryLabel(item.category) || "System Design",
      type: "hld-problem",
      url: `/problems/${item.slug}`,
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

    return NextResponse.json({
      success: true,
      items: [...hldProblems, ...coreConcepts, ...lldProblems, ...designPatterns],
    });
  } catch (err: unknown) {
    console.error("Error in global search API:", err);
    return NextResponse.json(
      { success: false, message: "Failed to fetch global search items" },
      { status: 500 },
    );
  }
}
