export type StudyTimeline = "1w" | "2-3w" | "4-6w" | "8w+";

import type { InterviewRound } from "@/lib/constants";
import { isTrackKey } from "@/lib/tracks";
import { syncProgressWithCloud } from "@/components/explorer/local-state";

export type StudyOnboardingState = {
  version: 1;
  completed: boolean;
  timeline: StudyTimeline;
  rounds?: InterviewRound[];
  completedAt?: string;
};

export const STUDY_ONBOARDING_KEY = "tdr_study_onboarding_v1";

export type PathStep = {
  label: string;
  href: string;
  description: string;
};

export type LearningPathPlan = {
  timeline: StudyTimeline;
  title: string;
  summary: string;
  steps: PathStep[];
  primarySheet: "arch25" | "arch50" | "arch75" | "archAll" | "maco30" | "maco60" | "macoAll";
  primaryHref: string;
};

export const TIMELINE_OPTIONS: Array<{
  id: StudyTimeline;
  label: string;
  subtitle: string;
}> = [
  { id: "1w", label: "About 1 week", subtitle: "Crash prep — foundations + top 10 Arch 25" },
  { id: "2-3w", label: "2–3 weeks", subtitle: "Complete Arch 25 + core concepts" },
  { id: "4-6w", label: "4–6 weeks", subtitle: "Arch 50 — senior depth" },
  { id: "8w+", label: "8+ weeks", subtitle: "Arch 75 — overprepared + platform/AI tracks" },
];

const TRACK_TIMELINE_SUBTITLES: Record<StudyTimeline, string> = {
  "1w": "Read the chapters closest to your work",
  "2-3w": "One track, chapter by chapter",
  "4-6w": "One track plus its build exercises",
  "8w+": "Both tracks with working prototypes",
};

export function getTimelineSubtitle(timeline: StudyTimeline, rounds: InterviewRound[]): string {
  const hasHld = rounds.includes("system-design");
  const hasMaco = rounds.includes("machine-coding");

  if (!hasHld && !hasMaco && rounds.some(isTrackKey)) return TRACK_TIMELINE_SUBTITLES[timeline];
  
  if (hasHld && hasMaco) {
    if (timeline === "1w") return "Crash prep — top 10 Arch 25 & MaCo 30";
    if (timeline === "2-3w") return "Complete Arch 25 & MaCo 30 cores";
    if (timeline === "4-6w") return "Arch 50 & MaCo 60 — senior depth";
    if (timeline === "8w+") return "Arch 75 & MaCo All — complete mastery";
  } else if (hasMaco && !hasHld) {
    if (timeline === "1w") return "Crash prep — patterns + top 10 MaCo 30";
    if (timeline === "2-3w") return "Complete MaCo 30 + core patterns";
    if (timeline === "4-6w") return "MaCo 60 — extended scenarios";
    if (timeline === "8w+") return "MaCo All — complete mastery";
  }
  
  // Default to System Design original text
  if (timeline === "1w") return "Crash prep — foundations + top 10 Arch 25";
  if (timeline === "2-3w") return "Complete Arch 25 + core concepts";
  if (timeline === "4-6w") return "Arch 50 — senior depth";
  return "Arch 75 — overprepared + platform/AI tracks";
}

