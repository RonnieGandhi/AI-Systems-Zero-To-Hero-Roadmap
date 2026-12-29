import { getAllProblems, getAllSheets, getAllCoreConcepts } from "@/lib/content";
import { getAllMachineCodingProblems, getAllMachineCodingSheets, getAllMachineCodingDesignPatterns } from "@/lib/machine-coding-content";
import { ProblemSidebarClient, type SidebarProblem, type SidebarSheet } from "./problem-sidebar-client";
import { coreConceptCategory } from "@/lib/core-concept-categories";
import { getAllCurriculumGuides } from "@/lib/curriculum-content";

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

    // Design Primitives and guide sheets precede problem sheets.
    const allCoreConcepts = getAllCoreConcepts();
    curriculumStart = sheets.length;
    sheets.push({
      key: "core-concepts",
      name: "Design Primitives",
      problemIds: allCoreConcepts.map(c => c.id)
    });

    allCoreConcepts.forEach(c => {
      problems.push({
        id: c.id,
        slug: c.slug,
        title: c.title,
        category: coreConceptCategory(c.order).label,
        type: "core-concept",
        difficulty: "easy",
        readTime: 10,
      });
    });

    for (const kind of ["technologies", "playbooks"] as const) {
      const guides = getAllCurriculumGuides(kind);
      sheets.push({ key: kind, name: kind === "technologies" ? "Technology Field Guides" : "Design Playbooks", problemIds: guides.map((guide) => `${kind}:${guide.slug}`) });
      guides.forEach((guide) => problems.push({
        id: `${kind}:${guide.slug}`,
        slug: guide.slug,
        title: guide.title,
        category: kind === "technologies" ? "Technology Field Guide" : "Design Playbook",
        type: kind,
        difficulty: "easy",
        readTime: 10,
      }));
    }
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

    // Add Design Patterns sheet and problems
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

  if (round === "system-design") {
    const curriculum = sheets.splice(curriculumStart);
    sheets = [...curriculum, ...sheets];
  }

  return (
    <ProblemSidebarClient
      round={round}
      activeSlug={activeSlug}
      problems={problems}
      sheets={sheets}
    />
  );
}
