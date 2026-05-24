import { NextResponse } from "next/server";
import { getAllProblems, getAllCoreConcepts, getCategoryLabel } from "@/lib/content";
import { getAllMachineCodingProblems, getAllMachineCodingDesignPatterns } from "@/lib/machine-coding-content";

export async function GET() {
  try {
    // 1. System Design Problems (HLD)
    const hldProblems = getAllProblems().map((item) => ({
      id: `hld-prob-${item.slug}`,
      slug: item.slug,
      title: item.title,
      summary: `${item.title} system design walkthrough covering functional requirements, capacity estimations, HLD, deep-dives, APIs, schemas, and trade-offs.${item.companies && item.companies.length > 0 ? ` Asked by ${item.companies.join(", ")}.` : ""}`,
      category: getCategoryLabel(item.category) || "System Design",
      type: "hld-problem" as const,
      url: `/problems/${item.slug}`,
    }));

    // 2. Core Concepts
    const coreConcepts = getAllCoreConcepts().map((item) => ({
      id: `concept-${item.slug}`,
      slug: item.slug,
      title: item.title,
      summary: item.summary || "Core concept notes and interview-focused fundamentals.",
      category: "Core Concept",
      type: "core-concept" as const,
      url: `/system-design/core-concepts/${item.slug}`,
    }));

    // 3. Machine Coding Problems (LLD)
    const lldProblems = getAllMachineCodingProblems().map((item) => ({
      id: `lld-prob-${item.slug}`,
      slug: item.slug,
      title: item.title,
      summary: `${item.summary || "Machine coding problem covering classes, state, APIs, and multi-threading logic."}${item.companies && item.companies.length > 0 ? ` Asked by ${item.companies.join(", ")}.` : ""}`,
      category: item.category || "Machine Coding",
      type: "lld-problem" as const,
      url: `/machine-coding/problems/${item.slug}`,
    }));

    // 4. Design Patterns
    const designPatterns = getAllMachineCodingDesignPatterns().map((item) => ({
      id: `pattern-${item.slug}`,
      slug: item.slug,
      title: item.title,
      summary: item.summary || "Design pattern walkthrough, SOLID principles, and object-oriented structure analysis.",
      category: item.category || "Design Pattern",
      type: "design-pattern" as const,
      url: `/machine-coding/design-patterns/${item.slug}`,
    }));

    return NextResponse.json({
      success: true,
      items: [...hldProblems, ...coreConcepts, ...lldProblems, ...designPatterns],
    });
  } catch (err: unknown) {
    console.error("Error in global search API:", err);
    return NextResponse.json(
      { success: false, message: "Failed to fetch global search items" },
      { status: 500 }
    );
  }
}
