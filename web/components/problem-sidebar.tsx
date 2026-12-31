import { getAllProblems, getAllSheets } from "@/lib/content";
import { getAllMachineCodingProblems, getAllMachineCodingSheets, getAllMachineCodingDesignPatterns } from "@/lib/machine-coding-content";
import { ProblemSidebarClient, type SidebarProblem, type SidebarSheet } from "./problem-sidebar-client";
import { CORE_CATEGORY_CONFIG } from "@/lib/core-concept-categories";
import { getCurriculumLibrary } from "@/lib/curriculum-library";

interface ProblemSidebarProps {
  round: "system-design" | "machine-coding";
  activeSlug?: string;
}

export async function ProblemSidebar({ round, activeSlug }: ProblemSidebarProps) {
  let problems: SidebarProblem[] = [];
  let sheets: SidebarSheet[] = [];
  let curriculumStart = 0;

  if (round === "system-design") {
    const all = getAllProblems();
    problems = all.map(p => ({
      id: p.id,
      slug: p.slug,
      title: p.title,
      category: p.category || "Uncategorized",
      difficulty: p.difficulty,
      targetLevel: p.targetLevel,
      readTime: p.readTime,
    }));

    const allSheets = getAllSheets();
    sheets = allSheets.map(s => ({
      key: s.key,
      name: s.name,
      problemIds: s.problemIds
    }));

    // Core Concepts is one sheet, listed before the problem sheets.
    const library = getCurriculumLibrary();
    curriculumStart = sheets.length;
    sheets.push({
      key: "core-concepts",
      name: "Core Concepts",
      problemIds: library.map((item) => item.id),
    });

    library.forEach((item) => {
      problems.push({
        id: item.id,
        slug: item.slug,
        title: item.title,
        category: CORE_CATEGORY_CONFIG.find((entry) => entry.key === item.topic)!.label,
        type: item.kind === "concept" ? "core-concept" : item.kind,
        difficulty: "easy",
        readTime: 10,
      });
    });
  } else if (round === "machine-coding") {
    const all = getAllMachineCodingProblems();
    problems = all.map(p => ({
      id: p.id,
      slug: p.slug,
      title: p.title,
      category: p.category || "Uncategorized",
      difficulty: p.difficulty,
    }));

    const allSheets = getAllMachineCodingSheets();
    sheets = allSheets.map(s => ({
      key: s.key,
      name: s.name,
      problemIds: s.itemIds
    }));

    // Design Patterns leads the list, as Core Concepts does for system design.
    curriculumStart = sheets.length;
    const allDesignPatterns = getAllMachineCodingDesignPatterns();
    sheets.push({
      key: "design-patterns",
      name: "Design Patterns",
      problemIds: allDesignPatterns.map(p => p.id)
    });

    allDesignPatterns.forEach(p => {
      problems.push({
        id: p.id,
        slug: p.slug,
        title: p.title,
        category: p.category,
        type: "design-pattern"
      });
    });
  }

  sheets = [...sheets.slice(curriculumStart), ...sheets.slice(0, curriculumStart)];

  return (
    <ProblemSidebarClient
      round={round}
      activeSlug={activeSlug}
      problems={problems}
      sheets={sheets}
    />
  );
}
