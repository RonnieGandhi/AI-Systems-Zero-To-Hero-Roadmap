import type { StudyTimeline } from "@/lib/learning-path";
import { getLearningPathPlan, getMachineCodingPathPlan, type LearningPathPlan, type PathStep } from "@/lib/learning-path";

import type { InterviewRound } from "@/lib/constants";
export function getRoundPathPlan(
  round: InterviewRound,
  timeline: StudyTimeline,
): LearningPathPlan | null {
  if (round === "system-design") return getLearningPathPlan(timeline);
  if (round === "machine-coding") return getMachineCodingPathPlan(timeline);
  return null;
}