export function getLearningPathPlan(timeline: StudyTimeline): LearningPathPlan {
  switch (timeline) {
    case "1w":
      return {
        timeline,
        title: "1-week crash path",
        summary: "Skim foundations, then drill the highest-frequency problems.",
        primarySheet: "arch25",
        primaryHref: "/system-design/sheets/arch25",
        steps: [
          {
            label: "Core concepts (pick 3)",
            href: "/system-design/core-concepts/01-back-of-the-envelope-estimation",
            description: "Estimation, scaling and interview patterns",
          },
          {
            label: "Arch 25 — start here",
            href: "/system-design/sheets/arch25",
            description: "Focus on first 10 problems; 20 min read protocol each",
          },
          {
            label: "How to read an article",
            href: "/system-design/core-concepts/31-system-design-interview-patterns",
            description: "20-minute first pass vs mock-interview prep",
          },
        ],
      };
    case "2-3w":
      return {
        timeline,
        title: "2–3 week path",
        summary: "Foundations first, then complete Arch 25.",
        primarySheet: "arch25",
        primaryHref: "/system-design/sheets/arch25",
        steps: [
          {
            label: "Week 1 — Core concepts",
            href: "/system-design/core-concepts",
            description: "Estimation, scaling, consistent hashing, caching, interview patterns and API design",
          },
          {
            label: "Weeks 2–3 — Arch 25",
            href: "/system-design/sheets/arch25",
            description: "All 25 problems with progress tracking",
          },
          {
            label: "Prep plan hub",
            href: "/prep-plan",
            description: "Overlap map and AI/platform tracks when ready",
          },
        ],
      };
    case "4-6w":
      return {
        timeline,
        title: "4–6 week path",
        summary: "Arch 25 recap, then Arch 50 for senior depth.",
        primarySheet: "arch50",
        primaryHref: "/system-design/sheets/arch50",
        steps: [
          {
            label: "Complete Arch 25",
            href: "/system-design/sheets/arch25",
            description: "Or skim if already strong on feeds, payments, Kafka",
          },
          {
            label: "Arch 50 sheet",
            href: "/system-design/sheets/arch50",
            description: "Infra, reliability, fintech, stream processing",
          },
          {
            label: "Study guide",
            href: "/guide",
            description: "45-minute mock interview framework",
          },
        ],
      };
    case "8w+":
    default:
      return {
        timeline: "8w+",
        title: "8+ week mastery path",
        summary: "Arch 75 includes platform infra (#117–#119) and AI stack.",
        primarySheet: "arch75",
        primaryHref: "/system-design/sheets/arch75",
        steps: [
          {
            label: "Arch 50 foundation",
            href: "/system-design/sheets/arch50",
            description: "Complete before Arch 75 unless experienced",
          },
          {
            label: "Arch 75 overprepared",
            href: "/system-design/sheets/arch75",
            description: "Variants, AI (#108–#115), K8s/CI/CD/ES (#117–#119)",
          },
          {
            label: "Arch All archive",
            href: "/system-design/sheets/archAll",
            description: "Cherry-pick niche domains after Arch 75",
          },
        ],
      };
  }
}

export function getMachineCodingPathPlan(timeline: StudyTimeline): LearningPathPlan {
  switch (timeline) {
    case "1w":
      return {
        timeline,
        title: "1-week crash path",
        summary: "Skim foundations, then drill the highest-frequency MaCo problems.",
        primarySheet: "maco30",
        primaryHref: "/machine-coding/sheets/maco30",
        steps: [
          {
            label: "Design Patterns",
            href: "/machine-coding/design-patterns",
            description: "Creational & Structural patterns",
          },
          {
            label: "MaCo 30 — start here",
            href: "/machine-coding/sheets/maco30",
            description: "Focus on first 10 problems",
          },
        ],
      };
    case "2-3w":
      return {
        timeline,
        title: "2–3 week path",
        summary: "Foundations first, then complete MaCo 30.",
        primarySheet: "maco30",
        primaryHref: "/machine-coding/sheets/maco30",
        steps: [
          {
            label: "Design Patterns",
            href: "/machine-coding/design-patterns",
            description: "Master all core patterns",
          },
          {
            label: "MaCo 30",
            href: "/machine-coding/sheets/maco30",
            description: "All 30 core problems",
          },
        ],
      };
    case "4-6w":
      return {
        timeline,
        title: "4–6 week path",
        summary: "MaCo 30 recap, then MaCo 60 for extended coverage.",
        primarySheet: "maco60",
        primaryHref: "/machine-coding/sheets/maco60",
        steps: [
          {
            label: "Complete MaCo 30",
            href: "/machine-coding/sheets/maco30",
            description: "Ensure strong foundation",
          },
          {
            label: "MaCo 60 sheet",
            href: "/machine-coding/sheets/maco60",
            description: "Extended scenarios and edge cases",
          },
        ],
      };
    case "8w+":
    default:
      return {
        timeline: "8w+",
        title: "8+ week mastery path",
        summary: "Complete all Machine Coding problems.",
        primarySheet: "macoAll",
        primaryHref: "/machine-coding/sheets/macoAll",
        steps: [
          {
            label: "MaCo 60 foundation",
            href: "/machine-coding/sheets/maco60",
            description: "Complete before tackling all",
          },
          {
            label: "MaCo All archive",
            href: "/machine-coding/sheets/macoAll",
            description: "Every problem available",
          },
        ],
      };
  }
}

export function readStudyOnboarding(): StudyOnboardingState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STUDY_ONBOARDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StudyOnboardingState;
    if (parsed?.version !== 1) return null;
    
    // Normalize existing local storage data
    if (!parsed.rounds || parsed.rounds.length === 0) {
      parsed.rounds = ["system-design"];
    }
    
    return parsed;
  } catch {
    return null;
  }
}

export function writeStudyOnboarding(state: StudyOnboardingState): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STUDY_ONBOARDING_KEY, JSON.stringify(state));
  syncProgressWithCloud();
}
