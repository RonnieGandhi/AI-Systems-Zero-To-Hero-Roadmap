import { getAllProblems, getAllSheets, getAllCoreConcepts } from "@/lib/content";
import { getAllMachineCodingProblems, getAllMachineCodingSheets, getAllMachineCodingDesignPatterns } from "@/lib/machine-coding-content";
import { ProblemSidebarClient, type SidebarProblem, type SidebarSheet } from "./problem-sidebar-client";
import { coreConceptCategory } from "@/lib/core-concept-categories";
import { getTrackTopics } from "@/lib/track-content";
import { getTrack, getTrackXpWeight, isTrackKey, type TrackKey } from "@/lib/tracks";

interface ProblemSidebarProps {
  round: "system-design" | "machine-coding" | TrackKey;
  activeSlug?: string;
}

export async function ProblemSidebar({ round, activeSlug }: ProblemSidebarProps) {
  let problems: SidebarProblem[] = [];
  let sheets: SidebarSheet[] = [];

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
    
    // Add Core Concepts sheet and problems
    const allCoreConcepts = getAllCoreConcepts();
    sheets.push({ key: "divider-1", name: "───", problemIds: [] });
    sheets.push({
      key: "core-concepts",
      name: "Core Concepts",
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
  } else if (isTrackKey(round)) {
    const topics = getTrackTopics(round).filter((topic) => topic.hasNotes);
    sheets = [{ key: round, name: getTrack(round).name, problemIds: topics.map((topic) => topic.slug) }];
    problems = topics.map((topic) => ({
      id: topic.slug,
      slug: topic.slug,
      title: topic.title,
      category: `${topic.chapter}. ${topic.chapterTitle}`,
      type: round,
      readTime: topic.readTime,
      xpWeight: getTrackXpWeight(round, topic.chapter),
    }));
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
    sheets.push({ key: "divider-1", name: "───", problemIds: [] });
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

  return (
    <ProblemSidebarClient
      round={round}
      activeSlug={activeSlug}
      problems={problems}
      sheets={sheets}
    />
  );
}
