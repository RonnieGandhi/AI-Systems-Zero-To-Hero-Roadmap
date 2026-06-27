import { getAllProblems, getAllSheets } from "@/lib/content";
import { getAllMachineCodingProblems, getAllMachineCodingSheets } from "@/lib/machine-coding-content";
import { ProblemSidebarClient, type SidebarProblem, type SidebarSheet } from "./problem-sidebar-client";

interface ProblemSidebarProps {
  round: "system-design" | "machine-coding";
  activeSlug?: string;
}

export async function ProblemSidebar({ round, activeSlug }: ProblemSidebarProps) {
  let problems: SidebarProblem[] = [];
  let sheets: SidebarSheet[] = [];

  if (round === "system-design") {
    const all = getAllProblems();
    problems = all.map(p => ({ id: p.id, slug: p.slug, title: p.title, category: p.category || "Uncategorized" }));
    
    const allSheets = getAllSheets();
    sheets = allSheets.map(s => ({
      key: s.key,
      name: s.name,
      problemIds: s.problemIds
    }));
  } else if (round === "machine-coding") {
    const all = getAllMachineCodingProblems();
    problems = all.map(p => ({ id: p.id, slug: p.slug, title: p.title, category: p.category || "Uncategorized" }));
    
    const allSheets = getAllMachineCodingSheets();
    sheets = allSheets.map(s => ({
      key: s.key,
      name: s.name,
      problemIds: s.itemIds
    }));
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
