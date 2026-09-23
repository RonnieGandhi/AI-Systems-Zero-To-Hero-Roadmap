export type InterviewRound = "system-design" | "machine-coding" | "behavioral";

export type RoundMeta = {
  id: InterviewRound;
  label: string;
  shortLabel: string;
  description: string;
  available: boolean;
  defaultSheetHref: string;
};

export const INTERVIEW_ROUNDS: RoundMeta[] = [
  {
    id: "system-design",
    label: "System Design (HLD)",
    shortLabel: "System Design",
    description: "Distributed systems, scalability, and architecture interviews.",
    available: true,
    defaultSheetHref: "/system-design/sheets/arch25",
  },
  {
    id: "machine-coding",
    label: "Machine Coding (LLD)",
    shortLabel: "Machine Coding",
    description: "Object-oriented design, patterns, and hands-on coding rounds.",
    available: true,
    defaultSheetHref: "/machine-coding/sheets/maco30",
  },
  {
    id: "behavioral",
    label: "Behavioral",
    shortLabel: "Behavioral",
    description: "STAR stories, leadership principles, and culture-fit prep.",
    available: false,
    defaultSheetHref: "/prep-plan?round=behavioral",
  },
];
